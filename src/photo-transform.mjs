// Shared renderer/native validation for editable transforms.
const styles={'none':'none','arc':'arc','arc lower':'arcLower','arc upper':'arcUpper','arch':'arch','bulge':'bulge','shell lower':'shellLower','shell upper':'shellUpper','flag':'flag','wave':'wave','fish':'fish','rise':'rise','fisheye':'fisheye','inflate':'inflate','squeeze':'squeeze','twist':'twist','cylinder':'cylinder','custom':'custom'};
export const warpStyles=Object.keys(styles);
export const defaultWarpMesh=()=>Array.from({length:16},(_,i)=>[(i%4)*100/3,Math.floor(i/4)*100/3]);
export function transformParams(action={},frame){
 const finite=(value,fallback,min,max,label)=>{const n=value??fallback;if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Set transform '+label+' between '+min+' and '+max+'.');return n;};
 const settings=action.settings,interpolation=action.interpolation||settings?.interpolation||(action.matrix?'bicubic':'nearest');
 if(!['nearest','bilinear','bicubic'].includes(interpolation))throw Error('Choose nearest, bilinear or bicubic transform interpolation.');
 if(action.matrix!==undefined){const m=action.matrix;if(!Array.isArray(m)||m.length!==6||m.some((v,i)=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>(i<4?100:100000))||Math.abs(m[0]*m[3]-m[1]*m[2])<1e-8)throw Error('Use an invertible finite transform matrix.');return {matrix:[...m],interpolation};}
 if(!settings)return {matrix:[1,0,0,1,finite(action.dx,0,-100000,100000,'horizontal movement'),finite(action.dy,0,-100000,100000,'vertical movement')],interpolation};
 if(settings.preserve===false)throw Error('Keep Preserve original enabled for editable transforms.');
 const mode=settings.transform||'free transform';
 if(mode!=='free transform'){
  const box=frame||[0,0,100,100];if(!Array.isArray(box)||box.length!==4||box.some(v=>!Number.isFinite(v))||box[2]<=box[0]||box[3]<=box[1])throw Error('Select nonempty layer content before this transform.');
  const point=([x,y])=>[box[0]+x*(box[2]-box[0])/100,box[1]+y*(box[3]-box[1])/100];
  if(mode==='perspective'||mode==='distort'){
   let quad;if(mode==='perspective'){const px=finite(settings.perspectiveX,0,-80,80,'horizontal perspective')/100,py=finite(settings.perspectiveY,0,-80,80,'vertical perspective')/100;quad=[[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>{const d=1+px*x+py*y;if(d<.1)throw Error('Reduce the combined perspective so every corner stays finite.');return [50+50*x/d,50+50*y/d];});}
   else quad=[['tlX','tlY',0,0],['trX','trY',100,0],['brX','brY',100,100],['blX','blY',0,100]].map(([x,y,dx,dy])=>[finite(settings[x],dx,-1000,1000,'corner X'),finite(settings[y],dy,-1000,1000,'corner Y')]);
   const turns=quad.map((p,i)=>{const q=quad[(i+1)%4],r=quad[(i+2)%4];return (q[0]-p[0])*(r[1]-q[1])-(q[1]-p[1])*(r[0]-q[0]);});if(turns.some(v=>v<=1e-6))throw Error('Keep transform corners clockwise and non-crossing with positive area.');
   return {command:'edit.transform',rect:[...box],quad:quad.map(point),interpolation};
  }
  if(mode==='warp'){
   const style=styles[settings.warpStyle||'arc']||Object.values(styles).find(style=>style===settings.warpStyle);if(!style)throw Error('Choose a listed warp style.');
   if(style==='custom'){const points=settings.meshPoints||defaultWarpMesh();if(!Array.isArray(points)||points.length!==16||points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1000)))throw Error('Keep sixteen finite warp control points within -1000 to 1000 percent.');return {command:'edit.transform.warp',rect:[...box],mesh:{us:[0,1],vs:[0,1],points:points.map(point)},interpolation};}
   if(style==='cylinder')return {command:'edit.transform.warp',rect:[...box],style,values:[box[0],box[3],box[2],box[1],finite(settings.cylinderTopDepth,25,1,100,'cylinder top depth')/100,finite(settings.cylinderBottomDepth,25,1,100,'cylinder bottom depth')/100,finite(settings.cylinderWrap,50,0,100,'cylinder wrap')/100],interpolation};
   if(settings.vertical!==undefined&&typeof settings.vertical!=='boolean')throw Error('Choose an explicit warp orientation.');
   return {command:'edit.transform.warp',rect:[...box],style,bend:finite(settings.bend,0,-100,100,'warp bend'),hDistort:finite(settings.hDistort,0,-100,100,'horizontal warp distortion'),vDistort:finite(settings.vDistort,0,-100,100,'vertical warp distortion'),vertical:settings.vertical??false,interpolation};
  }
  throw Error('Choose a connected transform mode; puppet warp is still being integrated.');
 }
 for(const key of ['flipX','flipY'])if(settings[key]!==undefined&&typeof settings[key]!=='boolean')throw Error('Choose an explicit transform flip setting.');
 const reference=({'top left':'topLeft','top right':'topRight','bottom left':'bottomLeft','bottom right':'bottomRight'}[settings.reference]||settings.reference||'center');if(!['center','topLeft','top','topRight','left','right','bottomLeft','bottom','bottomRight'].includes(reference))throw Error('Choose a supported transform origin.');
 return {dx:finite(settings.dx,0,-100000,100000,'horizontal movement'),dy:finite(settings.dy,0,-100000,100000,'vertical movement'),scaleX:finite(settings.scaleX,100,.1,1000,'horizontal scale')*(settings.flipX?-1:1),scaleY:finite(settings.scaleY,100,.1,1000,'vertical scale')*(settings.flipY?-1:1),rotate:finite(settings.angle,0,-180,180,'rotation'),reference,interpolation};
}
