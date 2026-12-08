// Test-only delivery gates: invoke the actual listener first and retain its exact completed reply.
function createCompletedModelReplies({timeoutMs=120000}={}){
 const slots=new Map(),trace=[];
 function classify(channel,args){
  if(channel!=='com.matiq.canvas:request')return null;
  const [name,value]=args;
  if(name==='model-select')return 'sam';
  if(name==='model-depth')return 'depth';
  if(name==='model-state'&&value?.model==='depth')return 'depth-state';
  if(name==='photo'&&value?.action==='prepare-inpaint')return 'lama';
  if(name==='photo'&&value?.action==='preview-graph'&&value.graph?.operations?.some(o=>o.enabled!==false&&o.label==='Image size and resampling'&&o.settings?.method==='Real-ESRGAN'))return 'upscale';
  return null;
 }
 function release(kind){
  const slot=slots.get(kind);if(!slot)return;
  clearTimeout(slot.timer);slot.released=true;slot.resume?.();slots.delete(kind);
 }
 return {
  arm(kind){
   if(!['sam','depth','depth-state','lama','upscale'].includes(kind)||slots.has(kind))throw Error('Release the existing owned model reply before arming one exact supported kind.');
   const slot={kind,started:false,completed:false,released:false,expired:false};
   slot.timer=setTimeout(()=>{slot.expired=true;trace.push({kind,event:'expired'});release(kind);},timeoutMs);
   slots.set(kind,slot);
  },
  status(kind){const slot=slots.get(kind);return slot?{started:slot.started,completed:slot.completed,expired:slot.expired}:null;},
  release,
  releaseChecked(kind){
   try{if(trace.some(row=>row.kind===kind&&row.event==='expired'))throw Error('The owned '+kind+' completed-reply gate expired; do not claim controlled late-delivery coverage.');}
   finally{release(kind);}
  },
  releaseAll(){for(const kind of [...slots.keys()])release(kind);},
  trace(){return trace.map(row=>({...row}));},
  async deliver(channel,args,listener){
   const kind=classify(channel,args),slot=slots.get(kind);
   if(!slot||slot.started)return listener();
   slot.started=true;trace.push({kind,event:'started'});
   let result;
   try{result=await listener();}catch(error){trace.push({kind,event:'listener-failed'});release(kind);throw error;}
   slot.completed=true;
   trace.push({kind,event:'completed',...(kind==='upscale'?{width:result.width,height:result.height}:{})});
   if(!slot.released)await new Promise(resolve=>{slot.resume=resolve;});
   trace.push({kind,event:'delivered'});
   return result;
  }
 };
}
module.exports={createCompletedModelReplies};
