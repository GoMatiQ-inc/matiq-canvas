import {retainedImportedLayers} from './photo-imported-layers.mjs';
import {nativeJournal} from './photo-layer-order.mjs';
export function nativeTypePatch(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['text','antialias'].includes(key)))throw Error('Choose supported retained text fields.');
 const patch={};if(Object.hasOwn(value,'text')){if(typeof value.text!=='string'||value.text.length>1000000||value.text.includes('\0')||value.text.isWellFormed&&!value.text.isWellFormed())throw Error('Use well-formed text of at most one million UTF-16 units without null characters.');patch.text=value.text;}
 if(Object.hasOwn(value,'antialias')){if(!['none','sharp','crisp','strong','smooth'].includes(value.antialias))throw Error('Choose a listed text anti-aliasing method.');patch.antialias=value.antialias;}return patch;
}
export function editImportedType(image,id,value){
 const patch=nativeTypePatch(value),tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id);if(source?.kind!=='Type')throw Error('Select retained text, or open smart-object contents to edit its source text.');
 for(let layer=source;layer;layer=tree.find(parent=>parent.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before editing text.');
 if(!Object.keys(patch).length)return false;nativeJournal(image).push({kind:'type',layer:id,patch});delete image.nativeProject;return true;
}
export function nativeTypeDraft(info){return {text:info.text,antialias:info.antialias.toLowerCase()};}
export function nativeTypeChanges(info,draft){const patch={};for(const key of ['text','antialias'])if(draft[key]!==nativeTypeDraft(info)[key])patch[key]=draft[key];return nativeTypePatch(patch);}
