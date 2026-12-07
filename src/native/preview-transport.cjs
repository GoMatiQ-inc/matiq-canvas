const {randomUUID,createHash}=require('node:crypto');
const MAX_BYTES=20*1024*1024,CHUNK_BYTES=512*1024;
function displayPreview(params){const side=params?.maxSide??2048;return Number.isSafeInteger(side)&&side>=1&&side<=2048&&params?.jpeg==null&&params?.avif==null;}
async function renderPreview(engine,params){
 await engine.start();
 if(engine.previewLease)throw Error('Finish the owned native display preview before requesting another.');
 const owner={token:randomUUID(),child:engine.child,generation:engine.jobGeneration??0,exited:engine.exited,closed:engine.closed===true};
 if(!owner.child)throw Error('Start the owned native preview worker before rendering.');
 const closed=()=>{owner.closed=true;};owner.child.once('close',closed);engine.previewLease=owner;
 const same=()=>engine.child===owner.child&&(engine.jobGeneration??0)===owner.generation;
 const recover=async()=>{
  if(owner.closed){if(engine.previewLease===owner)engine.previewLease=null;owner.child.removeListener('close',closed);return;}
  if(!same())throw Error('Preserve the original preview worker until its owned lease or confirmed exit can be recovered.');
  if(engine.failure){
   let timer;try{await Promise.race([owner.exited,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Wait for the original preview worker to exit before releasing its encoded lease.')),5000);})]);}finally{clearTimeout(timer);}
   owner.closed=true;
  }else{const reply=await engine.requestRaw('canvas.finishPreview',{token:owner.token});if(reply?.finished!==true)throw Error('Confirm the exact native preview lease was released before another render.');}
  if(engine.previewLease===owner)engine.previewLease=null;owner.child.removeListener('close',closed);
 };
 let failure,result;
 try{
  const metadata=await engine.requestRaw('canvas.beginPreview',{token:owner.token,render:params});
  if(!same()||owner.closed)throw same()&&engine.failure?engine.failure:Error('Discard a preview from a replaced or stopped native worker.');
  const size=metadata?.encodedBytes;
  if(metadata.previewToken!==owner.token||metadata.mime!=='image/png'||!Number.isSafeInteger(size)||size<33||size>MAX_BYTES||!/^[a-f0-9]{64}$/.test(metadata.sha256||'')||![metadata.width,metadata.height].every(v=>Number.isInteger(v)&&v>0&&v<=2048))throw Error('Restore bounded PNG display metadata before accepting native preview bytes.');
  const bytes=Buffer.alloc(size);let offset=0;
  while(offset<size){
   const chunk=await engine.requestRaw('canvas.previewChunk',{token:owner.token,offset});
   if(!same()||owner.closed)throw same()&&engine.failure?engine.failure:Error('Discard late preview bytes from the original native worker.');
   if(chunk?.offset!==offset||typeof chunk.base64!=='string')throw Error('Restore the exact native preview chunk order.');
   const decoded=Buffer.from(chunk.base64,'base64'),expected=Math.min(CHUNK_BYTES,size-offset);
   if(decoded.length!==expected||decoded.toString('base64')!==chunk.base64)throw Error('Restore complete canonical native preview chunk bytes.');
   decoded.copy(bytes,offset);offset+=decoded.length;
  }
  if(createHash('sha256').update(bytes).digest('hex')!==metadata.sha256||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString('ascii',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==metadata.width||bytes.readUInt32BE(20)!==metadata.height||bytes[24]!==8||![2,6].includes(bytes[25]))throw Error('Reject the changed native PNG: retain its exact SHA-256, eight-bit geometry and encoded byte count.');
  const {previewToken,encodedBytes,sha256,...data}=metadata;result={...data,base64:bytes.toString('base64')};
 }catch(error){failure=error;}
 try{await recover();}catch(error){const cleanup=new AggregateError([failure,error].filter(Boolean),'Native display preview cleanup needs recovery. Preserve its original worker and retry its exact lease cleanup.');cleanup.retryCleanup=recover;throw cleanup;}
 if(failure)throw failure;
 engine.renderInfo=result.rendering||null;return result;
}
module.exports={renderPreview,displayPreview,MAX_BYTES,CHUNK_BYTES};
