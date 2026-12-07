import {recordPhotoReplay} from './photo-replay.mjs';
import {photoPlacementStack,placementKey} from './photo-placement.mjs';
import {photoLayers,nativeJournal} from './photo-layer-order.mjs';
import {retainedImportedLayers,retainedPixelParent,retainedPixelAnchor,importedSubtree} from './photo-imported-layers.mjs';
export function deletePhotoLayer(image,kind,id){
 const field={pixel:'pixelLayers',vector:'vectorLayers',adjustment:'adjustments'}[kind],source=image[field]?.find(layer=>layer.id===id),order=photoLayers(image).map(entry=>entry.key);
 if(!field||!source)throw Error('Select an editable Photo layer before deleting it.');
 if(image.locked||source.locked)throw Error('Unlock the selected Photo layer before deleting it.');
 const parent=kind==='pixel'?retainedPixelParent(image,source):null,tree=retainedImportedLayers(image),seen=new Set();
 for(let owner=tree.find(layer=>layer.id===parent);owner;owner=tree.find(layer=>layer.id===owner.parent)){if(seen.has(owner.id))throw Error('Restore acyclic imported parents before deleting this Photo layer.');seen.add(owner.id);if(owner.locked)throw Error('Unlock '+owner.name+' before deleting its Photo layers.');}
 if(kind==='pixel')for(const layer of image.pixelLayers)if(layer.nativePlacement?.above.kind==='pixel'&&layer.nativePlacement.above.id===id){if(source.nativePlacement)layer.nativePlacement={...structuredClone(source.nativePlacement),parent};else delete layer.nativePlacement;}
 image[field]=image[field].filter(layer=>layer.id!==id);image.layerOrder=order.filter(key=>key!==kind+':'+id);
 if(image.operations)image.operations=image.operations.filter(operation=>operation.target?.kind!==kind||operation.target.id!==id);delete image.nativeProject;
}

export function deleteImportedLayer(image,id){
 const replayBefore=image.replay?structuredClone(image):null;
 const layers=retainedImportedLayers(image),source=layers.find(layer=>layer.id===id);if(!source)throw Error('Select a retained imported layer before deleting it.');
 const removed=new Set(importedSubtree(layers,id).map(layer=>layer.id)),contained=new Set((image.pixelLayers||[]).filter(layer=>removed.has(retainedPixelParent(image,layer))).map(layer=>layer.id)),seen=new Set();
 if(image.locked)throw Error('Unlock the Photo image before deleting its layers.');
 for(let owner=source;owner;owner=layers.find(layer=>layer.id===owner.parent)){if(seen.has(owner.id))throw Error('Restore acyclic imported parents before deleting this layer.');seen.add(owner.id);if(owner.locked)throw Error('Unlock '+owner.name+' before deleting it.');}
 for(const layer of layers.filter(layer=>removed.has(layer.id)))if(layer.locked)throw Error('Unlock '+layer.name+' before deleting it.');
 for(const layer of image.pixelLayers||[])if(contained.has(layer.id)&&layer.locked)throw Error('Unlock '+layer.name+' before deleting its group.');
 const before=photoPlacementStack(image).map(row=>row.key),oldOrder=photoLayers(image).map(entry=>entry.key),siblings=layers.filter(layer=>layer.parent===source.parent),index=siblings.indexOf(source),below=siblings[index+1],above=siblings[index-1];
 const placement=below?{above:{kind:'native',id:below.id},parent:source.parent??null}:above?{above:{kind:'native',id:above.id},position:'below',parent:source.parent??null}:source.parent!==null&&source.parent!==undefined?{above:{kind:'native',id:source.parent},position:'into',parent:source.parent}:{above:{kind:'root'},parent:null};
 const journal=nativeJournal(image),scopes=new Set();
 for(const layer of image.pixelLayers||[])if(!contained.has(layer.id)&&layer.nativePlacement?.above.kind==='native'&&removed.has(layer.nativePlacement.above.id)){layer.nativePlacement=structuredClone(placement);scopes.add(placementKey(retainedPixelAnchor(image,layer)));}
 image.pixelLayers=(image.pixelLayers||[]).filter(layer=>!contained.has(layer.id));
 image.layerOrder=oldOrder.filter(key=>!contained.has(key.startsWith('pixel:')?key.slice(6):null));
 for(const scope of scopes){const keys=new Set(image.pixelLayers.filter(layer=>layer.nativePlacement&&placementKey(retainedPixelAnchor(image,layer))===scope).map(layer=>'pixel:'+layer.id)),desired=before.filter(key=>keys.has(key)).reverse();let next=0;image.layerOrder=image.layerOrder.map(key=>keys.has(key)?desired[next++]:key);}
 if(image.operations)image.operations=image.operations.filter(op=>!(op.target?.kind==='native'&&removed.has(op.target.id)||op.target?.kind==='pixel'&&contained.has(op.target.id)));
 journal.push({kind:'delete',layer:id});image.nativeTarget=retainedImportedLayers(image)[0]?.id??null;delete image.nativeProject;if(replayBefore)recordPhotoReplay(replayBefore,image,{producer:'nativeDelete'});
}
