import {pointWarp,warpFrame} from './photo-path-warp.mjs';
import {pointPuppet,puppetMeshFrame,frozenPuppetParams} from './photo-path-mesh.mjs';
// Homography layout and rectangle mapping follow pinned photocraft-algo::transform
// (MIT/Apache-2.0; upstream attribution is retained in vendor/photocraft-engine).
export const affineProjective=m=>[m[0],m[2],m[4],m[1],m[3],m[5],0,0,1];
export function composeProjective(a,b){return Array.from({length:9},(_,i)=>{const row=Math.floor(i/3),col=i%3;return a[row*3]*b[col]+a[row*3+1]*b[col+3]+a[row*3+2]*b[col+6];});}
export function inverseProjective(m){
 if(!Array.isArray(m)||m.length!==9||!m.every(Number.isFinite))throw Error('Restore the complete finite perspective path transform.');
 const c=[m[4]*m[8]-m[5]*m[7],m[2]*m[7]-m[1]*m[8],m[1]*m[5]-m[2]*m[4],m[5]*m[6]-m[3]*m[8],m[0]*m[8]-m[2]*m[6],m[2]*m[3]-m[0]*m[5],m[3]*m[7]-m[4]*m[6],m[1]*m[6]-m[0]*m[7],m[0]*m[4]-m[1]*m[3]],det=m[0]*c[0]+m[1]*c[3]+m[2]*c[6];
 if(!Number.isFinite(det)||Math.abs(det)<1e-12)throw Error('Restore an invertible perspective before editing path anchors.');
 return c.map(v=>v/det);
}
export function pointProjective(m,p){
 const denominator=m[6]*p.x+m[7]*p.y+m[8];
 if(!Number.isFinite(denominator)||denominator<1e-10)throw Error('Move the anchor away from the perspective horizon.');
 const x=(m[0]*p.x+m[1]*p.y+m[2])/denominator,y=(m[3]*p.x+m[4]*p.y+m[5])/denominator;
 if(!Number.isFinite(x)||!Number.isFinite(y)||Math.abs(x)>100000||Math.abs(y)>100000)throw Error('Keep perspective path anchors within the native coordinate limit.');
 return {x,y};
}
export function projectiveFrame(value){
 const rect=value?.rect,quad=value?.quad;
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!['rect','quad'].includes(k))||!Array.isArray(rect)||rect.length!==4||rect.some(v=>!Number.isFinite(v)||Math.abs(v)>1e6)||rect[2]-rect[0]<1e-6||rect[3]-rect[1]<1e-6||!Array.isArray(quad)||quad.length!==4||quad.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||Math.abs(v)>1e6)))throw Error('Retain the exact finite source rectangle and four perspective corners.');
 for(let i=0;i<4;i++){const p=quad[i],q=quad[(i+1)%4],r=quad[(i+2)%4];if((q[0]-p[0])*(r[1]-q[1])-(q[1]-p[1])*(r[0]-q[0])<=1e-6)throw Error('Keep retained perspective corners clockwise and non-crossing.');}
 return {rect:[...rect],quad:quad.map(p=>[...p])};
}
export function projectiveFromQuad(value){
 const {rect,quad}=projectiveFrame(value),[[x0,y0],[x1,y1],[x2,y2],[x3,y3]]=quad,sx=x0-x1+x2-x3,sy=y0-y1+y2-y3;
 let g=0,h=0;
 if(Math.abs(sx)>=1e-12||Math.abs(sy)>=1e-12){const dx1=x1-x2,dx2=x3-x2,dy1=y1-y2,dy2=y3-y2,den=dx1*dy2-dx2*dy1;if(Math.abs(den)<1e-12)throw Error('Restore a nondegenerate perspective path frame.');g=(sx*dy2-dx2*sy)/den;h=(dx1*sy-sx*dy1)/den;}
 const unit=[x1-x0+g*x1,x3-x0+h*x3,x0,y1-y0+g*y1,y3-y0+h*y3,y0,g,h,1],width=rect[2]-rect[0],height=rect[3]-rect[1],matrix=composeProjective(unit,[1/width,0,-rect[0]/width,0,1/height,-rect[1]/height,0,0,1]);
 inverseProjective(matrix);return matrix;
}

export function pointPathPose(pose,p,inverse=false){
 const matrix=pose.projective||pose.matrix&&affineProjective(pose.matrix),steps=pose.geoActions?[{matrix:affineProjective(pose.baseMatrix)},...pose.geoActions.map(index=>({index,...(Array.isArray(pose.actions[index])?{matrix:affineProjective(pose.actions[index])}:pose.actions[index])}))]:[{matrix}];let point=p;
 const map=(step,reverse)=>step.warpFrame?pointWarp(pose.warpFrames.get(step.index),point,reverse):pointProjective(reverse?inverseProjective(step.matrix):step.matrix,point);
 if(inverse){for(const frame of [...(pose.meshFrames||[])].reverse())point=pointPuppet(frame,point,true);if(pose.smartWarp)point=pointProjective(pose.smartWarp.conversion.placement,pointSmartWarp(pose.smartFrame,point,true));for(const step of [...steps].reverse())point=map(step,true);return point;}
 for(const step of steps)point=map(step,false);if(pose.smartWarp)point=pointSmartWarp(pose.smartFrame,pointProjective(inverseProjective(pose.smartWarp.conversion.placement),point));for(const frame of pose.meshFrames||[])point=pointPuppet(frame,point);return point;
}
export function puppetPlacementMatches(original,current,smartSource=false){
 if(!original||!current)return false;
 const matrix=p=>Array.isArray(p.perspective)?p.perspective:Array.isArray(p.transform)&&p.transform.length===6?affineProjective(p.transform):null;
 try{const a=matrix(original),b=matrix(current);if(!a||!b)return false;const relative=composeProjective(inverseProjective(a),b),scale=relative[8];if(!Number.isFinite(scale)||Math.abs(scale)<1e-12)return false;const m=relative.map(v=>v/scale);return [0,4,8].every(i=>Math.abs(m[i]-1)<1e-8)&&[1,3,6,7].every(i=>Math.abs(m[i])<1e-8)&&[2,5].every(i=>Number.isFinite(m[i])&&Math.abs(m[i])<=100000)&&(JSON.stringify(original.warp)===JSON.stringify(current.warp)||smartSource&&nearGeometry(translatedWarp(original.warp,m[2],m[5]),current.warp));}catch{return false;}
}

export function smartWarpFrame(state,support=state?.sourceBounds){
 if(state?.version!==1||!Array.isArray(state.sourceBounds)||state.sourceBounds.length!==4||state.sourceBounds.some(v=>!Number.isFinite(v)||Math.abs(v)>100000)||state.sourceBounds[2]-state.sourceBounds[0]<1e-6||state.sourceBounds[3]-state.sourceBounds[1]<1e-6||!Array.isArray(state.placement)||state.placement.length!==9||state.placement.some(v=>!Number.isFinite(v)||Math.abs(v)>100000)||state.warp!==null&&(!state.warp||typeof state.warp!=='object'))throw Error('Restore the exact native Smart Warp source support and placement before editing its anchors.');
 const placement=[...state.placement],inverse=inverseProjective(placement);return {placement,inverse,field:state.warp===null?null:warpFrame(state,support)};
}
export function pointSmartWarp(frame,p,inverse=false){
 const source=inverse?pointProjective(frame.inverse,p):p,mapped=frame.field?pointWarp(frame.field,source,inverse):source;
 return inverse?mapped:pointProjective(frame.placement,mapped);
}

function nearGeometry(a,b){
 if(typeof a==='number'||typeof b==='number')return Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-7;
 if(a===null||b===null||typeof a!=='object'||typeof b!=='object')return a===b;
 const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(key=>Object.hasOwn(b,key)&&nearGeometry(a[key],b[key]));
}
function sourceTranslation(original,current){
 const relative=composeProjective(inverseProjective(original),current),scale=relative[8],m=relative.map(v=>v/scale);
 if(!Number.isFinite(scale)||Math.abs(scale)<1e-12||![0,4,8].every(i=>Math.abs(m[i]-1)<1e-8)||![1,3,6,7].every(i=>Math.abs(m[i])<1e-8)||![2,5].every(i=>Number.isFinite(m[i])&&Math.abs(m[i])<=100000))throw Error('Keep a frozen Smart Warp on its original source placement; explicitly reapply changed placement settings.');
 return [m[2],m[5]];
}
function translatedWarp(warp,dx,dy){
 if(warp===null||warp===undefined)return warp;const shifted=structuredClone(warp);if(shifted.style==='cylinder')throw Error('Keep linked cylinder source editing guarded until its native source-coordinate values are qualified.');
 shifted.bounds=shifted.bounds.map((v,i)=>v-(i%2?dy:dx));if(shifted.mesh)shifted.mesh.points=shifted.mesh.points.map(p=>[p[0]-dx,p[1]-dy]);return shifted;
}
export function canonicalSmartWarp(document,state,conversion,settings,binding){
 smartWarpFrame(state);const original=structuredClone(document.warp),field=state.warp;
 if(field?.style==='custom'){
  const inverse=inverseProjective(state.placement),[x0,y0,x1,y1]=original.bounds,corners=[[x0,y0],[x1,y0],[x1,y1],[x0,y1]].map(p=>pointProjective(inverse,{x:p[0],y:p[1]})),hull=[Math.min(...corners.map(p=>p.x)),Math.min(...corners.map(p=>p.y)),Math.max(...corners.map(p=>p.x)),Math.max(...corners.map(p=>p.y))];
  if(!nearGeometry(hull,field.bounds)){
   if([1,3,6,7].some(i=>state.placement[i]!==0))throw Error('Keep frozen custom Smart Warp on its complete original document frame; selected subframes need explicit source-domain reconstruction.');
   const [left,top,right,bottom]=field.bounds,placed=[[left,top],[right,top],[right,bottom],[left,bottom]].map(p=>pointProjective(state.placement,{x:p[0],y:p[1]}));original.bounds=[Math.min(...placed.map(p=>p.x)),Math.min(...placed.map(p=>p.y)),Math.max(...placed.map(p=>p.x)),Math.max(...placed.map(p=>p.y))];
  }
  original.mesh={us:[...field.mesh.us],vs:[...field.mesh.vs],points:field.mesh.points.map(p=>{const q=pointProjective(state.placement,{x:p[0],y:p[1]});return [q.x,q.y];})};
 }
 const record={version:1,warp:original,state:structuredClone(state),conversion:structuredClone(conversion),settings:structuredClone(settings),binding:structuredClone(binding)};delete record.state.nativePath;
 if(JSON.stringify(record).length>2*1024*1024)throw Error('Keep a frozen native Smart Warp source frame within two MiB.');
 return record;
}
export function frozenSmartWarpParams(action){
 const frame=action.smartWarpFrame;
 if(frame?.version!==1||action.matrix!==undefined||action.projective!==undefined||action.puppetFrame!==undefined||action.warpFrame!==undefined||action.settings?.transform!=='warp'||JSON.stringify(frame.settings)!==JSON.stringify(action.settings)||JSON.stringify(frame).length>2*1024*1024)throw Error('Restore this native Smart Warp source frame and original settings, or explicitly reapply the transform.');
 smartWarpFrame(frame.state);return {warp:structuredClone(frame.warp),rect:[...frame.warp.bounds],interpolation:action.interpolation||action.settings.interpolation||'nearest'};
}
export function smartWarpSourceMatches(frame,state,conversion){
 const [dx,dy]=sourceTranslation(frame.conversion.placement,conversion.placement),[px,py]=sourceTranslation(frame.state.placement,state.placement);
 if(Math.abs(dx-px)>1e-7||Math.abs(dy-py)>1e-7||!nearGeometry(translatedWarp(frame.state.warp,dx,dy),state.warp))throw Error('Restore the canonical native Smart Warp field and source-origin binding before editing its anchors.');
 return frame.state.sourceBounds.map((v,i)=>v-(i%2?dy:dx));
}

export function translatedPuppetFrame(original,dx,dy){
 if(![dx,dy].every(v=>Number.isFinite(v)&&Math.abs(v)<=100000))throw Error('Translate the complete Puppet field by finite native coordinates.');
 const frame=structuredClone(original),p=frozenPuppetParams({settings:frame.settings,puppetFrame:frame}),point=q=>[q[0]+dx,q[1]+dy],pins=values=>values.map(pin=>({...pin,src:point(pin.src),dst:point(pin.dst)})),placement=structuredClone(frame.binding.placement);
 p.pins=pins(p.pins);p.mesh.pins=structuredClone(p.pins);p.mesh.verts=p.mesh.verts.map(point);p.mesh.deformed=p.mesh.deformed.map(point);if(p.__canvasPuppetSolver)p.__canvasPuppetSolver.pins=pins(p.__canvasPuppetSolver.pins);
 if(Array.isArray(placement.perspective)){
  const h=composeProjective([1,0,dx,0,1,dy,0,0,1],placement.perspective),scale=h[8],matrix=h.map(v=>v/scale),o=pointProjective(matrix,{x:0,y:0}),x=pointProjective(matrix,{x:1,y:0}),y=pointProjective(matrix,{x:0,y:1});placement.perspective=matrix;placement.transform=[x.x-o.x,x.y-o.y,y.x-o.x,y.y-o.y,o.x,o.y];
 }else{placement.transform[4]+=dx;placement.transform[5]+=dy;placement.transform=placement.transform.map(v=>Math.abs(v-Math.round(v))<1e-9?Math.round(v):v);}
 frame.binding.placement=placement;p.mesh.placement=structuredClone(placement);frame.params=p;puppetMeshFrame(p.mesh);return frame;
}
