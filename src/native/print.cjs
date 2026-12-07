const fs=require('node:fs/promises'),path=require('node:path');
const {PhotoEngine}=require('./photo.cjs');
const {writeAtomicFile,recoverAtomicCleanup}=require('./atomic-file.cjs');
class PrintService{
 constructor({binary,root}){this.binary=binary;this.root=root;this.active=new Map();}
 get busy(){return this.active.size>0;}
 async verify(){
  await fs.mkdir(this.root,{recursive:true,mode:0o700});const root=await fs.mkdtemp(path.join(this.root,'check-')),engine=new PhotoEngine({binary:this.binary,root,label:"print"});
  try{const result=await engine.request('methods');if(!result.methods?.includes('canvas.print'))throw Error('The bundled print engine has no print capability. Reinstall the verified package.');}finally{await engine.dispose();await fs.rm(root,{recursive:true,force:true});}
 }
 async cleanup(entry){await recoverAtomicCleanup(entry.failure);await entry.engine.dispose();await fs.rm(entry.root,{recursive:true,force:true});this.active.delete(entry.id);}
 async render(id,input){
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))throw Error('Use a new local print job ID.');
  if(this.busy)throw Error('Finish or cancel the current print export before starting another.');
  const encoded=JSON.stringify(input);if(Buffer.byteLength(encoded)>64*1024*1024)throw Error('This print job exceeds 64 MiB. Export fewer pages.');
  const root=path.join(this.root,id),entry={id,root,canceled:false,settled:false,engine:new PhotoEngine({binary:this.binary,root,label:"print"})};this.active.set(id,entry);
  let result,failure;
  try{
   await fs.mkdir(path.join(root,'print'),{recursive:true,mode:0o700});
   await writeAtomicFile(path.join(root,'print',id+'.json'),Buffer.from(encoded));
   await entry.engine.start();
   if(entry.canceled)throw Error('Print export canceled. Your design remains open.');
   result=await entry.engine.request('canvas.print',{job:id});
   if(entry.canceled)throw Error('Print export canceled. Your design remains open.');
  }catch(error){entry.failure=error;failure=entry.canceled?Error('Print export canceled. Your design remains open.',{cause:error}):error;}
  entry.settled=true;
  try{await this.cleanup(entry);}catch(error){throw new AggregateError([failure,error].filter(Boolean),'Print worker cleanup failed. Keep Canvas open and retry Cancel: '+error.message);}
  if(failure)throw failure;
  return result;
 }
 async cancel(id){
  const entry=this.active.get(id);if(!entry)return {canceled:false};
  entry.canceled=true;
  if(entry.settled){await this.cleanup(entry);return {canceled:true};}
  await entry.engine.abort(Error('Print export canceled.'));
  return {canceled:true};
 }
}
module.exports={PrintService};
