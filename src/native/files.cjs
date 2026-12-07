const {NativeCoverage}=require('./coverage.cjs');
const {DISPLAY_SIDE,sourceFrame,previewGeometry}=require('./preview-geometry.cjs');
const {NativeFonts}=require('./fonts.cjs');
const {compilePhotoReplay,replayResourceGraph}=require('../photo-replay.mjs');
const {readSourceFile}=require('./source-file.cjs');
const {pdfImportOptions}=require('../photo-pdf-import.mjs');
const {vectorSmartKey}=require('../photo-vector-smart.mjs');
const {pixelSmartKey}=require('../photo-pixel-smart.mjs');
const {photoOutputOptions}=require('../photo-output.mjs');
const {readSavedPaths,restoreImportedClipping,photoshopPathContainer}=require('./saved-paths.cjs');
const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {writeAtomicFile}=require('./atomic-file.cjs');
function smartTargetKey(target){if(target?.kind==='vector')return vectorSmartKey(target);if(target?.kind==='pixel')return pixelSmartKey(target);if(target==='base')return 'base';if(Number.isSafeInteger(target))return 'native:'+target;throw Error('Save the current retained smart-object target before using its contents.');}
function nativeLayers(layers,parent=null,depth=0){return layers.flatMap(layer=>[{...layer,parent,depth},...nativeLayers(layer.children||[],layer.id,depth+1)]);}
function appendedDocument(previous,opened){if(!opened||!Number.isSafeInteger(opened.index)||opened.index!==previous.documents.length)throw Error('Preserve the open documents: native file processing did not append its owned document.');}
async function closeFileDocument(engine,opened,previous,primaryError){
 if(!opened)return;
 try{appendedDocument(previous,opened);const current=await engine.request('session.list');if(current.documents.length!==opened.index+1)throw Error('Preserve the open documents: the temporary file document is no longer the session tail.');await engine.request('doc.close',{index:opened.index});if(previous.active!==null&&previous.active!==undefined)await engine.request('engine.execute',{command:'document.activate',params:{document:previous.active}});}
 catch(error){throw new AggregateError([...(primaryError?[primaryError]:[]),error],'Native file cleanup failed. Keep the retained source and open documents; restore the session before retrying: '+[primaryError,error].filter(Boolean).map(e=>e.message).join('; '));}
}
async function unlockedSmartContents(engine,layer){
 const doc=await engine.request('doc.inspect'),tree=nativeLayers(doc.layers),target=tree.find(item=>item.id===layer),states=await engine.request('canvas.layerStates'),contents=states.find(state=>state.id===layer)?.smartContentsId;
 if(target?.kind!=='Smart Object'||typeof contents!=='string'||!/^\d{1,20}$/.test(contents))throw Error('Choose a retained smart object with exact shared contents.');
 const byId=new Map(tree.map(item=>[item.id,item])),stateById=new Map(states.map(state=>[state.id,state])),shared=states.filter(state=>state.smartContentsId===contents);
 if(byId.size!==tree.length||stateById.size!==states.length||tree.length!==states.length||tree.some(item=>!Number.isSafeInteger(item.id)||!stateById.has(item.id))||states.some(state=>!byId.has(state.id)||typeof state.locked!=='boolean')||shared.length!==target.smartContents?.instances)throw Error('Restore complete native shared-instance metadata before editing contents.');
 for(const instance of shared)for(let item=byId.get(instance.id);item;item=byId.get(item.parent))if(stateById.get(item.id).locked)throw Error('Unlock '+item.name+' before editing shared contents.');
 return target;
}
class NativeFiles{
 constructor({engine,root,store,fontRoot,jobs,cleanupJobs}){this.engine=engine;this.root=root;this.store=store;this.jobs=jobs;this.cleanupJobs=cleanupJobs;this.coverage=new NativeCoverage({engine,root,store,jobs});this.fonts=new NativeFonts({engine,root,resources:fontRoot});}
 async captureCoverage(context){return this.coverage.capture(context);}
 async ensureGraphFonts(graph){await this.fonts.prepareGraph(replayResourceGraph(graph,compilePhotoReplay(graph,{styles:true,filters:true})));}
 async import(source,options={}){
  if(this.jobs&&!this.jobs.active)return this.jobs.within(()=>this.import(source,options));
  const {demosaic='ahd',displayName,expectedSourceHash,linked=false,pdf}=options;
  const pdfChoice=pdf===undefined?undefined:pdfImportOptions(pdf);
  if(typeof linked!=='boolean')throw Error('Choose whether to retain a local source link.');if(linked)source=await fs.realpath(source);
  if(!['ahd','mhc','bilinear'].includes(demosaic))throw Error('Choose AHD, MHC or bilinear RAW decoding.');
  const id=randomUUID(),directory=path.join(this.root,'imports',id),original=path.join(directory,'original'+path.extname(source).toLowerCase()),checkpoint=path.join(directory,'checkpoint.pcraft');
  let previous,opened,primaryError,candidateRecord,result,sourceCleanup;
  await fs.mkdir(path.dirname(directory),{recursive:true,mode:0o700});await fs.mkdir(directory,{mode:0o700});
  this.jobs?.track('import:'+id,async()=>{
   if(sourceCleanup)await sourceCleanup();
   await this.store.reconcilePublication('imports',id,candidateRecord??null,null,async()=>{
    let retained=false;try{retained=(await fs.stat(original)).isFile();}catch(error){if(error.code!=='ENOENT')throw error;}
    if(!retained)await fs.rm(directory,{recursive:true,force:true});
    else for(const name of await fs.readdir(directory))if(name!==path.basename(original))await fs.rm(path.join(directory,name),{recursive:true,force:true});
   });
  });
  try{
   const {sourceHash,prefix}=await readSourceFile(source,{target:original,expectedSourceHash,signal:(this.jobs||this.cleanupJobs)?.signal});if(pdfChoice&&!prefix.subarray(0,5).equals(Buffer.from('%PDF-'))&&path.extname(source).toLowerCase()!=='.pdf')throw Error('Choose a PDF source before setting page options.');
   previous=await this.engine.request('session.list');
   opened=await this.engine.request('canvas.openImage',{path:original,demosaic,...(pdfChoice?{pdf:pdfChoice}:{})});appendedDocument(previous,opened);if(Math.max(opened.width,opened.height)>4096)throw Error('This linked native workflow currently supports originals up to 4096 pixels per side. Your imported original remains retained.');
   if(photoshopPathContainer(prefix))await this.engine.request('canvas.clippingMetadata',{action:'restore-psd'});
   await this.engine.request('canvas.restorePuppetPsd');const info=await this.engine.request('doc.inspect'),layerStates=await this.engine.request('canvas.layerStates'),paths=await readSavedPaths(this.engine,sourceHash);
   sourceFrame(info.width,info.height,info.sourceBounds);
   const workingProfile=info.mode==='Rgb'?(await this.engine.request('canvas.rgbWorkingProfile')).profile:null;
   const saved=await this.engine.request('doc.save',{path:checkpoint,format:'pcraft'}),warnings=[...(opened.warnings||[]),...(saved.warnings||[])];
   if(info.mode==='Rgb')await this.engine.request('canvas.convertRgbProfile',{profile:'srgb',depth:32,intent:'relative',bpc:true});else{await this.engine.request('engine.execute',{command:'image.mode.bits32'});await this.engine.request('engine.execute',{command:'edit.convertToProfile',params:{profile:'srgb',intent:'relative',bpc:true}});}
   const preview=await this.engine.request('canvas.render',{maxSide:DISPLAY_SIDE});const geometry=previewGeometry(preview.previewGeometry,opened.width,opened.height,preview);
   const record={id,original,checkpoint,sourceHash,...(linked?{localSource:source}:{}),name:displayName||path.basename(source),...(opened.rawDecode?{rawDecode:opened.rawDecode}:{}),...(opened.pdfImport?{pdfImport:opened.pdfImport}:{}),width:opened.width,height:opened.height,previewGeometry:geometry,depth:info.depth,workingProfile,layers:info.layers,layerStates,clippingRestored:true,paths:paths.map(({nativePath,...reference})=>reference),warnings,acceptedWarnings:!warnings.length};candidateRecord=record;
   result={...(record.rawDecode?{rawDecode:record.rawDecode}:{}),...(record.pdfImport?{pdfImport:record.pdfImport}:{}),paths,nativePathsManaged:true,channels:(info.channels?.alpha||[]).filter(c=>!c.spot).map(c=>({id:'imported-alpha-'+c.index,nativeIndex:c.index,originalName:c.name,name:c.name})),spotChannels:(info.channels?.alpha||[]).filter(c=>c.spot).map(c=>({name:c.name,spot:c.spot})),nativeSource:{id,sourceHash},name:record.name,width:record.width,height:record.height,previewGeometry:geometry,depth:record.depth,workingProfile:record.workingProfile,layers:nativeLayers(record.layers).map(layer=>({depth:layer.depth,parent:layer.parent,id:layer.id,name:layer.name,kind:layer.kind,fillKind:layerStates.find(state=>state.id===layer.id)?.fillKind,blend:layerStates.find(state=>state.id===layer.id)?.blend,hasMask:layer.hasMask,...(layerStates.find(state=>state.id===layer.id)?.mask?{maskEnabled:layerStates.find(state=>state.id===layer.id).mask.enabled,maskLinked:layerStates.find(state=>state.id===layer.id).mask.linked}:{}),visible:layer.visible,locked:layerStates.find(state=>state.id===layer.id)?.locked,opacity:layer.opacity,bounds:layer.bounds})),warnings,preview};
  }catch(error){primaryError=error;if(error.retryCleanup){sourceCleanup=error.retryCleanup;if(!this.jobs&&this.cleanupJobs?.active)this.cleanupJobs.track('source:'+id,async()=>{await sourceCleanup();if(!(await fs.readdir(directory)).length)await fs.rmdir(directory);});}throw error;}finally{
   if(!await this.jobs?.skipNativeCleanup())try{await closeFileDocument(this.engine,opened,previous,primaryError);}catch(error){if(this.jobs?.active)this.jobs.active.nativeCleanupFailed=true;throw error;}
   if(!primaryError&&candidateRecord){this.jobs?.check();const publish=()=>this.store.write('imports',id,candidateRecord);if(this.jobs)await this.jobs.commit(publish,{seal:true});else await publish();this.jobs?.forget('import:'+id);}
  }
  return result;
 }
 async linkedSource(project,target,{refresh=false}={}){
  const graph=await this.store.read('graphs',project?.id),key=smartTargetKey(target);
  if(!graph||graph.status!=='saved'||graph.revision!==project?.revision||graph.sourceHash!==project.sourceHash||!Number.isSafeInteger(graph.layerIds?.[key]))throw Error('Save the retained smart-object target before refreshing its local source.');
  if(target==='base'&&graph.graph?.locked)throw Error('Unlock the original smart object before refreshing its local source.');
  if(target?.kind==='pixel'&&graph.graph?.pixelLayers?.find(layer=>layer.id===target.id)?.locked)throw Error('Unlock the pixel smart object before refreshing its local source.');
  if(target?.kind==='vector'&&graph.graph?.vectorLayers?.find(layer=>layer.id===target.id)?.locked)throw Error('Unlock the vector smart object before refreshing its local source.');
  const reference=graph.smartLinks?.[key],record=reference?await this.store.read('imports',reference.id):null;
  if(!record||record.sourceHash!==reference.sourceHash)throw Error('Relink a local source to this smart object before refreshing it.');
  if(typeof record.localSource!=='string')throw Error('Relink the local source on this device. The portable project retains its embedded snapshot.');
  if(!refresh)return {linked:true,name:record.name,sourceHash:record.sourceHash};
  let sourceHash;
  try{({sourceHash}=await readSourceFile(record.localSource));}
  catch(error){throw Error('The linked local source is unavailable. Preserve the current snapshot and relink a readable file below 128 MiB.',{cause:error});}
  if(sourceHash===record.sourceHash)return {unchanged:true,name:record.name};
  return this.import(record.localSource,{linked:true,expectedSourceHash:sourceHash,demosaic:record.rawDecode?.demosaic||'ahd',...(record.pdfImport?{pdf:{dpi:record.pdfImport.dpi,pages:record.pdfImport.pages}}:{})});
 }
 async graphImport(project,name){
  const record=await this.store.read('graphs',project?.id);
  if(!record||record.status!=='saved'||record.revision!==project?.revision||record.sourceHash!==project.sourceHash)throw Error('Save the captured contents graph before importing it.');
  await this.ensureGraphFonts(record.graph);return this.import(record.checkpoint,{displayName:name});
 }
 async openContents(project,target){
  const record=await this.store.read('graphs',project?.id),key=smartTargetKey(target),layer=record?.layerIds?.[key];
  if(!record||record.status!=='saved'||record.revision!==project?.revision||record.sourceHash!==project.sourceHash||!Number.isSafeInteger(layer))throw Error('Save the current retained smart-object target before editing its contents.');
  if(target==='base'&&record.graph?.locked)throw Error('Unlock the original smart object before editing its contents.');
  if(target?.kind==='pixel'&&record.graph?.pixelLayers?.find(layer=>layer.id===target.id)?.locked)throw Error('Unlock the pixel smart object before editing its contents.');
  if(target?.kind==='vector'&&record.graph?.vectorLayers?.find(layer=>layer.id===target.id)?.locked)throw Error('Unlock the vector smart object before editing its contents.');
  await this.ensureGraphFonts(record.graph);
  const previous=await this.engine.request('session.list'),directory=path.join(this.root,'contents',randomUUID()),file=path.join(directory,'contents.pcraft');await fs.mkdir(directory,{recursive:true,mode:0o700});let opened,primaryError,name;
  try{
   try{
    opened=await this.engine.request('doc.open',{path:record.checkpoint});appendedDocument(previous,opened);
    const target=await unlockedSmartContents(this.engine,layer);name=target.name+' contents';
    const parent=await this.engine.request('session.list');let child,childError;
    try{
     const result=await this.engine.request('engine.execute',{command:'layer.smartObjects.editContents',params:{layer}});child={index:result.document};appendedDocument(parent,child);
     const active=await this.engine.request('session.list');if(active.active!==child.index)throw Error('Preserve the parent: the owned contents document is no longer active.');
     const saved=await this.engine.request('doc.save',{path:file,format:'pcraft'});if(saved.warnings?.length)throw Error('Contents extraction requires review: '+saved.warnings.join('; '));
    }catch(error){childError=error;throw error;}finally{await closeFileDocument(this.engine,child,parent,childError);}
   }catch(error){primaryError=error;throw error;}finally{await closeFileDocument(this.engine,opened,previous,primaryError);}
   return await this.import(file,{displayName:name});
  }catch(error){primaryError=error;throw error;}finally{
   try{await fs.rm(directory,{recursive:true,force:true});}catch(error){throw new AggregateError([primaryError,error].filter(Boolean),'Contents cleanup failed. Keep the parent and retry after restoring local storage.');}
  }
 }
 async reimportPdf(id,pdf){
  const choice=pdfImportOptions(pdf),record=await this.store.read('imports',id);if(!record?.pdfImport)throw Error('Import and retain a PDF before changing its page choices.');
  const result=await this.import(record.original,{pdf:choice,displayName:record.name,expectedSourceHash:record.sourceHash});
  if(record.localSource){const next=await this.store.read('imports',result.nativeSource.id);await this.store.write('imports',next.id,{...next,localSource:record.localSource});}return result;
 }
 async redecode(id,demosaic){
  if(!['ahd','mhc','bilinear'].includes(demosaic))throw Error('Choose AHD, MHC or bilinear RAW decoding.');
  const record=await this.store.read('imports',id);if(!record?.rawDecode)throw Error('Reimport the original RAW file before choosing its sensor decoder.');
  const result=await this.import(record.original,{demosaic,displayName:record.name,expectedSourceHash:record.sourceHash});
  if(record.localSource){const next=await this.store.read('imports',result.nativeSource.id);await this.store.write('imports',next.id,{...next,localSource:record.localSource});}return result;
 }
 async accept(id){const record=await this.store.read('imports',id);if(!record)throw Error('Reopen the retained native import before accepting its warnings.');record.acceptedWarnings=true;await this.store.write('imports',id,record);return {accepted:true};}
 async export(project,format,settings,save){
  if(save!==undefined&&typeof save!=='function')throw Error('Provide an owned native export destination handler.');
  const output=photoOutputOptions(format,settings);
  if(!['pcraft','psd','png','tiff','ora','exr'].includes(format))throw Error('Choose a connected native photo format.');
  const record=await this.store.read('graphs',project?.id);if(!record||record.status!=='saved'||record.revision!==project?.revision)throw Error('Apply the current Photo graph to save a native checkpoint before exporting.');
  await this.ensureGraphFonts(record.graph);
  const previous=await this.engine.request('session.list'),directory=path.join(this.root,'exports',randomUUID()),file=path.join(directory,'photo.'+format);await fs.mkdir(directory,{recursive:true,mode:0o700});let opened,primaryError;
  // Convert profiles in float, then restore the selected or actual original depth.
  try{opened=await this.engine.request('doc.open',{path:record.checkpoint});appendedDocument(previous,opened);if(output){const depth=output.depth==='preserve'?(await this.engine.request('doc.inspect')).depth:output.depth;await this.engine.request('canvas.convertRgbProfile',{profile:output.profile,depth,intent:output.intent,bpc:output.bpc});}if(['psd','tiff'].includes(format)){await restoreImportedClipping(this.engine,record.graph.nativeSource?await this.store.read('imports',record.graph.nativeSource.id):null);const names=(await this.engine.request('canvas.savedPaths',{includeGeometry:false})).paths.map(p=>p.name);if(names.some(name=>/[^ -~]/.test(name)||name.length>255))throw Error('PSD/TIFF saved-path name encoding is not qualified for these names. Use up to 255 ASCII characters, or save an editable native project to retain the names.');await this.engine.request('canvas.clippingMetadata',{action:'prepare-psd'});await this.engine.request('canvas.preparePuppetPsd');}const savedPaths=format==='tiff'?await this.engine.request('canvas.savedPaths',{includeGeometry:false}):null;const saved=format==='png'?await this.engine.request('canvas.saveDisplayPng',{path:file}):await this.engine.request('doc.save',{path:file,format,...(format==='tiff'?{tiffLayers:true}:{})});if(saved.warnings?.length)throw Error('Native export requires review: '+saved.warnings.join('; '));
   if(savedPaths?.paths.length)await this.engine.request('canvas.preserveTiffPaths',{path:file});
   if(savedPaths?.paths.length){
    const verificationSession=await this.engine.request('session.list');let verified,verificationError;
    try{
     verified=await this.engine.request('doc.open',{path:file});appendedDocument(verificationSession,verified);await this.engine.request('canvas.clippingMetadata',{action:'restore-psd'});const actual=await this.engine.request('canvas.savedPaths',{includeGeometry:false}),expectedClip=savedPaths.clippingPath,actualClip=actual.clippingPath;
     if(JSON.stringify(actual.paths.map(p=>p.name))!==JSON.stringify(savedPaths.paths.map(p=>p.name))||(actualClip?.name??null)!==(expectedClip?.name??null)||expectedClip&&Math.abs(actualClip.flatness-expectedClip.flatness)>1/65536)throw Error('TIFF could not retain the saved paths or clipping settings. Save an editable native project or PSD to preserve them.');
    }catch(error){verificationError=error;throw error;}finally{await closeFileDocument(this.engine,verified,verificationSession,verificationError);}
   }
   return save?await save({path:file,name:'Photo.'+format}):{bytes:await fs.readFile(file),name:'Photo.'+format};}
  catch(error){primaryError=error;throw error;}finally{await closeFileDocument(this.engine,opened,previous,primaryError);try{await fs.rm(directory,{recursive:true,force:true});}catch(error){throw new AggregateError([...(primaryError?[primaryError]:[]),error],'Native export cleanup failed. The temporary export directory remains retained; restore local storage before retrying: '+[primaryError,error].filter(Boolean).map(e=>e.message).join('; '));}}
 }
}
module.exports={NativeFiles,nativeLayers,unlockedSmartContents};
