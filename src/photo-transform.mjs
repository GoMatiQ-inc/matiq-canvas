import {frozenSmartWarpParams} from './photo-path-pose.mjs';
import {frozenWarpParams} from './photo-path-warp.mjs';
import {frozenPuppetParams} from './photo-path-mesh.mjs';
import {projectiveFrame} from './photo-path-pose.mjs';
// Shared renderer/native validation for editable transforms.
const styles={'none':'none','arc':'arc','arc lower':'arcLower','arc upper':'arcUpper','arch':'arch','bulge':'bulge','shell lower':'shellLower','shell upper':'shellUpper','flag':'flag','wave':'wave','fish':'fish','rise':'rise','fisheye':'fisheye','inflate':'inflate','squeeze':'squeeze','twist':'twist','cylinder':'cylinder','custom':'custom'};
export const warpStyles=Object.keys(styles);
export const defaultWarpMesh=()=>Array.from({length:16},(_,i)=>[(i%4)*100/3,Math.floor(i/4)*100/3]);
export function transformParams(action={},frame){
 const finite=(value,fallback,min,max,label)=>{const n=value??fallback;if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Set transform '+label+' between '+min+' and '+max+'.');return n;};
 const settings=action.settings,interpolation=action.interpolation||settings?.interpolation||(action.matrix?'bicubic':'nearest');
 if(!['nearest','bilinear','bicubic'].includes(interpolation))throw Error('Choose nearest, bilinear or bicubic transform interpolation.');
 if(action.smartWarpFrame!==undefined)return {command:'edit.transform.warp',...frozenSmartWarpParams(action)};
 if(action.warpFrame!==undefined)return {command:'edit.transform.warp',...frozenWarpParams(action)};
 if(action.puppetFrame!==undefined)return {command:'edit.puppetWarp',...frozenPuppetParams(action)};
 if(action.projective!==undefined){if(action.matrix!==undefined||!['perspective','distort'].includes(action.settings?.transform))throw Error('Keep a retained perspective frame on its original perspective or distort operation.');return {command:'edit.transform',...projectiveFrame(action.projective),interpolation};}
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
  if(mode==='puppet warp'){
   const pins=settings.puppetPins||[];
   if(!Array.isArray(pins)||!pins.length||pins.length>64)throw Error('Place between 1 and 64 Puppet Warp pins.');
   const mode=settings.puppetMode||'normal',density=settings.puppetDensity||'normal';
   if(!['rigid','normal','distort'].includes(mode)||!['fewer','normal','more'].includes(density))throw Error('Choose a listed Puppet Warp mode and density.');
   return {command:'edit.puppetWarp',pins:pins.map(pin=>{
    if(!pin||!['src','dst'].every(key=>Array.isArray(pin[key])&&pin[key].length===2))throw Error('Give every Puppet Warp pin a source and destination.');
    const coordinate=(values)=>point(values.map(v=>finite(v,NaN,-1000,1000,'pin coordinate')));
    const depth=finite(pin.depth,0,-1000,1000,'pin depth');if(!Number.isInteger(depth))throw Error('Use whole numbers for Puppet Warp pin depth.');
    return {src:coordinate(pin.src),dst:coordinate(pin.dst),rotate:pin.rotate===null?null:finite(pin.rotate,0,-180,180,'pin rotation'),depth};
   }),mode,density,expansion:finite(settings.puppetExpansion,2,-200,200,'mesh expansion'),interpolation};
  }
  if(mode==='warp'){
   const style=styles[settings.warpStyle||'arc']||Object.values(styles).find(style=>style===settings.warpStyle);if(!style)throw Error('Choose a listed warp style.');
   if(style==='custom'){const points=settings.meshPoints||defaultWarpMesh();if(!Array.isArray(points)||points.length!==16||points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1000)))throw Error('Keep sixteen finite warp control points within -1000 to 1000 percent.');return {command:'edit.transform.warp',rect:[...box],mesh:{us:[0,1],vs:[0,1],points:points.map(point)},interpolation};}
   if(style==='cylinder')return {command:'edit.transform.warp',rect:[...box],style,values:[box[0],box[3],box[2],box[1],finite(settings.cylinderTopDepth,25,1,100,'cylinder top depth')/100,finite(settings.cylinderBottomDepth,25,1,100,'cylinder bottom depth')/100,finite(settings.cylinderWrap,50,0,100,'cylinder wrap')/100],interpolation};
   if(settings.vertical!==undefined&&typeof settings.vertical!=='boolean')throw Error('Choose an explicit warp orientation.');
   return {command:'edit.transform.warp',rect:[...box],style,bend:finite(settings.bend,0,-100,100,'warp bend'),hDistort:finite(settings.hDistort,0,-100,100,'horizontal warp distortion'),vDistort:finite(settings.vDistort,0,-100,100,'vertical warp distortion'),vertical:settings.vertical??false,interpolation};
  }
  throw Error('Choose a listed transform mode.');
 }
 for(const key of ['flipX','flipY'])if(settings[key]!==undefined&&typeof settings[key]!=='boolean')throw Error('Choose an explicit transform flip setting.');
 const reference=({'top left':'topLeft','top right':'topRight','bottom left':'bottomLeft','bottom right':'bottomRight'}[settings.reference]||settings.reference||'center');if(!['center','topLeft','top','topRight','left','right','bottomLeft','bottom','bottomRight'].includes(reference))throw Error('Choose a supported transform origin.');
 return {dx:finite(settings.dx,0,-100000,100000,'horizontal movement'),dy:finite(settings.dy,0,-100000,100000,'vertical movement'),scaleX:finite(settings.scaleX,100,.1,1000,'horizontal scale')*(settings.flipX?-1:1),scaleY:finite(settings.scaleY,100,.1,1000,'vertical scale')*(settings.flipY?-1:1),rotate:finite(settings.angle,0,-180,180,'rotation'),reference,interpolation};
}

export const composeAffine=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
export const pointAffine=(m,p)=>({x:m[0]*p.x+m[2]*p.y+m[4],y:m[1]*p.x+m[3]*p.y+m[5]});
export function inverseAffine(m){const determinant=m[0]*m[3]-m[1]*m[2];if(!m.every(Number.isFinite)||Math.abs(determinant)<1e-8)throw Error('Restore an invertible path transform before editing anchors.');return [m[3]/determinant,-m[1]/determinant,-m[2]/determinant,m[0]/determinant,(m[2]*m[5]-m[3]*m[4])/determinant,(m[1]*m[4]-m[0]*m[5])/determinant];}
export function relativeAffine(params,frame){
 if(params.matrix)return [...params.matrix];
 if(!Array.isArray(frame)||frame.length!==4||!frame.every(Number.isFinite)||frame[2]<=frame[0]||frame[3]<=frame[1])throw Error('Retain nonempty native transform bounds before editing this path.');
 const origins={center:[.5,.5],topLeft:[0,0],top:[.5,0],topRight:[1,0],left:[0,.5],right:[1,.5],bottomLeft:[0,1],bottom:[.5,1],bottomRight:[1,1]},[u,v]=origins[params.reference||'center'],x=frame[0]+u*(frame[2]-frame[0]),y=frame[1]+v*(frame[3]-frame[1]),r=(params.rotate||0)*Math.PI/180,s=Math.sin(r),c=Math.cos(r),sx=(params.scaleX??100)/100,sy=(params.scaleY??100)/100,a=sx*c,b=sx*s,cc=-sy*s,d=sy*c;
 return [a,b,cc,d,x+(params.dx||0)-a*x-cc*y,y+(params.dy||0)-b*x-d*y];
}
