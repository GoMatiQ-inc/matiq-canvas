const {PhotoEngine}=require('./photo.cjs');
const {OwnedScratchRuntime}=require('./owned-scratch-runtime.cjs');
// PRIVATE: only fresh disposable Graph workers; ordinary PhotoEngine is unchanged.
class ScratchPhotoEngine extends PhotoEngine{
 constructor({jobs,...options}){super(options);this.scratchJobs=jobs;this.scratchOwner=null;this.scratchStarting=null;this.scratchSettled=false;}
 async request(method,params={}){
  if(!this.scratchStarting)this.scratchStarting=(async()=>{try{
   if(!this.scratchJobs||this.scratchJobs.native!==this)throw Error('Bind scratch to the exact isolated Graph worker before its first request.');
   const native=this,facade={native,root:this.root,request:(name,value)=>PhotoEngine.prototype.request.call(native,name,value)};
   this.scratchOwner=new OwnedScratchRuntime({root:this.root,engine:facade,jobs:this.scratchJobs});
   await this.scratchOwner.configure();
  }finally{this.scratchSettled=true;}})();
  await this.scratchStarting;
  return super.request(method,params);
 }
 async requestRaw(method,params={}){
  try{return await super.requestRaw(method,params);}
  catch(error){if(error.code==='CANVAS_OWNED_SCRATCH_FAILED')this.fail(error);throw error;}
 }
 async releaseScratch(){
  // Stop was confirmed by PhotoEngine before this wait: a lost configure ACK
  // cannot release its namespace while the original child still owns the FD.
  if(this.scratchStarting)await this.scratchStarting.catch(()=>{});
  if(this.scratchOwner)await this.scratchOwner.retryCleanup();
 }
 async abort(error){await super.abort(error);await this.releaseScratch();}
 async dispose(){if(this.scratchStarting&&!this.scratchSettled)throw Error('Wait for scratch configuration to settle or abort this exact isolated worker before closing it.');await super.dispose();await this.releaseScratch();}
}
module.exports={ScratchPhotoEngine};
