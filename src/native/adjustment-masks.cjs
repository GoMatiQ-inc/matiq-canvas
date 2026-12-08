const {adjustmentMaskReference,adjustmentMaskRecord}=require('../photo-adjustment-mask-source.mjs');
const {subtreeMetadata}=require('../photo-subtree-copy.mjs');
const {nativeLayers}=require('./files.cjs');
const {checkpointHash}=require('./subtree-context.cjs');
const identity=state=>JSON.stringify(state.documents.map(({index,name,path,width,height})=>({index,name,path,width,height})));
async function ownedMaskDocument(engine,jobs,open,operation,savedPath){
 const before=await engine.request('session.list'),execute=(command,params={})=>engine.request('engine.execute',{command,params});let index,name,primary,closed=false;
 const cleanup=async()=>{if(closed||await jobs?.skipNativeCleanup()){closed=true;return;}const now=await engine.request('session.list');if(identity(now)===identity(before)){closed=true;return;}if(index===undefined||now.documents.length!==before.documents.length+1||index!==before.documents.length||(now.documents[index]?.name!==name&&(!savedPath?.()||now.documents[index]?.path!==savedPath()))||identity({documents:now.documents.slice(0,-1)})!==identity(before))throw Error('Restore the exact owned Adjustment mask document before retrying cleanup.');await engine.request('doc.close',{index});if(Number.isInteger(before.active))await execute('document.activate',{document:before.active});closed=true;};
 jobs?.track(cleanup,cleanup);
 try{const opened=await open();index=opened.index??opened.document;const now=await engine.request('session.list');name=now.documents[index]?.name;if(index!==before.documents.length||now.documents.length!==index+1||!name)throw Error('Append one owned Adjustment mask document before reading its masks.');return await operation(opened);}
 catch(error){primary=error;throw error;}
 finally{try{await cleanup();jobs?.forget(cleanup);}catch(error){if(jobs?.active)jobs.active.nativeCleanupFailed=true;const failure=new AggregateError([primary,error].filter(Boolean),'Adjustment mask cleanup needs recovery. Preserve its owned checkpoint and retry cleanup before editing.');failure.retryCleanup=cleanup;throw failure;}}
}
async function captureAdjustmentMasks({engine,jobs,source,width,height,depth,profile,member,save}){
 const execute=(command,params={})=>engine.request('engine.execute',{command,params}),before=await engine.request('session.list'),info=await engine.request('doc.inspect'),row=nativeLayers(info.layers).find(row=>row.id===source);
 if(!row||row.kind!=='Adjustment'||!row.hasMask&&!row.hasVectorMask)throw Error('Capture an existing native Adjustment with a pixel or vector mask.');
 let savedPath;const sourceState=(await engine.request('canvas.layerStates')).find(state=>state.id===source);
 if(!sourceState)throw Error('Restore the exact Adjustment appearance before copying its masks.');
 return ownedMaskDocument(engine,jobs,()=>engine.request('doc.new',{name:'Immutable Adjustment masks',width,height,depth,mode:'rgb',background:'transparent'}),async opened=>{
  const blank=(await engine.request('doc.inspect')).activeLayer;await engine.request('canvas.convertRgbProfile',{profile,depth});
  const copied=await execute('layer.copyToDocument',{source:before.active,document:opened.document,layers:[source]});
  if(copied.layers?.length!==1)throw Error('Capture exactly one Adjustment mask member.');
  const copiedId=copied.layers[0];await execute('layer.delete',{layer:blank});await execute('layer.setProps',{layer:copiedId,locked:false});await execute('layer.select',{layer:copiedId});const grouped=await execute('layer.groupLayers',{name:'Immutable Adjustment masks',mode:'normal'});await execute('layer.setProps',{layer:copiedId,locked:sourceState.locked===true});
  const all=nativeLayers((await engine.request('doc.inspect')).layers),states=new Map((await engine.request('canvas.layerStates')).map(state=>[state.id,state]));
  if(all.length!==2||all[0].id!==grouped.layer||all[0].kind!=='Group'||all[1].id!==copiedId||all[1].kind!=='Adjustment')throw Error('Retain only the mask Group and its declared Adjustment member.');
  const root='native:'+grouped.layer,keys=[root,member],metadata=subtreeMetadata({version:1,root,members:all.map((item,index)=>{const state=states.get(item.id);if(!state)throw Error('Restore captured Adjustment mask properties.');return {key:keys[index],parent:index?root:null,kind:item.kind,name:item.name,depth:index,visible:item.visible,opacity:item.opacity,locked:state.locked===true,blend:state.blend,hasMask:item.hasMask===true,hasVectorMask:item.hasVectorMask===true,maskEnabled:state.mask?.enabled!==false,maskLinked:state.mask?.linked!==false,bounds:state.bounds};})});
  const captured=await save(metadata,new Map([[root,grouped.layer],[member,copiedId]]));savedPath=captured.checkpoint;return {...captured,metadata,pixel:row.hasMask===true,vector:row.hasVectorMask===true};
 },()=>savedPath);
}
function validateAdjustmentMaskTree(reference,record,layers,states){
 const ref=adjustmentMaskReference(reference);adjustmentMaskRecord(ref,record);const all=nativeLayers(layers),metadata=record.copyMetadata.members;
 if(all.length!==2)throw Error('Retain only the declared mask Group and Adjustment in this checkpoint.');
 for(const [index,item]of all.entries()){const member=metadata[index],state=states.find(row=>row.id===item.id);if(item.id!==record.layers[member.key]||item.kind!==member.kind||item.name!==member.name||index&&item.parent!==all[0].id||!!item.hasMask!==member.hasMask||!!item.hasVectorMask!==member.hasVectorMask||!state||state.mask?.enabled!==false!==member.maskEnabled||state.mask?.linked!==false!==member.maskLinked)throw Error('Restore native mask identities and properties matching their immutable checkpoint.');}
}
async function inspectAdjustmentMaskSource(engine,record,reference){
 adjustmentMaskRecord(reference,record);
 return ownedMaskDocument(engine,null,()=>engine.request('doc.open',{path:record.checkpoint}),async opened=>{if(opened.warnings?.length||opened.width!==record.width||opened.height!==record.height)throw Error('Restore the original Adjustment mask canvas before inspecting it.');validateAdjustmentMaskTree(reference,record,(await engine.request('doc.inspect')).layers,await engine.request('canvas.layerStates'));},()=>record.checkpoint);
}
async function restoreAdjustmentMasks({engine,jobs,store,root,sourceHash,width,height},reference,target){
 const ref=adjustmentMaskReference(reference),record=await store.read('history',ref.id);
 if(!record||record.kind!=='subtree'||record.sourceHash!==sourceHash||ref.sourceHash!==sourceHash||record.width!==width||record.height!==height||ref.width!==width||ref.height!==height||record.contextHash!==ref.contextHash||record.checkpointHash!==ref.checkpointHash)throw Error('Restore the exact original-bound Adjustment mask checkpoint.');
 const metadata=subtreeMetadata(record.copyMetadata),member=metadata.members[1];
 if(metadata.root!==ref.layer||metadata.members.length!==2||member.key!==ref.member||member.kind!=='Adjustment'||member.hasMask!==ref.pixel||member.hasVectorMask!==ref.vector)throw Error('Restore the declared Adjustment pixel and vector mask member.');
 await checkpointHash(root,record.checkpoint,ref.checkpointHash,{store,id:ref.id,jobs});
 const destination=(await engine.request('session.list')).active,execute=(command,params={})=>engine.request('engine.execute',{command,params});
 return ownedMaskDocument(engine,jobs,()=>engine.request('doc.open',{path:record.checkpoint}),async opened=>{
  if(opened.warnings?.length||opened.width!==width||opened.height!==height)throw Error('Restore Adjustment masks at their original canvas dimensions.');
  await checkpointHash(root,record.checkpoint,ref.checkpointHash,{store,id:ref.id,jobs});const all=nativeLayers((await engine.request('doc.inspect')).layers),item=all[1];
  if(all.length!==2||all[0].id!==record.layers[ref.layer]||all[0].kind!=='Group'||item?.id!==record.layers[ref.member]||item.kind!=='Adjustment'||item.parent!==all[0].id||!!item.hasMask!==ref.pixel||!!item.hasVectorMask!==ref.vector)throw Error('Restore the exact native Adjustment mask tree before copying.');
  const vector=ref.vector?await execute('layer.vectorMask.info',{layer:item.id}):null;
  const copied=await execute('layer.copyToDocument',{document:destination,layers:[item.id]});if(copied.layers?.length!==1)throw Error('Restore exactly one temporary Adjustment mask carrier.');
  const carrier=copied.layers[0];let primary;
  try{await execute('layer.setProps',{layer:carrier,locked:false});if(ref.pixel)await execute('layer.layerMask.moveTo',{layer:carrier,to:target,replace:true});if(vector){await execute('layer.vectorMask.add',{layer:target,path:vector.path});const {layer,path,...properties}=vector;await execute('layer.vectorMask.edit',{layer:target,...properties});}}
  catch(error){primary=error;throw error;}
  finally{try{await execute('layer.delete',{layer:carrier});}catch(error){throw new AggregateError([primary,error].filter(Boolean),'Adjustment mask carrier cleanup needs recovery.');}}
 },()=>record.checkpoint);
}
module.exports={captureAdjustmentMasks,restoreAdjustmentMasks,inspectAdjustmentMaskSource,validateAdjustmentMaskTree};
