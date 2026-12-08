import {shapePattern} from './photo-shape-pattern.mjs';
import {shapeGradient} from './photo-shape-gradient.mjs';
import {retainedImportedLayers} from './photo-imported-layers.mjs';
import {nativeJournal} from './photo-layer-order.mjs';
import {requireTypeFace} from './photo-fonts.mjs';
export function nativeTypePatch(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['text','antialias','format'].includes(key)))throw Error('Choose supported retained text fields.');
 const patch={};if(Object.hasOwn(value,'text')){if(typeof value.text!=='string'||value.text.length>1000000||value.text.includes('\0')||value.text.isWellFormed&&!value.text.isWellFormed())throw Error('Use well-formed text of at most one million UTF-16 units without null characters.');patch.text=value.text;}
 if(Object.hasOwn(value,'antialias')){if(!['none','sharp','crisp','strong','smooth'].includes(value.antialias))throw Error('Choose a listed text anti-aliasing method.');patch.antialias=value.antialias;}if(Object.hasOwn(value,'format'))patch.format=nativeTypeFormat(value.format);return patch;
}
export function editImportedType(image,id,value){
 const patch=nativeTypePatch(value);requireTypeFace(image,patch.format?.style.font);const tree=retainedImportedLayers(image),source=tree.find(layer=>layer.id===id);if(source?.kind!=='Type')throw Error('Select retained text, or open smart-object contents to edit its source text.');
 for(let layer=source;layer;layer=tree.find(parent=>parent.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before editing text.');
 if(!Object.keys(patch).length)return false;nativeJournal(image).push({kind:'type',layer:id,patch});delete image.nativeProject;return true;
}
export function nativeTypeDraft(info){return {text:info.text,antialias:info.antialias.toLowerCase()};}
export function nativeTypeChanges(info,draft){const patch={};for(const key of ['text','antialias'])if(draft[key]!==nativeTypeDraft(info)[key])patch[key]=draft[key];if(draft.format)patch.format=draft.format;return nativeTypePatch(patch);}

export const retainedTypeFonts=['Source Serif 4','Source Sans 3','Inter','JetBrains Mono'];
function checkGradientEdit(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||!Object.keys(value).length)throw Error('Choose at least one retained gradient parameter to change.');
 const numbers={angle:[-180,180],scale:[1,1000],offsetX:[-10,10],offsetY:[-10,10]};
 for(const [key,v]of Object.entries(value)){
  if(key==='style'){if(!['linear','radial','angle','reflected','diamond'].includes(v))throw Error('Choose a listed retained gradient style.');}
  else if(numbers[key]){const [min,max]=numbers[key];if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Set retained gradient '+key+' between '+min+' and '+max+'.');}
  else if(['reverse','dither'].includes(key)){if(typeof v!=='boolean')throw Error('Choose whether retained gradient '+key+' is enabled.');}
  else throw Error('Choose supported retained gradient parameters; replace the gradient to choose new color stops.');
 }
}
function checkPatternEdit(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||!Object.keys(value).length)throw Error('Choose at least one retained pattern parameter to change.');
 const bounds={scale:[1,1000],angle:[-180,180],offsetX:[-100000,100000],offsetY:[-100000,100000]};
 for(const [key,v]of Object.entries(value)){
  if(key==='link'){if(typeof v!=='boolean')throw Error('Choose whether retained pattern paint links to its layer.');}
  else if(bounds[key]){const [min,max]=bounds[key];if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Set retained pattern '+key+' between '+min+' and '+max+'.');}
  else throw Error('Edit retained pattern placement, or explicitly replace the tile to change its identity.');
 }
}
export function nativeTypeFormat(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['range','style'].includes(k)))throw Error('Choose a text formatting range and supported style fields.');
 const {range,style}=value;if(range!==undefined&&(!Array.isArray(range)||range.length!==2||range.some(v=>!Number.isSafeInteger(v)||v<0)||range[1]<=range[0]))throw Error('Select a nonempty Unicode character range to format.');
 if(!style||typeof style!=='object'||Array.isArray(style)||!Object.keys(style).length)throw Error('Choose at least one text formatting change.');
 const numbers={opacity:[0,100],size:[.1,1296],tracking:[-1000,10000],leading:[.01,5000],baselineShift:[-5000,5000],horizontalScale:[1,1000],verticalScale:[1,1000],firstLineIndent:[-10000,10000],startIndent:[-10000,10000],endIndent:[-10000,10000],spaceBefore:[0,10000],spaceAfter:[0,10000],autoLeading:[1,1000]};
 const choices={font:retainedTypeFonts,align:['left','center','right','justify','justifyCenter','justifyRight','justifyAll'],direction:['auto','ltr','rtl'],caps:['normal','small','all'],baseline:['normal','superscript','subscript'],kerning:['metrics','optical','off']};
 for(const [key,v] of Object.entries(style)){
  if(key==='leading'&&v==='auto')continue;
  if(key==='patternEdit'){checkPatternEdit(v);if(['color','gradient','gradientEdit','pattern'].some(k=>Object.hasOwn(style,k)))throw Error('Choose either a retained pattern edit or replacement paint.');continue;}
  if(key==='pattern'){if(v!==null){const p=shapePattern(v);if(p.phase.some(n=>Math.abs(n)>100000))throw Error('Keep text pattern offsets within 100000 image pixels.');}if(['color','gradient','gradientEdit'].some(k=>Object.hasOwn(style,k)&&!(k==='gradient'&&v===null&&style.gradient===null)))throw Error('Choose one solid, gradient or pattern text paint change.');continue;}
  if(key==='gradientEdit'){checkGradientEdit(v);if(Object.hasOwn(style,'color')||Object.hasOwn(style,'gradient')||Object.hasOwn(style,'pattern'))throw Error('Choose either a retained gradient edit or replacement paint.');continue;}
  if(key==='gradient'){if(v!==null){const g=shapeGradient(v);if(g.stops.length>64||g.opacityStops.length>64||g.angle< -180||g.angle>180||g.offset.some(v=>Math.abs(v)>10)||!g.align)throw Error('Keep text gradients within 64 stops, angle -180 to 180 and aligned to the layer.');if(style.color!==undefined)throw Error('Choose either a solid text color or a gradient.');}continue;}
  if(key==='color'){if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v))throw Error('Choose a six-digit sRGB text color.');continue;}
  if(numbers[key]){const [min,max]=numbers[key];if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)throw Error('Set text '+key+' between '+min+' and '+max+'.');}
  else if(choices[key]){if(!(key==='font'&&typeof v==='string'&&/^local:[a-f0-9]{64}$/.test(v))&&!choices[key].includes(v))throw Error('Choose a listed text '+key+'.');}
  else if(['underline','strikethrough','fauxBold','fauxItalic','ligatures','hyphenate'].includes(key)){if(typeof v!=='boolean')throw Error('Choose whether text '+key+' is enabled.');}
  else throw Error('Choose supported retained text style fields.');
 }
 return structuredClone(value);
}
export function nativeTypeSelection(text,start,end){
 if(typeof text!=='string'||![start,end].every(v=>Number.isSafeInteger(v)&&v>=0&&v<=text.length)||end<=start)throw Error('Select the text characters to format.');
 const boundary=i=>i>0&&i<text.length&&/[\uD800-\uDBFF]/.test(text[i-1])&&/[\uDC00-\uDFFF]/.test(text[i]);if(boundary(start)||boundary(end))throw Error('Select complete Unicode characters to format.');
 return [Array.from(text.slice(0,start)).length,Array.from(text.slice(0,end)).length];
}
