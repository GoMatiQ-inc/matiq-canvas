const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {writeAtomicFile}=require('./atomic-file.cjs');
function validateGraph(graph){
 if(!graph||typeof graph.source!=='string'||!/^data:image\/(png|jpeg|webp);base64,/.test(graph.source))throw Error('Choose an embedded PNG, JPEG or WebP image for the current native workflow.');
 if(graph.source.length>56*1024*1024)throw Error('Use an original image under 40 MiB for this native design workflow.');
 if(graph.cutout)throw Error('A simulated cutout cannot be used as a native mask. Run a qualified local selection model or paint an image mask.');
 if(graph.strokes?.length||graph.pixelLayers?.length||graph.vectorLayers?.length||graph.operations?.length)throw Error('This native slice currently supports exposure layers, painted masks and nondestructive crop. Keep the other edit layers retained until their native integration is qualified.');
 if((graph.opacity??100)!==100||graph.blend&&graph.blend!=='normal')throw Error('Keep image-stack opacity at 100% and Normal for this native slice; the design object retains its own opacity and blend setting.');
 for(const adjustment of graph.adjustments||[]){
  if(adjustment.enabled===false)continue;
  if(adjustment.kind!=='Exposure')throw Error('The '+adjustment.kind+' native adjustment is not qualified yet. Its settings remain retained.');
  if(!Number.isFinite(adjustment.value??0)||Math.abs(adjustment.value??0)>2000)throw Error('Use exposure between -20 and 20 stops.');
  if(!Number.isFinite(adjustment.opacity??100)||(adjustment.opacity??100)<0||(adjustment.opacity??100)>100)throw Error('Use adjustment opacity between 0 and 100.');
 }
 if(graph.crop&&['x','y','w','h'].some(key=>!Number.isFinite(graph.crop[key])||graph.crop[key]<(['w','h'].includes(key)?1:0)))throw Error('Use a crop with finite positive dimensions inside the source image.');
 const strokes=[...(graph.mask||[]),...(graph.adjustments||[]).flatMap(a=>a.mask||[])];
 for(const stroke of strokes){if(stroke.selectionSource)throw Error('Selection-clipped native mask strokes require the next integration slice. Keep this graph and use an unclipped mask for now.');if(!Array.isArray(stroke.points)||!stroke.points.length||stroke.points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))throw Error('Keep the image open and replace the invalid mask stroke.');}
}
class GraphRenderer{
 constructor({engine,root,store}){this.engine=engine;this.root=root;this.store=store;}
 async render({id,graph}){
  if(typeof id!=='string'||!id)throw Error('Use a stable image-session identity before applying Photo.');validateGraph(graph);
  const key=createHash('sha256').update(id).digest('hex'),comma=graph.source.indexOf(','),bytes=Buffer.from(graph.source.slice(comma+1),'base64'),sourceHash=createHash('sha256').update(bytes).digest('hex'),extension=graph.source.slice(11,comma).split(';')[0],source=path.join(this.root,'originals',sourceHash+'.'+extension);
  await writeAtomicFile(source,bytes);
  // Persist the exact requested graph before touching the engine; failed work stays recoverable.
  await this.store.write('graphs',key,{schema:1,id,graph,sourceHash,status:'pending'});
  let document,primaryError;
  try{
   const opened=await this.engine.request('doc.open',{path:source});document=opened.index;if(opened.warnings?.length)throw Error('Review native import warnings before applying Photo: '+opened.warnings.join('; '));if(Math.max(opened.width,opened.height)>4096)throw Error('This native integration currently supports originals up to 4096 pixels per side. The original is retained; larger-image tiling still requires qualification.');
   const execute=(command,params={})=>this.engine.request('engine.execute',{command,params});
   await execute('edit.convertToProfile',{profile:'srgb',intent:'relative',bpc:true});
   await execute('image.mode.bits32');
   const original=await this.engine.request('doc.inspect'),baseLayer=original.activeLayer;
   const paint=async(layer,strokes)=>{if(!strokes?.length)return;await execute('layer.select',{layer});await execute('layer.layerMask.revealAll',{layer});for(const stroke of strokes){const settings=stroke.settings||{};await execute('paint.stroke',{target:'mask',points:stroke.points.map(p=>settings.pressure?[p.x,p.y,p.pressure??1,p.tiltX||0,p.tiltY||0]:[p.x,p.y]),size:stroke.size||24,hardness:(settings.hardness??100)/100,opacity:(stroke.opacity??100)/100,flow:(settings.flow??100)/100,spacing:(settings.spacing??20)/100,color:'#000000',seed:0});}};
   if(graph.maskEnabled!==false)await paint(baseLayer,graph.mask);
   for(const adjustment of graph.adjustments||[]){if(adjustment.enabled===false)continue;const stops=(adjustment.value??0)/100;if(!Number.isFinite(stops)||Math.abs(stops)>20)throw Error('Use exposure between -20 and 20 stops.');const layer=await execute('layer.newAdjustmentLayer.exposure',{exposure:stops,opacity:(adjustment.opacity??100)/100,name:adjustment.kind});await paint(layer.layer,adjustment.mask);}
   if(graph.crop){const c=graph.crop;await execute('image.crop',{x:Math.round(c.x),y:Math.round(c.y),width:Math.round(c.w),height:Math.round(c.h),deleteCroppedPixels:false});}
   const revision=randomUUID(),checkpoint=path.join(this.root,'projects',key,revision+'.pcraft');await fs.mkdir(path.dirname(checkpoint),{recursive:true,mode:0o700});
   const saved=await this.engine.request('doc.save',{path:checkpoint,format:'pcraft'});if(saved.warnings?.length)throw Error('The native checkpoint reported warnings: '+saved.warnings.join('; '));
   const preview=await this.engine.request('canvas.render',{maxSide:4096});
   await this.store.write('graphs',key,{schema:1,id,graph,sourceHash,status:'saved',revision,checkpoint,profile:'sRGB',depth:32});
   return {...preview,nativeProject:{id:key,revision,depth:32,profile:'sRGB',sourceHash}};
  }catch(error){primaryError=error;throw error;}finally{if(document!==undefined)try{await this.engine.request('doc.close',{index:document});}catch(error){if(primaryError)throw new AggregateError([primaryError,error],'Photo processing failed and its native document could not close. Preserve the saved graph and reopen Canvas: '+primaryError.message+'; '+error.message);throw error;}}
 }
}
module.exports={GraphRenderer,validateGraph};
