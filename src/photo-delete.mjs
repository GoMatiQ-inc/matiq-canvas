import {photoLayers} from './photo-layer-order.mjs';
import {retainedImportedLayers,retainedPixelParent} from './photo-imported-layers.mjs';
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
