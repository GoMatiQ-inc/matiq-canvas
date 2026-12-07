import {nativeMoveTarget} from './photo-native-move.mjs';
import {subtreeCopyMapping,subtreeMetadata,subtreeReference,subtreeRootKey} from './photo-subtree-copy.mjs';
import {photoPlacementParent} from './photo-placement.mjs';
import {vectorSmartAction} from './photo-vector-smart.mjs';
import {pixelSmartAction,sourceReference} from './photo-pixel-smart.mjs';
import {nativeJournal,photoLayers} from './photo-layer-order.mjs';
export function importedSubtree(layers,id){
 const ids=new Set([id]);for(const layer of layers)if(ids.has(layer.parent))ids.add(layer.id);
 return layers.filter(layer=>ids.has(layer.id));
}
export function retainedImportedLayers(image={}){
 image=image??{};let layers=structuredClone(image.importedLayers||[]),baseSource;
 for(const change of (image.nativeEdits?image.nativeBaselineChanges:image.nativeLayerChanges)||[]){const layer=layers.find(l=>l.id===change.id);if(layer)Object.assign(layer,change);}
 for(const action of image.nativeEdits||[]){
  if(action.kind==='props'){const layer=layers.find(l=>l.id===action.layer);if(layer)Object.assign(layer,action.patch);}
  if(action.kind==='duplicate'){
   if(action.nativeCopySource){const mapping=subtreeCopyMapping(action),logical=typeof action.layer==='string',parent=action.copyMetadata.members[0].parent,parentId=parent===null?null:parent.startsWith('native:')?Number(parent.slice(7)):undefined,source=logical?{parent:parentId,depth:parentId===null?0:(layers.find(row=>row.id===parentId)?.depth??-1)+1}:layers.find(row=>row.id===action.layer);if(!source||logical&&parentId===undefined)throw Error('Restore the retained copied group source.');const copies=action.copyMetadata.members.map(row=>{const {key,parent,depth,...props}=row;return {...props,id:mapping.get(key),parent:key===action.copyMetadata.root?source.parent:mapping.get(parent),depth:(source.depth??0)+depth,name:key===action.copyMetadata.root?action.name:row.name,maskPresent:row.hasMask};});layers.splice(logical?layers.length:layers.indexOf(source),0,...copies);continue;}
   const source=importedSubtree(layers,action.layer),mapping=new Map(action.members.map(m=>[m.source,m.id]));
   if(!source.length||source.length!==mapping.size||source.some(l=>!mapping.has(l.id)))throw Error('Restore the complete source group before showing its copied layers.');
   const copies=source.map(layer=>({...layer,id:mapping.get(layer.id),parent:mapping.get(layer.parent)??layer.parent,name:layer.id===action.layer?action.name:layer.name}));
   layers.splice(layers.findIndex(l=>l.id===action.layer),0,...copies);
  }
  if(action.kind==='move'){
   nativeMoveTarget(action);const source=layers.find(l=>l.id===action.layer),anchor=action.anchor? action.nativeAnchor:action.target,position=action.anchor?action.nativePosition:action.position;
   if(!source||action.anchor&&(source.parent??null)!==action.parent)throw Error('Restore the same native sibling parent before arranging this layer.');
   if(anchor===null){if(layers.filter(row=>(row.parent??null)===(source.parent??null)).length!==1)throw Error('Restore the native sibling-order witness before moving beside a generated layer.');continue;}
   const target=layers.find(l=>l.id===anchor);
   if(!target||source.id===target.id||source.parent!==target.parent)throw Error('Choose two retained sibling layers before arranging them.');
   const moving=importedSubtree(layers,source.id),ids=new Set(moving.map(l=>l.id));layers=layers.filter(l=>!ids.has(l.id));
   const index=layers.findIndex(l=>l.id===target.id)+(position==='below'?importedSubtree(layers,target.id).length:0);layers.splice(index,0,...moving);
  }
  if(action.kind==='groupSources'){
   const members=[...new Set(action.members.flatMap(member=>member.kind==='native'?[member.id]:member.kind==='base'&&baseSource!==undefined?[baseSource]:[]))],selected=new Set(members),roots=layers.filter(row=>row.parent===null||row.parent===undefined);
   if(members.some(id=>!roots.some(row=>row.id===id))||action.all&&(members.length!==roots.length||roots.some(row=>!selected.has(row.id)))||layers.some(row=>row.id===action.id))throw Error('Restore the exact root-native inventory for the complete filter source.');
   const affected=new Set(members.flatMap(id=>importedSubtree(layers,id).map(row=>row.id))),at=members.length?Math.min(...members.map(id=>layers.findIndex(row=>row.id===id))):layers.length;
   layers=layers.map(row=>affected.has(row.id)?{...row,parent:selected.has(row.id)?action.id:row.parent,depth:(row.depth??0)+1}:row);
   layers.splice(at,0,{id:action.id,name:action.name,kind:'Group',parent:null,depth:0,visible:action.all?true:action.sourceVisible,opacity:1,locked:false,blend:'normal'});
   if(action.members.some(member=>member.kind==='base')||baseSource!==undefined&&affected.has(baseSource))baseSource=action.id;
  }
  if(action.kind==='group'){
   const source=layers.find(l=>l.id===action.layer);if(!source||layers.some(l=>l.id===action.id))throw Error('Restore a unique group identity and its retained source layer.');
   const members=new Set(importedSubtree(layers,source.id).map(l=>l.id)),index=layers.indexOf(source);
   layers=layers.map(l=>members.has(l.id)?{...l,parent:l.id===source.id?action.id:l.parent,depth:(l.depth??0)+1}:l);
   layers.splice(index,0,{id:action.id,name:action.name,kind:'Group',parent:source.parent??null,depth:source.depth??0,visible:action.appearance?.visible??true,locked:false,opacity:action.appearance?.opacity??1,blend:action.appearance?.blend??'passThrough',bounds:source.bounds});
  }
  if((action.kind==='convertSmart'||action.kind==='transform'&&action.settings?.transform==='puppet warp')&&action.layer!=='base'){
   const source=layers.find(l=>l.id===action.layer);if(action.kind==='transform'&&source?.kind==='Smart Object')continue;if(!source||!['Pixel','Shape','Type','Group'].includes(source.kind))throw Error('Restore the retained layer before converting it to a smart object.');
   const hidden=new Set(importedSubtree(layers,source.id).filter(l=>l.id!==source.id).map(l=>l.id));layers=layers.filter(l=>!hidden.has(l.id)).map(l=>l.id===source.id?{...l,kind:'Smart Object',blend:l.blend==='passThrough'?'normal':l.blend,...(action.appearanceVersion===1&&l.kind==='Type'?{}:{hasMask:false,hasVectorMask:false,maskPresent:false,maskEnabled:true,maskLinked:true})}:l);
  }
  if(action.kind==='ungroup'){
   const source=layers.find(l=>l.id===action.layer);if(source?.kind!=='Group')throw Error('Restore the retained group before ungrouping its children.');
   const members=new Set(importedSubtree(layers,source.id).map(l=>l.id));layers=layers.filter(l=>l.id!==source.id).map(l=>members.has(l.id)?{...l,parent:l.parent===source.id?source.parent:l.parent,depth:Math.max(0,(l.depth??0)-1)}:l);
  }
  if(action.kind==='reparent')layers=reparentTree(layers,action.layer,action.parent);
  if(action.kind==='delete'){const removed=new Set(importedSubtree(layers,action.layer).map(l=>l.id));layers=layers.filter(l=>!removed.has(l.id));}
 }
 for(const change of image.nativeLayerChanges||[]){const layer=layers.find(l=>l.id===change.id);if(layer)Object.assign(layer,change);}
 return layers;
}
function createdImportedIds(image){return (image.nativeEdits||[]).flatMap(a=>a.kind==='duplicate'?[...a.members,...(a.generatedMembers||[])].map(m=>m.id):['group','groupSources'].includes(a.kind)?[a.id]:[]);}
export function hasImportedGeneratedDescendants(image,id){
 const members=new Set(importedSubtree(retainedImportedLayers(image),id).map(layer=>layer.id));return photoLayers(image).some(entry=>{const parent=photoPlacementParent(image,entry.key);return typeof parent==='string'&&parent.startsWith('native:')&&members.has(Number(parent.slice(7)));});
}
export function duplicateImportedLayer(image,id,{independent=false,capture}={}){
 if(typeof id==='string'&&!/^(pixel|vector):/.test(id))throw Error('Choose one explicit generated Smart root for its retained copy.');
 const logical=typeof id==='string',layers=retainedImportedLayers(image),source=logical?[]:importedSubtree(layers,id),root=logical&&capture?.metadata?.root===subtreeRootKey(id)?capture.metadata.members[0]:source.find(l=>l.id===id);
 if(!root)throw Error('Select a retained imported layer before duplicating it.');
 if(independent&&root.kind!=='Smart Object')throw Error('Choose a retained smart object before making independent contents.');
 if(!capture&&!logical&&hasImportedGeneratedDescendants(image,id))throw Error('Convert this mixed group to a smart object before duplicating it; copied refinement identities are not connected yet.');
 if(capture){if(!image.replay||!['Group','Smart Object'].includes(root.kind)||independent&&(root.kind!=='Smart Object'||capture.metadata.members.length!==1))throw Error('Capture one chronological Smart root before making independent contents, or a native group for a shared editable copy.');subtreeReference(capture.reference);subtreeMetadata(capture.metadata);if(capture.reference.layer!==subtreeRootKey(id)||capture.metadata.root!==subtreeRootKey(id))throw Error('Restore the selected copied group capture.');}
 const allocated=createdImportedIds(image);
 const count=capture?capture.metadata.members.length:source.length;if(layers.length+count>4096||allocated.length+count>4096)throw Error('Keep the imported layer tree and copied identities within 4096 layers.');
 let next=Math.min(0,...allocated)-1;const members=source.map(layer=>({source:layer.id,id:next--})),mapping=new Map(members.map(m=>[m.source,m.id])),action={kind:'duplicate',layer:id,name:root.name+' copy',members,...(independent?{independentContents:true}:{})};
 if(capture){let cursor=next;const existing=new Map(members.map(row=>['native:'+row.source,row.id]));action.members=[];action.generatedMembers=[];for(const row of capture.metadata.members){const key=row.key;if(key.startsWith('native:')){const sourceId=Number(key.slice(7));if(!source.some(row=>row.id===sourceId))throw Error('Restore every captured retained native source identity.');action.members.push({source:sourceId,id:existing.get(key)??cursor--});}else action.generatedMembers.push({source:key,id:cursor--});}action.nativeCopySource=structuredClone(capture.reference);action.copyMetadata=structuredClone(capture.metadata);subtreeCopyMapping(action);}
 nativeJournal(image).push(action);
 for(const layer of source)if(layer.maskPresent){image.nativeLayerChanges||=[];image.nativeLayerChanges.push({id:mapping.get(layer.id),maskPresent:true,maskEnabled:layer.maskEnabled!==false,maskLinked:layer.maskLinked!==false});}
 const operations=(image.operations||[]).filter(op=>op.target?.kind==='native'&&mapping.has(op.target.id)).map((op,index)=>({...structuredClone(op),id:'copy-'+Math.abs(members[0].id)+'-'+index,target:{kind:'native',id:mapping.get(op.target.id)}}));
 if(operations.length)image.operations.push(...operations);
 image.nativeTarget=capture?subtreeCopyMapping(action).get(capture.metadata.root):members[0].id;delete image.nativeProject;return action;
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

function reparentTree(layers,id,parent){
 const source=layers.find(l=>l.id===id),destination=layers.find(l=>l.id===parent),moving=importedSubtree(layers,id),ids=new Set(moving.map(l=>l.id));
 if(!source||parent!==null&&destination?.kind!=='Group')throw Error('Choose a retained layer and an existing parent group or image root.');
 if(ids.has(parent))throw Error('A group cannot move inside itself or its descendants.');
 if(source.parent===parent)return layers;
 const depth=(destination?.depth??-1)+1,delta=depth-(source.depth??0),rest=layers.filter(l=>!ids.has(l.id));
 const at=parent===null?0:rest.findIndex(l=>l.id===parent)+1;
 rest.splice(at,0,...moving.map(l=>({...l,parent:l.id===id?parent:l.parent,depth:(l.depth??0)+delta})));return rest;
}
export function reparentImportedLayer(image,id,parent){
 const layers=retainedImportedLayers(image),source=layers.find(l=>l.id===id);reparentTree(layers,id,parent);
 if(source.parent===parent)return false;
 for(const start of [id,parent])for(let layer=layers.find(l=>l.id===start);layer;layer=layers.find(l=>l.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before moving layers between groups.');
 nativeJournal(image).push({kind:'reparent',layer:id,parent});delete image.nativeProject;return true;
}
export function retainedPixelAnchor(image,pixel){
 const read=placement=>({kind:placement.above?.kind,...(placement.above?.id!==undefined?{id:placement.above.id}:{}),...(placement.position?{position:placement.position}:{})}),seen=new Set([pixel?.id]);let anchor=pixel?.nativePlacement?read(pixel.nativePlacement):null;
 while(anchor?.kind==='pixel'){
  if(seen.has(anchor.id))throw Error('Restore acyclic refined layer placement before editing this image.');seen.add(anchor.id);
  const owner=image.pixelLayers?.find(l=>l.id===anchor.id);if(!owner)throw Error('Restore the refined pixel source before resolving its placement.');
  if(!owner.nativePlacement)return anchor;anchor=read(owner.nativePlacement);
 }
 return anchor??null;
}
export function retainedPixelParent(image,pixel){
 if(image.replay){const parent=photoPlacementParent(image,'pixel:'+pixel.id);if(parent!==undefined){if(parent===null)return null;if(!parent.startsWith('native:'))throw Error('Restore a retained native group parent for this Photo layer.');return Number(parent.slice(7));}}
 const anchor=retainedPixelAnchor(image,pixel);if(!anchor||anchor.kind==='pixel'||anchor.kind==='root')return null;
 const layer=retainedImportedLayers(image).find(l=>l.id===anchor.id);if(!layer)throw Error('Restore the refined layer source before resolving its parent.');return anchor.position==='into'?layer.id:layer.parent??null;
}

export function groupImportedLayer(image,id,name='Group'){
 const layers=retainedImportedLayers(image),source=layers.find(l=>l.id===id),allocated=createdImportedIds(image);
 if(!source)throw Error('Select a retained imported layer before grouping it.');
 if(typeof name!=='string'||!name.trim()||name!==name.trim()||name.length>120)throw Error('Choose a group name of 1–120 characters.');
 if(layers.length>=4096||allocated.length>=4096)throw Error('Keep the imported layer tree and created identities within 4096 layers.');
 for(let layer=source;layer;layer=layers.find(l=>l.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before grouping it.');
 const action={kind:'group',layer:id,id:Math.min(0,...allocated)-1,name};nativeJournal(image).push(action);image.nativeTarget=action.id;delete image.nativeProject;return action;
}

export function replaceImportedContents(image,id,reference,{linked=false}={}){
 if(typeof linked!=='boolean')throw Error('Choose whether to link the replacement to a local source.');
 if(id?.kind==='vector')return vectorSmartAction(image,id,{kind:'replaceContents',nativeSource:reference,...(linked?{linked:true}:{})});
 if(id?.kind==='pixel')return pixelSmartAction(image,id,{kind:'replaceContents',nativeSource:reference,...(linked?{linked:true}:{})});
 const tree=retainedImportedLayers(image),layer=id==='base'&&!image.nativeSource&&(image.nativeEdits||[]).some(a=>a.kind==='convertSmart'&&a.layer==='base')?{name:'Original image',kind:'Smart Object',locked:!!image.locked}:tree.find(l=>l.id===id);
 if(layer?.kind!=='Smart Object')throw Error('Select a retained smart object before replacing its contents.');
 for(let item=layer;item;item=tree.find(l=>l.id===item.parent))if(item.locked)throw Error('Unlock '+item.name+' before replacing its contents.');
 sourceReference(reference);
 nativeJournal(image).push({kind:'replaceContents',layer:id,nativeSource:{id:reference.id,sourceHash:reference.sourceHash},...(linked?{linked:true}:{})});if(id!=='base')image.nativeTarget=id;delete image.nativeProject;return true;
}
