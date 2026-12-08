const path=require('node:path');
const {GeneratedSourceStage}=require('./generated-source-stage.cjs');
const {persistStageJournal}=require('./generated-source-stage-journal.cjs');
async function session(engine){
 const value=await engine.request('session.list');
 if(!Array.isArray(value.documents)||value.documents.some((doc,index)=>doc.index!==index||typeof doc.identity!=='string'||!doc.identity)||(value.documents.length===0?value.active!==null:!Number.isSafeInteger(value.active)||value.active<0||!value.documents[value.active]))throw Error('Restore the complete native session instance witness before deferred source loading.');
 return {documents:value.documents.map(doc=>doc.identity),activeIdentity:value.documents[value.active]?.identity??null};
}
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
class DeferredSourceOpen extends GeneratedSourceStage{
 async runOpen({sourcePath,identity},consume){
  if(!this.jobs)throw Error('Load deferred sources only in an isolated Photo processing worker.');
  if(typeof sourcePath!=='string'||!path.isAbsolute(sourcePath)||identity?.version!==1||Object.keys(identity).length!==6||['dev','ino','size','mtimeNs','ctimeNs'].some(key=>typeof identity[key]!=='string'))throw Error('Bind deferred loading to the exact previously verified retained source identity.');
  this.stageRole='deferred-open';this.checkWorker();this.jobs.check();const before=await session(this.engine);if(!this.child)this.child=this.native.child;this.checkWorker();this.expected={session:before};
  this.jobs.track(this.retryCleanup,this.retryCleanup);let primary;
  try{
   await this.create(Array.from({length:64},(_,slot)=>({slot,name:'slot-'+String(slot).padStart(3,'0')+'.pcraft'})));
   await persistStageJournal(this);this.checkWorker();this.jobs.check();
   if(!equal(before,await session(this.engine)))throw Error('Preserve the source: its native session changed before deferred loading.');
   const slots=this.files.map(file=>({slot:file.slot,name:file.name,dev:String(file.identity.dev),ino:String(file.identity.ino),mtimeNs:String(file.identity.mtimeNs),ctimeNs:String(file.identity.ctimeNs),size:0}));
   this.settled=false;let opened;try{opened=await this.engine.request('canvas.openRetainedSourceDeferred',{path:sourcePath,identity:structuredClone(identity),session:before,stageDirectory:this.directory,slots});}finally{this.settled=true;}
   this.checkWorker();const after=await session(this.engine);
   if(!Number.isSafeInteger(opened?.deferredSources)||opened.deferredSources<0||opened.deferredSources>64||typeof opened.deferredSourceBytes!=='string'||!/^(0|[1-9][0-9]*)$/.test(opened.deferredSourceBytes)||BigInt(opened.deferredSourceBytes)>2147483648n||opened?.index!==before.documents.length||typeof opened.identity!=='string'||!opened.identity||!equal(after,{documents:[...before.documents,opened.identity],activeIdentity:opened.identity})){this.unknownReply=true;throw Error('Retain this deferred source owner until its exact appended native document is acknowledged.');}
   await this.retryCleanup();this.checkWorker();this.jobs.check();
   if(!equal(after,await session(this.engine)))throw Error('Restore the exact newly opened native document before processing its source.');
   return await consume(opened);
  }catch(error){primary=error;throw error;}
  finally{try{await this.retryCleanup();}catch(error){throw this.error(primary,error);}}
 }
}
async function withDeferredSourceOpen(options,input,consume){return new DeferredSourceOpen(options).runOpen(input,consume);}
module.exports={DeferredSourceOpen,withDeferredSourceOpen};
