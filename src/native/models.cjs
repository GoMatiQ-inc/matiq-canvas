const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),{ModelProcess}=require('./model-process.cjs');
const {writeAtomicFile,syncDirectory}=require('./atomic-file.cjs');
const pinned=require('../../models/sam2.1-tiny.json');
class LocalModels{
 constructor(root,{manifest=pinned}={}){this.root=root;this.manifest=manifest;this.installing=null;this.worker=null;this.pending=null;}
 directory(){return path.join(this.root,this.manifest.id,this.manifest.revision);}
 async verify(root,{signal}={}){
  signal?.throwIfAborted();
  for(const entry of this.manifest.files){signal?.throwIfAborted();const file=path.join(root,entry.path),resolved=await fs.realpath(file);if(!resolved.startsWith(await fs.realpath(root)+path.sep))throw Error('Model files must stay inside the selected package.');const stat=await fs.lstat(file);if(!stat.isFile()||stat.size!==entry.bytes)throw Error('Restore the exact pinned model file: '+entry.path);const handle=await fs.open(file,'r'),hash=createHash('sha256');try{signal?.throwIfAborted();for await(const chunk of handle.createReadStream({autoClose:false,signal})){signal?.throwIfAborted();hash.update(chunk);}}finally{await handle.close();}signal?.throwIfAborted();if(hash.digest('hex')!==entry.sha256)throw Error('Model integrity verification failed: '+entry.path);}
 }
 async state(){let installed=false,error,present=false;try{await fs.lstat(this.directory());present=true;}catch(failure){if(failure.code!=='ENOENT')throw failure;}try{await this.verify(this.directory());installed=true;}catch(failure){if(present||failure.code!=='ENOENT')error=failure.message;}let progress;try{progress=JSON.parse(await fs.readFile(path.join(this.root,'progress.json'),'utf8'));}catch(failure){if(failure.code!=='ENOENT')throw failure;}return {id:this.manifest.id,name:this.manifest.name,revision:this.manifest.revision,bytes:this.manifest.totalBytes,license:this.manifest.upstreamLicense,source:this.manifest.source,licenseSource:this.manifest.licenseSource,qualification:this.manifest.licenseQualification,installed,present,error,progress,busy:this.busy};}
 get busy(){return !!this.installing||!!this.worker||!!this.pending;}
 async install(source,{consent,licenseAccepted}={}){
  if(consent!==true||licenseAccepted!==true)throw Error('Explicitly choose this model and acknowledge its source/license information before installation.');if(this.busy)throw Error('Finish or cancel the current local model operation first.');
  const operation={cancel:false,controller:new AbortController()},manifest=this.manifest,signal=operation.controller.signal;this.installing=operation;const stage=path.join(this.root,'.staging-'+manifest.id),state={model:manifest.id,revision:manifest.revision,status:'installing',bytes:0,total:manifest.totalBytes};
  const progress=()=>writeAtomicFile(path.join(this.root,'progress.json'),Buffer.from(JSON.stringify(state)));
  try{
   source=await fs.realpath(source);await this.verify(source,{signal});await fs.mkdir(stage,{recursive:true,mode:0o700});const space=await fs.statfs(stage);if(Number(space.bavail)*Number(space.bsize)<manifest.totalBytes+256*1024*1024)throw Error('Free enough space for this model and 256 MiB of working storage, then retry.');await progress();
   for(const entry of manifest.files){
    if(operation.cancel)throw Error('Model installation canceled. Choose Import again to resume verification.');
    const destination=path.join(stage,entry.path),partial=destination+'.partial';await fs.mkdir(path.dirname(destination),{recursive:true,mode:0o700});const input=await fs.open(path.join(source,entry.path),'r'),hash=createHash('sha256');let count=0,output;
    try{output=await fs.open(partial,'w',0o600);for await(const chunk of input.createReadStream({autoClose:false,signal})){if(operation.cancel)throw Error('Model installation canceled. Choose Import again to resume verification.');hash.update(chunk);await output.writeFile(chunk);count+=chunk.length;state.bytes+=chunk.length;if(count%(8*1024*1024)<chunk.length)await progress();}await output.sync();}finally{try{await input.close();}finally{if(output)await output.close();}}
    if(count!==entry.bytes||hash.digest('hex')!==entry.sha256)throw Error('The model source changed during installation. Restore its pinned files and retry.');await fs.rename(partial,destination);await progress();
   }
   if(operation.cancel)throw Error('Model installation canceled.');await this.verify(stage,{signal});if(operation.cancel)throw Error('Model installation canceled.');const target=this.directory();await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});let alreadyInstalled=false;try{await this.verify(target,{signal});alreadyInstalled=true;}catch(error){if(error.name==='AbortError')throw error;let exists=false;try{await fs.lstat(target);exists=true;}catch(failure){if(failure.code!=='ENOENT')throw failure;}if(exists||error.code!=='ENOENT')throw Error('Remove the damaged installed model before reinstalling: '+error.message);}
   if(operation.cancel)throw Error('Model installation canceled.');operation.committing=true;
   if(alreadyInstalled)await fs.rm(stage,{recursive:true,force:true});else await fs.rename(stage,target);await syncDirectory(path.dirname(target));state.status='ready';await progress();return await this.state();
  }catch(error){if(operation.cancel&&error.name==='AbortError')error=Error('Model installation canceled. Choose Import again to resume verification.',{cause:error});state.status=operation.cancel?'canceled':'failed';state.error=error.message;try{await progress();}catch(writeError){throw new AggregateError([error,writeError],'Model installation failed and progress could not be saved. Preserve the model files and retry.');}throw error;}finally{this.installing=null;}
 }
 async cancel(){if(this.installing?.committing)return {requested:false,reason:'Installation is finishing. Wait for it, then choose Remove if needed.'};if(this.pending){this.pending.cancel=true;this.pending.controller.abort();}if(this.installing){this.installing.cancel=true;this.installing.controller.abort();}if(this.worker){const running=this.worker;running.canceled=true;await running.worker.terminate();}return {requested:true};}
 async remove(){if(this.busy)throw Error('Cancel and finish the local model operation before removing it.');await fs.rm(path.join(this.root,this.manifest.id),{recursive:true,force:true});await fs.rm(path.join(this.root,'.staging-'+this.manifest.id),{recursive:true,force:true});await writeAtomicFile(path.join(this.root,'progress.json'),Buffer.from(JSON.stringify({model:this.manifest.id,status:'removed'})));return {removed:true};}
 async run(entry,data,{timeout=90000,label='Local selection'}={}){
  if(this.busy)throw Error('Finish or cancel the current local model operation first.');const pending={cancel:false,controller:new AbortController()};this.pending=pending;try{await this.verify(this.directory(),{signal:pending.controller.signal});if(pending.cancel)throw Error(label+' canceled. Your original remains retained.');
   return await new Promise((resolve,reject)=>{const worker=new ModelProcess(path.join(__dirname,entry),{workerData:{root:this.directory(),...data}}),running={worker};let settled=false;this.worker=running;
    const finish=(error,result)=>{if(settled)return;settled=true;clearTimeout(timer);if(this.worker===running)this.worker=null;if(error)reject(error);else resolve(result);},timer=setTimeout(()=>{running.timedOut=true;worker.terminate().catch(error=>{running.error=error;});},timeout);
    worker.once('message',result=>{running.result=result;});worker.once('error',error=>{running.error=error;});worker.once('exit',code=>{if(running.timedOut)finish(Error(label+' exceeded its time limit and was stopped. Your original remains retained.'));else if(running.canceled)finish(Error(label+' canceled. Your original image is retained.'));else if(running.error)finish(running.error);else if(running.result?.error)finish(Error(running.result.error));else if(code!==0||!running.result)finish(Error(label+' stopped before producing a verified result. Preserve the image and retry.'));else finish(null,running.result);});
   });
  }catch(error){if(pending.cancel&&error.name==='AbortError')throw Error(label+' canceled. Your original remains retained.',{cause:error});throw error;}finally{this.pending=null;}
 }
 async select({rgba,points}){
  if(typeof rgba!=='string'||rgba.length>6*1024*1024)throw Error('Provide a bounded 1024 × 1024 RGBA model input.');const pixels=Buffer.from(rgba,'base64');if(pixels.length!==1024*1024*4)throw Error('Provide exactly 1024 × 1024 RGBA model pixels.');
  return this.run('sam2-worker.cjs',{rgba:pixels,points});
 }
 async inpaint({workspace,input,mask,output,width,height}){return this.run('lama-worker.cjs',{workspace,input,mask,output,width,height},{timeout:180000,label:'Local LaMa removal'});}
 async depth({rgba,width,height}){
  if(typeof rgba!=='string'||rgba.length>518*518*6)throw Error('Provide a bounded depth preview.');const pixels=Buffer.from(rgba,'base64');require('./depth-anything.cjs').normalize(pixels,width,height);return this.run('depth-worker.cjs',{rgba:pixels,width,height},{timeout:180000,label:'Local depth estimation'});
 }
 async upscale({workspace,input,output,width,height}){return this.run('realesrgan-worker.cjs',{workspace,input,output,width,height},{timeout:180000,label:'Local upscaling'});}

}
module.exports={LocalModels};
