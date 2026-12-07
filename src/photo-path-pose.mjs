import {pointPuppet} from './photo-path-mesh.mjs';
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
 const matrix=pose.projective||affineProjective(pose.matrix);let point=p;
 if(inverse){for(const frame of [...(pose.meshFrames||[])].reverse())point=pointPuppet(frame,point,true);return pointProjective(inverseProjective(matrix),point);}
 point=pointProjective(matrix,point);for(const frame of pose.meshFrames||[])point=pointPuppet(frame,point);return point;
}
export function puppetPlacementMatches(original,current){
 if(!original||!current||JSON.stringify(original.warp)!==JSON.stringify(current.warp))return false;
 const matrix=p=>Array.isArray(p.perspective)?p.perspective:Array.isArray(p.transform)&&p.transform.length===6?affineProjective(p.transform):null;
 try{const a=matrix(original),b=matrix(current);if(!a||!b)return false;const relative=composeProjective(inverseProjective(a),b),scale=relative[8];if(!Number.isFinite(scale)||Math.abs(scale)<1e-12)return false;const m=relative.map(v=>v/scale);return [0,4,8].every(i=>Math.abs(m[i]-1)<1e-8)&&[1,3,6,7].every(i=>Math.abs(m[i])<1e-8)&&[2,5].every(i=>Number.isFinite(m[i])&&Math.abs(m[i])<=100000);}catch{return false;}
}
