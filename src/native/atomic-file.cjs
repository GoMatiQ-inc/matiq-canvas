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
module.exports={writeAtomicFile,syncDirectory};
