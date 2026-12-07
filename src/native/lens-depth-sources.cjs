const {lensDepthReference,lensDepthRecord}=require('../photo-lens-depth-source.mjs');
const {checkpointHash,subtreeContext}=require('./subtree-context.cjs');
const {createHash}=require('node:crypto');
const fs=require('node:fs/promises'),path=require('node:path');
const {readSourceFile}=require('./source-file.cjs');
const identity=state=>JSON.stringify(state.documents.map(({index,name,path,width,height})=>({index,name,path,width,height})));
async function ownedLensDocument(engine,jobs,open,operation,savedPath){
 const before=await engine.request('session.list');let index,name,primary,closed=false;
 const cleanup=async()=>{
  if(closed||await jobs?.skipNativeCleanup()){closed=true;return;}
  const now=await engine.request('session.list');
  if(identity(now)===identity(before)){if(Number.isInteger(before.active))await engine.request('engine.execute',{command:'document.activate',params:{document:before.active}});closed=true;return;}
  if(index===undefined||index!==before.documents.length||now.documents.length!==index+1||(now.documents[index]?.name!==name&&(!savedPath?.()||now.documents[index]?.path!==savedPath()))||identity({documents:now.documents.slice(0,-1)})!==identity(before))throw Error('Preserve the Lens scalar checkpoint until its exact temporary native owner is restored.');
  await engine.request('doc.close',{index});if(Number.isInteger(before.active))await engine.request('engine.execute',{command:'document.activate',params:{document:before.active}});closed=true;
 };
 jobs?.track(cleanup,cleanup);
 try{
  const opened=await open();index=opened.index??opened.document;const now=await engine.request('session.list');name=now.documents[index]?.name;
  if(index!==before.documents.length||now.documents.length!==index+1||!name||identity({documents:now.documents.slice(0,-1)})!==identity(before)||opened.warnings?.length)throw Error('Append one warning-free owned Lens scalar document without replacing the open photo.');
  return await operation({index,before});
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
 let checkpoint;
 return ownedLensDocument(engine,jobs,()=>engine.request('canvas.captureLensDepth',params),async()=>{
  const info=await engine.request('canvas.lensDepthInfo');validateLensInfo(info,info);
  const captured=await save(info);checkpoint=captured.checkpoint;return {...captured,info};
 },()=>checkpoint);
}
async function applyLensDepthSource({engine,jobs,root,reference,record,layer,index=0,params,origin=[0,0]}){
 const ref=lensDepthReference(reference);lensDepthRecord(ref,record);await checkpointHash(root,record.checkpoint,ref.checkpointHash);
 return ownedLensDocument(engine,jobs,()=>engine.request('doc.open',{path:record.checkpoint}),async({index:sourceDocument,before})=>{
  validateLensInfo(await engine.request('canvas.lensDepthInfo'),record);
  await engine.request('engine.execute',{command:'document.activate',params:{document:before.active}});
  return engine.request('canvas.updateLensDepth',{sourceDocument,sourceOrigin:ref.sourceOrigin,origin,layer,index,params});
 });
}
async function lensDepthContext({root,store,graph,sourceHash,operation,target,source,sourceOrigin,eventCount}){
 const prefix=await subtreeContext({root,store,graph,sourceHash,target,eventCount});
 return createHash('sha256').update(JSON.stringify({purpose:'lens-depth',prefix,operation,source:{kind:source.kind,id:source.id},sourceOrigin})).digest('hex');
}
module.exports={captureLensDepth,inspectLensDepthSource,applyLensDepthSource,validateLensInfo,lensDepthContext};
