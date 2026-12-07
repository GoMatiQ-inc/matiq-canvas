const {coverageBinding}=require('../photo-coverage-binding.mjs');
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {decode}=require('fast-png');
const {number}=require('./paint.cjs'),{nativeLayers}=require('./files.cjs'),{writeAtomicFile,recoverAtomicCleanup,atomicCleanupHooks,finishAtomicCleanup}=require('./atomic-file.cjs');
const outputs={'selection':'selection','layer mask':'layerMask','new layer':'newLayer','new layer with mask':'newLayerWithMask','new document':'newDocument','new document with mask':'newDocumentWithMask'};
function refinementSettings(settings={}){
 const key=settings.output??'layer mask',output=Object.hasOwn(outputs,key)?outputs[key]:null;if(!output)throw Error('Choose a supported Select and Mask output.');
 const flag=(key,fallback)=>{const value=settings[key]??fallback;if(typeof value!=='boolean')throw Error('Choose an explicit '+key+' setting.');return value;};
 return {output,radius:number(settings.radius,2,0,100,'edge radius'),smooth:number(settings.smooth,0,0,100,'edge smoothing'),feather:number(settings.feather,0,0,100,'edge feather'),contrast:number(settings.contrast,0,0,100,'edge contrast'),shiftEdge:number(settings.shift,0,-100,100,'edge shift'),decontaminate:flag('decontaminate',false),amount:number(settings.amount,100,0,100,'decontamination amount'),smartRadius:flag('smartRadius',false),sampleAllLayers:flag('sampleAll',true)};
}
class Refinement{
 constructor({engine,root,store,renderer,files}){Object.assign(this,{engine,root,store,renderer,files});this.pending=new Map();}
 async finish(token,keep){const cleanup=this.pending.get(token);if(!cleanup)throw Error('Finish an active Select and Mask result.');if(!keep)await cleanup();this.pending.delete(token);return {finished:true};}
 async prepare({id,graph,selection,target,settings}){
  const params=refinementSettings(settings);if(!target||!['base','native','pixel','vector','adjustment'].includes(target.kind))throw Error('Choose a retained image layer before refining its edges.');
  const binding=coverageBinding(selection);if(typeof binding!=='object'&&(!selection||typeof selection.source!=='string'||!/^data:image\/png;base64,/.test(selection.source)||selection.source.length>24*1024*1024))throw Error('Retain an image selection below 18 MiB before opening Select and Mask.');
  if(this.pending.size>=8)throw Error('Finish the pending Select and Mask results before preparing another.');
  const previous=await this.engine.request('session.list'),owned=[],intermediate=[],token=randomUUID(),stage=path.join(this.root,'refinement-jobs',token),execute=(command,params={})=>this.engine.request('engine.execute',{command,params});let retained,primaryError;
  const removeRecord=async(kind,record)=>{await this.store.remove(kind,record.id);if(kind==='imports')await fs.rm(path.dirname(record.checkpoint),{recursive:true,force:true});else await fs.rm(record.checkpoint,{force:true});};
  try{try{
   const raw=await this.renderer.capture({id:id+':raw',graph,name:'Refinement raw target'}),rawRecord=await this.store.read('history',raw.id);intermediate.push(rawRecord);
   const width=raw.width,height=raw.height,coverageContext={sourceHash:rawRecord.sourceHash,width,height};
   if(typeof binding==='object'){await this.files.coverage.record(binding,coverageContext);if(selection.width!==width||selection.height!==height)throw Error('Restore this selection at the original image dimensions.');}
   else{
    const bytes=Buffer.from(selection.source.split(',')[1],'base64');
   if(bytes.length<33||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.readUInt32BE(16)!==width||bytes.readUInt32BE(20)!==height||bytes[24]!==8||bytes[25]!==6)throw Error('Restore this RGBA selection at the original image dimensions before refining.');
   const mask=decode(bytes);
   if(mask.width!==width||mask.height!==height||mask.channels!==4||mask.depth!==8||selection.width!==width||selection.height!==height)throw Error('Restore this selection at the original image dimensions.');
   }
   const crop=graph.crop?Object.fromEntries(['x','y','w','h'].map(key=>[key,Math.round(graph.crop[key])])):null;if(crop&&(crop.x+crop.w>width||crop.y+crop.h>height))throw Error('Keep refinement inside the retained original image canvas.');
   let sceneRecord;if(params.sampleAllLayers){const scene=await this.renderer.captureScene({id:id+':scene',graph});sceneRecord=await this.store.read('history',scene.id);intermediate.push(sceneRecord);}
   await this.files.ensureGraphFonts(graph);const opened=await this.engine.request('doc.open',{path:rawRecord.checkpoint});owned.push(opened.index);const destination=opened.index,key=target.kind==='base'?'base':target.kind+':'+target.id,layer=rawRecord.layers[key];
   if(!Number.isSafeInteger(layer))throw Error('Restore the selected layer before refining its edges.');
   await execute('layer.new.layerFromBackground',{ifPresent:true,select:false});
   const info=await this.engine.request('doc.inspect'),tree=nativeLayers(info.layers),chosen=tree.find(l=>l.id===layer),states=await this.engine.request('canvas.layerStates');
   if(!chosen)throw Error('Restore the selected native layer before refining its edges.');
   const producesPixels=params.decontaminate||!['selection','layerMask'].includes(params.output);
   if((producesPixels||!params.sampleAllLayers)&&!['Pixel','Background'].includes(chosen.kind))throw Error('Select a pixel layer for a pixel output, decontamination or current-layer sampling.');
   if(params.output!=='selection'||params.decontaminate){let node=chosen;while(node){if(states.find(state=>state.id===node.id)?.locked)throw Error('Unlock '+node.name+' before applying a refinement output.');node=tree.find(parent=>parent.id===node.parent);}}
   const flags=tree.map(l=>({id:l.id,visible:l.visible,opacity:l.opacity,locked:states.find(state=>state.id===l.id)?.locked??false}));
   let proxy;
   if(sceneRecord){
    const scene=await this.engine.request('doc.open',{path:sceneRecord.checkpoint});owned.push(scene.index);await execute('select.allLayers');await execute('layer.groupLayers',{name:'Refinement sampling scene'});await execute('layer.mergeGroup');const merged=(await this.engine.request('doc.inspect')).activeLayer;
    await execute('document.activate',{document:destination});await execute('layer.select',{layer});await execute('document.activate',{document:scene.index});
    const copied=await execute('layer.copyToDocument',{document:destination,layers:[merged],name:'Refinement sampling proxy'});proxy=copied.layers[0];
    const top=(await this.engine.request('doc.inspect')).layers[0].id;if(top!==proxy)await execute('layer.moveTo',{layer:proxy,target:top,position:'above'});
    for(const flag of flags){await execute('layer.setProps',{layer:flag.id,locked:false});await execute('layer.setProps',{layer:flag.id,visible:false});}
    await execute('layer.setProps',{layer,visible:true,opacity:0});
   }
   let loaded;
   if(typeof binding==='object'){if(crop)await execute('image.crop',{x:crop.x,y:crop.y,width:crop.w,height:crop.h,deleteCroppedPixels:false});loaded=await this.files.coverage.load(binding,coverageContext,{crop:crop||undefined});await execute('layer.select',{layer});}
   else{
   const maskFile=path.join(stage,'selection.png');await writeAtomicFile(maskFile,Buffer.from(selection.source.split(',')[1],'base64'));
   await execute('layer.select',{layer:(await this.engine.request('doc.inspect')).layers[0].id});
   const placed=await this.engine.request('doc.place',{path:maskFile});if(placed.scale!==100||placed.bounds.some((n,i)=>n!==[0,0,width,height][i]))throw Error('Load an unscaled refinement selection at its original dimensions.');
   await execute('layer.setProps',{layer:placed.layer,visible:false});
   if(crop)await execute('image.crop',{x:crop.x,y:crop.y,width:crop.w,height:crop.h,deleteCroppedPixels:false});
   loaded=await execute('select.loadSelection',{channel:'transparency',layer:placed.layer});await execute('layer.delete',{layer:placed.layer});await execute('layer.select',{layer});
   }
   const temporaryMask=!loaded.selected&&!chosen.hasMask;if(temporaryMask)await execute('layer.layerMask.revealAll',{layer});
   // An explicitly empty selection must not fall back to the layer's existing mask.
   const result=await execute('select.refineEdge',{...params,...(!loaded.selected?{edits:[{tool:'clear'}]}:{})});
   const selectionChannel=crop&&result.output==='selection'&&result.selected?'Canvas refinement '+token:null;if(selectionChannel)await execute('select.saveSelection',{name:selectionChannel,channel:'new',operation:'new'});
   if(result.document!==undefined){owned.push(result.document);await execute('document.activate',{document:destination});}
   if(proxy!==undefined)await execute('layer.delete',{layer:proxy});
   if(temporaryMask&&result.output!=='layerMask')await execute('layer.layerMask.delete',{layer});
   for(const flag of flags)await execute('layer.setProps',{layer:flag.id,visible:flag.id===layer&&result.output.startsWith('newLayer')?false:flag.visible,opacity:flag.opacity,locked:flag.locked});
   if(result.document!==undefined)await execute('document.activate',{document:result.document});
   else if(crop){await execute('image.crop',{x:-crop.x,y:-crop.y,width,height,deleteCroppedPixels:false});if(selectionChannel){await execute('select.loadSelection',{channel:selectionChannel});await execute('channel.delete',{channel:selectionChannel});}}
   const resultInfo=await this.engine.request('doc.inspect'),resultLayer=result.layer??layer;
   const coverage=async(channel,sourceLayer)=>{
    if(channel)await execute('select.loadSelection',{channel,layer:sourceLayer});
    const selected=(await this.engine.request('doc.inspect')).hasSelection;await execute('layer.select',{layer:(await this.engine.request('doc.inspect')).layers[0].id});const white=await execute('layer.new.layer',{name:'Refinement coverage preview'}),top=(await this.engine.request('doc.inspect')).layers[0].id;
    if(top!==white.layer)await execute('layer.moveTo',{layer:white.layer,target:top,position:'above'});
    for(const item of (await this.engine.request('doc.inspect')).layers)if(item.id!==white.layer)await execute('layer.setProps',{layer:item.id,visible:false});
    if(selected)await execute('edit.fill',{layer:white.layer,contents:'white',opacity:100,mode:'normal'});
    const frame=await this.engine.request('canvas.render',{maxSide:channel?256:4096});return {...frame,empty:!selected};
   };
   if(result.output==='selection'){const selected=await coverage();this.pending.set(token,async()=>{});return {output:result.output,token,selection:selected};}
   const resultState=(await this.engine.request('canvas.layerStates')).find(item=>item.id===resultLayer),maskState=resultState?.mask;
   if(result.output.startsWith('newDocument')){
    const file=path.join(stage,'Refined photo.pcraft'),saved=await this.engine.request('doc.save',{path:file,format:'pcraft'});if(saved.warnings?.length)throw Error('Review refined document warnings before applying: '+saved.warnings.join('; '));
    const imported=await this.files.import(file);retained={kind:'imports',record:await this.store.read('imports',imported.nativeSource.id)};if(imported.warnings.length)throw Error('Review refined import warnings before applying: '+imported.warnings.join('; '));
    this.pending.set(token,()=>removeRecord(retained.kind,retained.record));return {output:result.output,token,imported};
   }
   const recordId=randomUUID(),checkpoint=path.join(this.root,'history',recordId+'.pcraft'),saved=await this.engine.request('doc.save',{path:checkpoint,format:'pcraft'});if(saved.warnings?.length)throw Error('Review refinement checkpoint warnings before applying: '+saved.warnings.join('; '));
   const record={schema:1,kind:'history',id:recordId,name:'Refined '+chosen.name,createdAt:new Date().toISOString(),width:resultInfo.width,height:resultInfo.height,depth:resultInfo.depth,sourceHash:rawRecord.sourceHash,checkpoint,layers:{result:resultLayer}};retained={kind:'history',record};await this.store.write('history',record.id,record);
   const reference={id:record.id,layer:'result',sourceHash:record.sourceHash,blend:resultState?.blend},maskPreview=maskState?await coverage('mask',resultLayer):null;
   let preview;if(result.output!=='layerMask'){
    // Read raw pixels from an isolated copy; the retained checkpoint keeps the editable mask.
    await execute('document.activate',{document:destination});const copy=await execute('layer.duplicate',{layer:resultLayer,document:'new'});const index=copy.document??(await this.engine.request('session.list')).active;owned.push(index);const active=(await this.engine.request('doc.inspect')).activeLayer;
    if(maskState)await execute('layer.layerMask.enabled',{layer:active,enabled:false});await execute('layer.setProps',{layer:active,visible:true,opacity:1});preview=await this.engine.request('canvas.render',{maxSide:256});
   }
   this.pending.set(token,()=>removeRecord(retained.kind,retained.record));return {output:result.output,token,reference,mask:maskState?{...maskState,preview:maskPreview}:null,...(preview?{preview}:{}),name:record.name};
  }catch(error){primaryError=error;throw error;}
  finally{
   await finishAtomicCleanup(primaryError,async()=>{
   // Close native documents before removing files they may still reference.
   const errors=[];
   for(const index of [...new Set(owned)].sort((a,b)=>b-a))try{await this.engine.request('doc.close',{index});owned.splice(owned.indexOf(index),1);}catch(error){errors.push(error);}
   if(previous.active!==null&&previous.active!==undefined)try{await execute('document.activate',{document:previous.active});}catch(error){errors.push(error);}
   for(const record of [...intermediate])try{await removeRecord('history',record);intermediate.splice(intermediate.indexOf(record),1);}catch(error){errors.push(error);}
   if(errors.some(error=>atomicCleanupHooks(error).length))throw new AggregateError(errors,'Finish refinement cleanup before editing another photo. Preserve the current work.');
   try{await fs.rm(stage,{recursive:true,force:true});}catch(error){errors.push(error);}
   if(errors.length)throw new AggregateError(errors,'Finish refinement cleanup before editing another photo. Preserve the current work.');
   });
  }}catch(error){
   try{await recoverAtomicCleanup(error);}catch(cleanupError){throw new AggregateError([error,cleanupError],'Retain refinement ownership until atomic cleanup succeeds.');}
   this.pending.delete(token);
   if(retained)try{await removeRecord(retained.kind,retained.record);}catch(cleanupError){throw new AggregateError([error,cleanupError],'Remove the failed refinement result before continuing. Preserve the current work.');}
   throw error;
  }
 }
}
module.exports={Refinement,refinementSettings};
