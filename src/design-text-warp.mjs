import {transformParams,warpStyles} from './photo-transform.mjs';
export const textWarpStyles=warpStyles.filter(s=>!['custom','cylinder'].includes(s));
export function normalizeTextWarp(value){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Supply explicit bounded text warp settings.');
 const p=transformParams({settings:{...value,transform:'warp'}});
 if(typeof p.style!=='string'||['custom','cylinder'].includes(p.style))throw Error('Choose a text warp preset; mesh and cylinder text remain separate transforms.');
 return {warpStyle:p.style,bend:p.bend,hDistort:p.hDistort,vDistort:p.vDistort,vertical:p.vertical};
}
export function nativeTextWarpParams(value){
 const p=normalizeTextWarp(value);return {style:p.warpStyle,bend:p.bend,horizontalDistortion:p.hDistort,verticalDistortion:p.vDistort,orientation:p.vertical?'vertical':'horizontal'};
}
export function hasTextWarp(objects,depth=0){
 if(depth>64)throw Error('Keep text warp groups within sixty-four levels.');
 let active=false;
 for(const o of objects){
  if(o.canvasTextWarp){const p=normalizeTextWarp(o.canvasTextWarp);if(p.warpStyle!=='none'&&(p.bend||p.hDistort||p.vDistort)){if(o.curveAmount)throw Error('Choose a preset warp or a curve for this text; remove one before exporting.');active=true;}}
  if(Array.isArray(o.objects))active=hasTextWarp(o.objects,depth+1)||active;
  if(o.clipPath)active=hasTextWarp([o.clipPath],depth+1)||active;
 }
 return active;
}
