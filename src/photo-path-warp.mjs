// Exact pinned Warp::to_mesh controls. Single-patch injectivity uses the
// Gale–Nikaido P-Jacobian criterion (Math. Ann.159,1965,doi:10.1007/BF01360282).
// Multiple patches require the stronger positive symmetric-Jacobian bound.
const prepared=new WeakSet(),bits=new DataView(new ArrayBuffer(8)),EPS=1e-8;
function next(v,d){if(!Number.isFinite(v))throw Error('Restore finite Warp derivative bounds.');if(v===0)return d>0?Number.MIN_VALUE:-Number.MIN_VALUE;bits.setFloat64(0,v);bits.setBigUint64(0,bits.getBigUint64(0)+((v>0)===(d>0)?1n:-1n));return bits.getFloat64(0);}
const interval=v=>[v,v],add=(a,b)=>[next(a[0]+b[0],-1),next(a[1]+b[1],1)],sub=(a,b)=>[next(a[0]-b[1],-1),next(a[1]-b[0],1)];
function mul(a,b){const p=[a[0]*b[0],a[0]*b[1],a[1]*b[0],a[1]*b[1]];return [next(Math.min(...p),-1),next(Math.max(...p),1)];}
function div(a,b){if(b[0]<=0)throw Error('Restore positive native Warp intervals.');return mul(a,[next(1/b[1],-1),next(1/b[0],1)]);}
const mid=(a,b)=>mul(add(a,b),interval(.5)),pointMid=(a,b)=>[mid(a[0],b[0]),mid(a[1],b[1])];
function halves(p){const a=pointMid(p[0],p[1]),b=pointMid(p[1],p[2]),c=pointMid(p[2],p[3]),d=pointMid(a,b),e=pointMid(b,c),f=pointMid(d,e);return [[p[0],a,d,f],[f,e,c,p[3]]];}
function splitPatch(points){
 const left=[],right=[];for(let y=0;y<4;y++){const [a,b]=halves(points.slice(y*4,y*4+4));left.push(...a);right.push(...b);}
 const split=p=>{const top=Array(16),bottom=Array(16);for(let x=0;x<4;x++){const [a,b]=halves([p[x],p[4+x],p[8+x],p[12+x]]);for(let y=0;y<4;y++){top[y*4+x]=a[y];bottom[y*4+x]=b[y];}}return [top,bottom];};
 return [...split(left),...split(right)];
}
function restrictPatch(points,u0,u1,v0,v1){
 const split=(p,t)=>{const rest=sub(interval(1),t),lerp=(a,b)=>[add(mul(a[0],rest),mul(b[0],t)),add(mul(a[1],rest),mul(b[1],t))],a=lerp(p[0],p[1]),b=lerp(p[1],p[2]),c=lerp(p[2],p[3]),d=lerp(a,b),e=lerp(b,c),f=lerp(d,e);return [[p[0],a,d,f],[f,e,c,p[3]]];};
 const trim=(p,a,b)=>{if(a[0]!==0||a[1]!==0)p=split(p,a)[1];return b[0]!==1||b[1]!==1?split(p,div(sub(b,a),sub(interval(1),a)))[0]:p;},rows=[];for(let y=0;y<4;y++)rows.push(...trim(points.slice(y*4,y*4+4),u0,u1));
 const result=Array(16);for(let x=0;x<4;x++){const column=trim([rows[x],rows[4+x],rows[8+x],rows[12+x]],v0,v1);for(let y=0;y<4;y++)result[y*4+x]=column[y];}return result;
}
// Polar-form reparameterization also covers the unclamped native preset outside its box.
function extendedPatch(points,u0,u1,v0,v1){
 const blend=(a,b,t)=>a.map((v,i)=>add(v,mul(t,sub(b[i],v)))),at=(p,t)=>{let q=p;while(q.length>1)q=q.slice(1).map((v,i)=>blend(q[i],v,t));return q[0];};
 const curve=(p,a,b)=>{const first=at(p,a),last=at(p,b),span=sub(b,a),derivative=p.slice(1).map((v,i)=>v.map((n,k)=>sub(n,p[i][k]))),left=at(derivative,a),right=at(derivative,b);return [first,first.map((v,i)=>add(v,mul(span,left[i]))),last.map((v,i)=>sub(v,mul(span,right[i]))),last];};
 const rows=[];for(let y=0;y<4;y++)rows.push(...curve(points.slice(y*4,y*4+4),u0,u1));const result=Array(16);for(let x=0;x<4;x++){const column=curve([rows[x],rows[4+x],rows[8+x],rows[12+x]],v0,v1);for(let y=0;y<4;y++)result[y*4+x]=column[y];}return result;
}
function certify(points,du,dv,strong){
 let a=[Infinity,-Infinity],b=[Infinity,-Infinity],c=[Infinity,-Infinity],d=[Infinity,-Infinity];
 const collect=(range,value)=>{range[0]=Math.min(range[0],value[0]);range[1]=Math.max(range[1],value[1]);};
 for(let y=0;y<4;y++)for(let x=0;x<3;x++){collect(a,div(mul(sub(points[y*4+x+1][0],points[y*4+x][0]),interval(3)),du));collect(c,div(mul(sub(points[y*4+x+1][1],points[y*4+x][1]),interval(3)),du));}
 for(let y=0;y<3;y++)for(let x=0;x<4;x++){collect(b,div(mul(sub(points[(y+1)*4+x][0],points[y*4+x][0]),interval(3)),dv));collect(d,div(mul(sub(points[(y+1)*4+x][1],points[y*4+x][1]),interval(3)),dv));}
 if(a[0]<=EPS||d[0]<=EPS)return false;
 let cross=mul(b,c);
 if(strong){const off=mul(add(interval(Math.max(Math.abs(b[0]),Math.abs(b[1]))),interval(Math.max(Math.abs(c[0]),Math.abs(c[1])))),interval(.5));cross=mul(off,off);}
 return sub(mul(interval(a[0]),interval(d[0])),interval(cross[1]))[0]>EPS;
}
export function warpFrame(record,support){
 const w=record?.warp,m=w?.mesh,bounds=w?.bounds,knots=k=>Array.isArray(k)&&k.length>=2&&k.length<=17&&k[0]===0&&k.at(-1)===1&&k.every((v,i)=>Number.isFinite(v)&&(!i||v-k[i-1]>=1e-6));
 if(record?.version!==1||!Array.isArray(bounds)||bounds.length!==4||bounds.some(v=>!Number.isFinite(v)||Math.abs(v)>100000)||bounds[2]-bounds[0]<1e-6||bounds[3]-bounds[1]<1e-6||!m||!knots(m.us)||!knots(m.vs)||!Array.isArray(m.points)||m.points.length!==(3*(m.us.length-1)+1)*(3*(m.vs.length-1)+1)||m.points.length>4096||m.points.some(p=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||Math.abs(v)>100000)))throw Error('Restore complete bounded native Bezier Warp controls before editing anchors.');
 const nx=3*(m.us.length-1)+1,strong=m.us.length>2||m.vs.length>2,queue=[],frame={bounds:[...bounds],us:[...m.us],vs:[...m.vs],points:m.points.map(p=>[...p]),nx,remaining:16000000};
 if(support!==undefined&&(!Array.isArray(support)||support.length!==4||support.some(v=>!Number.isFinite(v)||Math.abs(v)>100000)||support[2]-support[0]<1e-6||support[3]-support[1]<1e-6))throw Error('Retain the complete finite native Smart source support.');
 const outside=support&&(support[0]<bounds[0]-1e-10||support[1]<bounds[1]-1e-10||support[2]>bounds[2]+1e-10||support[3]>bounds[3]+1e-10),preset=m.us.length===2&&m.vs.length===2&&['none','arc','arcLower','arcUpper','arch','bulge','shellLower','shellUpper','flag','wave','fish','rise','fisheye','inflate','squeeze','twist'].includes(w.style);
 if(outside&&!preset)throw Error('Keep the native Smart source support inside its retained custom or cylinder clamp domain.');
 const box=support||bounds;frame.domain=[(box[0]-bounds[0])/(bounds[2]-bounds[0]),(box[1]-bounds[1])/(bounds[3]-bounds[1]),(box[2]-bounds[0])/(bounds[2]-bounds[0]),(box[3]-bounds[1])/(bounds[3]-bounds[1])];
 if(record.shapeIdentity===true){frame.identity=true;prepared.add(frame);return frame;}
 // A fixed nonsingular output basis broadens the proof without changing the field.
 const {dx,dy}=evaluate(frame,(frame.domain[0]+frame.domain[2])/2,(frame.domain[1]+frame.domain[3])/2),det=dx[0]*dy[1]-dx[1]*dy[0];
 if(!Number.isFinite(det)||Math.abs(det)<1e-12)throw Error('Restore a nondegenerate Warp before certifying its inverse.');
 const gauge=[dy[1]/det,-dy[0]/det,-dx[1]/det,dx[0]/det],gaugeDet=sub(mul(interval(gauge[0]),interval(gauge[3])),mul(interval(gauge[1]),interval(gauge[2])));
 if(gaugeDet[0]<=0&&gaugeDet[1]>=0)throw Error('Restore a numerically invertible Warp coordinate basis.');
 const control=p=>[add(mul(interval(gauge[0]),interval(p[0])),mul(interval(gauge[1]),interval(p[1]))),add(mul(interval(gauge[2]),interval(p[0])),mul(interval(gauge[3]),interval(p[1])))];
 if(outside){
  const ratio=(value,axis)=>div(sub(interval(value),interval(bounds[axis])),sub(interval(bounds[axis+2]),interval(bounds[axis]))),points=m.points.map(control);
  queue.push({points:extendedPatch(points,ratio(box[0],0),ratio(box[2],0),ratio(box[1],1),ratio(box[3],1)),du:div(sub(interval(box[2]),interval(box[0])),sub(interval(bounds[2]),interval(bounds[0]))),dv:div(sub(interval(box[3]),interval(box[1])),sub(interval(bounds[3]),interval(bounds[1]))),depth:0});
 }else for(let j=0;j<m.vs.length-1;j++)for(let i=0;i<m.us.length-1;i++){
  const u0=Math.max(m.us[i],frame.domain[0]),u1=Math.min(m.us[i+1],frame.domain[2]),v0=Math.max(m.vs[j],frame.domain[1]),v1=Math.min(m.vs[j+1],frame.domain[3]);if(u1<=u0||v1<=v0)continue;
  const points=Array.from({length:16},(_,k)=>control(m.points[(3*j+Math.floor(k/4))*nx+3*i+k%4])),ratio=(value,lo,hi)=>value===lo?interval(0):value===hi?interval(1):div(sub(interval(value),interval(lo)),sub(interval(hi),interval(lo)));
  queue.push({points:restrictPatch(points,ratio(u0,m.us[i],m.us[i+1]),ratio(u1,m.us[i],m.us[i+1]),ratio(v0,m.vs[j],m.vs[j+1]),ratio(v1,m.vs[j],m.vs[j+1])),du:sub(interval(u1),interval(u0)),dv:sub(interval(v1),interval(v0)),depth:0});
 }
 let work=0;while(queue.length){if(++work>2048)throw Error('Reduce Warp complexity before certifying the complete inverse field.');const box=queue.pop();if(certify(box.points,box.du,box.dv,strong))continue;if(box.depth>=6)throw Error('This Warp folds or cannot yet be certified for unique inverse anchor editing. Keep its source and adjust its controls.');for(const points of splitPatch(box.points))queue.push({points,du:mul(box.du,interval(.5)),dv:mul(box.dv,interval(.5)),depth:box.depth+1});}
 prepared.add(frame);return frame;
}
const bern=t=>[(1-t)**3,3*t*(1-t)**2,3*t*t*(1-t),t**3],quadratic=t=>[(1-t)**2,2*t*(1-t),t*t];
function evaluate(frame,u,v){
 if((frame.remaining-=64)<0)throw Error('Reduce Warp inverse points before applying this edit.');
 const locate=(k,t,minimum)=>{let i=0;while(i<k.length-2&&(k[i+1]<t||t===minimum&&k[i+1]===t))i++;return [i,(t-k[i])/(k[i+1]-k[i]),k[i+1]-k[i]];},[i,s,du]=locate(frame.us,u,frame.domain[0]),[j,t,dv]=locate(frame.vs,v,frame.domain[1]),bu=bern(s),bv=bern(t),qu=quadratic(s),qv=quadratic(t),out=[0,0],dx=[0,0],dy=[0,0],p=(x,y)=>frame.points[(3*j+y)*frame.nx+3*i+x];
 for(let y=0;y<4;y++)for(let x=0;x<4;x++)for(let c=0;c<2;c++)out[c]+=p(x,y)[c]*bu[x]*bv[y];
 for(let y=0;y<4;y++)for(let x=0;x<3;x++)for(let c=0;c<2;c++)dx[c]+=3*(p(x+1,y)[c]-p(x,y)[c])*qu[x]*bv[y]/du;
 for(let y=0;y<3;y++)for(let x=0;x<4;x++)for(let c=0;c<2;c++)dy[c]+=3*(p(x,y+1)[c]-p(x,y)[c])*bu[x]*qv[y]/dv;
 return {out,dx,dy};
}
export function pointWarp(frame,p,inverse=false){
 if(!prepared.has(frame)||!p||![p.x,p.y].every(v=>Number.isFinite(v)&&Math.abs(v)<=100000))throw Error('Restore the certified native Warp before mapping an anchor.');
 if(frame.identity)return {x:p.x,y:p.y};
 const [x0,y0,x1,y1]=frame.bounds;
 if(!inverse){const u=(p.x-x0)/(x1-x0),v=(p.y-y0)/(y1-y0);if(u<frame.domain[0]-1e-10||u>frame.domain[2]+1e-10||v<frame.domain[1]-1e-10||v>frame.domain[3]+1e-10)throw Error('Keep anchors inside the retained certified Warp source rectangle.');const {out}=evaluate(frame,Math.max(frame.domain[0],Math.min(frame.domain[2],u)),Math.max(frame.domain[1],Math.min(frame.domain[3],v)));return {x:out[0],y:out[1]};}
 let u=(frame.domain[0]+frame.domain[2])/2,v=(frame.domain[1]+frame.domain[3])/2;
 for(let n=0;n<64;n++){const {out,dx,dy}=evaluate(frame,u,v),rx=out[0]-p.x,ry=out[1]-p.y,error=Math.hypot(rx,ry);if(error<1e-7)return {x:x0+u*(x1-x0),y:y0+v*(y1-y0)};
  const det=dx[0]*dy[1]-dx[1]*dy[0];if(!Number.isFinite(det)||Math.abs(det)<1e-12)break;const a=(dy[1]*rx-dy[0]*ry)/det,b=(dx[0]*ry-dx[1]*rx)/det;let accepted=false;
  for(let step=1,tries=0;tries<20;tries++,step*=.5){const nu=Math.max(frame.domain[0],Math.min(frame.domain[2],u-a*step)),nv=Math.max(frame.domain[1],Math.min(frame.domain[3],v-b*step)),next=evaluate(frame,nu,nv).out;if(Math.hypot(next[0]-p.x,next[1]-p.y)<error){u=nu;v=nv;accepted=true;break;}}if(!accepted)break;
 }
 throw Error('Keep the requested anchor inside this uniquely invertible Warp field.');
}
export function frozenWarpParams(action){
 const frame=action.warpFrame;
 if(frame?.version!==1||action.matrix!==undefined||action.projective!==undefined||action.puppetFrame!==undefined||action.settings?.transform!=='warp'||JSON.stringify(frame.settings)!==JSON.stringify(action.settings)||!['nearest','bilinear','bicubic'].includes(frame.interpolation)||JSON.stringify(frame).length>1024*1024)throw Error('Restore this Warp source frame and its original settings, or explicitly reapply the transform.');
 warpFrame(frame);return {warp:structuredClone(frame.warp),rect:[...frame.warp.bounds],interpolation:frame.interpolation};
}
