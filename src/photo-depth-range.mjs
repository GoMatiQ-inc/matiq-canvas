// Relative inverse depth is normalized per image: zero is far, one is near.
export function depthPreviewSize(width,height){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1)throw Error('Open an image with valid pixel dimensions before estimating depth.');
 const scale=518/Math.max(width,height);return {width:Math.max(14,Math.round(width*scale/14)*14),height:Math.max(14,Math.round(height*scale/14)*14)};
}
export function depthCoverage(samples,{from,to,feather=0,invert=false}){
 if(!(samples instanceof Float32Array)||!samples.length||![from,to,feather].every(Number.isFinite)||from<0||to>100||from>to||feather<0||feather>50||typeof invert!=='boolean')throw Error('Choose ordered depth boundaries from 0 to 100 and feather from 0 to 50.');
 const lo=from/100,hi=to/100,soft=feather/100,out=new Uint8ClampedArray(samples.length);
 for(let i=0;i<samples.length;i++){const v=samples[i];if(!Number.isFinite(v)||v<0||v>1)throw Error('Keep a verified relative-depth preview before applying the mask.');const amount=soft?Math.min(1,Math.max(0,(v-lo+soft)/soft),Math.max(0,(hi+soft-v)/soft)):(v>=lo&&v<=hi?1:0);out[i]=Math.round((invert?1-amount:amount)*255);}
 return out;
}
