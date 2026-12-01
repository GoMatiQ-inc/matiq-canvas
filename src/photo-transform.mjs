// Shared renderer/native validation for editable affine transforms.
export function transformParams(action={}){
 const finite=(value,fallback,min,max,label)=>{const n=value??fallback;if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Set transform '+label+' between '+min+' and '+max+'.');return n;};
 const settings=action.settings,interpolation=action.interpolation||settings?.interpolation||(action.matrix?'bicubic':'nearest');
 if(!['nearest','bilinear','bicubic'].includes(interpolation))throw Error('Choose nearest, bilinear or bicubic transform interpolation.');
 if(action.matrix!==undefined){const m=action.matrix;if(!Array.isArray(m)||m.length!==6||m.some((v,i)=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>(i<4?100:100000))||Math.abs(m[0]*m[3]-m[1]*m[2])<1e-8)throw Error('Use an invertible finite transform matrix.');return {matrix:[...m],interpolation};}
 if(!settings)return {matrix:[1,0,0,1,finite(action.dx,0,-100000,100000,'horizontal movement'),finite(action.dy,0,-100000,100000,'vertical movement')],interpolation};
 if((settings.transform||'free transform')!=='free transform'||(settings.bend??0)!==0)throw Error('Choose free transform with zero warp bend; perspective, distort and warp controls still need integration.');
 if(settings.preserve===false)throw Error('Keep Preserve original enabled for editable transforms.');
 for(const key of ['flipX','flipY'])if(settings[key]!==undefined&&typeof settings[key]!=='boolean')throw Error('Choose an explicit transform flip setting.');
 const reference=({'top left':'topLeft','top right':'topRight','bottom left':'bottomLeft','bottom right':'bottomRight'}[settings.reference]||settings.reference||'center');if(!['center','topLeft','top','topRight','left','right','bottomLeft','bottom','bottomRight'].includes(reference))throw Error('Choose a supported transform origin.');
 return {dx:finite(settings.dx,0,-100000,100000,'horizontal movement'),dy:finite(settings.dy,0,-100000,100000,'vertical movement'),scaleX:finite(settings.scaleX,100,.1,1000,'horizontal scale')*(settings.flipX?-1:1),scaleY:finite(settings.scaleY,100,.1,1000,'vertical scale')*(settings.flipY?-1:1),rotate:finite(settings.angle,0,-180,180,'rotation'),reference,interpolation};
}
