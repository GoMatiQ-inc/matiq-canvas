const path=require('node:path'),fs=require('node:fs/promises');
const {readRetainedCheckpoint}=require('./source-file.cjs');
async function recoverHistoryReads(pending){for(const retry of pending||[])await retry();}
async function readHistoryCheckpoint({root,store,id,jobs,pending},checkpoint,options={}){
 let callbackFailure,release,complete=false,untrack=()=>{},settle;const settled=new Promise(resolve=>settle=resolve);let tail=Promise.resolve();
 const retry=()=>{const result=tail.then(async()=>{await settled;if(complete)return;if(release)await release();complete=true;pending?.delete(retry);untrack();jobs?.forget(retry);}).catch(failure=>{failure.retryCleanup=retry;throw failure;});tail=result.catch(()=>{});return result;};
 if(store){if(typeof store.retainHistoryRead!=='function'||typeof id!=='string')throw Error('Retain the exact history catalog member before opening its checkpoint.');untrack=await store.retainHistoryRead(id,checkpoint,retry);}
 try{
  const canonical=await fs.realpath(root),photo=await fs.stat(root,{bigint:true}),history=path.join(root,'history'),directory=await fs.lstat(history,{bigint:true});
  const assertScope=async()=>{const current=await fs.lstat(history,{bigint:true}),parent=await fs.stat(root,{bigint:true});if(!photo.isDirectory()||!directory.isDirectory()||directory.isSymbolicLink()||!current.isDirectory()||current.isSymbolicLink()||current.dev!==directory.dev||current.ino!==directory.ino||parent.dev!==photo.dev||parent.ino!==photo.ino||await fs.realpath(root)!==canonical||await fs.realpath(history)!==path.join(canonical,'history'))throw Error('Restore the original regular history directory beneath its owned Photo root before reading its checkpoint.');};await assertScope();
  // Verified callbacks use native/FS operations only, never this store's writer queue.
  const result=await readRetainedCheckpoint(checkpoint,{root:history,expectedSourceHash:options.expectedSourceHash,signal:jobs?.signal,onVerified:async identity=>{await assertScope();if(options.onVerified)try{return await options.onVerified(identity);}catch(error){callbackFailure=error;throw error;}}});complete=true;return result;
 }catch(error){
  // A callback's own owner is distinct from the verifier's failed descriptor close.
  if(error!==callbackFailure&&typeof error.retryCleanup==='function'){release=error.retryCleanup;pending?.add(retry);jobs?.track(retry,retry);error.retryCleanup=retry;}else complete=true;
  throw error;
 }finally{settle();if(complete)untrack();}
}
module.exports={readHistoryCheckpoint,recoverHistoryReads};
