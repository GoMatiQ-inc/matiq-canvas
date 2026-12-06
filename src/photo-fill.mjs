import {shapeGradient,shapeGradientDraft,shapeGradientPaint} from './photo-shape-gradient.mjs';
import {shapeAppearanceDraft} from './photo-shape.mjs';
import {retainedImportedLayers} from './photo-imported-layers.mjs';
import {nativeJournal} from './photo-layer-order.mjs';
const defaults={stops:[[0,'#000000'],[1,'#ffffff']],opacityStops:[],midpoints:[],style:'linear',angle:90,scale:100,offset:[0,0],reverse:false,dither:false,align:true};
export function fillPatch(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==1||!['solid','gradient'].includes(Object.keys(value)[0]))throw Error('Edit one retained solid or gradient Fill source.');
 const kind=Object.keys(value)[0],paint=value[kind];if(!paint||typeof paint!=='object'||Array.isArray(paint)||!Object.keys(paint).length)throw Error('Change a Fill appearance field.');
 if(kind==='gradient')shapeGradient({...defaults,...(!paint.stops&&Array.isArray(paint.midpoints)&&paint.midpoints.length?{stops:Array.from({length:paint.midpoints.length+1},(_,i)=>[i/paint.midpoints.length,'#000000'])}:{}),...paint});else for(const [key,v]of Object.entries(paint)){if(key==='color'){if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v))throw Error('Choose an sRGB Fill color.');}else if(key==='opacity'){if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>100)throw Error('Set Fill opacity between 0 and 100.');}else throw Error('Edit Fill color or opacity.');}
 return structuredClone(value);
}
export function editImportedFill(image,id,value){
 if(value&&typeof value==='object'&&!Array.isArray(value)&&!Object.keys(value).length)return false;const patch=fillPatch(value),tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id);if(source?.kind!=='Fill')throw Error('Select a retained Fill source.');
 for(let layer=source;layer;layer=tree.find(parent=>parent.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before editing Fill appearance.');
 nativeJournal(image).push({kind:'fill',layer:id,patch});delete image.nativeProject;return true;
}
export function fillAppearanceChanges(info,draft){
 if(draft.fillMode==='keep')return {};if(draft.fillMode!==info.fillLayer)throw Error('Edit the retained Fill type.');
 const patch={};if(info.fillLayer==='solid'){const old=shapeAppearanceDraft(info);if(draft.fillColor!==old.fillColor)patch.color=draft.fillColor;if(draft.fillOpacity!==old.fillOpacity)patch.opacity=draft.fillOpacity;}
 else{const old=shapeGradientPaint(shapeGradientDraft(info.fill)).gradient,current=shapeGradientPaint(draft.fillGradient).gradient;for(const key of Object.keys(current))if(JSON.stringify(old[key])!==JSON.stringify(current[key]))patch[key]=current[key];}
 return Object.keys(patch).length?fillPatch({[info.fillLayer]:patch}):{};
}
