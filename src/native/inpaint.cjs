const {coverageBinding}=require('../photo-coverage-binding.mjs');
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto'),{decode}=require('fast-png'),{writeAtomicFile,recoverAtomicCleanup}=require('./atomic-file.cjs'),{outputResample}=require('../photo-resample.mjs'),manifest=require('../../models/lama-fp32.json');
class Inpaint{
 constructor({engine,root,store,renderer,files,models}){Object.assign(this,{engine,root,store,renderer,files,models});this.active=null;this.pending=new Map();}
 get busy(){return !!this.active||!!this.pending.size||this.models.busy;}
 get recovering(){return !!this.active?.recovery&&!this.active.cleaning;}
 async removeResult(record){await this.store.remove('imports',record.id);await fs.rm(path.dirname(record.checkpoint),{recursive:true,force:true});}
 async finish(token,keep){const record=this.pending.get(token);if(!record)throw Error('Finish an active local removal preview.');if(!keep)await this.removeResult(record);this.pending.delete(token);return {finished:true};}
 async cleanup(){
  const op=this.active;if(!op?.settled)return;if(op.cleaning)throw Error('Wait for local removal cleanup to finish.');op.cleaning=true;try{
  await recoverAtomicCleanup(op.failure);
  while(op.owned.length){await this.engine.request('doc.close',{index:op.owned.at(-1)});op.owned.pop();}
  if(!op.restored){if(op.previous?.active!==null&&op.previous?.active!==undefined)await this.engine.request('engine.execute',{command:'document.activate',params:{document:op.previous.active}});op.restored=true;}
  if(op.history){await this.store.remove('history',op.history.id);await fs.rm(op.history.checkpoint,{force:true});op.history=null;}
  if(op.discard&&op.result){await this.removeResult(op.result);this.pending.delete(op.token);op.result=null;}
  await fs.rm(op.directory,{recursive:true,force:true});this.active=null;
  }finally{op.cleaning=false;}
 }
 async cancel({keepPreviews=false}={}){if(this.recovering){this.active.discard=true;await this.cleanup();return {requested:true};}if(this.active?.settled||this.active?.committing)return {requested:false,reason:'Local removal is finishing its native preview. Wait for it, then cancel or apply that preview.'};if(this.active)this.active.canceled=true;if(!this.active&&!keepPreviews)for(const token of [...this.pending.keys()])await this.finish(token,false);return this.models.cancel();}
 async prepare({id,graph,selection,modelRevision}){
  if(this.recovering)await this.cleanup();if(this.active||this.pending.size>=8)throw Error('Apply or cancel the current local removal previews before starting another.');
  if(modelRevision!==manifest.revision)throw Error('Explicitly choose the installed pinned LaMa model before local removal.');
  const binding=coverageBinding(selection);if(typeof binding==='object'){const source=await this.files.coverage.png(binding,{sourceHash:binding.sourceHash,width:graph.nativeWidth,height:graph.nativeHeight});selection={source,width:binding.width,height:binding.height};}
  if(!selection||selection.width!==graph.nativeWidth||selection.height!==graph.nativeHeight||typeof selection.source!=='string'||!selection.source.startsWith('data:image/png;base64,')||selection.source.length>24*1024*1024)throw Error('Retain a matching bounded image selection before local removal.');
  const bytes=Buffer.from(selection.source.split(',')[1],'base64');if(bytes.length<33||bytes.readUInt32BE(16)!==selection.width||bytes.readUInt32BE(20)!==selection.height||bytes[24]!==8||bytes[25]!==6)throw Error('Restore the original-size RGBA removal selection.');
  if(!Number.isInteger(selection.width)||!Number.isInteger(selection.height)||selection.width<1||selection.height<1||selection.width>4096||selection.height>4096||selection.width*selection.height>16_000_000)throw Error('Keep the selected image inside the current 4096-side/16-megapixel budget.');
  const mask=decode(bytes);if(mask.channels!==4||mask.depth!==8||mask.width!==selection.width||mask.height!==selection.height)throw Error('Restore matching RGBA removal coverage.');const coverage=Uint8Array.from({length:mask.width*mask.height},(_,i)=>mask.data[i*4+3]);if(!coverage.some(v=>v))throw Error('Choose a nonempty selected area before removal.');
  const token=randomUUID(),op={token,directory:path.join(this.root,'inpaint-jobs',token),owned:[],canceled:false,committing:false,settled:false,discard:false};this.active=op;
  const check=()=>{if(op.canceled)throw Error('Local removal canceled. Your original remains retained.');};let failure;
  try{
   await this.models.verify(this.models.directory()).catch(error=>{throw Error('Explicitly import the pinned optional LaMa package in Local models first: '+error.message);});check();op.previous=await this.engine.request('session.list');check();
   const source=await this.renderer.captureScene({id,graph});op.history=await this.store.read('history',source.id);check();if(typeof binding==='object'&&op.history.sourceHash!==binding.sourceHash)throw Error('Restore removal coverage bound to this exact retained original.');
   await this.files.ensureGraphFonts(graph);const opened=await this.engine.request('doc.open',{path:op.history.checkpoint});op.owned.push(opened.index);check();await fs.mkdir(op.directory,{recursive:true,mode:0o700});
   const input=path.join(op.directory,'input.f32'),maskFile=path.join(op.directory,'mask.u8'),output=path.join(op.directory,'output.f32');await writeAtomicFile(maskFile,coverage);const captured=await this.engine.request('canvas.inpaintInput',{path:input});check();if(captured.width!==mask.width||captured.height!==mask.height)throw Error('Restore original image coordinates before removal.');
   const result=await this.models.inpaint({workspace:this.root,input,mask:maskFile,output,width:captured.width,height:captured.height});check();if(result.model!==manifest.id||result.revision!==manifest.revision)throw Error('Keep the exact pinned removal-model revision with its result.');op.committing=true;
   await this.engine.request('canvas.inpaintOutput',{path:output,mask:maskFile,document:captured.document,roi:result.roi});
   if(graph.crop)await this.engine.request('engine.execute',{command:'image.crop',params:{x:Math.round(graph.crop.x),y:Math.round(graph.crop.y),width:Math.round(graph.crop.w),height:Math.round(graph.crop.h),deleteCroppedPixels:false}});
   const resize=outputResample(graph);if(resize)await this.renderer.resample(this.engine,resize);
   const file=path.join(op.directory,'LaMa removal.pcraft'),saved=await this.engine.request('doc.save',{path:file,format:'pcraft'});if(saved.warnings?.length)throw Error('Review native removal warnings before applying: '+saved.warnings.join('; '));
   const imported=await this.files.import(file);op.result=await this.store.read('imports',imported.nativeSource.id);if(imported.warnings?.length)throw Error('Review removal import warnings before applying: '+imported.warnings.join('; '));
   const provenance={model:result.model,revision:result.revision,roi:result.roi,selectionWidth:mask.width,selectionHeight:mask.height,originalRetained:true};op.result.modelRemoval=provenance;await this.store.write('imports',op.result.id,op.result);this.pending.set(token,op.result);
   return {token,imported:{...imported,modelRemoval:provenance}};
  }catch(error){failure=error;op.failure=error;op.discard=true;throw error;}
  finally{op.settled=true;try{await this.cleanup();}catch(error){op.discard=true;op.recovery=true;throw new AggregateError([failure,error].filter(Boolean),'Local removal cleanup needs recovery. Cancel the LaMa operation to retry cleanup before editing another image: '+[failure,error].filter(Boolean).map(e=>e.message).join('; '));}}
 }
}
module.exports={Inpaint};
