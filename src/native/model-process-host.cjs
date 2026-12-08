const {Worker}=require('node:worker_threads');
const utility=!!process.parentPort;
if(!utility)process.once('disconnect',()=>process.kill(process.pid,'SIGKILL'));
const receive=utility?fn=>process.parentPort.once('message',event=>fn(event.data)):fn=>process.once('message',fn);
receive(({entry,workerData})=>{
 let result,error;
 const worker=new Worker(entry,{workerData});
 worker.once('message',value=>{result=value;});worker.once('error',failure=>{error=failure.message;});
 worker.once('exit',code=>{
  const message={completed:true,code,result,error};
  // The owner confirms process shutdown after receiving the completed worker result.
  if(utility)process.parentPort.postMessage(message);else process.send(message,failure=>{if(failure)process.exitCode=1;});
 });
});
