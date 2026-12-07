import {retainedImportedLayers,retainedPixelParent} from './photo-imported-layers.mjs';
export {nativeJournal} from './photo-layer-order.mjs';
import {photoLayers,nativeJournal} from './photo-layer-order.mjs';
import {beginPhotoReplay,recordPhotoReplay} from './photo-replay.mjs';
import {nativePreviewSource} from './project-native-refs.mjs';
export function refinementGraph(graph,target,result,id){
 if(!['layerMask','newLayer','newLayerWithMask'].includes(result.output))throw Error('Choose a retained mask or layer output before changing this photo.');
 const next=structuredClone(graph),order=photoLayers(next).map(entry=>entry.key);
 delete next.nativeProject;
 const field={pixel:'pixelLayers',vector:'vectorLayers',adjustment:'adjustments'}[target.kind],owner=field?next[field]?.find(layer=>layer.id===target.id):next;
 if(!owner)throw Error('Restore the selected layer before applying Select and Mask.');
 const reference=preview=>{const ref={...result.reference,...(preview?{preview:'data:'+preview.mime+';base64,'+preview.base64}:{})};nativePreviewSource(ref);return ref;};
 const mask=()=>({id:id+'-mask',kind:'native-mask',target:'mask',nativeMaskSource:reference(result.mask?.preview)});
 if(result.output==='layerMask'){
  const action=mask();
  if(target.kind==='native'){
   action.nativeLayer=target.id;nativeJournal(next).push({kind:'mask',id:action.id});
   next.nativeLayerChanges||=[];let change=next.nativeLayerChanges.find(layer=>layer.id===target.id);
   if(!change){change={id:target.id};next.nativeLayerChanges.push(change);}Object.assign(change,{maskPresent:true,maskEnabled:result.mask.enabled,maskLinked:result.mask.linked});
  }else Object.assign(owner,{maskPresent:true,maskEnabled:result.mask.enabled,maskLinked:result.mask.linked});
  owner.mask||=[];owner.mask.push(action);if(graph.replay)recordPhotoReplay(graph,next,{styleEvents:true,filterLifetimes:true});return next;
 }
 if(!id||next.pixelLayers?.some(layer=>layer.id===id))throw Error('Choose a unique refined layer identity.');
 const layer={id,name:result.name||'Refined layer',visible:true,opacity:100,strokes:[],nativeLayerSource:reference(result.preview)};
 if(result.mask)Object.assign(layer,{maskPresent:true,maskEnabled:result.mask.enabled,maskLinked:result.mask.linked,mask:[mask()]});
 if(target.kind==='native'){
  const source=retainedImportedLayers(next).find(layer=>layer.id===target.id);if(!source)throw Error('Restore the imported source before applying refinement.');
  nativeJournal(next).push({kind:'props',layer:target.id,patch:{visible:false}});
  next.nativeLayerChanges||=[];let change=next.nativeLayerChanges.find(layer=>layer.id===target.id);if(!change){change={id:target.id};next.nativeLayerChanges.push(change);}change.visible=false;
  layer.nativePlacement={above:{kind:'native',id:target.id},parent:source.parent??null};
 }else if(target.kind==='base')next.baseVisible=false;
 else{owner.visible=false;if(owner.nativePlacement)layer.nativePlacement={above:{kind:'pixel',id:owner.id},parent:retainedPixelParent(next,owner)};}
 next.pixelLayers||=[];next.pixelLayers.push(layer);
 const index=field?order.indexOf(target.kind+':'+target.id)+1:0;order.splice(index,0,'pixel:'+id);next.layerOrder=order;
 if(graph.replay)recordPhotoReplay(graph,next,{producer:'refinement',styleEvents:true,filterLifetimes:true});
 else if(layer.nativePlacement&&result.reference?.sourceHash&&next.vectorMasks===undefined&&!(next.operations||[]).some(op=>op.enabled!==false&&!['Image color and depth','Image size and resampling'].includes(op.label)))beginPhotoReplay(next,result.reference.sourceHash);
 return next;
}
