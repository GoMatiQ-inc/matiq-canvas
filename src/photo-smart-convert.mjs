import {vectorSmartAction} from './photo-vector-smart.mjs';
import {pixelSmartAction} from './photo-pixel-smart.mjs';
import {nativeJournal} from './photo-layer-order.mjs';
import {retainedImportedLayers,importedSubtree,retainedPixelAnchor} from './photo-imported-layers.mjs';
export function convertImportedSmart(image,id){
 const tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id),members=importedSubtree(tree,id),ids=new Set(members.map(layer=>layer.id)),hidden=new Set(members.filter(layer=>layer.id!==id).map(layer=>layer.id));
 if(!source||!['Pixel','Shape','Type','Group'].includes(source.kind))throw Error('Choose a retained pixel, shape, type layer or group before converting to a smart object.');
 for(const start of members)for(let layer=start;layer;layer=tree.find(item=>item.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before converting it to a smart object.');
 if((image.operations||[]).some(op=>op.target?.kind==='native'&&hidden.has(op.target.id)))throw Error('Keep the group to retain operations targeting its children. Apply or move those operations before converting.');
 for(const pixel of image.pixelLayers||[]){const anchor=retainedPixelAnchor(image,pixel);if(anchor?.kind==='native'&&(hidden.has(anchor.id)||anchor.id===id&&anchor.position==='into'))throw Error('Move refinements outside this group before converting it to a smart object.');}
 const masks=members.filter(layer=>layer.hasMask||layer.maskPresent).map(layer=>({layer:layer.id,enabled:layer.maskEnabled!==false}));
 const action={kind:'convertSmart',layer:id,masks};nativeJournal(image).push(action);
 image.nativeLayerChanges=(image.nativeLayerChanges||[]).map(change=>ids.has(change.id)?{...change,maskPresent:false,maskEnabled:true,maskLinked:true}:change);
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

export function baseIsSmart(image){return !image.nativeSource&&(image.nativeEdits||[]).some(action=>action.kind==='convertSmart'&&action.layer==='base');}
export function convertBaseSmart(image){
 if(image.nativeSource||baseIsSmart(image))throw Error('Select an unconverted original image before converting it to a smart object.');
 if(image.locked)throw Error('Unlock the original image before converting it.');
 const action={kind:'convertSmart',layer:'base',masks:image.maskPresent||image.mask?.length?[{layer:'base',enabled:image.maskEnabled!==false}]:[]};nativeJournal(image).push(action);image.maskPresent=false;image.maskEnabled=true;delete image.nativeProject;return action;
}
