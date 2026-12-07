// Map editable work paths through the exact retained native Puppet triangles.
const EPS=1e-8,prepared=new WeakSet();
const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
export function puppetMeshFrame(mesh){
 if(!mesh||!Array.isArray(mesh.verts)||!Array.isArray(mesh.deformed)||!Array.isArray(mesh.tris)||mesh.verts.length<3||mesh.verts.length>8192||mesh.deformed.length!==mesh.verts.length||!mesh.tris.length||mesh.tris.length>16384)throw Error('Keep editable Puppet paths within 8192 mesh vertices and 16384 triangles.');
 const points=value=>value.map(p=>{if(!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||Math.abs(v)>100000))throw Error('Restore finite bounded native Puppet coordinates.');return [...p];});
 const source=points(mesh.verts),destination=points(mesh.deformed),triangles=mesh.tris.map(t=>{
  if(!Array.isArray(t)||t.length!==3||t.some(i=>!Number.isSafeInteger(i)||i<0||i>=source.length)||new Set(t).size!==3)throw Error('Restore complete native Puppet triangle indices.');
  const src=t.map(i=>source[i]),dst=t.map(i=>destination[i]),a=cross(...src),b=cross(...dst);
  if(Math.abs(a)<EPS||Math.abs(b)<EPS||a*b<=0)throw Error('Unfold the Puppet mesh before editing linked path anchors.');
  return {source:src,destination:dst};
 });
 const frame={triangles,remaining:16000000};prepared.add(frame);return frame;
}
function consume(frame,count=1){frame.remaining-=frame.triangles.length*count;if(frame.remaining<0)throw Error('Reduce linked Puppet path points and mesh crossings before editing.');}
function weights(triangle,p){
 const [a,b,c]=triangle,area=cross(a,b,c),v=cross(a,p,c)/area,w=cross(a,b,p)/area;return [1-v-w,v,w];
}
export function pointPuppet(frame,p,inverse=false){
 if(!prepared.has(frame)||!p||![p.x,p.y].every(Number.isFinite))throw Error('Restore the validated native Puppet mesh before editing anchors.');
 consume(frame);let found;
 for(const t of frame.triangles){const input=inverse?t.destination:t.source,output=inverse?t.source:t.destination,w=weights(input,[p.x,p.y]);if(w.some(v=>v< -EPS||v>1+EPS))continue;
  const q={x:w.reduce((v,k,i)=>v+k*output[i][0],0),y:w.reduce((v,k,i)=>v+k*output[i][1],0)};
  if(found&&Math.hypot(found.x-q.x,found.y-q.y)>1e-5)throw Error('Move this anchor out of overlapping Puppet triangles before editing.');
  found=q;
 }
 if(!found)throw Error('Keep linked path anchors inside the retained Puppet mesh.');
 return found;
}
export function segmentPuppet(frame,a,b){
 if(!prepared.has(frame))throw Error('Restore the validated native Puppet mesh before mapping a path.');
 consume(frame,3);const cuts=[0,1],dx=b.x-a.x,dy=b.y-a.y;
 for(const t of frame.triangles)for(let i=0;i<3;i++){
  const p=t.source[i],q=t.source[(i+1)%3],ex=q[0]-p[0],ey=q[1]-p[1],den=dx*ey-dy*ex;
  if(Math.abs(den)<EPS)continue;
  const px=p[0]-a.x,py=p[1]-a.y,u=(px*dy-py*dx)/den,v=(px*ey-py*ex)/den;
  if(u>=-EPS&&u<=1+EPS&&v>EPS&&v<1-EPS)cuts.push(v);
 }
 cuts.sort((a,b)=>a-b);const unique=cuts.filter((v,i)=>!i||v-cuts[i-1]>EPS);
 if(unique.length>10000)throw Error('Reduce Puppet path intersections before saving its outline.');
 // Midpoints prove every retained piece belongs to one unambiguous native triangle.
 for(let i=1;i<unique.length;i++){const t=(unique[i-1]+unique[i])/2;pointPuppet(frame,{x:a.x+dx*t,y:a.y+dy*t});}
 return unique.map(t=>pointPuppet(frame,{x:a.x+dx*t,y:a.y+dy*t}));
}

function cubicRoots(v){
 const [d,c,b,a]=[v[0],3*(v[1]-v[0]),3*(v[0]-2*v[1]+v[2]),-v[0]+3*v[1]-3*v[2]+v[3]],at=t=>((a*t+b)*t+c)*t+d,critical=[0,1];
 if(Math.abs(a)<1e-12){if(Math.abs(b)>1e-12)critical.push(-c/(2*b));}
 else{const disc=4*b*b-12*a*c;if(disc>=0){critical.push((-2*b-Math.sqrt(disc))/(6*a),(-2*b+Math.sqrt(disc))/(6*a));}}
 const intervals=critical.filter(t=>t>=0&&t<=1).sort((a,b)=>a-b),roots=intervals.filter(t=>Math.abs(at(t))<1e-9);
 for(let i=1;i<intervals.length;i++){let lo=intervals[i-1],hi=intervals[i],left=at(lo),right=at(hi);if(left*right>=0)continue;for(let j=0;j<60;j++){const mid=(lo+hi)/2,value=at(mid);if(left*value<=0){hi=mid;right=value;}else{lo=mid;left=value;}}roots.push((lo+hi)/2);}
 return roots;
}
const mix=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
function splitCubic(p,t){const a=mix(p[0],p[1],t),b=mix(p[1],p[2],t),c=mix(p[2],p[3],t),d=mix(a,b,t),e=mix(b,c,t),f=mix(d,e,t);return [[p[0],a,d,f],[f,e,c,p[3]]];}
export function cubicPuppet(frame,points){
 if(!prepared.has(frame)||!Array.isArray(points)||points.length!==4||points.some(p=>![p.x,p.y].every(Number.isFinite)))throw Error('Restore four finite native Bezier control points.');
 consume(frame,3);const cuts=[0,1];
 for(const t of frame.triangles)for(let i=0;i<3;i++){const a=t.source[i],b=t.source[(i+1)%3];cuts.push(...cubicRoots(points.map(p=>cross(a,b,[p.x,p.y]))).filter(t=>t>EPS&&t<1-EPS));}
 cuts.sort((a,b)=>a-b);const unique=cuts.filter((v,i)=>!i||v-cuts[i-1]>EPS);if(unique.length>10000)throw Error('Reduce Puppet Bezier mesh crossings before saving the path.');
 return unique.slice(1).map((end,i)=>{
  const start=unique[i],part=splitCubic(splitCubic(points,end)[0],start/end)[1],middle=splitCubic(part,.5)[0][3],world=pointPuppet(frame,middle);
  consume(frame);const triangle=frame.triangles.find(t=>weights(t.source,[middle.x,middle.y]).every(v=>v>=-EPS&&v<=1+EPS));if(!triangle)throw Error('Keep the complete Bezier path inside its retained Puppet mesh.');
  const mapped=part.map(p=>{const w=weights(triangle.source,[p.x,p.y]);return {x:w.reduce((v,k,j)=>v+k*triangle.destination[j][0],0),y:w.reduce((v,k,j)=>v+k*triangle.destination[j][1],0)};});
  if(Math.hypot(splitCubic(mapped,.5)[0][3].x-world.x,splitCubic(mapped,.5)[0][3].y-world.y)>1e-5)throw Error('Resolve overlapping Puppet regions before saving this Bezier path.');
  return mapped;
 });
}
export function nativePathPuppet(frame,path){
 let count=0;return {...path,subpaths:path.subpaths.map(sub=>{
  if(!sub.knots.length)return {...sub,knots:[]};
  const point=k=>Array.isArray(k)?k:k.anchor,object=p=>({x:p[0],y:p[1]}),array=p=>[p.x,p.y],first=point(sub.knots[0]),knots=[{anchor:array(pointPuppet(frame,object(first)))}],closed=sub.closed??true;
  for(let i=1;i<sub.knots.length+(closed?1:0);i++){const from=sub.knots[(i-1)%sub.knots.length],to=sub.knots[i%sub.knots.length],parts=cubicPuppet(frame,[point(from),from.out||point(from),to.in||point(to),point(to)].map(object));
   for(const p of parts){knots.at(-1).out=array(p[1]);knots.push({anchor:array(p[3]),in:array(p[2])});if(++count>10000)throw Error('Keep the complete Puppet work path within 10000 native knots.');}
  }
  if(closed){knots[0].in=knots.at(-1).in;knots.pop();}
  return {...sub,knots};
 })};
}

export function frozenPuppetParams(action){
 const frame=action.puppetFrame,p=frame?.params;
 if(frame?.version!==1||action.matrix!==undefined||action.projective!==undefined||action.settings?.transform!=='puppet warp'||JSON.stringify(frame.settings)!==JSON.stringify(action.settings)||!p||Object.keys(p).some(k=>!['pins','mesh','interpolation','__canvasPuppetSolver'].includes(k))||!['nearest','bilinear','bicubic'].includes(p.interpolation)||!Array.isArray(p.pins)||!p.pins.length||p.pins.length>64||JSON.stringify(p.pins)!==JSON.stringify(p.mesh?.pins)||JSON.stringify(p.mesh?.placement)!==JSON.stringify(frame.binding?.placement)||JSON.stringify(frame).length>4*1024*1024)throw Error('Restore this frozen Puppet frame and its original settings, or reapply Puppet Warp before editing anchors.');
 puppetMeshFrame(p.mesh);return structuredClone(p);
}
