const {validateSubtreeFilters}=require('./subtree-filters.cjs');
const {nativeLayers,fileDocumentOwner,confirmFileDocument,closeFileDocument}=require('./files.cjs');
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

async function copyRetainedSubtree({engine,jobs,store,root,sourceHash,width,height},reference,{original,metadata,independent=false}){
 const {subtreeReference,subtreeMetadata}=require('../photo-subtree-copy.mjs'),{checkpointHash}=require('./subtree-context.cjs');
 const ref=subtreeReference(reference),record=await store.read('history',ref.id);subtreeMetadata(metadata);if(independent&&(metadata.members.length!==1||metadata.members[0].kind!=='Smart Object'))throw Error('Retain one immutable Smart root before restoring independent contents.');
 if(!record||record.kind!=='subtree'||record.sourceHash!==sourceHash||ref.sourceHash!==sourceHash||record.checkpointHash!==ref.checkpointHash||record.contextHash!==ref.contextHash||record.width!==width||record.height!==height||JSON.stringify(record.copyMetadata)!==JSON.stringify(metadata))throw Error('Restore the exact content-bound editable subtree before copying it.');
 await checkpointHash(root,record.checkpoint,ref.checkpointHash,{store,id:ref.id,jobs});
 const previous=await engine.request('session.list'),destination=previous.active,execute=(command,params={})=>engine.request('engine.execute',{command,params});if(!Number.isInteger(destination)||destination!==previous.documents.length-1||!Number.isSafeInteger(original))throw Error('Open one owned destination photo before copying its retained subtree.');
 let source,token,primary;const owner=fileDocumentOwner(engine,previous);
 const cleanup=async()=>{
  if(await jobs?.skipNativeCleanup()){token=undefined;return;}
  if(engine.child!==owner.child)throw Error('Preserve the staged subtree copy until its exact native worker is reconciled.');
  if(token!==undefined){const result=await engine.request('canvas.smartObjectAction',{action:'cancel-subtree-copy',token});if(result?.released!==true)throw Error('Release the exact staged copy receipt before closing its retained source.');token=undefined;}
  await closeFileDocument(engine,owner,primary);
 };
 jobs?.track(cleanup,cleanup);
 try{
  await execute('select.deselectLayers');
  source=await engine.request('doc.open',{path:record.checkpoint});await confirmFileDocument(engine,owner,source);if(source.index!==destination+1||source.warnings?.length||source.width!==width||source.height!==height)throw Error('Restore a compatible editable subtree checkpoint at its original dimensions.');
  await checkpointHash(root,record.checkpoint,ref.checkpointHash,{store,id:ref.id,jobs});
  const info=await engine.request('doc.inspect'),all=nativeLayers(info.layers),selected=all.find(row=>row.id===record.layers[ref.layer]),tree=selected&&nativeLayers([selected]);
  if(!selected||!['Group','Smart Object'].includes(selected.kind)||tree.length!==metadata.members.length)throw Error('Restore every native member of this copied subtree.');
  validateSubtreeFilters(record,tree);
  const ids=new Set();for(const [index,row]of metadata.members.entries()){
   const item=tree[index],id=record.layers[row.key];if(!Number.isSafeInteger(id)||ids.has(id)||item.id!==id||item.kind!==row.kind||item.name!==row.name||index&&item.parent!==record.layers[row.parent])throw Error('Restore matching native identities, kinds and parents for every copied subtree member.');ids.add(id);
  }
  await execute('layer.select',{layer:selected.id});
  const staged=await engine.request('canvas.smartObjectAction',{action:'stage-subtree-copy',source:source.index,destination,layer:selected.id,original,checkpointHash:ref.checkpointHash,contextHash:ref.contextHash,...(independent?{independent:true}:{})});token=staged.token;
  if(!Number.isSafeInteger(token)||staged.members!==tree.length)throw Error('Restore the staged native subtree receipt before copying.');
  const copied=await execute('layer.copyToDocument',{document:destination,layers:[selected.id]});if(!Array.isArray(copied.layers)||copied.layers.length!==1)throw Error('Retain one unique copied native group.');
  const copy=copied.layers[0];await engine.request('canvas.smartObjectAction',{action:'bind-subtree-copy',token,layer:copy,checkpointHash:ref.checkpointHash,contextHash:ref.contextHash});token=undefined;
  const result=nativeLayers((await engine.request('doc.inspect')).layers).find(row=>row.id===copy),members=result&&nativeLayers([result]);if(!members||members.length!==metadata.members.length)throw Error('Preserve every editable member of the copied subtree.');
  const layers=new Map();for(const [index,member]of metadata.members.entries()){if(members[index].kind!==member.kind)throw Error('Preserve each copied native member kind.');layers.set(member.key,members[index].id);}
  return {root:copy,layers};
 }catch(error){primary=error;throw error;}
 finally{
  try{await cleanup();jobs?.forget(cleanup);}catch(error){if(jobs?.active)jobs.active.nativeCleanupFailed=true;const failure=new AggregateError([primary,error].filter(Boolean),'Native subtree restoration failed to close its exact source or release its receipt. Preserve the photo before retrying.');failure.retryCleanup=cleanup;throw failure;}
 }
}

module.exports={layerReference,copyRetainedLayer,copyRetainedSubtree};
