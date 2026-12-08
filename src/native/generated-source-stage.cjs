const {persistStageJournal}=require('./generated-source-stage-journal.cjs');
const filesystem=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const same=(a,b)=>a&&b&&a.dev.toString()===b.dev.toString()&&a.ino.toString()===b.ino.toString();
async function current(engine){const session=await engine.request('session.list'),index=session.active,row=session.documents?.[index];if(!Number.isSafeInteger(index)||index<0||!row||row.index!==index||typeof row.identity!=='string')throw Error('Restore the exact active document before preparing generated Smart sources.');return {index,identity:row.identity};}
class GeneratedSourceStage{
 constructor({root,engine,jobs,fs=filesystem}){this.root=path.resolve(root);this.engine=engine;this.jobs=jobs;this.fs=fs;this.native=jobs?.ensureEngine()||engine;this.child=this.native.child;this.generation=jobs?.generation;this.files=[];this.handles=new Set();this.created=false;this.settled=true;this.unknownReply=false;this.tail=Promise.resolve();this.retryCleanup=()=>{const next=this.tail.then(()=>this.cleanup());this.tail=next.catch(()=>{});return next;};}
 async assertBinding(binding){const value=await this.fs.lstat(binding.path,{bigint:true});if(!value.isDirectory()||value.isSymbolicLink()||!same(value,binding.stat)||await this.fs.realpath(binding.path)!==binding.path)throw Error('Restore the original generated-source directory before its exact cleanup.');}
 checkWorker(){if(this.jobs&&(this.jobs.native!==this.native||this.jobs.generation!==this.generation)||this.native.child!==this.child||this.native.failure)throw Error('Retain this generated-source owner until its original native worker is confirmed stopped.');}
 async close(handle){try{await handle.close();this.handles.delete(handle);}catch(error){if(handle.fd===-1)this.handles.delete(handle);throw error;}}
 async create(sources){
  const canonical=await this.fs.realpath(this.root),rootStat=await this.fs.lstat(this.root,{bigint:true});if(canonical!==this.root||!rootStat.isDirectory()||rootStat.isSymbolicLink()||await this.fs.realpath(this.native.root)!==canonical)throw Error('Use the exact regular native data root before creating generated-source stages.');
  this.rootBinding={path:this.root,stat:rootStat};const parent=path.join(this.root,'source-stages');
  try{await this.fs.mkdir(parent,{mode:0o700});}catch(error){if(error.code!=='EEXIST')throw error;}
  this.parent={path:parent,stat:await this.fs.lstat(parent,{bigint:true})};await this.assertBinding(this.parent);
  this.directory=path.join(parent,randomUUID());await this.fs.mkdir(this.directory,{mode:0o700});this.created=true;
  this.directoryHandle=await this.fs.open(this.directory,'r');this.handles.add(this.directoryHandle);this.binding={path:this.directory,stat:await this.directoryHandle.stat({bigint:true})};await this.assertBinding(this.binding);
  for(const source of sources){await this.assertBinding(this.rootBinding);await this.assertBinding(this.parent);await this.assertBinding(this.binding);
   const file={...source,path:path.join(this.directory,source.name),identity:null,handle:null};const handle=await this.fs.open(file.path,'wx',0o600);file.handle=handle;this.handles.add(handle);this.files.push(file);
   const stat=await handle.stat({bigint:true});file.identity=stat;if(!stat.isFile()||stat.nlink!==1n||stat.size!==0n)throw Error('Keep each newly owned Smart source empty and singly linked before native preparation.');
   await this.close(handle);file.handle=null;
  }
 }
 async stopped(){
  if(!this.native.failure&&!this.unknownReply&&!this.native.cleanupPending&&this.settled&&this.native.child===this.child)return false;
  if(this.jobs?.native===this.native&&this.jobs.generation===this.generation){if(this.unknownReply&&this.jobs.active)this.jobs.active.nativeCleanupFailed=true;await this.jobs.skipNativeCleanup();}
  else if(this.native.cleanupPending&&!this.native.failure){const recovery=await this.native.request('canvas.recoverWorkspaceCleanup',{});if(recovery?.clean!==true||this.native.cleanupPending)throw Error('Confirm exact native stage cleanup before releasing generated sources.');}
  if(!this.native.failure&&!this.unknownReply&&!this.native.cleanupPending&&this.settled&&this.native.child===this.child)return false;
  if(!this.native.exited)throw Error('Retain the original generated-source worker until its exit can be confirmed.');
  let timer;try{await Promise.race([this.native.exited,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Wait for the original generated-source worker to stop before releasing its files.')),5000);})]);}finally{clearTimeout(timer);}return true;
 }
 async cleanup(){
  if(!this.created&&!this.handles.size){this.jobs?.forget(this.retryCleanup);return;}
  if(this.directoryRemoved){if(this.handles.has(this.directoryHandle))await this.close(this.directoryHandle);this.created=false;this.jobs?.forget(this.retryCleanup);return;}
  if(!this.settled)throw Error('Wait for generated-source preparation to settle before releasing its stage.');
  await this.stopped();await this.assertBinding(this.rootBinding);await this.assertBinding(this.parent);
  if(!this.binding)throw Error('Preserve the created stage until its original directory identity can be established.');
  await this.assertBinding(this.binding);
  for(const file of [...this.files,...(this.journal?[this.journal]:[])]){
   if(file.handle&&!file.identity)file.identity=await file.handle.stat({bigint:true});
   if(file.handle&&this.handles.has(file.handle)){await this.close(file.handle);file.handle=null;}
   let stat;try{stat=await this.fs.lstat(file.path,{bigint:true});}catch(error){if(error.code==='ENOENT')continue;throw error;}
   if(!file.identity||!stat.isFile()||stat.isSymbolicLink()||!same(stat,file.identity))throw Error('Preserve the replaced generated-source leaf; it is not this stage owner’s file.');
   await this.assertBinding(this.binding);await this.fs.unlink(file.path);
  }
  for(const handle of [...this.handles])if(handle!==this.directoryHandle)await this.close(handle);
  await this.assertBinding(this.binding);await this.fs.rmdir(this.directory);this.directoryRemoved=true;if(this.handles.has(this.directoryHandle))await this.close(this.directoryHandle);this.created=false;this.jobs?.forget(this.retryCleanup);
 }
 error(primary,cleanup){const error=new AggregateError([primary,cleanup].filter(Boolean),'Generated-source staging needs recovery. Preserve its exact worker and files; retry cleanup before another save.');error.retryCleanup=this.retryCleanup;Object.defineProperty(error,'atomicFile',{enumerable:true,get:()=>({cleanupPending:this.created||this.handles.size>0,tempRetained:this.created,published:false})});return error;}
 async run(write){
  this.expected=await current(this.engine);if(!this.child)this.child=this.native.child;this.checkWorker();const plan=await this.engine.request('canvas.planGeneratedSources',this.expected);
  if(!plan||plan.index!==this.expected.index||plan.identity!==this.expected.identity||!Array.isArray(plan.sources)||plan.sources.length>64)throw Error('Restore the exact bounded generated-source plan before creating stage files.');
  const names=new Set();for(const source of plan.sources){if(!source||typeof source.token!=='string'||!/^[1-9][0-9]{0,19}$/.test(source.token)||BigInt(source.token)>18446744073709551615n||source.name!=='source-'+source.token+'.pcraft'||names.has(source.name))throw Error('Use unique native runtime tokens and exact generated-source leaf names.');names.add(source.name);}
  if(!plan.sources.length){assertCurrent(this.expected,await current(this.engine));return write();}
  this.jobs?.track(this.retryCleanup,this.retryCleanup);let primary;
  try{
   await this.create(plan.sources);await persistStageJournal(this);this.checkWorker();assertCurrent(this.expected,await current(this.engine));
   const files=this.files.map(file=>({token:file.token,name:file.name,dev:file.identity.dev.toString(),ino:file.identity.ino.toString(),mtimeNs:file.identity.mtimeNs.toString(),ctimeNs:file.identity.ctimeNs.toString(),size:0}));
   this.settled=false;let result;try{result=await this.engine.request('canvas.prepareGeneratedSources',{...this.expected,stageDirectory:this.directory,files});}finally{this.settled=true;}
   if(result?.prepared!==true||result.index!==this.expected.index||result.identity!==this.expected.identity||result.count!==files.length){this.unknownReply=true;throw Error('Retain this native stage: its prepared document or source count was not acknowledged exactly.');}
   await this.retryCleanup();this.checkWorker();assertCurrent(this.expected,await current(this.engine));return await write();
  }catch(error){primary=error;throw error;}
  finally{try{await this.retryCleanup();}catch(error){throw this.error(primary,error);}}
 }
}
function assertCurrent(expected,actual){if(expected.index!==actual.index||expected.identity!==actual.identity)throw Error('Restore the exact planned document before preparing or saving its generated sources.');}
async function withGeneratedSources(options,write){return new GeneratedSourceStage(options).run(write);}
module.exports={GeneratedSourceStage,withGeneratedSources};
