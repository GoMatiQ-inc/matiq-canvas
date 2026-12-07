const {randomUUID}=require('node:crypto');
function canceled(){const error=Error('Photo processing canceled. The previous saved image remains retained.');error.name='AbortError';return error;}
class PhotoGraphJobs{
 constructor({createEngine}){this.createEngine=createEngine;this.native=null;this.generation=0;this.active=null;this.jobs=new Map();this.recovery=null;this.mode='cpu';this.onGeneration=null;const self=this;this.engine={request:(method,params)=>self.request(method,params),get root(){return self.ensureEngine().root;},get child(){return self.native?.child;},get renderInfo(){return self.native?.renderInfo||null;},get renderMode(){return self.mode;},set renderMode(value){self.mode=value;if(self.native)self.native.renderMode=value;},get cleanupPending(){return self.native?.cleanupPending===true;},get busy(){return self.busy;}};}
 get signal(){return this.active?.signal;}
 get busy(){return !!this.active||!!this.jobs.size||!!this.recovery;}
 register(token=randomUUID(),metadata={}){
  if(typeof token!=='string'||!/^[a-zA-Z0-9-]{16,100}$/.test(token)||this.jobs.has(token))throw Error('Use a unique Photo operation token before starting native processing.');
  if(this.jobs.size>=32)throw Error('Wait for queued Photo processing before submitting more operations.');
  const controller=new AbortController(),job={token,...metadata,controller,signal:controller.signal,canceled:false,phase:'queued',rollback:new Map(),abort:null,stopped:false,settled:false};job.done=new Promise(resolve=>job.resolve=resolve);this.jobs.set(token,job);return token;
 }
 release(token){const job=this.jobs.get(token);if(job&&job!==this.active){this.jobs.delete(token);job.settled=true;job.resolve();}}
 ensureEngine(){if(!this.native){this.native=this.createEngine();this.native.renderMode=this.mode;this.generation++;this.native.jobGeneration=this.generation;this.onGeneration?.(this.generation);}return this.native;}
 check(){if(this.active?.canceled)throw canceled();if(this.recovery)throw Error('Photo cancellation cleanup needs recovery. Retry cancel before processing another image.',{cause:this.recovery});if(this.native?.cleanupPending||this.active?.nativeCleanupFailed)throw this.active?.nativeCleanupError||Object.assign(Error('Recover the owned native save cleanup before continuing Photo processing.'),{nativeCleanupFailed:true});}
 async request(method,params){this.check();try{const result=await this.ensureEngine().request(method,params);this.check();return result;}catch(error){if(error.nativeCleanupFailed&&this.active){this.active.nativeCleanupFailed=true;this.active.nativeCleanupError=error;}throw error;}}
 async recoverWorkspace(job){
  if(!this.native?.cleanupPending)return false;
  const result=await this.native.request('canvas.recoverWorkspaceCleanup',{});
  if(result?.clean!==true||this.native.cleanupPending)throw Error('Retain this native save owner until its exact cleanup is confirmed.');
  job.nativeCleanupFailed=true;return true;
 }
 track(key,cleanup){if(this.active)this.active.rollback.set(key,cleanup);}
 forget(key){this.active?.rollback.delete(key);}
 async commit(write,{seal=false}={}){this.check();const job=this.active;if(job)job.phase='publishing';try{return await write();}finally{if(job&&!seal)job.phase='running';}}
 retainCleanup(error){
  const job=this.active,seen=new Set();if(!job)return;
  const visit=value=>{if(!value||typeof value!=='object'||seen.has(value))return;seen.add(value);const retry=value.retryCleanup;if(typeof retry==='function'&&!job.rollback.has(retry))job.rollback.set(retry,retry);if(Array.isArray(value.errors))for(const child of value.errors)visit(child);visit(value.cause);};visit(error);
 }
 async rollback(job){const errors=[];for(const [key,cleanup]of [...job.rollback].reverse())try{await cleanup();job.rollback.delete(key);}catch(error){errors.push(error);}if(errors.length)throw new AggregateError(errors,'Photo cancellation cleanup failed. Preserve the image and retry cancellation after restoring local storage.');}
 async run(token,operation){
  const job=this.jobs.get(token);if(!job)throw Error('Register this Photo operation before processing.');
  if(this.active)throw Error('Serialize Photo operations before starting another native job.');
  if(this.recovery)throw Error('Retry Photo cancellation cleanup before another native job.');
  if(job.canceled){this.release(token);throw canceled();}
  this.active=job;job.phase='running';let result,failure;
  try{this.ensureEngine();result=await operation();this.check();}
  catch(error){this.retainCleanup(error);failure=error;}
  finally{
   try{if(failure&&this.native?.cleanupPending)await this.recoverWorkspace(job);if(failure&&(this.native?.failure||job.nativeCleanupFailed||failure.nativeCleanupFailed)&&!job.abort)job.abort=this.native.abort(this.native.failure||failure).then(()=>{job.stopped=true;});if(job.abort)await job.abort;if(failure)await this.rollback(job);}
   catch(error){this.recovery=error;failure=new AggregateError([failure,error].filter(Boolean),'Photo processing and cleanup need recovery. Retry cancellation before another operation.');}
   job.failure=failure;job.settled=true;job.resolve();
   if(!this.recovery){this.jobs.delete(token);this.active=null;if(job.stopped)this.native=null;}
  }
  if(failure)throw failure;return result;
 }
 async within(operation){if(this.active)return operation();const token=this.register();try{return await this.run(token,operation);}finally{this.release(token);}}
 async skipNativeCleanup(){const job=this.active;if(!job)return false;if(this.native?.cleanupPending)await this.recoverWorkspace(job);if((this.native?.failure||job.nativeCleanupFailed)&&!job.abort)job.abort=this.native.abort(this.native.failure||job.nativeCleanupError||Error('Native save cleanup confirmed; reset its owned worker.')).then(()=>{job.stopped=true;});if(!job.canceled&&!job.abort)return false;if(job.abort)await job.abort;return job.stopped;}
 async cancel(token){
  const job=this.jobs.get(token);if(!job)return {requested:false};
  if(job.phase==='publishing'&&!this.recovery)return {requested:false,reason:'Photo is finishing its saved result. Wait for it before changing the image.'};
  if(job===this.active&&this.native?.cleanupPending)await this.recoverWorkspace(job);
  job.canceled=true;job.controller.abort(canceled());
  if(job!==this.active)return {requested:true,queued:true};
  if(!job.abort||this.recovery)job.abort=(async()=>{await Promise.all([job.cancelNested?.(),this.native?.abort(canceled())]);job.stopped=true;})();
  await job.abort;
  if(job.settled){await this.rollback(job);job.failure=null;this.recovery=null;this.native=null;this.active=null;this.jobs.delete(token);}
  else await job.done;
  if(this.recovery)throw this.recovery;if(job.failure&&job.failure.name!=='AbortError')throw job.failure;
  return {requested:true};
 }
 async recover(){if(!this.recovery||!this.active)return {requested:false};return this.cancel(this.active.token);}
 async dispose(){if(this.busy)throw Error('Finish or cancel Photo processing before closing Canvas.');if(this.native)await this.native.dispose();this.native=null;}
}
module.exports={PhotoGraphJobs};
