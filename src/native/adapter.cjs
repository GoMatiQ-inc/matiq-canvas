const {PhotoGraphJobs}=require('./photo-graph-jobs.cjs');
const {ScratchPhotoEngine}=require('./owned-scratch-photo.cjs');
const {recoverGeneratedSourceStages}=require('./generated-source-stage-journal.cjs');
const {photoGraphActions}=require('../photo-graph-request.mjs');
const {inspectBrushFile}=require('./brush-assets.cjs');
const {localLookup}=require('../photo-lookup.mjs');
const {createPatternPresets}=require('./pattern-presets.cjs');
const {rawCurve}=require('../photo-raw-curve.mjs');
const {patternTile}=require('./pattern-tile.cjs');
const {contourCurve}=require('../photo-contour.mjs');
const {displacementMap}=require('./displacement.cjs');
const {photoOutputOptions}=require('../photo-output.mjs');
const {Inpaint}=require('./inpaint.cjs'),lamaManifest=require('../../models/lama-fp32.json');
const depthManifest=require('../../models/depth-anything-v2-small.json');
const {Upscale}=require('./upscale.cjs');
const upscaleManifest=require('../../models/realesrgan-general-x4v3.json');
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createSetup}=require('@matiq-solutions/runtime/setup.cjs');
const {createStore}=require('./store.cjs');
const {PhotoEngine}=require('./photo.cjs');
const {GraphRenderer}=require('./graph.cjs');
const {PrintService}=require('./print.cjs');
const {DesignRaster}=require('./design-raster.cjs');
const {inspectFont}=require('./font-inspection.cjs');
const {inspectPatternLibrary}=require('./pattern-library.cjs');
const {NativeFiles}=require('./files.cjs');
const {NativeProjectArchive}=require('./project-archive.cjs');
const {Refinement}=require('./refine.cjs');
const {LocalModels}=require('./models.cjs');
const {writeAtomicFile,copyAtomicFile,atomicCleanupPending,recoverAtomicCleanup}=require('./atomic-file.cjs');
const exists=require('node:fs').existsSync;
const definitions=require('../setup-steps.json');
const nativeBodies={
 storage:'Canvas keeps projects, assets and recovery snapshots on this device. Verify writable storage and the native CPU engine. {app} opens an OS file chooser only when you choose an import or export.',
 rendering:'Auto uses the local 32-bit float GPU compositor when available, with a reported CPU fallback. CPU only does not initialize the native image GPU compositor. No OS permission is granted automatically.',
 models:'Models are optional. No account or automatic model download is required. Installation requires a separate explicit choice and a verified model package.',
 ready:'Your settings are saved locally. Complete the resource check and every section before using Canvas. No OS permission is granted by this dialog.',
};
const steps=definitions.map(step=>({...step,...(nativeBodies[step.id]?{body:nativeBodies[step.id]}:{}),...(step.id==='storage'?{help:'Restore local storage access or reinstall the verified native engine, then retry. Setup stays incomplete after a failed check.'}:{})}));
function enginePath(host,worker='canvas-engine'){const target=process.platform+'-'+process.arch,name=worker+(process.platform==='win32'?'.exe':''),root=host.resourceDir,resources=path.basename(root)==='app.asar'?path.dirname(root):root;const candidates=[path.join(resources,'canvas-native',target,name),path.join(root,'native','bin',target,name)];return candidates.find(exists)||candidates[0];}

async function activate(host,options={}){
 const root=path.join(host.dataDir,'canvas'),store=createStore(root),photoRoot=path.join(root,'photo-engine');
 const patternPresets=createPatternPresets(store);
 const photo=new PhotoEngine({binary:options.engineBinary||enginePath(host),root:photoRoot});
 const models=new LocalModels(path.join(root,'models')),upscaleModels=new LocalModels(path.join(root,'models-upscale'),{manifest:upscaleManifest}),upscaler=new Upscale(upscaleModels),depthModels=new LocalModels(path.join(root,'models-depth'),{manifest:depthManifest}),lamaModels=new LocalModels(path.join(root,'models-lama'),{manifest:lamaManifest});
 const modelFor=value=>{if(value.model===undefined||value.model==='sam2')return models;if(value.model==='realesrgan')return upscaleModels;if(value.model==='depth')return depthModels;if(value.model==='lama')return lamaModels;throw Error('Choose SAM 2.1, Real-ESRGAN, Depth Anything V2 or LaMa from Local models.');};
 const resourceBase=path.basename(host.resourceDir)==='app.asar'?path.dirname(host.resourceDir):host.resourceDir,fontRoot=[path.join(resourceBase,'canvas-fonts'),path.join(host.resourceDir,'vendor/designcraft/assets/fonts')].find(exists);
 const graphJobs=new PhotoGraphJobs({createEngine:()=>new ScratchPhotoEngine({jobs:graphJobs,binary:options.engineBinary||enginePath(host),root:photoRoot,label:'photo graph'})});
 const nativeFiles=new NativeFiles({engine:photo,root:photoRoot,store,fontRoot,cleanupJobs:graphJobs,importSource:(file,options)=>nativeImportFiles.import(file,{...options,ownedCheckpoint:true})});
 const projectArchive=new NativeProjectArchive({engine:graphJobs.engine,root:photoRoot,store,fontRoot,jobs:graphJobs});
 const projectImport=new (require('./project-import.cjs').NativeProjectImport)({root:photoRoot,archive:projectArchive});
 const projectExportRecovery=new Map();
 const graphRenderer=new GraphRenderer({engine:graphJobs.engine,root:photoRoot,store,fontRoot,upscaler,jobs:graphJobs});
 const nativeImportFiles=new NativeFiles({engine:graphJobs.engine,root:photoRoot,store,fontRoot,jobs:graphJobs});
 const designRaster=new DesignRaster({binary:options.engineBinary||enginePath(host),root:path.join(root,'design-raster'),renderer:graphRenderer,store});
 const inpainting=new Inpaint({engine:photo,root:photoRoot,store,renderer:graphRenderer,files:nativeFiles,models:lamaModels});
 const refinement=new Refinement({engine:photo,root:photoRoot,store,renderer:graphRenderer,files:nativeFiles});
 const print=new PrintService({binary:options.printBinary||enginePath(host,'canvas-print-engine'),root:path.join(root,'print-jobs')});
 let writes=0,dirty=false,nativeDirty=false,graphDirty=false,photoTail=Promise.resolve(),sourceRecoveryChecked=false;
 const hostName=host.window.webContents===host.view.webContents?'Canvas':'MatiQ Solutions';
 let visible=hostName==='Canvas',navigationPending=false;
 function refreshNavigation(){if(visible&&navigationPending){navigationPending=false;host.show();}}
 async function recoverSourceStages(verified=false){return write(()=>serializePhoto(async()=>{
  if(sourceRecoveryChecked)return {requested:false};
  if(!verified){const methods=await photo.request('methods');if(!methods)throw Error('Verify the native engine before recovering retained source stages.');}
  const held=[],cleaned=[];
  const canonical=async folder=>{const stat=await fs.lstat(folder);if(!stat.isDirectory()||stat.isSymbolicLink()||await fs.realpath(folder)!==folder)throw Error('Restore the original canonical plain recovery directory.');};
  const scan=async folder=>{
   try{
    await canonical(folder);const stages=path.join(folder,'source-stages');try{await canonical(stages);}catch(error){if(error.code==='ENOENT')return;throw error;}
    const result=await recoverGeneratedSourceStages(folder,{engine:photo});cleaned.push(...result.cleaned);held.push(...result.held);
   }catch(error){if(atomicCleanupPending(error))throw error;held.push({directory:folder,reason:error.message});}
  };
  await scan(photoRoot);
  const designRoot=path.join(root,'design-raster');let entries;
  try{await canonical(designRoot);entries=await fs.readdir(designRoot,{withFileTypes:true});}catch(error){if(error.code!=='ENOENT')held.push({directory:designRoot,reason:error.message});}
  for(const entry of entries||[]){
   const directory=path.join(designRoot,entry.name);
   if(!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(entry.name)||!entry.isDirectory()||entry.isSymbolicLink()){held.push({directory,reason:'Preserve this unknown or noncanonical Design recovery entry.'});continue;}
   await scan(directory);
  }
  if(held.length)throw Error('Source-stage recovery is held for '+held.length+' entries: '+held.slice(0,4).map(item=>path.relative(root,item.directory)+': '+item.reason).join('; ')+'. Finish the original sessions or restore their exact ownership bindings, then retry Photo recovery or verify storage. Held files and Design job roots were not removed.');
  sourceRecoveryChecked=true;
  return {requested:cleaned.length>0};
 }));}
 async function prerequisites(){
  await fs.mkdir(root,{recursive:true,mode:0o700});const probe=path.join(root,'.storage-check-'+randomUUID());let handle;
  try{handle=await fs.open(probe,'wx',0o600);await handle.writeFile('Canvas prerequisite check');await handle.sync();}finally{if(handle)await handle.close();await fs.rm(probe,{force:true});}
  await print.verify();
  const methods=await photo.request('methods');if(!methods)throw Error('The native engine returned no capability information. Reinstall the verified desktop package.');
  await recoverSourceStages(true);
 }
 const setupSteps=steps.map(step=>({...step})),setup=createSetup({file:path.join(root,'setup.json'),steps:setupSteps,validate:prerequisites});
 const ready=(async()=>{await graphRenderer.pendingCoverageSources();if((await setup.read()).completed){try{await prerequisites();}catch(error){await setup.invalidate(['storage']);setupSteps.find(step=>step.id==='storage').help='The saved prerequisite check expired: '+error.message+' Restore the native engine or storage access, then verify again. Your other choices are retained.';}}})();
 const pendingAtomicErrors=new Set(),recoverAtomicWrites=async()=>{const requested=pendingAtomicErrors.size>0;for(const error of pendingAtomicErrors){await recoverAtomicCleanup(error);pendingAtomicErrors.delete(error);}return {requested};};
 const write=async operation=>{writes++;try{await recoverAtomicWrites();return await operation();}catch(error){if(atomicCleanupPending(error))pendingAtomicErrors.add(error);throw error;}finally{writes--;}};
 const dialogs=()=>options.dialog||require('electron').dialog;
 function serializePhoto(operation){const result=photoTail.then(operation);photoTail=result.then(()=>{},()=>{});return result;}
 async function photoAction(value,token){return serializePhoto(async()=>{const execute=async()=>{
  if(value.retainCoverage!==undefined&&typeof value.retainCoverage!=='boolean')throw Error('Choose an explicit native coverage retention state.');
  switch(value.action){
   case 'raw-curve':return photo.request('canvas.rawCurve',{points:rawCurve(value.points)});
   case 'contour-curve':return photo.request('canvas.contourCurve',{curve:contourCurve(value.curve)});
   case 'import-brush-asset':{const chosen=await dialogs().showOpenDialog(host.window,{title:'Import PNG brush tip — '+hostName,properties:['openFile'],filters:[{name:'PNG brush tip',extensions:['png']}]});if(chosen.canceled)return {canceled:true};return inspectBrushFile({binary:options.engineBinary||enginePath(host),root:path.join(root,'brush-inspection'),file:chosen.filePaths[0]});}
   case 'import-type-face':{const chosen=await dialogs().showOpenDialog(host.window,{title:'Choose local font face — '+hostName,properties:['openFile'],filters:[{name:'Individual local font face',extensions:['ttf','otf','woff','woff2']}]});if(chosen.canceled)return {canceled:true};const file=chosen.filePaths[0],stat=await fs.stat(file);if(!stat.isFile()||stat.size>8*1024*1024)throw Error('Choose a regular local font below eight MiB.');const bytes=await fs.readFile(file),base64=bytes.toString('base64');await inspectFont({binary:options.engineBinary||enginePath(host),root:path.join(root,'font-inspection'),base64});return {hash:require('node:crypto').createHash('sha256').update(bytes).digest('hex'),base64,name:path.basename(file)};}
   case 'import-color-lut':{const chosen=await dialogs().showOpenDialog(host.window,{title:'Choose local color lookup — '+hostName,properties:['openFile'],filters:[{name:'Color lookup tables',extensions:['cube','3dl','look']}]});if(chosen.canceled)return {canceled:true};const file=chosen.filePaths[0],stat=await fs.stat(file);if(!stat.isFile()||stat.size>8*1024*1024)throw Error('Choose a regular local LUT file below eight MiB.');const bytes=await fs.readFile(file);return localLookup({fileName:path.basename(file),lutFormat:path.extname(file).slice(1).toLowerCase(),data:new TextDecoder('utf-8',{fatal:true}).decode(bytes)});}
   case 'import-pattern-tile':{const chosen=await dialogs().showOpenDialog(host.window,{title:'Choose pattern tile — '+hostName,properties:['openFile'],filters:[{name:'Local PNG tile or PAT library',extensions:['png','pat']}]});if(chosen.canceled)return {canceled:true};const file=chosen.filePaths[0],stat=await fs.stat(file);if(!stat.isFile()||stat.size>8*1024*1024)throw Error('Choose a regular PNG tile or PAT library below 8 MiB.');const bytes=await fs.readFile(file);if(path.extname(file).toLowerCase()==='.pat')return inspectPatternLibrary({binary:options.engineBinary||enginePath(host),root:path.join(root,'pattern-inspection'),bytes});const source='data:image/png;base64,'+bytes.toString('base64'),tile=patternTile(source);return {source,name:path.basename(file),width:tile.width,height:tile.height};}
   case 'import-displacement-map':{const chosen=await dialogs().showOpenDialog(host.window,{title:'Choose displacement map — '+hostName,properties:['openFile'],filters:[{name:'Opaque 8-bit PNG map',extensions:['png']}]});if(chosen.canceled)return {canceled:true};const file=chosen.filePaths[0],stat=await fs.stat(file);if(!stat.isFile()||stat.size>8*1024*1024)throw Error('Choose a regular displacement-map PNG below 8 MiB.');const source='data:image/png;base64,'+(await fs.readFile(file)).toString('base64'),map=displacementMap(source);return {source,name:path.basename(file),width:map.width,height:map.height};}
   case 'import-file':case 'import-linked-source':{if(nativeDirty)throw Error('Save the open native session before importing another image.');const chosen=await dialogs().showOpenDialog(host.window,{title:(value.action==='import-linked-source'?'Link local smart-object source — ':'Import PSD or RAW — ')+hostName,properties:['openFile'],filters:[{name:'Local images and projects',extensions:value.pdfOnly===true?['pdf']:['pdf','svg','psd','psb','pcraft','ora','dng','cr2','cr3','nef','arw','raf','orf','rw2','tif','tiff','png','jpg','jpeg','webp','bmp']}]});if(chosen.canceled)return {canceled:true};return nativeImportFiles.import(chosen.filePaths[0],{linked:value.action==='import-linked-source',...(value.pdf!==undefined?{pdf:value.pdf}:{})});}
   case 'refresh-smart-source':{if(nativeDirty)throw Error('Save the open native photo before refreshing a local source.');const result=await graphRenderer.render({id:value.id,graph:value.graph});return nativeImportFiles.linkedSource(result.nativeProject,value.target,{refresh:true});}
   case 'reimport-pdf':{if(nativeDirty)throw Error('Save the open native session before changing PDF page choices.');return nativeImportFiles.reimportPdf(value.id,value.pdf);}
   case 'redecode-raw':{if(nativeDirty)throw Error('Save the open native session before decoding RAW again.');return nativeImportFiles.redecode(value.id,value.demosaic);}
   case 'accept-import':return nativeFiles.accept(value.id);
   case 'export-graph':{photoOutputOptions(value.format,value.output);if(nativeDirty)throw Error('Save the open native session before exporting this graph.');const result=await graphRenderer.render({id:value.id,graph:value.graph,channelView:value.channelView});return nativeImportFiles.export(result.nativeProject,value.format,value.output,async file=>{const chosen=await dialogs().showSaveDialog(host.window,{title:'Export editable photo — '+hostName,defaultPath:file.name});if(chosen.canceled)return {canceled:true};await copyAtomicFile(file.path,chosen.filePath);return {saved:true,...result};});}
   case 'prepare-smart-selection':if(!value.selection||typeof value.selection!=='object')throw Error('Choose a smart selection and its retained image before preparing coverage.');if(nativeDirty)throw Error('Save the open native photo session before preparing another selection.');return graphRenderer.render({id:value.id,graph:value.graph,preview:true,selectionSample:value.selection,retainCoverage:value.retainCoverage});
   case 'prepare-path':if(nativeDirty)throw Error('Save the open native photo before editing another work path.');return graphRenderer.preparePath(value);
   case 'sample-color':if(nativeDirty)throw Error('Save the open native session before sampling this edited photo.');return graphRenderer.render({id:value.id,graph:value.graph,preview:true,colorSample:value.sample});
   case 'coverage-preview':return graphRenderer.coveragePreview({coverageSource:value.coverageSource,graph:value.graph});
   case 'prepare-selection':if(nativeDirty)throw Error('Save the open native photo session before preparing another selection.');return graphRenderer.prepareSelection({width:value.width,height:value.height,shape:value.shape,settings:value.settings,existingSource:value.existingSource,existingCoverageSource:value.existingCoverageSource,sourceHash:value.sourceHash,retainCoverage:value.retainCoverage});
   case 'prepare-retouch':if(nativeDirty)throw Error('Save the open native photo session before preparing retouch.');return graphRenderer.captureSampling({id:value.id,graph:value.graph,target:value.target,sample:value.sample});
   case 'prepare-refinement':if(nativeDirty)throw Error('Save the open native photo before refining another image.');return refinement.prepare(value);
   case 'capture-original-smart':if(nativeDirty)throw Error('Save the open native photo before copying its original smart object.');return graphRenderer.captureOriginalSmart({id:value.id,graph:value.graph});
   case 'capture-lens-depth':if(nativeDirty)throw Error('Save the open native photo before retaining a new Lens depth source.');return graphRenderer.captureLensDepth({id:value.id,graph:value.graph,operation:value.operation,source:value.source});
   case 'capture-subtree':if(nativeDirty)throw Error('Save the open native photo before retaining a subtree copy.');if(!Number.isSafeInteger(value.layer)&&!(typeof value.layer==='string'&&/^(pixel|vector|adjustment):[-a-zA-Z0-9_]{1,100}$/.test(value.layer)))throw Error('Choose one retained native or generated Smart root before copying.');return graphRenderer.captureSubtree({id:value.id,graph:value.graph,layer:value.layer});
   case 'finish-subtree':return graphRenderer.finishSubtree(value.token,value.keep);
   case 'capture-history':if(nativeDirty)throw Error('Save the open native photo session before capturing history.');return graphRenderer.capture({id:value.id,graph:value.graph,name:value.name});
   case 'prepare-inpaint':if(nativeDirty)throw Error('Save the open native photo before local removal.');return inpainting.prepare(value);
   case 'prepare-fill':if(nativeDirty)throw Error('Save the open native photo session before preparing another fill.');if(!value.fillSample||typeof value.fillSample!=='object')throw Error('Choose a bucket point and pixel layer before preparing a fill.');return graphRenderer.render({id:value.id,graph:value.graph,fillSample:value.fillSample,preview:true,retainCoverage:value.retainCoverage});
   case 'inspect-fill':
     if(nativeDirty)throw Error('Save the current native source before inspecting Fill appearance.');return graphRenderer.render({id:value.id,graph:value.graph,fillInspect:value.layer});
    case 'inspect-pattern-fill':if(nativeDirty)throw Error('Save the open native photo before reading another pattern.');return graphRenderer.render({id:value.id,graph:value.graph,patternFillInspect:value.layer});
   case 'inspect-type':if(nativeDirty)throw Error('Save the open native photo before reading another text layer.');return graphRenderer.render({id:value.id,graph:value.graph,typeInspect:value.layer});
   case 'inspect-adjustment':if(nativeDirty)throw Error('Save the open native photo before reading another Adjustment.');return graphRenderer.render({id:value.id,graph:value.graph,adjustmentInspect:value.layer});
   case 'inspect-shape':if(nativeDirty)throw Error('Save the open native photo before reading another shape.');return graphRenderer.render({id:value.id,graph:value.graph,shapeInspect:value.layer});
   case 'open-smart-contents':{if(nativeDirty)throw Error('Save the open native photo before editing another smart object.');const result=await graphRenderer.render({id:value.id,graph:value.graph});return nativeImportFiles.openContents(result.nativeProject,value.target);}
   case 'save-smart-contents':{if(nativeDirty)throw Error('Save the open native photo before applying contents.');const result=await graphRenderer.render({id:value.id,graph:value.graph});return nativeImportFiles.graphImport(result.nativeProject,'Edited smart-object contents');}
   case 'preview-graph':if(nativeDirty)throw Error('Save the open native photo session before previewing another image graph.');return graphRenderer.render({id:value.id,graph:value.graph,preview:true,selectionStroke:value.selectionStroke,channelView:value.channelView});
   case 'render-graph':if(nativeDirty)throw Error('Save the open native photo session before applying another image graph.');return graphRenderer.render({id:value.id,graph:value.graph,preview:false,channelView:value.channelView});
   case 'commands':return photo.request('engine.commands',{filter:value.filter});
   case 'new':if(nativeDirty)throw Error('Save the current photo before opening another.');{const result=await photo.request('doc.new',value.params);nativeDirty=true;return result;}
   case 'inspect':return photo.request('doc.inspect');
   case 'render':return photo.request('canvas.render',{maxSide:Math.min(2048,Math.max(64,Number(value.maxSide)||1200))});
   case 'jobs':return photo.request('jobs.list');
   case 'cancel':return photo.request('jobs.cancel',{job:value.job});
   case 'command':{
    if(typeof value.command!=='string'||!/^(image|layer|select|paint|filter|path|type|edit|history|document)\./.test(value.command))throw Error('Choose a supported local editing command. File access uses the native file chooser.');
    // Dirty before dispatch: a failed reply can leave an unconfirmed edit in the native session.
    nativeDirty=true;return photo.request('engine.execute',{command:value.command,params:value.params||{}});
   }
   case 'open':case 'place':{
    if(value.action==='place'&&value.pdf!==undefined)throw Error('Import and review PDF pages before placing their retained image.');
    if(value.action==='open'&&nativeDirty)throw Error('Save the current photo before opening another.');
    const chosen=await dialogs().showOpenDialog(host.window,{title:'Import local image — '+hostName,properties:['openFile'],filters:[{name:'Images and layered projects',extensions:['png','jpg','jpeg','webp','bmp','tif','tiff','psd','psb','pcraft','ora','svg','exr','dng','cr2','nef','arw',...(value.action==='open'?['pdf']:[])]}]});
    if(chosen.canceled)return {canceled:true};const source=chosen.filePaths[0],stat=await fs.stat(source);if(!stat.isFile()||stat.size>1024**3)throw Error('Choose a regular local file up to one GiB. Larger-file memory handling requires qualification.');
    const destination=path.join(photoRoot,'imports',randomUUID()+path.extname(source).toLowerCase());await fs.mkdir(path.dirname(destination),{recursive:true,mode:0o700});await fs.copyFile(source,destination);
    nativeDirty=true;const result=await photo.request(value.action==='open'?'canvas.openImage':'doc.place',{path:destination,...(value.pdf!==undefined?{pdf:value.pdf}:{})});await photo.request('canvas.restorePuppetPsd');return result;
   }
   case 'save':case 'export':{
    const format=value.action==='save'?'pcraft':value.format;if(!['pcraft','psd','png','jpeg','webp','bmp','tiff','ora','exr'].includes(format))throw Error('Choose a supported native output format.');
    const extension=format==='jpeg'?'jpg':format,target=path.join(photoRoot,'saved','current.'+extension);await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});if(['psd','tiff'].includes(format))await photo.request('canvas.preparePuppetPsd');const result=await photo.request('doc.save',{path:target,format});
    if(result.warnings?.length)throw Error('Review the native save warnings before closing: '+result.warnings.join('; '));if(value.action==='save'){nativeDirty=false;return result;}
    const chosen=await dialogs().showSaveDialog(host.window,{title:'Export photo — '+hostName,defaultPath:'Untitled.'+extension,filters:[{name:format.toUpperCase(),extensions:[extension]}]});if(chosen.canceled)return {canceled:true};await fs.copyFile(target,chosen.filePath);return {saved:true};
   }
   default:throw Error('Choose a supported native photo action.');
  }};return token?graphJobs.run(token,execute):execute();
 });}
 host.handle('com.matiq.canvas:request',async(name,value={})=>{
  if(name==='photo'&&value.action==='cancel-graph')return graphJobs.cancel(value.operationToken);
  if(name==='photo'&&value.action==='recover-graph'){const atomic=await recoverAtomicWrites(),files=await serializePhoto(()=>nativeFiles.recover()),graph=await graphJobs.recover(),stages=await recoverSourceStages();return {...graph,requested:atomic.requested||files.requested||graph.requested||stages.requested};}
  if(name==='design-cancel'){const owned=value.operationToken?graphJobs.jobs.get(value.operationToken):null;if(value.operationToken&&(typeof value.id!=='string'||!owned||owned.designId!==value.id))return {canceled:false};const tokens=owned?[owned.token]:[...graphJobs.jobs.values()].filter(job=>job.designId===value.id).map(job=>job.token),cancelNative=!value.operationToken||owned===graphJobs.active,results=await Promise.allSettled([cancelNative?designRaster.cancel(value.id):Promise.resolve({canceled:false}),...tokens.map(token=>graphJobs.cancel(token))]),errors=results.filter(result=>result.status==='rejected').map(result=>result.reason);if(errors.length)throw new AggregateError(errors,'Design source cancellation needs recovery. Keep the design open.');return {canceled:results.some(result=>result.value?.canceled||result.value?.requested)};}
  const graphRequest=name==='photo'&&photoGraphActions.has(value.action)||['design-preview','design-raster'].includes(name),operationToken=graphRequest?graphJobs.register(value.operationToken,{designId:name.startsWith('design-')?value.id:undefined}):null;
  try{
  if(name==='context')return {hostName,mode:hostName==='Canvas'?'standalone':'hosted',simulated:false};
  await ready;
  if(name==='setup'){
   switch(value.command){case 'state':return {...await setup.read(),steps:setupSteps};case 'review':return setup.review(value.id,value.value);case 'check':return setup.check(value.id,prerequisites);case 'progress':return setup.progress(value.step);case 'complete':return setup.complete();case 'reopen':return setup.reopen();default:throw Error('Choose a listed setup action.');}
  }
  if(name==='inpaint-finish')return write(()=>serializePhoto(()=>inpainting.finish(value.token,value.keep===true)));
  if(name==='photo'&&value.action==='pending-coverage')return serializePhoto(async()=>({pending:await graphRenderer.pendingCoverageSources()}));
  if(name==='photo'&&value.action==='finish-coverage')return write(()=>serializePhoto(()=>graphRenderer.finishCoverage(value.token,value.keep)));
  if(name==='photo'&&value.action==='finish-original-smart')return write(()=>serializePhoto(()=>graphRenderer.finishOriginalSmart(value.token,value.keep)));
  if(name==='refinement-finish')return write(()=>serializePhoto(()=>refinement.finish(value.token,value.keep===true)));
  if(name==='design-preview-close')return write(()=>serializePhoto(()=>designRaster.closePreview(value.id)));
  if(name==='print-cancel')return print.cancel(value.id);
  if(name==='model-cancel')return value.model==='lama'?inpainting.cancel(value):value.model==='realesrgan'?upscaler.cancel():modelFor(value).cancel();
  if(name==='project-native'&&['finish','import-finish'].includes(value.action)){if(typeof value.keep!=='boolean')throw Error('Choose explicitly whether to keep the restored project before finishing its cleanup.');return write(()=>serializePhoto(()=>value.action==='finish'?projectArchive.finish(value.token,value.keep):projectImport.finish(value.token,value.keep)));}
  await setup.assertReady();
  const rendering=(await setup.read()).values.rendering;if(!['auto','cpu'].includes(rendering))throw Error('Review Rendering in Canvas Settings before using the native engine.');photo.renderMode=rendering;graphJobs.engine.renderMode=rendering;
  if(name==='rendering-state')return {mode:rendering,photo:graphJobs.engine.renderInfo||photo.renderInfo,nativeSession:photo.renderInfo,design:designRaster.renderInfo||null};
  if(name==='navigation-changed'){navigationPending=true;refreshNavigation();return {notified:true};}
  if(name==='load')return {library:await store.read('state','library'),draft:await store.read('state','draft'),saved:await store.read('state','saved'),modelInstalled:(await models.state()).installed};
  if(name==='font-inspect')return write(()=>inspectFont({binary:options.engineBinary||enginePath(host),root:path.join(root,'font-inspection'),base64:value.base64}));
  if(name==='pattern-presets')return value.action==='list'?patternPresets(value):write(()=>patternPresets(value));
  if(name==='library')return write(()=>store.write('state','library',value));
  if(name==='store'){
   if(!['designs','assets'].includes(value.kind))throw Error('Choose designs or assets.');
   switch(value.action){case 'list':return store.list(value.kind);case 'get':return store.read(value.kind,value.id);case 'put':if(!value.record||typeof value.record.id!=='string')throw Error('Save a record with a stable ID.');if(Buffer.byteLength(JSON.stringify(value.record))>80*1024*1024)throw Error('This design record exceeds 80 MiB. Use a native file import for large layered images.');return write(()=>store.write(value.kind,value.record.id,value.record));case 'delete':return write(()=>store.remove(value.kind,value.id));default:throw Error('Choose a supported local record operation.');}
  }
  if(name==='project-native'){if(nativeDirty)throw Error('Save the open native photo before backing up or restoring a project.');return write(()=>serializePhoto(async()=>{switch(value.action){case 'import-file':{const chosen=await dialogs().showOpenDialog(host.window,{title:'Import Canvas project backup — '+hostName,properties:['openFile'],filters:[{name:'Canvas project',extensions:['mqcanvas','doory']}]});if(chosen.canceled)return {canceled:true};return projectImport.stage(chosen.filePaths[0]);}case 'import-entry':return projectImport.asset(value.token,value.path);case 'import-restore':return projectImport.restore(value.token,value.document);case 'export-file':{if(value.name!==undefined&&(typeof value.name!=='string'||value.name.length>140||/[\\/]/.test(value.name)||!value.name.endsWith('.mqcanvas')))throw Error('Choose a project backup filename ending in .mqcanvas without folders.');const chosen=await dialogs().showSaveDialog(host.window,{title:'Save Canvas project backup — '+hostName,defaultPath:value.name||'Project.mqcanvas',filters:[{name:'Canvas project',extensions:['mqcanvas']}]});if(chosen.canceled)return {canceled:true};return require('./project-file.cjs').exportProjectFile({archive:projectArchive,store,id:value.id,assetIds:value.assetIds,root:photoRoot,target:chosen.filePath,recovery:projectExportRecovery});}case 'export':return projectArchive.export(value.document);case 'restore':return projectArchive.restore(value.document,value.bundle);case 'finish':return projectArchive.finish(value.token,value.keep===true);default:throw Error('Choose a supported native project backup action.');}}));}
  if(name==='dirty'){dirty=!!value.value;return true;}
  if(name==='draft'||name==='save'){dirty=true;return write(async()=>{await store.write('state',name==='save'?'saved':'draft',value);if(name==='save')dirty=false;return {saved:name==='save'};});}
  if(name==='photo-draft'||name==='photo-save'){if(!value||typeof value.id!=='string'||!Array.isArray(value.pages)||!value.pages.length||value.pages.some(page=>!Number.isFinite(page.width)||!Number.isFinite(page.height)||page.width<1||page.height<1||page.width>12000||page.height>12000||!Array.isArray(page.objects)))throw Error('Keep the current Photo document open: the proposed save has invalid pages or dimensions. Recover its last valid graph before retrying.');if(Buffer.byteLength(JSON.stringify(value))>80*1024*1024)throw Error('The Photo graph exceeds 80 MiB. Preserve the original and reduce embedded sources before saving.');graphDirty=true;return write(async()=>{await store.write('photos',value.id,value);await store.write('state','active-photo',{id:value.id});if(name==='photo-save'){await store.write('state','saved-photo',{id:value.id});graphDirty=false;}return {saved:name==='photo-save'};});}
  if(name==='photo-load'){const active=await store.read('state','active-photo'),saved=await store.read('state','saved-photo');return {draft:active?await store.read('photos',active.id):null,saved:saved?await store.read('photos',saved.id):null,drafts:await store.list('photos')};}
  if(name==='recoveries')return store.recoveries();
  if(name==='model-state'){const target=modelFor(value),state=await target.state();return {...state,busy:target===lamaModels?inpainting.busy:target===upscaleModels?upscaler.busy:target.busy};}
  if(name==='install-model'){if(value.consent!==true||value.licenseAccepted!==true)throw Error('Explicitly choose and acknowledge the pinned model before importing it.');const target=modelFor(value);if(target===lamaModels&&inpainting.busy)throw Error('Apply or cancel local removal before changing its model.');if(target===upscaleModels&&upscaler.busy)throw Error('Finish or cancel local upscaling before changing its model.');const chosen=await dialogs().showOpenDialog(host.window,{title:'Import verified '+target.manifest.name+' model folder — '+hostName,properties:['openDirectory']});if(chosen.canceled)return {canceled:true};return write(()=>target.install(chosen.filePaths[0],value));}
  if(name==='remove-model'){const target=modelFor(value);if(target===lamaModels&&inpainting.busy)throw Error('Apply or cancel local removal before changing its model.');if(target===upscaleModels&&upscaler.busy)throw Error('Cancel and finish local upscaling before removing its model.');return write(()=>target.remove());}
  if(name==='model-depth')return write(()=>depthModels.depth(value));
  if(name==='model-select')return write(()=>models.select(value));
  if(name==='photo')return await write(()=>photoAction(value,operationToken));
  if(name==='design-preview'){if(nativeDirty)throw Error('Save the native Photo session before updating the design preview.');return await write(()=>serializePhoto(()=>graphJobs.run(operationToken,()=>designRaster.render(value.id,value.scene,{retain:true}))));}
  if(name==='design-text-hit')return write(()=>serializePhoto(()=>designRaster.hitText(value)));
  if(name==='design-text-geometry')return write(()=>serializePhoto(()=>designRaster.textGeometry(value)));
  if(name==='design-raster'){if(nativeDirty)throw Error('Save the open native Photo session before exporting a design.');return await write(()=>serializePhoto(()=>graphJobs.run(operationToken,()=>designRaster.render(value.id,value.scene,{matte:value.matte,jpeg:value.jpeg,avif:value.avif,outlineTargets:value.outlineTargets,coverageTargets:value.coverageTargets,maskSources:value.maskSources,maskFrame:value.maskFrame,shadowFrame:value.shadowFrame,shadowObjects:value.shadowObjects,shadowGroups:value.shadowGroups,paintTargets:value.paintTargets,imageSources:value.imageSources,imagePlacementSources:value.imagePlacementSources,patternFields:value.patternFields,patternFrame:value.patternFrame,vectorSources:value.vectorSources,linkHitSources:value.linkHitSources}))));}
  if(name==='print'){const settings=await setup.read();if(value.input?.standard==='pdfx4'&&settings.values.color!=='fogra39')throw Error('Choose Coated FOGRA39 in Canvas Settings → Color and print before PDF/X-4 export. Ordinary PDF remains available in sRGB.');return write(()=>print.render(value.id,{...value.input,profile:settings.values.color}));}
  if(name==='export-file'){
   if(typeof value.name!=='string'||path.basename(value.name)!==value.name||typeof value.base64!=='string'||value.base64.length>256*1024*1024)throw Error('Choose a valid export name and a file under 192 MiB.');
   const chosen=await dialogs().showSaveDialog(host.window,{title:'Save Canvas export — '+hostName,defaultPath:value.name});if(chosen.canceled)return {canceled:true};
   return write(async()=>{await writeAtomicFile(chosen.filePath,Buffer.from(value.base64,'base64'));return {saved:true};});
  }
  throw Error('This native Canvas operation is not available: '+name+'. Keep the project open; no simulated success was returned.');
  }finally{if(operationToken)graphJobs.release(operationToken);}
 });
 const startup=await Promise.allSettled([host.view.webContents.loadFile(path.join(host.resourceDir,'src','index.html')),ready]);
 const startupErrors=startup.filter(result=>result.status==='rejected').map(result=>result.reason);
 if(startupErrors.length){try{await photo.dispose();}catch(error){startupErrors.push(error);}throw new AggregateError(startupErrors,'Canvas could not start: '+startupErrors.map(error=>error.message).join('; '));}
 return {onVisibility(value){visible=value;if(visible)refreshNavigation();},openSettings:async()=>{await host.view.webContents.executeJavaScript('window.matiqFactoryApp?.openSettings?.()');},navigate:async page=>{await host.view.webContents.executeJavaScript('window.matiqFactoryApp?.navigate?.('+JSON.stringify(String(page||'create'))+')');},diagnostics(){return {graph:{activeToken:graphJobs.active?.token??null,phase:graphJobs.active?.phase??null,queued:[...graphJobs.jobs.values()].filter(job=>job!==graphJobs.active).length,recovering:!!graphJobs.recovery||nativeFiles.recovering||pendingAtomicErrors.size>0},design:{busy:!!designRaster.busy,recovering:!!designRaster.recovering}};},async status(){if(!writes&&!graphJobs.busy)await graphRenderer.pendingCoverageSources();return {busy:!!writes||pendingAtomicErrors.size>0||!!projectArchive.pending.size||!!projectImport.pending.size||!!projectExportRecovery.size||!!refinement.pending.size||!!graphRenderer.pendingSmartCopies.size||!!graphRenderer.pendingSubtreeCopies.size||!!graphRenderer.pendingCoverage.size||graphJobs.busy||nativeFiles.recovering||dirty||graphDirty||nativeDirty||photo.busy||print.busy||designRaster.busy||models.busy||upscaler.busy||depthModels.busy||inpainting.busy,reason:pendingAtomicErrors.size?'Retry Photo recovery to finish the retained file save cleanup.':nativeFiles.recovering?'Retry Photo recovery to finish the retained native export cleanup.':graphJobs.recovery?'Retry Photo cancellation to finish owned native cleanup.':inpainting.recovering?'Cancel the LaMa model operation to retry native preview cleanup.':inpainting.pending.size?'Apply or cancel the local removal preview before closing Canvas.':upscaler.recovering?'Cancel the local model operation to finish temporary-file cleanup, then retry Photo.':designRaster.busy?(designRaster.recovering?'Retry PNG export to finish resource cleanup before closing Canvas.':'Finish or cancel the design PNG export before closing Canvas.'):projectExportRecovery.size?'Retry project backup to finish owned temporary-file cleanup before closing Canvas.':projectImport.pending.size?'Finish importing this project archive before closing Canvas.':projectArchive.pending.size?'Finish restoring this project before closing Canvas.':graphRenderer.pendingCoverage.size?'Finish or recover the prepared coverage before closing Canvas.':refinement.pending.size?'Apply or cancel Select and Mask before closing Canvas.':graphRenderer.pendingSmartCopies.size?'Finish or cancel the original smart-object copy before closing Canvas.':graphRenderer.pendingSubtreeCopies.size?'Finish or cancel the retained subtree copy before closing Canvas.':(graphDirty||nativeDirty)?'Save the photo before closing Canvas.':dirty?'Save the design before closing Canvas.':'Wait for native processing and local writes to finish.'};},async dispose(){if(!writes&&!graphJobs.busy)await graphRenderer.pendingCoverageSources();if(writes||pendingAtomicErrors.size||projectArchive.pending.size||projectImport.pending.size||projectExportRecovery.size||refinement.pending.size||graphRenderer.pendingSmartCopies.size||!!graphRenderer.pendingSubtreeCopies.size||!!graphRenderer.pendingCoverage.size||graphJobs.busy||nativeFiles.recovering||dirty||graphDirty||nativeDirty||photo.busy||print.busy||designRaster.busy||models.busy||upscaler.busy||depthModels.busy||inpainting.busy)throw Error('Finish or save active work before closing Canvas.');await store.idle();await setup.idle();await photoTail;await designRaster.dispose();await graphJobs.dispose();await photo.dispose();}};
}
module.exports={activate,steps,enginePath};
