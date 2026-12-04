import {nativeJournal} from './photo-layer-order.mjs';
export function importedSubtree(layers,id){
 const ids=new Set([id]);for(const layer of layers)if(ids.has(layer.parent))ids.add(layer.id);
 return layers.filter(layer=>ids.has(layer.id));
}
export function retainedImportedLayers(image={}){
 image=image??{};let layers=structuredClone(image.importedLayers||[]);
 for(const change of (image.nativeEdits?image.nativeBaselineChanges:image.nativeLayerChanges)||[]){const layer=layers.find(l=>l.id===change.id);if(layer)Object.assign(layer,change);}
 for(const action of image.nativeEdits||[]){
  if(action.kind==='props'){const layer=layers.find(l=>l.id===action.layer);if(layer)Object.assign(layer,action.patch);}
  if(action.kind==='duplicate'){
   const source=importedSubtree(layers,action.layer),mapping=new Map(action.members.map(m=>[m.source,m.id]));
   if(!source.length||source.length!==mapping.size||source.some(l=>!mapping.has(l.id)))throw Error('Restore the complete source group before showing its copied layers.');
   const copies=source.map(layer=>({...layer,id:mapping.get(layer.id),parent:mapping.get(layer.parent)??layer.parent,name:layer.id===action.layer?action.name:layer.name}));
   layers.splice(layers.findIndex(l=>l.id===action.layer),0,...copies);
  }
  if(action.kind==='move'){
   const source=layers.find(l=>l.id===action.layer),target=layers.find(l=>l.id===action.target);
   if(!source||!target||source.id===target.id||source.parent!==target.parent||!['above','below'].includes(action.position))throw Error('Choose two retained sibling layers before arranging them.');
   const moving=importedSubtree(layers,source.id),ids=new Set(moving.map(l=>l.id));layers=layers.filter(l=>!ids.has(l.id));
   const index=layers.findIndex(l=>l.id===target.id)+(action.position==='below'?importedSubtree(layers,target.id).length:0);layers.splice(index,0,...moving);
  }
  if(action.kind==='delete'){const removed=new Set(importedSubtree(layers,action.layer).map(l=>l.id));layers=layers.filter(l=>!removed.has(l.id));}
 }
 for(const change of image.nativeLayerChanges||[]){const layer=layers.find(l=>l.id===change.id);if(layer)Object.assign(layer,change);}
 return layers;
}
export function duplicateImportedLayer(image,id){
 const layers=retainedImportedLayers(image),source=importedSubtree(layers,id),root=source.find(l=>l.id===id);
 if(!root)throw Error('Select a retained imported layer before duplicating it.');
 const allocated=(image.nativeEdits||[]).filter(a=>a.kind==='duplicate').flatMap(a=>a.members.map(m=>m.id));
 if(layers.length+source.length>4096||allocated.length+source.length>4096)throw Error('Keep the imported layer tree and copied identities within 4096 layers.');
 let next=Math.min(0,...allocated)-1;const members=source.map(layer=>({source:layer.id,id:next--})),mapping=new Map(members.map(m=>[m.source,m.id])),action={kind:'duplicate',layer:id,name:root.name+' copy',members};
 nativeJournal(image).push(action);
 for(const layer of source)if(layer.maskPresent){image.nativeLayerChanges||=[];image.nativeLayerChanges.push({id:mapping.get(layer.id),maskPresent:true,maskEnabled:layer.maskEnabled!==false,maskLinked:layer.maskLinked!==false});}
 const operations=(image.operations||[]).filter(op=>op.target?.kind==='native'&&mapping.has(op.target.id)).map((op,index)=>({...structuredClone(op),id:'copy-'+Math.abs(members[0].id)+'-'+index,target:{kind:'native',id:mapping.get(op.target.id)}}));
 if(operations.length)image.operations.push(...operations);
 image.nativeTarget=members[0].id;delete image.nativeProject;return action;
}

export function moveImportedLayer(image,id,target,position){
 const layers=retainedImportedLayers(image),source=layers.find(l=>l.id===id),destination=layers.find(l=>l.id===target);
 if(!source||!destination||id===target||source.parent!==destination.parent||!['above','below'].includes(position))throw Error('Choose two retained sibling layers before arranging them.');
 for(let layer=source;layer;layer=layers.find(l=>l.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before arranging it.');
 nativeJournal(image).push({kind:'move',layer:id,target,position});delete image.nativeProject;return true;
}
export function arrangeImportedLayer(image,id,direction){
 if(![-1,1].includes(direction))throw Error('Choose forward or backward for imported layer arrangement.');
 const layers=retainedImportedLayers(image),source=layers.find(l=>l.id===id);if(!source)throw Error('Select a retained imported layer before arranging it.');
 const siblings=layers.filter(l=>l.parent===source.parent),target=siblings[siblings.indexOf(source)-direction];
 if(!target)return false;return moveImportedLayer(image,id,target.id,direction===1?'above':'below');
}
