const {lensDepthReference,lensDepthRecord}=require('../photo-lens-depth-source.mjs');
const {checkpointHash,subtreeContext}=require('./subtree-context.cjs');
const {createHash,randomUUID}=require('node:crypto');
const {fileDocumentOwner,confirmFileDocument,closeFileDocument}=require('./files.cjs');
const fs=require('node:fs/promises'),path=require('node:path');
const {readSourceFile}=require('./source-file.cjs');
async function ownedLensDocument(engine,jobs,open,operation){
 const before=await engine.request('session.list'),owner=fileDocumentOwner(engine,before);let primary,closed=false;
 const cleanup=async()=>{if(closed||await jobs?.skipNativeCleanup()){closed=true;return;}await closeFileDocument(engine,owner,primary);closed=true;};
 jobs?.track(cleanup,cleanup);
 try{
  const opened=await open();await confirmFileDocument(engine,owner,{...opened,index:opened.index??opened.document});
  if(opened.warnings?.length)throw Error('Append a warning-free owned scalar Lens source before processing it.');
  return await operation({index:opened.index??opened.document,before});
 }catch(error){primary=error;throw error;}
 finally{try{await cleanup();jobs?.forget(cleanup);}catch(error){if(jobs?.active)jobs.active.nativeCleanupFailed=true;const failure=new AggregateError([primary,error].filter(Boolean),'Lens scalar cleanup needs recovery. Preserve its immutable source and retry owned cleanup.');failure.retryCleanup=cleanup;throw failure;}}
}
function validateLensInfo(info,record){
 if(!info||info.width!==record.width||info.height!==record.height||info.depth!==32||info.channel!==0||info.name!=='Canvas Lens depth'||info.format!=='Gray32'||info.blankRgb!==true)throw Error('Restore the exact blank RGB32 checkpoint with one bounded native Gray32 Lens channel.');
 return info;
}
async function inspectLensDepthSource(engine,record,{root=engine.root,jobs}={}){
 const ref={version:1,id:record.id,role:record.kind,sourceHash:record.sourceHash,checkpointHash:record.checkpointHash,contextHash:record.contextHash,width:record.width,height:record.height,source:record.source,sourceOrigin:record.sourceOrigin};lensDepthRecord(ref,record);
 const base=await fs.realpath(root),file=await fs.realpath(record.checkpoint);if(!file.startsWith(base+path.sep)||path.extname(file)!=='.pcraft')throw Error('Inspect the immutable Lens source only inside its owned Canvas workspace.');await readSourceFile(file,{expectedSourceHash:record.checkpointHash});
 return ownedLensDocument(engine,jobs,()=>engine.request('doc.open',{path:record.checkpoint}),async()=>validateLensInfo(await engine.request('canvas.lensDepthInfo'),record));
}
async function captureLensDepth({engine,jobs,params,save}){
 return ownedLensDocument(engine,jobs,()=>engine.request('canvas.captureLensDepth',params),async()=>{
  const info=await engine.request('canvas.lensDepthInfo');validateLensInfo(info,info);
  const captured=await save(info);return {...captured,info};
 });
}
async function applyLensDepthSource({engine,jobs,root,reference,record,layer,index=0,params,origin=[0,0],create=false}){
 const ref=lensDepthReference(reference);lensDepthRecord(ref,record);await checkpointHash(root,record.checkpoint,ref.checkpointHash);
 return ownedLensDocument(engine,jobs,()=>engine.request('doc.open',{path:record.checkpoint}),async({index:sourceDocument,before})=>{
  validateLensInfo(await engine.request('canvas.lensDepthInfo'),record);
  await engine.request('engine.execute',{command:'document.activate',params:{document:before.active}});
  if(create)await engine.request('engine.execute',{command:'layer.select',params:{layer}});
  return engine.request(create?'canvas.createLensDepth':'canvas.updateLensDepth',{sourceDocument,sourceOrigin:ref.sourceOrigin,origin,layer,...(!create?{index}:{}),params});
 });
}
async function lensDepthContext({root,store,graph,sourceHash,operation,target,source,sourceOrigin,eventCount}){
 const prefix=await subtreeContext({root,store,graph,sourceHash,target,eventCount});
 return createHash('sha256').update(JSON.stringify({purpose:'lens-depth',prefix,operation,source:{kind:source.kind,id:source.id},sourceOrigin})).digest('hex');
}
module.exports={captureLensDepth,inspectLensDepthSource,applyLensDepthSource,validateLensInfo,lensDepthContext};

// A render-local scalar checkpoint preserves the exact event without holding a nested
// filter's parent out of the session tail. It never becomes project/history metadata.
async function captureEphemeralLensDepth({engine,jobs,root,params}){
 const base=await fs.realpath(root),parent=path.join(root,'lens-depth-temporary'),directory=path.join(parent,randomUUID()),file=path.join(directory,'scalar.pcraft'),rootStat=await fs.stat(root,{bigint:true});
 await fs.mkdir(parent,{recursive:true,mode:0o700});const parentStat=await fs.lstat(parent,{bigint:true});
 if(!parentStat.isDirectory()||await fs.realpath(parent)!==path.join(base,'lens-depth-temporary'))throw Error('Keep temporary Lens sources inside the owned Canvas workspace.');
 await fs.mkdir(directory,{mode:0o700});const stat=await fs.lstat(directory,{bigint:true});let digest,info,nativeCleanup,removed=false;
 const same=(a,b)=>a.isDirectory()&&b.isDirectory()&&a.dev===b.dev&&a.ino===b.ino;
 const owned=async()=>{if(await fs.realpath(root)!==base||!same(await fs.stat(root,{bigint:true}),rootStat)||!same(await fs.lstat(parent,{bigint:true}),parentStat)||await fs.realpath(parent)!==path.join(base,'lens-depth-temporary')||!same(await fs.lstat(directory,{bigint:true}),stat)||await fs.realpath(directory)!==path.join(base,'lens-depth-temporary',path.basename(directory)))throw Error('Restore the exact owned temporary Lens directory before reading or releasing scalar files.');};
 const cleanup=async()=>{if(removed)return;if(nativeCleanup)await nativeCleanup();await owned();await fs.rm(directory,{recursive:true,force:true});removed=true;jobs?.forget(cleanup);};
 jobs?.track(cleanup,cleanup);
 try{
  await captureLensDepth({engine,jobs,params,save:async value=>{info=value;await owned();const saved=await engine.request('doc.save',{path:file,format:'pcraft'});if(saved.warnings?.length)throw Error('Retain a warning-free native scalar checkpoint before initial Lens creation.');return {checkpoint:file};}});
  ({sourceHash:digest}=await readSourceFile(file,{signal:jobs?.signal}));
 }catch(error){nativeCleanup=error.retryCleanup;try{await cleanup();}catch(recovery){const failure=new AggregateError([error,recovery],'Temporary Lens capture needs recovery. Preserve its exact native documents and scalar file.');failure.retryCleanup=cleanup;throw failure;}throw error;}
 return {width:info.width,height:info.height,cleanup,async create({layer,params,origin=[0,0]}){
  await owned();await readSourceFile(file,{expectedSourceHash:digest,signal:jobs?.signal});
  try{return await ownedLensDocument(engine,jobs,()=>engine.request('doc.open',{path:file}),async({index:sourceDocument,before})=>{
   validateLensInfo(await engine.request('canvas.lensDepthInfo'),info);
   await engine.request('canvas.activateOwnedDocument',{index:before.active,identity:before.documents[before.active].identity,expectedActiveIdentity:(await engine.request('session.list')).documents[sourceDocument].identity});
   return engine.request('canvas.createLensDepth',{layer,params,sourceDocument,sourceOrigin:[0,0],origin});
  });}catch(error){nativeCleanup=error.retryCleanup;throw error;}
 }};
}
module.exports.captureEphemeralLensDepth=captureEphemeralLensDepth;
