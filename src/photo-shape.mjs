import {shapePattern} from './photo-shape-pattern.mjs';
import {shapeGradient,shapeGradientDraft,shapeGradientPaint} from './photo-shape-gradient.mjs';
import {retainedImportedLayers} from './photo-imported-layers.mjs';
import {nativeJournal} from './photo-layer-order.mjs';
const strokeKeys=['width','opacity','align','cap','join','miterLimit','dashes','dashOffset','paint'];
function object(value,keys,label){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))throw Error('Choose supported '+label+' fields.');}
function number(value,min,max,label){if(typeof value!=='number'||!Number.isFinite(value)||value<min||value>max)throw Error('Set '+label+' between '+min+' and '+max+'.');}
function paint(value){if(value&&Object.hasOwn(value,'pattern'))return shapePattern(value);if(value&&Object.hasOwn(value,'gradient')){object(value,['gradient'],'shape paint');return {gradient:shapeGradient(value.gradient)};}object(value,['color','opacity'],'shape paint');if(typeof value.color!=='string'||!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(value.color))throw Error('Choose a hexadecimal shape color.');number(value.opacity,0,100,'shape paint opacity');return structuredClone(value);}
export function shapeEditPatch(value){
 object(value,['fill','stroke'],'shape appearance');const patch={};
 if(Object.hasOwn(value,'fill'))patch.fill=value.fill===null?null:paint(value.fill);
 if(Object.hasOwn(value,'stroke')){
  if(value.stroke===null)patch.stroke=null;else{
   object(value.stroke,strokeKeys,'shape stroke');patch.stroke=structuredClone(value.stroke);
   for(const [key,min,max]of [['width',0,1000000],['opacity',0,100],['miterLimit',1,500],['dashOffset',-1000000,1000000]])if(Object.hasOwn(value.stroke,key))number(value.stroke[key],min,max,'stroke '+key);
   for(const [key,options]of [['align',['inside','center','outside']],['cap',['butt','round','square']],['join',['miter','round','bevel']]])if(Object.hasOwn(value.stroke,key)&&!options.includes(value.stroke[key]))throw Error('Choose a listed stroke '+key+'.');
   if(Object.hasOwn(value.stroke,'dashes')){const d=value.stroke.dashes;if(!Array.isArray(d)||d.length>32||d.some(n=>typeof n!=='number'||!Number.isFinite(n)||n<0||n>10000)||d.length&&d.every(n=>n===0))throw Error('Use at most 32 dash lengths from 0 to 10000 widths with a positive cycle.');}
   if(Object.hasOwn(value.stroke,'paint'))patch.stroke.paint=paint(value.stroke.paint);
   if(!Object.keys(patch.stroke).length)delete patch.stroke;
  }
 }
 return patch;
}
export function editImportedShape(image,id,value){
 const patch=shapeEditPatch(value),tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id);if(source?.kind!=='Shape')throw Error('Select a retained shape, or open smart-object contents to edit its source shape.');
 for(let layer=source;layer;layer=tree.find(parent=>parent.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before editing the shape.');
 if(!Object.keys(patch).length)return false;nativeJournal(image).push({kind:'shape',layer:id,patch});delete image.nativeProject;return true;
}

export function shapeAppearanceDraft(info){
 const color=value=>typeof value==='string'&&/^#[0-9a-f]{6}/i.test(value)?value.slice(0,7):'#243d2d',alpha=value=>typeof value==='string'&&value.length===9?parseInt(value.slice(7),16)/255*100:100,stroke=info.stroke;
 const patterns=[info.fill,stroke?.fill].filter(p=>p?.pattern).map(p=>structuredClone(p));return {fillCustomPattern:{scale:info.fill?.scale??100,angle:info.fill?.angle??0,link:info.fill?.link??true,phase:structuredClone(info.fill?.phase||[0,0])},strokeCustomPattern:{scale:stroke?.fill?.scale??100,angle:stroke?.fill?.angle??0,link:stroke?.fill?.link??true,phase:structuredClone(stroke?.fill?.phase||[0,0])},patterns,fillPattern:structuredClone(info.fill?.pattern?info.fill:patterns[0]),strokePattern:structuredClone(stroke?.fill?.pattern?stroke.fill:patterns[0]),fillGradient:shapeGradientDraft(info.fill),strokeGradient:shapeGradientDraft(stroke?.fill),fillMode:'keep',fillColor:color(info.fill),fillOpacity:alpha(info.fill),strokeMode:'keep',strokeColor:color(stroke?.fill),strokePaintOpacity:alpha(stroke?.fill),width:stroke?.width??1,opacity:stroke?.opacity??100,align:stroke?.align??'center',cap:stroke?.cap??'butt',join:stroke?.join??'miter',miterLimit:stroke?.miterLimit??10,dashes:(stroke?.dashes||[]).join(' '),dashOffset:stroke?.dashOffset??0};
}
export function shapeAppearancePatch(info,draft){
 for(const key of ['fillMode','strokeMode'])if(!['keep','solid','gradient','pattern','customPattern','none'].includes(draft[key]))throw Error('Choose Keep, Solid, Gradient, Pattern or None for the shape paint.');
 const custom=value=>shapePattern({pattern:value.patternName||'Local PNG or PAT pattern',id:'',source:value.patternSource,scale:value.scale,angle:value.angle,link:value.link,phase:value.phase});
 const patch={};if(draft.fillMode==='customPattern')patch.fill=custom(draft.fillCustomPattern);else if(draft.fillMode==='pattern')patch.fill=shapePattern(draft.fillPattern);else if(draft.fillMode==='gradient')patch.fill=shapeGradientPaint(draft.fillGradient);else if(draft.fillMode==='solid')patch.fill={color:draft.fillColor,opacity:draft.fillOpacity};else if(draft.fillMode==='none'&&info.fill!==null)patch.fill=null;
 if(draft.strokeMode==='none'){if(info.stroke!==null)patch.stroke=null;}else if(info.stroke||['solid','gradient','pattern','customPattern'].includes(draft.strokeMode)){
  const stroke={};for(const key of ['width','opacity','align','cap','join','miterLimit','dashOffset'])if(draft[key]!==info.stroke?.[key])stroke[key]=draft[key];
  const dashes=String(draft.dashes).trim()?String(draft.dashes).trim().split(/[ ,]+/).map(Number):[];if(JSON.stringify(dashes)!==JSON.stringify(info.stroke?.dashes||[]))stroke.dashes=dashes;
  if(draft.strokeMode==='customPattern')stroke.paint=custom(draft.strokeCustomPattern);else if(draft.strokeMode==='pattern')stroke.paint=shapePattern(draft.strokePattern);else if(draft.strokeMode==='gradient')stroke.paint=shapeGradientPaint(draft.strokeGradient);else if(draft.strokeMode==='solid')stroke.paint={color:draft.strokeColor,opacity:draft.strokePaintOpacity};if(Object.keys(stroke).length)patch.stroke=stroke;
 }
 return shapeEditPatch(patch);
}
