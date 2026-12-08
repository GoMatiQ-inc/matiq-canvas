import {appendPhotoReplay} from './photo-replay.mjs';
import {validateReplayPath,linkedPathSource} from './photo-path-replay.mjs';
import {adjustmentMaskReference} from './photo-adjustment-mask-source.mjs';
import {pixelIsSmart} from './photo-pixel-smart.mjs';
import {photoLayers} from './photo-layer-order.mjs';
import {retainedPixelParent} from './photo-imported-layers.mjs';
import {photoPlacementParent} from './photo-placement.mjs';
export function duplicatePhotoLayer(image,kind,id,copyId){
 const field={pixel:'pixelLayers',vector:'vectorLayers',adjustment:'adjustments'}[kind],source=image[field]?.find(layer=>layer.id===id),order=photoLayers(image).map(entry=>entry.key);
 if(!field||!source)throw Error('Select an editable Photo layer before duplicating it.');
 if(typeof copyId!=='string'||!copyId.length||image[field].some(layer=>layer.id===copyId))throw Error('Choose a unique identity for the copied Photo layer.');
 const copy=structuredClone(source);copy.id=copyId;if(copy.name!==undefined)copy.name+=' copy';
 if(source.nativePlacement){const key=kind==='pixel'?null:photoPlacementParent(image,kind+':'+id),parent=kind==='pixel'?retainedPixelParent(image,source):key===null?null:typeof key==='string'&&key.startsWith('native:')?Number(key.slice(7)):undefined;if(parent===undefined)throw Error('Restore the current native parent before duplicating this Photo layer.');copy.nativePlacement={above:{kind,id},parent};}
 let copiedPath;if(kind==='vector'&&source.sourcePath){const matches=(image.paths||[]).filter(path=>path.id===source.sourcePath);if(matches.length!==1)throw Error('Restore the selected authored saved path before duplicating its layer.');if((image.paths||[]).some(path=>path.id===copyId))throw Error('Choose a fresh copied layer and saved-path identity.');if(image.replay)linkedPathSource(image,source);copiedPath={...structuredClone(matches[0]),id:copyId,name:matches[0].name.slice(0,115).trimEnd()+' copy'};delete copiedPath.clipping;delete copiedPath.clippingFlatness;validateReplayPath(copiedPath,{created:true});copy.sourcePath=copyId;}
 const ids=new Set((image.operations||[]).map(op=>op.id)),operations=(image.operations||[]).filter(op=>op.target?.kind===kind&&op.target.id===id).map((operation,index)=>{
  let name='duplicate-'+kind+'-'+copyId+'-'+index;while(ids.has(name))name+='-copy';ids.add(name);return {...structuredClone(operation),id:name,target:{kind,id:copyId}};
 });
 if(copiedPath){if(image.replay)appendPhotoReplay(image,'pathCreate',null,{path:copiedPath});else (image.paths||=[]).push(copiedPath);}
 image[field].push(copy);order.splice(order.indexOf(kind+':'+id)+1,0,kind+':'+copyId);image.layerOrder=order;
 if(operations.length)image.operations.push(...operations);delete image.nativeProject;return copy;
}

export function duplicatePixelSmart(image,id,copyId){
 const source=image.pixelLayers?.find(layer=>layer.id===id);
 if(!pixelIsSmart(source))throw Error('Select a converted generated pixel layer before making an independent smart-object copy.');
 if(source.locked)throw Error('Unlock '+source.name+' before copying its smart object.');
 if(image.pixelLayers.length>=128)throw Error('Keep at most 128 native pixel layers per linked image.');
 return duplicatePhotoLayer(image,'pixel',id,copyId);
}

export function duplicateAdjustmentMasks(image,id,capture,copyId){
 const reference=adjustmentMaskReference(capture.reference),source=image.adjustments?.find(layer=>layer.id===id),metadata=capture.metadata;
 if(!source||reference.member!=='adjustment:'+id||metadata?.root!==reference.layer||metadata.members?.length!==2||metadata.members[1].key!==reference.member||metadata.members[1].kind!=='Adjustment'||metadata.members[1].hasMask!==reference.pixel||metadata.members[1].hasVectorMask!==reference.vector)throw Error('Restore the captured Adjustment mask member before creating its editable copy.');
 const copy=duplicatePhotoLayer(image,'adjustment',id,copyId);copy.nativeIdentity=1;copy.nativeMaskSource=structuredClone(reference);copy.mask=[];copy.vectorMasks=[];copy.maskPresent=reference.pixel;copy.maskEnabled=metadata.members[1].maskEnabled;copy.maskLinked=metadata.members[1].maskLinked;return copy;
}
