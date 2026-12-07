const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const manifest=require('../../models/realesrgan-general-x4v3.json');
class Upscale{
 constructor(models){this.models=models;this.active=null;}
 get busy(){return !!this.active||this.models.busy;}
 get recovering(){return !!this.active?.settled;}
 async cleanup(){const operation=this.active;if(!operation?.settled)return;if(operation.retryCleanup)await operation.retryCleanup();await fs.rm(operation.directory,{recursive:true,force:true});if(this.active===operation)this.active=null;}
 async cancel(){if(this.recovering){await this.cleanup();return {requested:true};}if(this.active?.committing)return {requested:false,reason:'Upscaling is finishing its native result. Wait for it before changing the image.'};if(!this.active)return {requested:false};this.active.canceled=true;this.active.controller.abort();return this.active.modelOwner&&this.models.pending===this.active.modelOwner?this.models.cancel():{requested:true};}
 async apply(engine,settings){
  if(this.recovering)await this.cleanup();if(this.active||this.models.busy)throw Error('Finish or cancel the current local upscaling job.');
  if(settings.modelRevision!==manifest.revision)throw Error('Review and explicitly choose the installed Real-ESRGAN revision before applying this operation.');
  const directory=path.join(engine.root,'model-jobs',randomUUID()),operation={canceled:false,committing:false,directory,settled:false,controller:new AbortController()};this.active=operation;
  const check=()=>{if(operation.canceled)throw Error('Local upscaling canceled. Your original remains retained.');};
  let failure;try{
   const input=path.join(directory,'input.f32'),output=path.join(directory,'output.f32'),data={workspace:engine.root,input,output},running=this.models.upscale(data,{prepare:async()=>{operation.verified=true;check();await fs.mkdir(directory,{recursive:true,mode:0o700});const captured=await engine.request('canvas.modelInput',{path:input});check();return {...data,width:captured.width,height:captured.height};}});operation.modelOwner=this.models.pending;
   const result=await running;check();if(result.model!==manifest.id||result.revision!==manifest.revision)throw Error('Keep the exact model revision with this result.');operation.committing=true;
   await engine.request('canvas.modelOutput',{path:output,width:result.width,height:result.height});
   if(result.width!==settings.width||result.height!==settings.height)await engine.request('engine.execute',{command:'image.imageSize',params:{width:settings.width,height:settings.height,resample:'lanczos'}});
   return result;
  }catch(error){if(typeof error.retryCleanup==='function')operation.retryCleanup=error.retryCleanup;failure=!operation.verified&&!operation.canceled&&!(error instanceof AggregateError)?Error('Import the exact optional Real-ESRGAN package in Local models before upscaling: '+error.message,{cause:error}):error;throw failure;}finally{operation.settled=true;try{await this.cleanup();}catch(error){throw new AggregateError([failure,error].filter(Boolean),'Local upscaling cleanup needs recovery. Cancel the model operation to retry cleanup, then retry Photo: '+[failure,error].filter(Boolean).map(e=>e.message).join('; '));}}
 }
}
module.exports={Upscale};
