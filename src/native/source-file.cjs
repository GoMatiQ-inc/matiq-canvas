const fs=require('node:fs/promises'),{constants}=require('node:fs'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {syncDirectory,recoverAtomicCleanup}=require('./atomic-file.cjs');
const SOURCE_LIMIT=128*1024*1024,ORIGINAL_FILE_LIMIT=1024*1024*1024;
async function readRetainedSource(source,memory,{target,expectedSourceHash,signal,onVerified}={},limit=SOURCE_LIMIT,validate){
 let input,output,temp,failure,result,tempOwned=false,tempIdentity,tempParent,needsDirectorySync=false;
 const directorySyncErrors=new Set();
 async function syncParent(){try{await syncDirectory(tempParent.path);}catch(error){directorySyncErrors.add(error);throw error;}}
 try{
  signal?.throwIfAborted();
  if(onVerified!==undefined&&(typeof onVerified!=="function"||target||memory!==null))throw Error("Observe source identity only after a complete read-only hash.");
  let before;
  if(memory!==null){if(memory.length>SOURCE_LIMIT)throw Error('Keep retained native source bytes below 128 MiB.');}
  else{input=await fs.open(source,constants.O_RDONLY|(constants.O_NONBLOCK||0));before=await input.stat({bigint:true});
   if(!before.isFile()||before.size>BigInt(limit))throw Error(limit===SOURCE_LIMIT?'Choose a regular native image/project below 128 MiB for this workflow.':limit===ORIGINAL_FILE_LIMIT?'Choose a regular streamed original image/project no larger than one GiB.':'Keep this retained native checkpoint within the existing ZIP32 byte allowance.');
   if(validate)await validate(before);
  }
  if(target){const parent=path.resolve(path.dirname(target));await fs.mkdir(parent,{recursive:true,mode:0o700});const identity=await fs.lstat(parent,{bigint:true});if(!identity.isDirectory()||identity.isSymbolicLink())throw Error('Choose a regular source parent directory before retaining bytes.');tempParent={path:parent,canonical:await fs.realpath(parent),identity};await assertParent();temp=target+'.'+randomUUID()+'.tmp';output=await fs.open(temp,'wx',0o600);tempOwned=true;tempIdentity=await output.stat({bigint:true});await assertParent();}
  const buffer=Buffer.alloc(64*1024),hash=createHash('sha256');let size=0,prefix=Buffer.alloc(0);
  while(true){
   signal?.throwIfAborted();let bytesRead;
   if(memory!==null){bytesRead=Math.min(buffer.length,memory.length-size);if(bytesRead)memory.copy(buffer,0,size,size+bytesRead);}
   else({bytesRead}=await input.read(buffer,0,buffer.length,null));
   signal?.throwIfAborted();if(!bytesRead)break;
   size+=bytesRead;if(size>limit)throw Error(limit===SOURCE_LIMIT?'Keep this local source below 128 MiB.':limit===ORIGINAL_FILE_LIMIT?'Keep this streamed original within one GiB.':'Keep this retained native checkpoint within its observed ZIP32 byte allowance.');
   const chunk=buffer.subarray(0,bytesRead);if(prefix.length<8)prefix=Buffer.concat([prefix,chunk.subarray(0,8-prefix.length)]);
   hash.update(chunk);if(output)await output.writeFile(chunk);
  }
  signal?.throwIfAborted();const after=input?await input.stat({bigint:true}):null,sourceHash=hash.digest('hex');
  if(input&&(after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs||BigInt(size)!==before.size)||memory!==null&&size!==memory.length||expectedSourceHash&&sourceHash!==expectedSourceHash)throw Error('The local source or retained original has changed. Preserve its snapshot and retry after saving the source.');
  if(validate)await validate(after);
  if(onVerified)await onVerified(Object.freeze(Object.fromEntries(["dev","ino","size","mtimeNs","ctimeNs"].map(key=>[key,after[key]]))));
  if(output){await output.sync();await output.close();output=null;signal?.throwIfAborted();await assertTemp();await fs.link(temp,target);needsDirectorySync=true;await assertTemp();const published=await fs.lstat(target,{bigint:true});if(!published.isFile()||published.isSymbolicLink()||published.dev!==tempIdentity.dev||published.ino!==tempIdentity.ino)throw Error('Preserve the changed source destination and retry with its exact owned inode.');await fs.unlink(temp);temp=null;await assertParent();await syncParent();needsDirectorySync=false;}
  result={sourceHash,prefix,size};
 }catch(error){failure=error;}
 async function assertParent(){
  if(!tempParent)return;const current=await fs.lstat(tempParent.path,{bigint:true}),before=tempParent.identity;
  if(!before.isDirectory()||before.isSymbolicLink()||!current.isDirectory()||current.isSymbolicLink()||current.dev!==before.dev||current.ino!==before.ino||await fs.realpath(tempParent.path)!==tempParent.canonical)throw Error('Restore the original regular source parent directory before publishing or releasing its temporary file.');
 }
 async function assertTemp(){
  await assertParent();const current=await fs.lstat(temp,{bigint:true});
  if(!tempIdentity||!current.isFile()||current.isSymbolicLink()||current.dev!==tempIdentity.dev||current.ino!==tempIdentity.ino)throw Error('Preserve the foreign temporary file and restore the exact owned source temporary inode before retrying cleanup.');
 };
 const retryCleanup=async()=>{
  const errors=[];
  if(output&&tempOwned&&!tempIdentity)try{tempIdentity=await output.stat({bigint:true});}catch(error){errors.push(error);}
  if(output&&tempIdentity)try{await output.close();output=null;}catch(error){errors.push(error);}
  if(input)try{await input.close();input=null;}catch(error){errors.push(error);}
  // Keep temporary bytes until both owned descriptors have confirmed closure.
  if(!errors.length)try{await assertParent();}catch(error){errors.push(error);}
  if(!errors.length&&temp&&tempOwned)try{await assertTemp();await fs.unlink(temp);temp=null;}catch(error){if(error.code==='ENOENT'){try{await assertParent();temp=null;}catch(parentError){errors.push(parentError);}}else errors.push(error);}
  if(!errors.length&&needsDirectorySync)try{await assertParent();if(directorySyncErrors.size){for(const error of directorySyncErrors)await recoverAtomicCleanup(error);directorySyncErrors.clear();}await syncParent();needsDirectorySync=false;}catch(error){errors.push(error);}
  if(errors.length)throw new AggregateError(errors,'Local source cleanup still needs verified descriptor and temporary-file release.');
 };
 try{await retryCleanup();}catch(cleanup){
  const error=new AggregateError([failure,cleanup].filter(Boolean),'Local source cleanup failed. Preserve the retained snapshot and retry its owned cleanup before processing another file.');
  error.retryCleanup=retryCleanup;throw error;
 }
 if(failure)throw failure;return result;
}
async function readSourceFile(source,{target,expectedSourceHash,signal,onVerified}={}){return readRetainedSource(source,null,{target,expectedSourceHash,signal,onVerified});}
async function retainSourceBytes(bytes,{target,expectedSourceHash,signal}={}){
 if(!Buffer.isBuffer(bytes)||typeof target!=='string'||!/^[a-f0-9]{64}$/.test(expectedSourceHash||''))throw Error('Retain source bytes only with an explicit owned destination and exact SHA-256 identity.');
 return readRetainedSource(null,bytes,{target,expectedSourceHash,signal});
}
// This verifier observes already-authored checkpoints; it does not admit larger imports.
async function readRetainedCheckpoint(source,{root,target,expectedSourceHash,signal,onVerified}={}){
 if(typeof source!=='string'||typeof root!=='string'||path.extname(source).toLowerCase()!=='.pcraft')throw Error('Verify a named retained native checkpoint inside its owned store.');
 const base=await fs.realpath(root),baseIdentity=await fs.stat(base,{bigint:true}),original=await fs.lstat(source,{bigint:true}),actual=await fs.realpath(source);
 if(!original.isFile()||original.isSymbolicLink()||!actual.startsWith(base+path.sep))throw Error('Restore a regular checkpoint inside its original native store.');
 const validate=async identity=>{
  const currentRoot=await fs.stat(base,{bigint:true}),named=await fs.lstat(source,{bigint:true});
  if(await fs.realpath(root)!==base||currentRoot.dev!==baseIdentity.dev||currentRoot.ino!==baseIdentity.ino||!named.isFile()||named.isSymbolicLink()||named.dev!==identity.dev||named.ino!==identity.ino||await fs.realpath(source)!==actual)throw Error('Preserve the retained checkpoint: its named source or owned store changed during verification.');
 };
 return readRetainedSource(actual,null,{target,expectedSourceHash,signal,onVerified},0xffffffff,validate);
}
async function readRetainedOriginal(source,{root,target,expectedSourceHash,signal,onVerified}={}){
 if(typeof source!=='string'||typeof root!=='string')throw Error('Verify a known retained original import asset inside its owned store.');
 const base=await fs.realpath(root),baseIdentity=await fs.stat(base,{bigint:true}),original=await fs.lstat(source,{bigint:true}),actual=await fs.realpath(source);
 if(!original.isFile()||original.isSymbolicLink()||!actual.startsWith(base+path.sep))throw Error('Restore a regular checkpoint inside its original native store.');
 const validate=async identity=>{
  const currentRoot=await fs.stat(base,{bigint:true}),named=await fs.lstat(source,{bigint:true});
  if(await fs.realpath(root)!==base||currentRoot.dev!==baseIdentity.dev||currentRoot.ino!==baseIdentity.ino||!named.isFile()||named.isSymbolicLink()||named.dev!==identity.dev||named.ino!==identity.ino||await fs.realpath(source)!==actual)throw Error('Preserve the retained checkpoint: its named source or owned store changed during verification.');
 };
 return readRetainedSource(actual,null,{target,expectedSourceHash,signal,onVerified},ORIGINAL_FILE_LIMIT,validate);
}
async function readOriginalSourceFile(source,{target,expectedSourceHash,signal,onVerified}={}){return readRetainedSource(source,null,{target,expectedSourceHash,signal,onVerified},ORIGINAL_FILE_LIMIT);}
module.exports={readSourceFile,readOriginalSourceFile,retainSourceBytes,readRetainedCheckpoint,readRetainedOriginal,SOURCE_LIMIT,ORIGINAL_FILE_LIMIT};
