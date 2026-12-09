import {recordPhotoReplay} from './photo-replay.mjs';
import {photoPlacementStack,photoPlacementPeers,photoPlacementParent,placementKey} from './photo-placement.mjs';
import {photoLayers,nativeJournal} from './photo-layer-order.mjs';
import {retainedImportedLayers,retainedPixelParent,retainedPixelAnchor,importedSubtree} from './photo-imported-layers.mjs';
export function deletePhotoLayer(image,kind,id){
 const replayBefore=image.replay?structuredClone(image):null;
 const field={pixel:'pixelLayers',vector:'vectorLayers',adjustment:'adjustments'}[kind],source=image[field]?.find(layer=>layer.id===id),order=photoLayers(image).map(entry=>entry.key);
 if(!field||!source)throw Error('Select an editable Photo layer before deleting it.');
 if(image.locked||source.locked)throw Error('Unlock the selected Photo layer before deleting it.');
 const parentKey=kind==='pixel'?retainedPixelParent(image,source):photoPlacementParent(image,kind+':'+id),parent=typeof parentKey==='string'&&parentKey.startsWith('native:')?Number(parentKey.slice(7)):parentKey??null,tree=retainedImportedLayers(image),seen=new Set();
 for(let owner=tree.find(layer=>layer.id===parent);owner;owner=tree.find(layer=>layer.id===owner.parent)){if(seen.has(owner.id))throw Error('Restore acyclic imported parents before deleting this Photo layer.');seen.add(owner.id);if(owner.locked)throw Error('Unlock '+owner.name+' before deleting its Photo layers.');}
 if(kind==='pixel')for(const layer of image.pixelLayers)if(layer.nativePlacement?.above.kind==='pixel'&&layer.nativePlacement.above.id===id){if(source.nativePlacement)layer.nativePlacement={...structuredClone(source.nativePlacement),parent};else delete layer.nativePlacement;}
 image[field]=image[field].filter(layer=>layer.id!==id);image.layerOrder=order.filter(key=>key!==kind+':'+id);
 if(image.operations)image.operations=image.operations.filter(operation=>operation.target?.kind!==kind||operation.target.id!==id);delete image.nativeProject;if(replayBefore)recordPhotoReplay(replayBefore,image,{producer:'generatedDelete',styleEvents:true,filterLifetimes:true});
}

function reanchorReplayPeers(image, source, affected, fallback) {
 const peers = photoPlacementPeers(image, 'native:' + source.id).siblings
  .filter(peer => peer.key !== 'native:' + source.id);
 const entries = new Map(affected.map(entry => [entry.key, entry]));
 const stationary = peer => !entries.has(peer.key) && peer.kind !== 'base';
 const firstStationary = peers.findIndex(stationary), lastStationary = peers.findLastIndex(stationary);
 const positionBeside = (peer, position) => ({
  above: {kind: peer.kind, id: peer.kind === 'native' ? Number(peer.key.slice(7)) : peer.key.slice(peer.kind.length + 1)},
  position, parent: source.parent ?? null
 });
 for (const [index, peer] of peers.entries()) {
  const entry = entries.get(peer.key);
  if (!entry) continue;
  // The native delete leaves its surviving siblings in place. Retarget beside
  // those siblings so replay cannot move a refinement across a generated layer.
  const usePrevious = (firstStationary !== -1 && firstStationary < index) || lastStationary < index;
  const neighbor = usePrevious ? peers[index - 1] : peers[index + 1];
  entry.layer.nativePlacement = neighbor && neighbor.kind !== 'base'
   ? positionBeside(neighbor, usePrevious ? 'below' : 'above')
   : structuredClone(fallback);
 }
}

export function deleteImportedLayer(image,id){
 const replayBefore=image.replay?structuredClone(image):null;
 const layers=retainedImportedLayers(image),source=layers.find(layer=>layer.id===id);if(!source)throw Error('Select a retained imported layer before deleting it.');
 const removed=new Set(importedSubtree(layers,id).map(layer=>layer.id)),containedEntries=photoLayers(image).filter(entry=>{const parent=entry.kind==='pixel'?retainedPixelParent(image,entry.layer):photoPlacementParent(image,entry.key);return removed.has(typeof parent==='string'&&parent.startsWith('native:')?Number(parent.slice(7)):parent);}),containedKeys=new Set(containedEntries.map(entry=>entry.key)),seen=new Set();
 if(image.locked)throw Error('Unlock the Photo image before deleting its layers.');
 for(let owner=source;owner;owner=layers.find(layer=>layer.id===owner.parent)){if(seen.has(owner.id))throw Error('Restore acyclic imported parents before deleting this layer.');seen.add(owner.id);if(owner.locked)throw Error('Unlock '+owner.name+' before deleting it.');}
 for(const layer of layers.filter(layer=>removed.has(layer.id)))if(layer.locked)throw Error('Unlock '+layer.name+' before deleting it.');
 for(const {layer,kind}of containedEntries){if(layer.locked)throw Error('Unlock '+layer.name+' before deleting its group.');if(kind==='adjustment'&&layer.enabled===false&&layer.nativeIdentity!==1)throw Error('Enable or move the disabled adjustment before deleting its retained group.');}
 const before=photoPlacementStack(image).map(row=>row.key),oldOrder=photoLayers(image).map(entry=>entry.key),siblings=layers.filter(layer=>layer.parent===source.parent),index=siblings.indexOf(source),below=siblings[index+1],above=siblings[index-1];
 const placement=below?{above:{kind:'native',id:below.id},parent:source.parent??null}:above?{above:{kind:'native',id:above.id},position:'below',parent:source.parent??null}:source.parent!==null&&source.parent!==undefined?{above:{kind:'native',id:source.parent},position:'into',parent:source.parent}:{above:{kind:'root'},parent:null};
 const journal=nativeJournal(image),scopes=new Set();
 const anchor=entry=>entry.kind==='pixel'?retainedPixelAnchor(image,entry.layer):entry.layer.nativePlacement?{...entry.layer.nativePlacement.above,...(entry.layer.nativePlacement.position?{position:entry.layer.nativePlacement.position}:{})}:null;
 const surviving = photoLayers(image).filter(entry => !containedKeys.has(entry.key));
 const affected = surviving.filter(entry => entry.layer.nativePlacement?.above.kind === 'native' && removed.has(entry.layer.nativePlacement.above.id));
 if (replayBefore && affected.length) {
  const affectedKeys = new Set(affected.map(entry => entry.key));
  const byKey = new Map(surviving.map(entry => [entry.key, entry.layer]));
  for (const entry of surviving) {
   if (affectedKeys.has(entry.key)) continue;
   let target = entry.layer.nativePlacement?.above;
   const visited = new Set([entry.key]);
   while (target && target.kind !== 'native' && target.kind !== 'root') {
    const key = target.kind + ':' + target.id;
    if (visited.has(key)) throw Error('Restore acyclic retained layer placement before deleting an anchor.');
    visited.add(key);
    if (affectedKeys.has(key)) {
     affected.push(entry);
     affectedKeys.add(entry.key);
     break;
    }
    target = byKey.get(key)?.nativePlacement?.above;
   }
  }
  reanchorReplayPeers(image, source, affected, placement);
 } else for (const entry of affected) {
  entry.layer.nativePlacement = structuredClone(placement);
  scopes.add(placementKey(anchor(entry)));
 }
 for(const [kind,field]of [['pixel','pixelLayers'],['vector','vectorLayers'],['adjustment','adjustments']])if(image[field]||kind==='pixel'&&!replayBefore)image[field]=(image[field]||[]).filter(layer=>!containedKeys.has(kind+':'+layer.id));
 image.layerOrder=oldOrder.filter(key=>!containedKeys.has(key));
 for(const scope of scopes){const keys=new Set(photoLayers(image).filter(entry=>entry.layer.nativePlacement&&placementKey(anchor(entry))===scope).map(entry=>entry.key)),desired=before.filter(key=>keys.has(key)).reverse();let next=0;image.layerOrder=image.layerOrder.map(key=>keys.has(key)?desired[next++]:key);}
 if(image.operations)image.operations=image.operations.filter(op=>!(op.target?.kind==='native'&&removed.has(op.target.id)||containedKeys.has(op.target?.kind+':'+op.target?.id)));
 journal.push({kind:'delete',layer:id});image.nativeTarget=retainedImportedLayers(image)[0]?.id??null;delete image.nativeProject;if(replayBefore)recordPhotoReplay(replayBefore,image,{producer:'nativeDelete',styleEvents:true,filterLifetimes:true});
}
