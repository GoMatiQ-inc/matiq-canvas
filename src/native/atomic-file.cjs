const filesystem=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
function sameFile(a,b){return a.dev===b.dev&&a.ino===b.ino;}
function atomicCleanupHooks(error,{pendingOnly=false}={}){
 const seen=new Set(),cleanups=new Set();
 const visit=value=>{if(!value||typeof value!=='object'||seen.has(value))return;seen.add(value);if(value.atomicFile&&(!pendingOnly||value.atomicFile.cleanupPending)&&typeof value.retryCleanup==='function')cleanups.add(value.retryCleanup);if(Array.isArray(value.errors))for(const child of value.errors)visit(child);visit(value.cause);};visit(error);
 return [...cleanups];
}
function atomicCleanupPending(error){return atomicCleanupHooks(error,{pendingOnly:true}).length>0;}
async function recoverAtomicCleanup(error){
 const cleanups=atomicCleanupHooks(error),failures=[];for(const cleanup of cleanups)try{await cleanup();}catch(error){failures.push(error);}
 if(failures.length)throw new AggregateError(failures,'Atomic file cleanup is still pending. Retain its source and retry after restoring storage.');
 return cleanups.length>0;
}
async function finishAtomicCleanup(primaryError,cleanup){
 let complete=false,tail=Promise.resolve();const failures=new Set(primaryError?[primaryError]:[]);
 const retryCleanup=()=>{const result=tail.then(async()=>{for(const error of failures)await recoverAtomicCleanup(error);if(!complete){try{await cleanup();complete=true;}catch(error){failures.add(error);throw error;}}});tail=result.catch(()=>{});return result;};
 try{await retryCleanup();}catch(error){if(![...failures,error].some(value=>atomicCleanupHooks(value).length))throw error;const failure=new AggregateError([...new Set([...failures,error])],'Atomic file and dependent directory cleanup need recovery. Retain this owner and retry before closing Canvas.');failure.retryCleanup=retryCleanup;Object.defineProperty(failure,'atomicFile',{enumerable:true,get:()=>({cleanupPending:!complete})});throw failure;}
}
function owner(fs,{temp=null,discard=false}={}){
 const handles=new Set();let identity=null,tempHandle=null,published=false,directory=null,parentFolder=null,parentIdentity=null,directorySyncPending=false,tempRetained=false,tail=Promise.resolve();
 const hold=handle=>{handles.add(handle);return handle;};
 const close=async handle=>{try{await handle.close();handles.delete(handle);}catch(error){if(handle.fd===-1)handles.delete(handle);throw error;}};
 const assertParent=async()=>{if(parentIdentity&&!sameFile(await fs.stat(parentFolder,{bigint:true}),parentIdentity))throw Error('Restore the original save directory before publication or staging cleanup.');};
 const assertTemp=async()=>{await assertParent();const stat=await fs.lstat(temp,{bigint:true});if(!identity||!sameFile(stat,identity))throw Error('Preserve the replaced staging path; it no longer belongs to this atomic save.');};
 const cleanup=async()=>{
  if(tempRetained&&discard&&!identity)identity=await tempHandle.stat({bigint:true});
  for(const handle of [...handles])await close(handle);
  if(tempRetained&&discard){await assertParent();try{await assertTemp();await fs.unlink(temp);tempRetained=false;directorySyncPending=!!directory;}catch(error){if(error.code==='ENOENT'){await assertParent();tempRetained=false;}else throw error;}}
  if(directory){if(directorySyncPending){await directory.sync();directorySyncPending=false;}await close(directory);directory=null;}
 };
 const retryCleanup=()=>{const result=tail.then(cleanup);tail=result.catch(()=>{});return result;};
 return {
  hold,close,assertTemp,retryCleanup,
  async created(handle){tempHandle=handle;tempRetained=true;identity=await handle.stat({bigint:true});},
  async parent(folder){parentFolder=folder;if(process.platform!=='win32'){directory=await fs.open(folder,'r');parentIdentity=await directory.stat({bigint:true});}},
  async publish(target){await assertTemp();await fs.rename(temp,target);published=true;tempRetained=false;directorySyncPending=!!directory;},
  async sync(){if(directory){directorySyncPending=true;await directory.sync();directorySyncPending=false;await close(directory);directory=null;}},
  error(error,label){const failure=Error(label+': '+error.message,{cause:error});if(error.code)failure.code=error.code;failure.retryCleanup=retryCleanup;Object.defineProperty(failure,'atomicFile',{enumerable:true,get:()=>({published,directorySyncPending,tempRetained,cleanupPending:handles.size>0||!!directory||discard&&tempRetained})});return failure;},
 };
}
async function syncDirectory(folder,fs=filesystem){
 if(process.platform==='win32')return;
 const state=owner(fs);
 try{await state.parent(folder);await state.sync();}
 catch(error){const failure=state.error(error,'Could not finish directory durability. Retain this save owner and retry cleanup');try{await state.retryCleanup();}catch(cleanup){throw Object.assign(new AggregateError([failure,cleanup],'Directory sync and cleanup need recovery.'),{retryCleanup:state.retryCleanup});}throw failure;}
}
async function atomic(target,{fs=filesystem,discard=false}={},write){
 const folder=path.dirname(target),temp=target+'.'+randomUUID()+'.tmp',state=owner(fs,{temp,discard});
 try{
  await fs.mkdir(folder,{recursive:true,mode:0o700});await state.parent(folder);
  const handle=state.hold(await fs.open(temp,'wx',0o600));await state.created(handle);
  await write(handle,state);await handle.sync();await state.close(handle);
  await state.publish(target);await state.sync();
 }catch(error){
  const failure=state.error(error,discard?'Could not save the export. Preserve the complete destination and retry cleanup':'Could not save Canvas data. Keep the app open and retry; retain its recovery snapshot');
  try{await state.retryCleanup();}catch(cleanup){const combined=new AggregateError([failure,cleanup],'Atomic save cleanup needs recovery. Keep its source and retry before closing Canvas.');combined.retryCleanup=state.retryCleanup;Object.defineProperty(combined,'atomicFile',{enumerable:true,get:()=>failure.atomicFile});throw combined;}
  throw failure;
 }
}
async function writeAtomicFile(target,bytes,{fs=filesystem}={}){return atomic(target,{fs},handle=>handle.writeFile(bytes));}
async function copyAtomicFile(source,target,{fs=filesystem}={}){
 return atomic(target,{fs,discard:true},async(handle,state)=>{
  const input=state.hold(await fs.open(source,'r')),chunk=Buffer.alloc(64*1024);
  for(;;){const {bytesRead}=await input.read(chunk,0,chunk.length,null);if(!bytesRead)break;let offset=0;while(offset<bytesRead){const {bytesWritten}=await handle.write(chunk,offset,bytesRead-offset,null);if(!bytesWritten)throw Error('Restore writable storage before copying the export.');offset+=bytesWritten;}}
  await state.close(input);
 });
}
module.exports={writeAtomicFile,copyAtomicFile,syncDirectory,recoverAtomicCleanup,atomicCleanupHooks,atomicCleanupPending,finishAtomicCleanup};
