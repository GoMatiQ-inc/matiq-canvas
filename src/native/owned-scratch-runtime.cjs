const {isDeepStrictEqual}=require('node:util');
const {GeneratedSourceStage}=require('./generated-source-stage.cjs');
const {persistStageJournal}=require('./generated-source-stage-journal.cjs');
const policy=Object.freeze({version:1,processBytes:'2147483648',tileBytes:'1073741824',scratchBytes:'6442450944'});
class OwnedScratchRuntime extends GeneratedSourceStage{
 constructor(options){super(options);this.stageRole='tile-spill';this.nativeUsed=false;this.workerExited=false;this.configured=false;}
 async stopped(){
  if(!this.nativeUsed)return false;
  if(!this.workerExited)throw Error('Stop this exact scratch worker before releasing its witnessed directory and journal.');
  await this.workerExit;return true;
 }
 // An exact active cancellation can stop the worker between an RPC reply
 // and this continuation. Other worker changes still fail the ownership check.
 checkActiveWorker(){
  this.jobs.check();
  this.checkWorker();
 }
 async configure(){
  if(!this.jobs)throw Error('Configure bounded scratch only on an isolated Graph worker.');
  const signal = this.jobs.signal;
  this.checkActiveWorker();if(this.configured)return this;
  const before=await this.engine.request('session.list');if(!this.child)this.child=this.native.child;this.checkActiveWorker();
  if(!Array.isArray(before.documents)||before.documents.length!==0||before.active!==null)throw Error('Configure scratch on a fresh empty Graph worker before opening a document.');
  if(!this.native.exited?.then)throw Error('Retain a precise worker exit owner before scratch configuration.');
  this.workerExit=this.native.exited;this.workerExit.then(()=>{this.workerExited=true;},()=>{});this.expected={session:{documents:[],activeIdentity:null}};
  this.jobs.track(this.retryCleanup,this.retryCleanup);let primary;
  try{
   await this.create([{slot:0,name:'tiles.scratch'}]);
   try{
    await persistStageJournal(this);
   }catch(error){
    // The exact abort can reap the worker while its OS witness is being read.
    if(error.code==='ENOENT' && signal?.aborted && this.native.failure?.name==='AbortError')throw signal.reason;
    throw error;
   }
   this.checkActiveWorker();
   const current=await this.engine.request('session.list');this.checkActiveWorker();if(current.documents?.length!==0||current.active!==null)throw Error('Preserve the scratch owner: its fresh native session changed before handoff.');
   const slot=this.files[0],file={slot:0,name:slot.name,dev:String(slot.identity.dev),ino:String(slot.identity.ino),mtimeNs:String(slot.identity.mtimeNs),ctimeNs:String(slot.identity.ctimeNs),size:0};
   this.nativeUsed=true;this.settled=false;let result;try{result=await this.engine.request('canvas.configureOwnedScratch',{session:this.expected.session,stageDirectory:this.directory,file,policy:{...policy}});}finally{this.settled=true;}
   this.checkActiveWorker();if(result?.configured!==true||result.anonymous!==true||!isDeepStrictEqual(result.policy,policy))throw Error('Retain the scratch owner until the exact anonymous-file and fixed-policy acknowledgement is available.');
   const after=await this.engine.request('session.list');this.checkActiveWorker();if(after.documents?.length!==0||after.active!==null)throw Error('Preserve this scratch worker: configuration changed its document session.');
   this.configured=true;this.jobs.forget(this.retryCleanup);return this;
  }catch(error){primary=error;throw error;}
  finally{
   // The exact Graph abort waits for this request to settle, then releases
   // the scratch directory after confirming that the original worker exited.
   const abortOwnsCleanup = this.nativeUsed && primary?.name === 'AbortError' && signal?.aborted;
   if(primary && !abortOwnsCleanup){
    try{await this.retryCleanup();}catch(cleanup){throw this.error(primary,cleanup);}
   }
  }
 }
}
module.exports={OwnedScratchRuntime,policy};
