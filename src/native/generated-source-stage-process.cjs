const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const decimal=value=>typeof value==='string'&&/^(0|[1-9][0-9]*)$/.test(value);
function validate(value,pid){
 if(!Number.isSafeInteger(pid)||pid<1||pid>2147483647||!value||value.pid!==pid||!UUID.test(value.bootId||''))throw Error('Retain the stage until an exact process-birth response is available.');
 if(value.status==='absent')return value;
 if(value.status!=='present'||!decimal(value.startSeconds)||!decimal(value.startMicroseconds)||BigInt(value.startSeconds)===0n||BigInt(value.startMicroseconds)>999999n)throw Error('Retain the stage: its process-birth response is incomplete.');
 return value;
}
function darwinProcessProvider(engine){
 if(typeof engine?.request!=='function')throw Error('Connect the qualified native process-birth reader before source recovery.');
 const query=async pid=>validate(await engine.request('canvas.processBirth',{pid}),pid);
 return {
  identity:async pid=>{const value=await query(pid);if(value.status!=='present')throw Error('Retain the source owner: its process exited before the durable witness.');return {platform:'darwin',pid,bootId:value.bootId,startSeconds:value.startSeconds,startMicroseconds:value.startMicroseconds};},
  gone:async witness=>{
   if(witness?.platform!=='darwin')throw Error('Recover only a stage with an exact Darwin process-birth witness.');
   validate({...witness,status:'present'},witness.pid);
   const value=await query(witness.pid);
   return value.bootId!==witness.bootId||value.status==='absent'||value.startSeconds!==witness.startSeconds||value.startMicroseconds!==witness.startMicroseconds;
  }
 };
}

function windowsProcessProvider(engine){
 if(typeof engine?.request!=='function')throw Error('Connect the native exact Windows process-birth reader before source recovery.');
 const validateWindows=(value,pid)=>{
  if(!Number.isSafeInteger(pid)||pid<1||pid>2147483647||!value||value.pid!==pid||!UUID.test(value.bootId||''))throw Error('Retain the stage until an exact Windows process and boot GUID response is available.');
  if(value.status==='absent')return value;
  if(value.status!=='present'||!decimal(value.creationTicks)||BigInt(value.creationTicks)===0n||BigInt(value.creationTicks)>18446744073709551615n)throw Error('Retain the stage: exact Windows creation FILETIME ticks are missing or malformed.');
  return value;
 };
 const query=async pid=>validateWindows(await engine.request('canvas.processBirth',{pid}),pid);
 return {
  identity:async pid=>{const value=await query(pid);if(value.status!=='present')throw Error('Retain the Windows source owner: its exact process exited before the durable witness.');return {platform:'win32',pid,bootId:value.bootId,creationTicks:value.creationTicks};},
  gone:async witness=>{
   if(witness?.platform!=='win32')throw Error('Recover only a stage with an exact Windows process-birth witness.');
   validateWindows({...witness,status:'present'},witness.pid);
   const value=await query(witness.pid);
   return value.bootId!==witness.bootId||value.status==='absent'||value.creationTicks!==witness.creationTicks;
  }
 };
}
module.exports={darwinProcessProvider,windowsProcessProvider};
