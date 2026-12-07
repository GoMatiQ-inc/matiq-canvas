const filesystem=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
async function syncDirectory(folder,fs=filesystem){
 if(process.platform==='win32')return;
 const handle=await fs.open(folder,'r');try{await handle.sync();}finally{await handle.close();}
}
async function writeAtomicFile(target,bytes,{fs=filesystem}={}){
 const folder=path.dirname(target),temp=target+'.'+randomUUID()+'.tmp';await fs.mkdir(folder,{recursive:true,mode:0o700});let handle;
 try{handle=await fs.open(temp,'wx',0o600);await handle.writeFile(bytes);await handle.sync();await handle.close();handle=null;await fs.rename(temp,target);await syncDirectory(folder,fs);}
 catch(error){if(handle)await handle.close().catch(closeError=>{error.message+='; temporary file close failed: '+closeError.message;});throw Error('Could not save Canvas data. Keep the app open and retry; the last complete record and any recovery snapshot remain retained: '+error.message,{cause:error});}
}
async function copyAtomicFile(source,target,{fs=filesystem}={}){
 const folder=path.dirname(target),temp=target+'.'+randomUUID()+'.tmp';let handle,failure;
 try{
  await fs.mkdir(folder,{recursive:true,mode:0o700});await fs.copyFile(source,temp,require('node:fs').constants.COPYFILE_EXCL);
  handle=await fs.open(temp,'r+');await handle.sync();await handle.close();handle=null;
  await fs.rename(temp,target);await syncDirectory(folder,fs);
 }catch(error){failure=error;}
 const cleanup=[];if(handle)try{await handle.close();}catch(error){cleanup.push(error);}
 try{await fs.unlink(temp);}catch(error){if(error.code!=='ENOENT')cleanup.push(error);}
 if(cleanup.length)throw new AggregateError([failure,...cleanup].filter(Boolean),'Export cleanup failed. Preserve the last complete destination and retry after restoring storage.');
 if(failure)throw Error('Could not save the export. Preserve the last complete destination and retry: '+failure.message,{cause:failure});
}
module.exports={writeAtomicFile,copyAtomicFile,syncDirectory};
