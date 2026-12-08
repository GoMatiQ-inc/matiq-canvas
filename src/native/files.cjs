const {NativeCoverage}=require('./coverage.cjs');
const {DISPLAY_SIDE,sourceFrame,previewGeometry}=require('./preview-geometry.cjs');
const {NativeFonts}=require('./fonts.cjs');
const {compilePhotoReplay,replayResourceGraph}=require('../photo-replay.mjs');
const {readOriginalSourceFile,readRetainedCheckpoint}=require('./source-file.cjs');
const {withDeferredSourceOpen}=require('./deferred-source-open.cjs');
const {withGeneratedSources}=require('./generated-source-stage.cjs');
const {pdfImportOptions}=require('../photo-pdf-import.mjs');
const {vectorSmartKey}=require('../photo-vector-smart.mjs');
const {pixelSmartKey}=require('../photo-pixel-smart.mjs');
const {photoOutputOptions}=require('../photo-output.mjs');
const {readSavedPaths,restoreImportedClipping,photoshopPathContainer}=require('./saved-paths.cjs');
const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {writeAtomicFile,recoverAtomicCleanup}=require('./atomic-file.cjs');
function smartTargetKey(target){if(target?.kind==='vector')return vectorSmartKey(target);if(target?.kind==='pixel')return pixelSmartKey(target);if(target==='base')return 'base';if(Number.isSafeInteger(target))return 'native:'+target;throw Error('Save the current retained smart-object target before using its contents.');}
function nativeLayers(layers,parent=null,depth=0){return layers.flatMap(layer=>[{...layer,parent,depth},...nativeLayers(layer.children||[],layer.id,depth+1)]);}
function sessionInstances(state){
 if(!state||!Array.isArray(state.documents))throw Error('Restore the authoritative native document list before file cleanup.');
 const seen=new Set();for(const [index,row]of state.documents.entries()){if(typeof row.identity!=='string'||!/^[0-9]{1,20}$/.test(row.identity)||row.index!==index||seen.has(row.identity))throw Error('Use a native worker with unique runtime document identities before file cleanup.');seen.add(row.identity);}
 return seen;
}
function fileDocumentOwner(engine,previous){
 sessionInstances(previous);const child=engine.child;if(!child||typeof child!=='object')throw Error('Bind file cleanup to the actual native worker before opening another document.');
 return {child,previous,identities:sessionInstances(previous),previousActiveIdentity:previous.documents[previous.active]?.identity,confirmed:false,identity:null};
}
function sameFileWorker(engine,owner){if(engine.child!==owner.child)throw Error('Preserve the retained export: its native worker changed. Reconcile the original worker and file durability before cleanup.');}
function appendedDocument(previous,opened){
 const ids=sessionInstances(previous);if(!opened||!Number.isSafeInteger(opened.index)||opened.index!==previous.documents.length||typeof opened.identity!=='string'||!/^[0-9]{1,20}$/.test(opened.identity)||ids.has(opened.identity))throw Error('Preserve the open documents: file processing did not return a freshly owned native instance.');
}
async function confirmFileDocument(engine,owner,opened){
 sameFileWorker(engine,owner);appendedDocument(owner.previous,opened);const current=await engine.request('session.list');sameFileWorker(engine,owner);sessionInstances(current);
 if(current.documents.length!==owner.previous.documents.length+1||owner.previous.documents.some((row,index)=>current.documents[index].identity!==row.identity)||current.documents[opened.index]?.identity!==opened.identity)throw Error('Confirm exactly the newly returned native file instance before processing or publishing its export.');
 owner.confirmed=true;owner.identity=opened.identity;
}
async function closeFileDocument(engine,owner,primaryError){
 if(!owner)return;
 try{
  sameFileWorker(engine,owner);
  if(engine.cleanupPending){const result=await engine.request('canvas.recoverWorkspaceCleanup',{});sameFileWorker(engine,owner);if(result?.clean!==true||engine.cleanupPending)throw Error('Preserve the owned native save until workspace cleanup is confirmed.');}
  const current=await engine.request('session.list');sameFileWorker(engine,owner);const currentIds=sessionInstances(current),beforeIds=owner.identities;
  if(!owner.confirmed){if(currentIds.size!==beforeIds.size||[...currentIds].some(id=>!beforeIds.has(id)))throw Error('Preserve the unconfirmed file document until its exact native owner is reconciled.');return;}
  const owned=current.documents.find(row=>row.identity===owner.identity);if(!owned)return;
  const closed=await engine.request('canvas.closeOwnedDocument',{index:owned.index,identity:owner.identity});sameFileWorker(engine,owner);const remaining=sessionInstances(closed);
  if(remaining.has(owner.identity)||typeof closed.wasActive!=='boolean'||[...currentIds].some(id=>id!==owner.identity&&!remaining.has(id)))throw Error('Confirm only the exact owned document closed before releasing its export.');
  const target=closed.documents.find(row=>row.identity===owner.previousActiveIdentity),activeIdentity=closed.documents[closed.active]?.identity??null;
  if(closed.wasActive&&target&&activeIdentity!==target.identity){const restored=await engine.request('canvas.activateOwnedDocument',{index:target.index,identity:target.identity,expectedActiveIdentity:activeIdentity});sameFileWorker(engine,owner);sessionInstances(restored);if(restored.documents[restored.active]?.identity!==target.identity)throw Error('Confirm the original native focus without activating a replacement document.');}
 }catch(error){throw new AggregateError([...(primaryError?[primaryError]:[]),error],'Native file cleanup failed. Preserve its exact worker, documents and retained source before retrying: '+[primaryError,error].filter(Boolean).map(e=>e.message).join('; '));}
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
 constructor({engine,root,store,fontRoot,jobs,cleanupJobs,importSource}){this.importSource=importSource;this.engine=engine;this.root=root;this.store=store;this.jobs=jobs;this.cleanupJobs=cleanupJobs;this.pendingExports=new Map();this.coverage=new NativeCoverage({engine,root,store,jobs});this.fonts=new NativeFonts({engine,root,resources:fontRoot});}
 get recovering(){return this.pendingExports.size>0||this.engine.cleanupPending===true;}
 async recover(){
  const requested=this.recovering;
  for(const [key,cleanup]of this.pendingExports){await cleanup();this.pendingExports.delete(key);}
  if(this.engine.cleanupPending){const result=await this.engine.request('canvas.recoverWorkspaceCleanup',{});if(result?.clean!==true||this.engine.cleanupPending)throw Error('Retain the owned native save until cleanup is confirmed.');}
  return {requested};
 }
 async openCheckpoint(file,expectedSourceHash){
  if(!this.jobs)return this.engine.request('doc.open',{path:file});
  let opened;await readRetainedCheckpoint(file,{root:this.root,expectedSourceHash,signal:this.jobs.signal,onVerified:async stat=>{
   const identity={version:1,...Object.fromEntries(['dev','ino','size','mtimeNs','ctimeNs'].map(key=>[key,String(stat[key])]))};
   opened=await withDeferredSourceOpen({root:this.root,engine:this.engine,jobs:this.jobs},{sourcePath:file,identity},async value=>value);
  }});return opened;
 }
 async verifyOriginalCheckpoint(record,original=record?.original){
  if(record?.originalRole!=='checkpoint'||!this.jobs||!Number.isSafeInteger(record.width)||!Number.isSafeInteger(record.height)||![8,16,32].includes(record.depth)||!/^[a-f0-9]{64}$/.test(record.sourceHash||'')||!/^[a-f0-9]{64}$/.test(record.checkpointHash||''))throw Error('Validate a declared internal checkpoint original through its isolated native owner.');
  const previous=await this.engine.request('session.list'),owner=fileDocumentOwner(this.engine,previous);let primary;
  try{const opened=await this.openCheckpoint(original,record.sourceHash);await confirmFileDocument(this.engine,owner,opened);if(opened.warnings?.length)throw Error('Review the internal checkpoint original before restoring its source role: '+opened.warnings.join('; '));const info=await this.engine.request('doc.inspect');sourceFrame(info.width,info.height,info.sourceBounds);if(opened.width!==record.width||opened.height!==record.height||info.depth!==record.depth)throw Error('The internal checkpoint original does not match its declared native frame or depth.');return {sourceHash:record.sourceHash,width:opened.width,height:opened.height,depth:info.depth};}
  catch(error){primary=error;throw error;}finally{try{if(!await this.jobs.skipNativeCleanup())await closeFileDocument(this.engine,owner,primary);}catch(error){if(this.jobs.active)this.jobs.active.nativeCleanupFailed=true;throw error;}}
 }
 async saveCheckpoint(file){const save=()=>this.engine.request('doc.save',{path:file,format:'pcraft'});return this.jobs?withGeneratedSources({root:this.root,engine:this.engine,jobs:this.jobs},save):save();}
 async captureCoverage(context){return this.coverage.capture(context);}
 async ensureGraphFonts(graph){await this.fonts.prepareGraph(replayResourceGraph(graph,compilePhotoReplay(graph,{styles:true,filters:true,depthSources:true})));}
 async import(source,options={}){
  if(this.jobs&&!this.jobs.active)return this.jobs.within(()=>this.import(source,options));
  const {demosaic='ahd',displayName,expectedSourceHash,linked=false,pdf,ownedCheckpoint=false}=options;
  if(typeof ownedCheckpoint!=='boolean'||ownedCheckpoint&&(!this.jobs||pdf||linked))throw Error('Import an owned checkpoint only inside its isolated Photo job and original store.');
  const pdfChoice=pdf===undefined?undefined:pdfImportOptions(pdf);
  if(typeof linked!=='boolean')throw Error('Choose whether to retain a local source link.');if(linked)source=await fs.realpath(source);
  if(!['ahd','mhc','bilinear'].includes(demosaic))throw Error('Choose AHD, MHC or bilinear RAW decoding.');
  const id=randomUUID(),directory=path.join(this.root,'imports',id),original=path.join(directory,'original'+path.extname(source).toLowerCase()),checkpoint=path.join(directory,'checkpoint.pcraft');
  let previous,opened,primaryError,candidateRecord,result,sourceCleanup,owner;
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
   const {sourceHash,prefix}=await (ownedCheckpoint?readRetainedCheckpoint(source,{root:this.root,target:original,expectedSourceHash,signal:this.jobs.signal}):readOriginalSourceFile(source,{target:original,expectedSourceHash,signal:(this.jobs||this.cleanupJobs)?.signal}));if(pdfChoice&&!prefix.subarray(0,5).equals(Buffer.from('%PDF-'))&&path.extname(source).toLowerCase()!=='.pdf')throw Error('Choose a PDF source before setting page options.');
   previous=await this.engine.request('session.list');owner=fileDocumentOwner(this.engine,previous);
   if(this.jobs&&!pdfChoice&&path.extname(original)==='.pcraft'){
    const verify=ownedCheckpoint?readRetainedCheckpoint:readOriginalSourceFile;await verify(original,{...(ownedCheckpoint?{root:this.root}:{}),expectedSourceHash:sourceHash,signal:this.jobs.signal,onVerified:async stat=>{const identity={version:1,...Object.fromEntries(['dev','ino','size','mtimeNs','ctimeNs'].map(key=>[key,String(stat[key])]))};opened=await withDeferredSourceOpen({root:this.root,engine:this.engine,jobs:this.jobs},{sourcePath:original,identity},async value=>value);}});
   }else if(this.jobs?.native?.scratchOwner?.configured&&['.psd','.png'].includes(path.extname(original))){
    await readOriginalSourceFile(original,{expectedSourceHash:sourceHash,signal:this.jobs.signal,onVerified:async stat=>{const identity={version:1,...Object.fromEntries(['dev','ino','size','mtimeNs','ctimeNs'].map(key=>[key,String(stat[key])]))};opened=await this.engine.request('canvas.openOwnedOriginal',{path:original,identity,demosaic,...(pdfChoice?{pdf:pdfChoice}:{})});}});
   }else opened=await this.engine.request('canvas.openImage',{path:original,demosaic,...(pdfChoice?{pdf:pdfChoice}:{})});appendedDocument(previous,opened);await confirmFileDocument(this.engine,owner,opened);if(!Number.isSafeInteger(opened.width)||!Number.isSafeInteger(opened.height)||opened.width<1||opened.height<1||Math.max(opened.width,opened.height)>12000||opened.width*opened.height>24000000)throw Error('Keep this isolated large-original workflow within 12000 pixels per side and 24 million pixels. Your imported original remains retained.');
   if(photoshopPathContainer(prefix))await this.engine.request('canvas.clippingMetadata',{action:'restore-psd'});
   await this.engine.request('canvas.restorePuppetPsd');const info=await this.engine.request('doc.inspect'),layerStates=await this.engine.request('canvas.layerStates'),paths=await readSavedPaths(this.engine,sourceHash);
   sourceFrame(info.width,info.height,info.sourceBounds);
   const workingProfile=info.mode==='Rgb'?(await this.engine.request('canvas.rgbWorkingProfile')).profile:null;
   const saved=await this.saveCheckpoint(checkpoint),warnings=[...(opened.warnings||[]),...(saved.warnings||[])];
   const {sourceHash:checkpointHash}=await readRetainedCheckpoint(checkpoint,{root:this.root,signal:(this.jobs||this.cleanupJobs)?.signal});
   if(info.mode==='Rgb')await this.engine.request('canvas.convertRgbProfile',{profile:'srgb',depth:32,intent:'relative',bpc:true});else{await this.engine.request('engine.execute',{command:'image.mode.bits32'});await this.engine.request('engine.execute',{command:'edit.convertToProfile',params:{profile:'srgb',intent:'relative',bpc:true}});}
   const preview=await this.engine.request('canvas.render',{maxSide:DISPLAY_SIDE});const geometry=previewGeometry(preview.previewGeometry,opened.width,opened.height,preview);
   const record={id,original,checkpoint,checkpointHash,sourceHash,...(ownedCheckpoint?{originalRole:'checkpoint'}:{}),...(linked?{localSource:source}:{}),name:displayName||path.basename(source),...(opened.rawDecode?{rawDecode:opened.rawDecode}:{}),...(opened.pdfImport?{pdfImport:opened.pdfImport}:{}),width:opened.width,height:opened.height,previewGeometry:geometry,depth:info.depth,workingProfile,layers:info.layers,layerStates,clippingRestored:true,paths:paths.map(({nativePath,...reference})=>reference),warnings,acceptedWarnings:!warnings.length};candidateRecord=record;
   result={...(record.rawDecode?{rawDecode:record.rawDecode}:{}),...(record.pdfImport?{pdfImport:record.pdfImport}:{}),paths,nativePathsManaged:true,channels:(info.channels?.alpha||[]).filter(c=>!c.spot).map(c=>({id:'imported-alpha-'+c.index,nativeIndex:c.index,originalName:c.name,name:c.name})),spotChannels:(info.channels?.alpha||[]).filter(c=>c.spot).map(c=>({name:c.name,spot:c.spot})),nativeSource:{id,sourceHash},name:record.name,width:record.width,height:record.height,previewGeometry:geometry,depth:record.depth,workingProfile:record.workingProfile,layers:nativeLayers(record.layers).map(layer=>({depth:layer.depth,parent:layer.parent,id:layer.id,name:layer.name,kind:layer.kind,fillKind:layerStates.find(state=>state.id===layer.id)?.fillKind,blend:layerStates.find(state=>state.id===layer.id)?.blend,hasMask:layer.hasMask,...(layerStates.find(state=>state.id===layer.id)?.mask?{maskEnabled:layerStates.find(state=>state.id===layer.id).mask.enabled,maskLinked:layerStates.find(state=>state.id===layer.id).mask.linked}:{}),visible:layer.visible,locked:layerStates.find(state=>state.id===layer.id)?.locked,opacity:layer.opacity,bounds:layer.bounds})),warnings,preview};
  }catch(error){primaryError=error;if(error.retryCleanup){sourceCleanup=error.retryCleanup;if(!this.jobs&&this.cleanupJobs?.active)this.cleanupJobs.track('source:'+id,async()=>{await sourceCleanup();if(!(await fs.readdir(directory)).length)await fs.rmdir(directory);});}throw error;}finally{
   if(!await this.jobs?.skipNativeCleanup())try{await closeFileDocument(this.engine,owner,primaryError);}catch(error){if(this.jobs?.active)this.jobs.active.nativeCleanupFailed=true;throw error;}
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
  try{({sourceHash}=await readOriginalSourceFile(record.localSource));}
  catch(error){throw Error('The linked local source is unavailable. Preserve the current snapshot and relink a readable streamed original no larger than one GiB.',{cause:error});}
  if(sourceHash===record.sourceHash)return {unchanged:true,name:record.name};
  return this.import(record.localSource,{linked:true,expectedSourceHash:sourceHash,demosaic:record.rawDecode?.demosaic||'ahd',...(record.pdfImport?{pdf:{dpi:record.pdfImport.dpi,pages:record.pdfImport.pages}}:{})});
 }
 async graphImport(project,name){
  const record=await this.store.read('graphs',project?.id);
  if(!record||record.status!=='saved'||record.revision!==project?.revision||record.sourceHash!==project.sourceHash)throw Error('Save the captured contents graph before importing it.');
  await this.ensureGraphFonts(record.graph);return this.importSource?this.importSource(record.checkpoint,{displayName:name}):this.import(record.checkpoint,{displayName:name,...(this.jobs?{ownedCheckpoint:true}:{})});
 }
 async openContents(project,target){
  if(this.jobs&&!this.jobs.active)return this.jobs.within(()=>this.openContents(project,target));
  const record=await this.store.read('graphs',project?.id),key=smartTargetKey(target),layer=record?.layerIds?.[key];
  if(!record||record.status!=='saved'||record.revision!==project?.revision||record.sourceHash!==project.sourceHash||!Number.isSafeInteger(layer))throw Error('Save the current retained smart-object target before editing its contents.');
  if(target==='base'&&record.graph?.locked)throw Error('Unlock the original smart object before editing its contents.');
  if(target?.kind==='pixel'&&record.graph?.pixelLayers?.find(layer=>layer.id===target.id)?.locked)throw Error('Unlock the pixel smart object before editing its contents.');
  if(target?.kind==='vector'&&record.graph?.vectorLayers?.find(layer=>layer.id===target.id)?.locked)throw Error('Unlock the vector smart object before editing its contents.');
  await this.ensureGraphFonts(record.graph);
  const previous=await this.engine.request('session.list'),owner=fileDocumentOwner(this.engine,previous),parentDirectory=path.join(this.root,'contents'),directory=path.join(parentDirectory,randomUUID()),file=path.join(directory,'contents.pcraft'),canonicalRoot=await fs.realpath(this.root),rootIdentity=await fs.stat(this.root,{bigint:true});await fs.mkdir(parentDirectory,{recursive:true,mode:0o700});const parentIdentity=await fs.lstat(parentDirectory,{bigint:true});if(!parentIdentity.isDirectory()||await fs.realpath(parentDirectory)!==path.join(canonicalRoot,'contents'))throw Error('Keep contents extraction inside the regular owned Canvas contents directory.');await fs.mkdir(directory,{mode:0o700});const directoryIdentity=await fs.lstat(directory,{bigint:true});let opened,primaryError,name,childOwner,childClosed=false,parentClosed=false,importCleanup;
  const sameDirectory=(a,b)=>a.isDirectory()&&b.isDirectory()&&a.dev===b.dev&&a.ino===b.ino;
  const assertOwned=async()=>{if(await fs.realpath(this.root)!==canonicalRoot||!sameDirectory(await fs.stat(this.root,{bigint:true}),rootIdentity)||!sameDirectory(await fs.lstat(parentDirectory,{bigint:true}),parentIdentity)||await fs.realpath(parentDirectory)!==path.join(canonicalRoot,'contents')||!sameDirectory(await fs.lstat(directory,{bigint:true}),directoryIdentity)||await fs.realpath(directory)!==path.join(canonicalRoot,'contents',path.basename(directory)))throw Error('Restore the exact owned contents directory before releasing its retained native files.');};
  const cleanup=async()=>{
   if(importCleanup){await importCleanup();importCleanup=null;}
   if(!await this.jobs?.skipNativeCleanup()){if(childOwner&&!childClosed){await closeFileDocument(this.engine,childOwner,primaryError);childClosed=true;}if(!parentClosed){await closeFileDocument(this.engine,owner,primaryError);parentClosed=true;}}
   await assertOwned();await fs.rm(directory,{recursive:true,force:true});
  };
  try{
   try{
    await assertOwned();opened=await this.openCheckpoint(record.checkpoint,record.checkpointHash);appendedDocument(previous,opened);await confirmFileDocument(this.engine,owner,opened);
    const target=await unlockedSmartContents(this.engine,layer);name=target.name+' contents';
    const parent=await this.engine.request('session.list');childOwner=fileDocumentOwner(this.engine,parent);let child,childError;
    try{
     const result=await this.engine.request('engine.execute',{command:'layer.smartObjects.editContents',params:{layer}});child={index:result.document,identity:result.identity};appendedDocument(parent,child);await confirmFileDocument(this.engine,childOwner,child);
     const active=await this.engine.request('session.list');if(active.active!==child.index)throw Error('Preserve the parent: the owned contents document is no longer active.');
     await assertOwned();const saved=await this.saveCheckpoint(file);if(saved.warnings?.length)throw Error('Contents extraction requires review: '+saved.warnings.join('; '));
    }catch(error){childError=error;throw error;}finally{if(!await this.jobs?.skipNativeCleanup()){await closeFileDocument(this.engine,childOwner,childError);childClosed=true;}}
   }catch(error){primaryError=error;throw error;}finally{if((!childOwner||childClosed)&&!await this.jobs?.skipNativeCleanup()){await closeFileDocument(this.engine,owner,primaryError);parentClosed=true;}}
   try{return await (this.importSource?this.importSource(file,{displayName:name}):this.import(file,{displayName:name,...(this.jobs?{ownedCheckpoint:true}:{})}));}catch(error){if(error.retryCleanup)importCleanup=error.retryCleanup;throw error;}
  }catch(error){primaryError=error;throw error;}finally{
   try{await cleanup();}catch(error){this.pendingExports.set(directory,cleanup);const failure=new AggregateError([primaryError,error].filter(Boolean),'Contents cleanup failed. Preserve its exact documents and files; retry Photo recovery after restoring local storage.');failure.retryCleanup=()=>this.recover();throw failure;}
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
  if(this.jobs&&!this.jobs.active)return this.jobs.within(()=>this.export(project,format,settings,save));
  if(this.recovering)await this.recover();
  if(save!==undefined&&typeof save!=='function')throw Error('Provide an owned native export destination handler.');
  const output=photoOutputOptions(format,settings);
  if(!['pcraft','psd','png','tiff','ora','exr'].includes(format))throw Error('Choose a connected native photo format.');
  const record=await this.store.read('graphs',project?.id);if(!record||record.status!=='saved'||record.revision!==project?.revision)throw Error('Apply the current Photo graph to save a native checkpoint before exporting.');
  await this.ensureGraphFonts(record.graph);
  const previous=await this.engine.request('session.list'),owner=fileDocumentOwner(this.engine,previous),parent=path.join(this.root,'exports'),directory=path.join(parent,randomUUID()),file=path.join(directory,'photo.'+format),canonicalRoot=await fs.realpath(this.root),rootIdentity=await fs.stat(this.root,{bigint:true});
  const sameDirectory=(a,b)=>a.isDirectory()&&b.isDirectory()&&a.dev===b.dev&&a.ino===b.ino,rootOwned=async()=>{if(await fs.realpath(this.root)!==canonicalRoot||!sameDirectory(await fs.stat(this.root,{bigint:true}),rootIdentity))throw Error('Restore the original Canvas root identity before native export cleanup.');};
  await rootOwned();await fs.mkdir(parent,{recursive:true,mode:0o700});const parentIdentity=await fs.lstat(parent,{bigint:true});
  if(!parentIdentity.isDirectory()||await fs.realpath(parent)!==path.join(canonicalRoot,'exports'))throw Error('Keep native exports inside the regular owned Canvas export directory, without substituted parents.');
  await rootOwned();await fs.mkdir(directory,{mode:0o700});const directoryIdentity=await fs.lstat(directory,{bigint:true});
  const assertOwned=async()=>{await rootOwned();if(!sameDirectory(await fs.lstat(parent,{bigint:true}),parentIdentity)||await fs.realpath(parent)!==path.join(canonicalRoot,'exports')||!sameDirectory(await fs.lstat(directory,{bigint:true}),directoryIdentity)||await fs.realpath(directory)!==path.join(canonicalRoot,'exports',path.basename(directory)))throw Error('Restore the exact owned native export directory identity before reading or removing its files.');};let opened,primaryError,closed=false;
  const cleanup=async()=>{await recoverAtomicCleanup(primaryError);if(!closed){if(!await this.jobs?.skipNativeCleanup())await closeFileDocument(this.engine,owner,primaryError);closed=true;}await assertOwned();await fs.rm(directory,{recursive:true,force:true});};
  // Convert profiles in float, then restore the selected or actual original depth.
  try{await assertOwned();opened=await this.openCheckpoint(record.checkpoint,record.checkpointHash);appendedDocument(previous,opened);await confirmFileDocument(this.engine,owner,opened);if(output){const depth=output.depth==='preserve'?(await this.engine.request('doc.inspect')).depth:output.depth;await this.engine.request('canvas.convertRgbProfile',{profile:output.profile,depth,intent:output.intent,bpc:output.bpc});}if(['psd','tiff'].includes(format)){await restoreImportedClipping(this.engine,record.graph.nativeSource?await this.store.read('imports',record.graph.nativeSource.id):null);const names=(await this.engine.request('canvas.savedPaths',{includeGeometry:false})).paths.map(p=>p.name);if(names.some(name=>/[^ -~]/.test(name)||name.length>255))throw Error('PSD/TIFF saved-path name encoding is not qualified for these names. Use up to 255 ASCII characters, or save an editable native project to retain the names.');await this.engine.request('canvas.clippingMetadata',{action:'prepare-psd'});await this.engine.request('canvas.preparePuppetPsd');}const savedPaths=format==='tiff'?await this.engine.request('canvas.savedPaths',{includeGeometry:false}):null;const saved=format==='png'?await this.engine.request('canvas.saveDisplayPng',{path:file}):format==='pcraft'?await this.saveCheckpoint(file):await this.engine.request('doc.save',{path:file,format,...(format==='tiff'?{tiffLayers:true}:{})});if(saved.warnings?.length)throw Error('Native export requires review: '+saved.warnings.join('; '));
   if(savedPaths?.paths.length)await this.engine.request('canvas.preserveTiffPaths',{path:file});
   if(savedPaths?.paths.length){
    const verificationSession=await this.engine.request('session.list'),verificationOwner=fileDocumentOwner(this.engine,verificationSession);let verified,verificationError;
    try{
     verified=await this.engine.request('doc.open',{path:file});appendedDocument(verificationSession,verified);await confirmFileDocument(this.engine,verificationOwner,verified);await this.engine.request('canvas.clippingMetadata',{action:'restore-psd'});const actual=await this.engine.request('canvas.savedPaths',{includeGeometry:false}),expectedClip=savedPaths.clippingPath,actualClip=actual.clippingPath;
     if(JSON.stringify(actual.paths.map(p=>p.name))!==JSON.stringify(savedPaths.paths.map(p=>p.name))||(actualClip?.name??null)!==(expectedClip?.name??null)||expectedClip&&Math.abs(actualClip.flatness-expectedClip.flatness)>1/65536)throw Error('TIFF could not retain the saved paths or clipping settings. Save an editable native project or PSD to preserve them.');
    }catch(error){verificationError=error;throw error;}finally{await closeFileDocument(this.engine,verificationOwner,verificationError);}
   }
   await assertOwned();return save?await save({path:file,name:'Photo.'+format}):{bytes:await fs.readFile(file),name:'Photo.'+format};}
  catch(error){primaryError=error;throw error;}finally{try{await cleanup();}catch(error){this.pendingExports.set(directory,cleanup);const failure=new AggregateError([...(primaryError?[primaryError]:[]),error],'Native export cleanup failed. Retain the export and open documents; retry Photo recovery after restoring storage: '+[primaryError,error].filter(Boolean).map(e=>e.message).join('; '));failure.retryCleanup=()=>this.recover();throw failure;}}
 }
}
module.exports={NativeFiles,nativeLayers,unlockedSmartContents,fileDocumentOwner,confirmFileDocument,closeFileDocument};
