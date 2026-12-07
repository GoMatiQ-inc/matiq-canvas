const {EventEmitter}=require('node:events'),{fork}=require('node:child_process'),path=require('node:path');
const {stopOwnedProcess}=require('./photo.cjs');
// Keep native inference outside the app process; existing worker modules remain unchanged.
class ModelProcess extends EventEmitter{
 constructor(entry,{workerData}){
  super();this.closed=false;this.stopping=null;this.completed=null;
  const host=path.join(__dirname,'model-process-host.cjs'),utility=!!process.versions.electron;
  this.child=utility?require('electron').utilityProcess.fork(host,[],{stdio:'pipe',serviceName:'Canvas local model'}):fork(host,[],{serialization:'advanced',stdio:['ignore','pipe','pipe','ipc']});
  this.exited=new Promise(resolve=>this.child.once(utility?'exit':'close',code=>{this.closed=true;this.emit('exit',this.completed?.code??code);resolve(code);}));
  this.child.stdout?.resume();this.child.stderr?.resume();
  this.child.once('spawn',()=>{if(this.canceling){this.child.kill();return;}const input={entry,workerData};if(utility)this.child.postMessage(input);else this.child.send(input,error=>{if(error)this.emit('error',error);});});
  this.child.once('error',error=>this.emit('error',utility?Error('The local model utility process failed. Preserve the image and retry.'):error));
  this.child.once('message',message=>{
   if(!message||message.completed!==true||!Number.isInteger(message.code)){this.emit('error',Error('The model worker returned an invalid completion. Cancel it and retry.'));this.terminate().catch(error=>this.emit('error',error));return;}
   this.completed=message;if(message.error)this.emit('error',Error(message.error));if(message.result!==undefined)this.emit('message',message.result);
   this.terminate().catch(error=>this.emit('error',error));
  });
 }
 get pid(){return this.child.pid;}
 async terminate(){
  this.canceling=true;if(this.stopping)return this.stopping;
  this.stopping=stopOwnedProcess(this.child,this.exited,()=>this.closed);
  try{await this.stopping;}finally{this.stopping=null;}
 }
}
module.exports={ModelProcess};
