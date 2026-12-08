import {beginPhotoReplay,appendPhotoReplay} from './photo-replay.mjs';
import {linkedPathSource} from './photo-path-replay.mjs';
import {validateNativePath} from './photo-path-data.mjs';
import {sourceReference} from './photo-pixel-smart.mjs';
export function vectorSmartKey(target){
 if(!target||target.kind!=='vector'||typeof target.id!=='string'||!target.id.length||target.id.length>100)throw Error('Choose a retained generated vector-layer target.');
 return 'vector:'+target.id;
}
export function vectorIsSmart(layer){return (layer?.transforms||[]).some(action=>['convertSmart','filterWrapper'].includes(action.kind));}
export function convertVectorSmart(image,id,{sourceHash,nativePath}={}){
 let layer=image.vectorLayers?.find(layer=>layer.id===id);
 if(!layer||vectorIsSmart(layer))throw Error('Select unconverted generated text, a shape or an authored path.');
 if(layer.locked)throw Error('Unlock '+layer.name+' before converting it.');
 if(!['shape','path','text'].includes(layer.type))throw Error('Choose generated text, a shape or an authored path before converting it.');
 if((layer.transforms?.length||0)>=4096)throw Error('Keep at most 4096 vector transforms.');
 if(layer.sourcePath){linkedPathSource(image,layer);validateNativePath(nativePath);const path=layer.sourcePath,remaining=image.vectorLayers.some(row=>row.id!==id&&row.sourcePath===path);beginPhotoReplay(image,sourceHash,{styles:true});appendPhotoReplay(image,'pathDetach',{kind:'vector',id},{path,...(!remaining?{nativePath:structuredClone(nativePath)}:{})});layer=image.vectorLayers.find(row=>row.id===id);}
 const action={kind:'convertSmart',...(layer.type==='text'?{appearanceVersion:1}:{}),afterMask:layer.mask?.length||0,maskPresent:!!(layer.maskPresent||layer.mask?.length),maskEnabled:layer.maskEnabled!==false};
 layer.transforms||=[];layer.transforms.push(action);if(action.appearanceVersion===1)layer.maskPresent=action.maskPresent;else{layer.maskPresent=false;layer.maskEnabled=true;}delete image.nativeProject;return action;
}
export function vectorSmartAction(image,target,action){
 vectorSmartKey(target);const layer=image.vectorLayers?.find(layer=>layer.id===target.id);
 if(!vectorIsSmart(layer))throw Error('Convert the selected vector layer before using smart-object actions.');
 if(layer.locked)throw Error('Unlock '+layer.name+' before changing its smart object.');
 if(!['replaceContents','resetSmart','embedSmart'].includes(action.kind))throw Error('Choose a supported vector smart-object action.');
 if(layer.transforms.length>=4096)throw Error('Keep at most 4096 vector transforms.');
 const next=structuredClone(action);if(next.kind==='replaceContents'){next.nativeSource=sourceReference(next.nativeSource);if(next.linked!==undefined&&typeof next.linked!=='boolean')throw Error('Choose an explicit local-source link state.');}
 layer.transforms.push({afterMask:layer.mask?.length||0,...next});delete image.nativeProject;return next;
}
