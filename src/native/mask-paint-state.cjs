async function recoverMaskPaintState(pending){for(const cleanup of pending||[])await cleanup();}
async function withMaskPaintState({engine,jobs,pending},operation,dispatch){
 if(!operation.brushState&&!operation.maskForeground)return dispatch();
 const native=jobs?.native||engine,child=native.child,generation=native.jobGeneration,job=jobs?.active;
 if(!child)throw Error('Restore the current native mask-paint worker before changing its brush state.');
 const owned=()=>{if(native.child!==child||native.jobGeneration!==generation||jobs&&jobs.native!==native)throw Error('Restore the original mask-paint worker and generation before recovering its brush or colour state.');};
 const execute=(command,params={})=>native.request('engine.execute',{command,params});
 owned();const brush=operation.brushState?await execute('brush.get'):null,colors=operation.maskForeground?await native.request('session.list'):null;owned();
 let brushPending=false,colorsPending=false,closed=false,running=true,done=false,tail=Promise.resolve();
 const onClose=()=>{closed=true;};child.once('close',onClose);
 const release=()=>{done=true;pending.delete(retry);job?.rollback.delete(retry);child.removeListener('close',onClose);};
 const cleanup=async()=>{
  if(done)return;if(running)throw Error('Wait for the current mask stroke to settle before recovering its tool state.');
  if(closed){release();return;}
  owned();const errors=[];
  if(brushPending)try{await execute('tools.setBrush',{reset:true,...brush});owned();brushPending=false;}catch(error){errors.push(error);}
  if(colorsPending)try{await execute('tools.setColors',{foreground:colors.foreground,background:colors.background});owned();colorsPending=false;}catch(error){errors.push(error);}
  if(errors.length)throw new AggregateError(errors,'Mask-paint tool state is still owned by its original worker. Retry recovery before processing another image.');
  release();
 };
 const retry=()=>{const result=tail.then(cleanup,cleanup).catch(error=>{error.retryCleanup=retry;throw error;});tail=result.catch(()=>{});return result;};
 pending.add(retry);job?.rollback.set(retry,retry);let primary;
 try{
  jobs?.check();owned();if(operation.brushState){brushPending=true;if(operation.brushPreset){await execute('tools.setBrush',{reset:true});owned();await execute('tools.setBrush',{preset:operation.brushPreset,brush:operation.brushState});}else await execute('tools.setBrush',{reset:true,...operation.brushState});}
  jobs?.check();owned();if(operation.maskForeground){colorsPending=true;await execute('tools.setColors',{foreground:operation.maskForeground});}
  jobs?.check();owned();return await dispatch();
 }catch(error){primary=error;throw error;}
 finally{
  running=false;
  try{await retry();}
  catch(error){const failure=new AggregateError([primary,error].filter(Boolean),'Mask painting could not restore its native brush or colour state. Preserve the graph and retry recovery.');failure.retryCleanup=retry;throw failure;}
 }
}
module.exports={recoverMaskPaintState,withMaskPaintState};
