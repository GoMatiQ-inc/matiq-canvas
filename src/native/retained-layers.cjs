const {nativeLayers}=require('./files.cjs');
const {nativePreviewSource}=require('../project-native-refs.mjs');
function layerReference(ref){
 if(!ref||typeof ref.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(ref.id)||typeof ref.layer!=='string'||!/^[-a-zA-Z0-9_:]{1,120}$/.test(ref.layer))throw Error('Restore a valid retained native layer reference.');
 nativePreviewSource(ref);return ref;
}
async function copyRetainedLayer({engine,store,sourceHash,width,height,profile,depth},reference,maskTarget,{smart=false}={}){
 if(smart&&maskTarget!==undefined)throw Error('Keep smart-object copying separate from mask sampling.');
 const ref=layerReference(reference),record=await store.read('history',ref.id),sourceLayer=record?.layers?.[ref.layer];
 if(!record||record.kind!=='history'||record.sourceHash!==sourceHash||record.width!==width||record.height!==height||!Number.isSafeInteger(sourceLayer))throw Error('Restore the matching retained refinement source before editing this layer.');
 const previous=await engine.request('session.list'),destination=previous.active,execute=(command,params={})=>engine.request('engine.execute',{command,params});if(!Number.isInteger(destination))throw Error('Open the destination photo before restoring its native layer.');let source,copy,primaryError;
 try{
  source=await engine.request('doc.open',{path:record.checkpoint});if(source.warnings?.length||source.width!==width||source.height!==height)throw Error('Restore a compatible refinement checkpoint at the original image dimensions.');
  if(maskTarget===undefined)await engine.request('canvas.convertRgbProfile',{profile,depth});
  const item=nativeLayers((await engine.request('doc.inspect')).layers).find(layer=>layer.id===sourceLayer);if(!item||maskTarget===undefined&&!(smart?item.kind==='Smart Object':['Pixel','Background'].includes(item.kind))||maskTarget!==undefined&&!item.hasMask)throw Error('Restore the retained layer kind required by this operation.');
  const copied=await execute('layer.copyToDocument',{document:destination,layers:[sourceLayer]});if(!Array.isArray(copied.layers)||copied.layers.length!==1)throw Error('The retained layer did not return a unique native identity.');copy=copied.layers[0];
  for(const item of nativeLayers([nativeLayers((await engine.request('doc.inspect')).layers).find(layer=>layer.id===copy)]))await execute('layer.setProps',{layer:item.id,locked:false});
  if(maskTarget!==undefined){await execute('layer.layerMask.moveTo',{layer:copy,to:maskTarget,replace:true});await execute('layer.delete',{layer:copy});copy=undefined;await execute('layer.select',{layer:maskTarget});return maskTarget;}
  if(smart){await execute('layer.select',{layer:copy});const original=copy,result=await engine.request('canvas.smartObjectAction',{layer:copy,action:'independent-copy'});if(!Number.isSafeInteger(result.layer)||result.layer===original)throw Error('The independent smart-object copy did not return a new native identity.');copy=result.layer;await execute('layer.delete',{layer:original});return copy;}
  if(item.hasMask)await execute('layer.layerMask.delete',{layer:copy});
  return copy;
 }catch(error){primaryError=error;if(copy!==undefined)try{await execute('document.activate',{document:destination});await execute('layer.delete',{layer:copy});}catch(cleanup){throw new AggregateError([error,cleanup],'Retained layer restoration failed and temporary layer cleanup needs recovery.');}throw error;}
 finally{if(source)try{await engine.request('doc.close',{index:source.index});await execute('document.activate',{document:destination});}catch(cleanup){if(primaryError)throw new AggregateError([primaryError,cleanup],'Retained layer restoration failed and its source document could not close.');throw cleanup;}}
}
module.exports={layerReference,copyRetainedLayer};
