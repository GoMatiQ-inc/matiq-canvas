import {photoPlacementParent} from './photo-placement.mjs';
import {beginPhotoReplay,compilePhotoReplay} from './photo-replay.mjs';
import {photoLayerBlend} from './photo-layer-blends.mjs';
import {vectorSmartAction} from './photo-vector-smart.mjs';
import {pixelSmartAction} from './photo-pixel-smart.mjs';
import {photoLayers,nativeJournal} from './photo-layer-order.mjs';
import {retainedImportedLayers,importedSubtree,retainedPixelAnchor} from './photo-imported-layers.mjs';
export function convertImportedSmart(image,id,{chronological=false,filterSource=false}={}){
 const tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id),members=importedSubtree(tree,id),ids=new Set(members.map(layer=>layer.id)),hidden=new Set(members.filter(layer=>layer.id!==id).map(layer=>layer.id));
 if(!source||!['Pixel','Shape','Type','Group'].includes(source.kind))throw Error('Choose a retained pixel, shape, type layer or group before converting to a smart object.');
 for(const start of members)for(let layer=start;layer;layer=tree.find(item=>item.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before converting it to a smart object.');
 const childOperations=(image.operations||[]).filter(op=>op.target?.kind==='native'&&hidden.has(op.target.id));
 const retainedFilters=new Set(filterSource?(image.replay?.events||[]).filter(event=>event.kind==='filterCreate').map(event=>image.replay.payloads[event.payload].operation.id):[]);
 if(childOperations.some(op=>op.label!=='Layer styles'&&!retainedFilters.has(op.id)))throw Error('Keep the group to retain operations targeting its children. Apply or move those operations before converting.');
 const contained=photoLayers(image).filter(entry=>{if(image.replay||entry.kind!=='pixel'){const parent=photoPlacementParent(image,entry.key);return parent!==null&&parent!==undefined&&parent.startsWith('native:')&&ids.has(Number(parent.slice(7)));}const anchor=retainedPixelAnchor(image,entry.layer);return anchor?.kind==='native'&&(hidden.has(anchor.id)||anchor.id===id&&anchor.position==='into');});
 if(contained.length||childOperations.length){
  if(!chronological&&!image.replay)throw Error('Move refinements outside this group before converting it to a smart object.');
  for(const entry of contained)if(entry.layer.locked)throw Error('Unlock '+entry.layer.name+' before converting its group.');
  if(contained.some(entry=>entry.kind==='adjustment'&&entry.layer.enabled===false&&entry.layer.nativeIdentity!==1))throw Error('Enable or move the disabled adjustment before converting this retained group.');
  if((image.nativeEdits?.length||0)>=4096)throw Error('Keep at most 4096 ordered image editing actions.');
  const sourceHash=contained.find(entry=>entry.layer.nativeLayerSource?.sourceHash)?.layer.nativeLayerSource.sourceHash||image.nativeProject?.sourceHash||image.nativeSource?.sourceHash;
  beginPhotoReplay(image,sourceHash,{styles:true});
 }
 if(childOperations.length){const program=compilePhotoReplay(image,{styles:true,filters:filterSource,depthSources:filterSource}),recorded=new Set([...(program?.originalInitial.operations||[]).filter(op=>op.label==='Layer styles').map(op=>op.id),...(program?.originalEvents||[]).filter(({event})=>event.kind==='styleCreate').map(({value})=>value.operation.id)]);if(!program?.styles||childOperations.some(op=>!recorded.has(op.id)&&!retainedFilters.has(op.id)))throw Error('Record child styles at their source origins before converting this group.');}
 const masks=members.filter(layer=>layer.hasMask||layer.maskPresent).map(layer=>({layer:layer.id,enabled:layer.maskEnabled!==false}));
 const action={kind:'convertSmart',layer:id,masks,...(source.kind==='Type'?{appearanceVersion:1}:{})};nativeJournal(image).push(action);
 if(image.nativeLayerChanges)image.nativeLayerChanges=image.nativeLayerChanges.map(change=>ids.has(change.id)&&!(action.appearanceVersion===1&&change.id===id)?{...change,maskPresent:false,maskEnabled:true,maskLinked:true}:change);
 if(contained.length){const removed=new Set(contained.map(entry=>entry.key)),order=photoLayers(image).map(entry=>entry.key);for(const [kind,field]of [['pixel','pixelLayers'],['vector','vectorLayers'],['adjustment','adjustments']])if(image[field])image[field]=image[field].filter(layer=>!removed.has(kind+':'+layer.id));image.layerOrder=order.filter(key=>!removed.has(key));}
 image.nativeTarget=id;delete image.nativeProject;return action;
}

export function resetImportedSmart(image,id){
 if(id?.kind==='vector')return vectorSmartAction(image,id,{kind:'resetSmart'});
 if(id?.kind==='pixel')return pixelSmartAction(image,id,{kind:'resetSmart'});
 if(id==='base'){if(!baseIsSmart(image))throw Error('Convert the original image before using smart-object actions.');if(image.locked)throw Error('Unlock the original smart object first.');nativeJournal(image).push({kind:'resetSmart',layer:'base'});delete image.nativeProject;return;}
 const tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id);if(source?.kind!=='Smart Object')throw Error('Choose a retained smart object before resetting its transform.');
 for(let layer=source;layer;layer=tree.find(parent=>parent.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before resetting its transform.');
 nativeJournal(image).push({kind:'resetSmart',layer:id});image.nativeTarget=id;delete image.nativeProject;
}

export function embedImportedSmart(image,id){
 if(id?.kind==='vector')return vectorSmartAction(image,id,{kind:'embedSmart'});
 if(id?.kind==='pixel')return pixelSmartAction(image,id,{kind:'embedSmart'});
 if(id==='base'){if(!baseIsSmart(image))throw Error('Convert the original image before using smart-object actions.');if(image.locked)throw Error('Unlock the original smart object first.');nativeJournal(image).push({kind:'embedSmart',layer:'base'});delete image.nativeProject;return;}
 const tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id);if(source?.kind!=='Smart Object')throw Error('Choose a retained smart object before embedding its contents.');
 for(let layer=source;layer;layer=tree.find(parent=>parent.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before embedding contents.');
 nativeJournal(image).push({kind:'embedSmart',layer:id});image.nativeTarget=id;delete image.nativeProject;
}

export function baseIsSmart(image){return !image.nativeSource&&(image.nativeEdits||[]).some(action=>action.kind==='convertSmart'&&(action.layer==='base'||(image.nativeEdits||[]).some(group=>group.kind==='groupSources'&&group.id===action.layer&&group.members.some(member=>member.kind==='base'))));}
export function convertBaseSmart(image){
 if(image.nativeSource||baseIsSmart(image))throw Error('Select an unconverted original image before converting it to a smart object.');
 if(image.locked)throw Error('Unlock the original image before converting it.');
 const action={kind:'convertSmart',layer:'base',masks:image.maskPresent||image.mask?.length?[{layer:'base',enabled:image.maskEnabled!==false}]:[]};nativeJournal(image).push(action);image.maskPresent=false;image.maskEnabled=true;delete image.nativeProject;return action;
}


export function copyOriginalSmart(image,result,id){
 if(!baseIsSmart(image))throw Error('Convert the original image before making an independent smart-object copy.');
 if(image.locked)throw Error('Unlock the original smart object before copying it.');
 if(typeof id!=='string'||!id.length||image.pixelLayers?.some(layer=>layer.id===id))throw Error('Choose a unique pixel-layer identity for the original copy.');
 if((image.pixelLayers?.length||0)>=128)throw Error('Keep at most 128 native pixel layers per linked image.');
 const ref=result?.reference;if(!ref||typeof ref.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(ref.id)||ref.layer!=='base')throw Error('Capture the retained original smart object before copying it.');
 if(!Number.isFinite(result.opacity)||result.opacity<0||result.opacity>100||typeof result.visible!=='boolean'||typeof result.maskPresent!=='boolean'||typeof result.maskEnabled!=='boolean')throw Error('Restore the captured original appearance and mask state before copying it.');
 const order=photoLayers(image).map(entry=>entry.key),layer={id,name:'Original image copy',nativeSmartSource:{id:ref.id,layer:'base'},visible:result.visible,opacity:result.opacity,blend:photoLayerBlend(result.blend),strokes:[],moves:[],maskPresent:result.maskPresent,maskEnabled:result.maskEnabled};
 image.pixelLayers||=[];image.pixelLayers.push(layer);image.layerOrder=['pixel:'+id,...order];delete image.nativeProject;return layer;
}
