import {retainedImportedLayers} from './photo-imported-layers.mjs';
import {nativeJournal} from './photo-layer-order.mjs';
export function patternFillPatch(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['scale','angle','link','phase'].includes(key)))throw Error('Edit pattern placement without replacing its retained asset.');
 const patch=structuredClone(value),number=(n,min,max,label)=>{if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Set pattern '+label+' between '+min+' and '+max+'.');};
 if(Object.hasOwn(patch,'scale'))number(patch.scale,1,1000,'scale');if(Object.hasOwn(patch,'angle'))number(patch.angle,-180,180,'angle');if(Object.hasOwn(patch,'link')&&typeof patch.link!=='boolean')throw Error('Choose whether the pattern links to its layer.');
 if(Object.hasOwn(patch,'phase')){if(!Array.isArray(patch.phase)||patch.phase.length!==2)throw Error('Set pattern offsets as X and Y.');for(const n of patch.phase)number(n,-10000000,10000000,'offset');}return patch;
}
export function editPatternFill(image,id,value){
 const patch=patternFillPatch(value),tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id);if(source?.kind!=='Fill')throw Error('Select a retained Pattern Fill layer.');
 for(let layer=source;layer;layer=tree.find(parent=>parent.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before editing pattern placement.');
 if(!Object.keys(patch).length)return false;nativeJournal(image).push({kind:'patternFill',layer:id,patch});delete image.nativeProject;return true;
}
export function patternFillChanges(info,paint){
 const patch={};for(const key of ['scale','angle','link','phase'])if(JSON.stringify(info.fill[key])!==JSON.stringify(paint[key]))patch[key]=paint[key];return patternFillPatch(patch);
}
