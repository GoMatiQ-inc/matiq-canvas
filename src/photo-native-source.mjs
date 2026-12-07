import {sourceReference} from './photo-pixel-smart.mjs';
// Display bytes stay on the caller; retained checkpoints bind native processing.
export function nativePhotoGraph(graph){
 const next=structuredClone(graph),strip=current=>{if(current.nativeSource){sourceReference(current.nativeSource);delete current.source;delete current.nativeSource.preview;}if(current.modelOriginalGraph)strip(current.modelOriginalGraph);};strip(next);return next;
}
export function nativeScenePayload(scene){
 const next=structuredClone(scene),visit=(value,depth=0)=>{if(!value||typeof value!=='object')return;if(depth>64)throw Error('Keep native scene source ownership within sixty-four nested objects.');if(value.graph)value.graph=nativePhotoGraph(value.graph);for(const [key,child]of Object.entries(value))if(key!=='graph'){if(Array.isArray(child))for(const item of child)visit(item,depth+1);else visit(child,depth+1);}};visit(next);return next;
}
