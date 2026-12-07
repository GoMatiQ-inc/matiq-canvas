const fs=require('node:fs/promises'),{constants}=require('node:fs'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {syncDirectory}=require('./atomic-file.cjs');
const SOURCE_LIMIT=128*1024*1024;
async function readSourceFile(source,{target,expectedSourceHash,signal}={}){
 let input,output,temp,failure,result,tempOwned=false;
 try{
  signal?.throwIfAborted();
  input=await fs.open(source,constants.O_RDONLY|(constants.O_NONBLOCK||0));const before=await input.stat({bigint:true});
  if(!before.isFile()||before.size>BigInt(SOURCE_LIMIT))throw Error('Choose a regular native image/project below 128 MiB for this workflow.');
  if(target){await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});temp=target+'.'+randomUUID()+'.tmp';output=await fs.open(temp,'wx',0o600);tempOwned=true;}
  const buffer=Buffer.alloc(64*1024),hash=createHash('sha256');let size=0,prefix=Buffer.alloc(0);
  while(true){
   signal?.throwIfAborted();const {bytesRead}=await input.read(buffer,0,buffer.length,null);signal?.throwIfAborted();if(!bytesRead)break;
   size+=bytesRead;if(size>SOURCE_LIMIT)throw Error('Keep this local source below 128 MiB.');
   const chunk=buffer.subarray(0,bytesRead);if(prefix.length<8)prefix=Buffer.concat([prefix,chunk.subarray(0,8-prefix.length)]);
   hash.update(chunk);if(output)await output.writeFile(chunk);
  }
  signal?.throwIfAborted();const after=await input.stat({bigint:true}),sourceHash=hash.digest('hex');
  if(after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs||BigInt(size)!==before.size||expectedSourceHash&&sourceHash!==expectedSourceHash)throw Error('The local source or retained original has changed. Preserve its snapshot and retry after saving the source.');
  if(output){await output.sync();await output.close();output=null;signal?.throwIfAborted();await fs.link(temp,target);await fs.unlink(temp);temp=null;await syncDirectory(path.dirname(target));}
  result={sourceHash,prefix,size};
 }catch(error){failure=error;}
 const retryCleanup=async()=>{
  const errors=[];
  if(output)try{await output.close();output=null;}catch(error){errors.push(error);}
  if(input)try{await input.close();input=null;}catch(error){errors.push(error);}
  // Keep temporary bytes until both owned descriptors have confirmed closure.
  if(!errors.length&&temp&&tempOwned)try{await fs.unlink(temp);temp=null;}catch(error){if(error.code==='ENOENT')temp=null;else errors.push(error);}
  if(errors.length)throw new AggregateError(errors,'Local source cleanup still needs verified descriptor and temporary-file release.');
 };
 try{await retryCleanup();}catch(cleanup){
  const error=new AggregateError([failure,cleanup].filter(Boolean),'Local source cleanup failed. Preserve the retained snapshot and retry its owned cleanup before processing another file.');
  error.retryCleanup=retryCleanup;throw error;
 }
 if(failure)throw failure;return result;
}
module.exports={readSourceFile,SOURCE_LIMIT};
