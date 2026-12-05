// closest() adapted from VectorCraft crates/geom/src/snap.rs (MIT).
// combineCoverage() adapted from PhotoCraft selection/combine_mask.rs (MIT).
// Copyright (c) 2026 ArtCraft Team and respective contributors. See licenses/.
export function closest(value,targets,tolerance) {
 let best=null;
 for(const target of targets){const delta=target-value;if(Math.abs(delta)<=tolerance&&(!best||Math.abs(delta)<Math.abs(best.delta)))best={target,delta};}
 return best;
}
export function snapTranslation(rect,others,width,height,tolerance){
 const guides=[],result={dx:0,dy:0,guides};
 for(const [axis,extent,size] of [['x','w',width],['y','h',height]]){
  const targets=[0,size/2,size,...others.flatMap(n=>[n[axis],n[axis]+n[extent]/2,n[axis]+n[extent]])];
  let best=null;for(const value of [rect[axis],rect[axis]+rect[extent]/2,rect[axis]+rect[extent]]){const hit=closest(value,targets,tolerance);if(hit&&(!best||Math.abs(hit.delta)<Math.abs(best.delta)))best=hit;}
  if(best){result[axis==='x'?'dx':'dy']=best.delta;guides.push({axis,pos:best.target});}
 }
 return result;
}
export function localPoint(node,p){const a=-(node.rotation||0)*Math.PI/180,dx=p.x-node.x-node.w/2,dy=p.y-node.y-node.h/2;return {x:dx*Math.cos(a)-dy*Math.sin(a)+node.w/2,y:dx*Math.sin(a)+dy*Math.cos(a)+node.h/2};}
export function contains(node,p){const q=localPoint(node,p);return q.x>=0&&q.x<=node.w&&q.y>=0&&q.y<=node.h;}
export function pointInPolygon(p,points){let inside=false;for(let i=0,j=points.length-1;i<points.length;j=i++){const a=points[i],b=points[j];if((a.y>p.y)!==(b.y>p.y)&&p.x<(b.x-a.x)*(p.y-a.y)/(b.y-a.y)+a.x)inside=!inside;}return inside;}
export function combineCoverage(previous,next,mode){switch(mode){case 'replace':return next;case 'add':return Math.max(previous,next);case 'subtract':return Math.max(0,previous-next);case 'intersect':return Math.min(previous,next);default:throw Error('Choose replace, add, subtract or intersect for the selection.');}}
export function selectionMask(width,height,shapes){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width*height>4194304)throw Error('Use an image up to 4 megapixels for the renderer selection preview. Native tiled selections remain pending.');
 const mask=new Uint8Array(width*height);
 for(const shape of shapes)for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const p={x:x+.5,y:y+.5},r=shape.rect;let hit;
  if(shape.kind==='lasso')hit=pointInPolygon(p,shape.points);
  else if(shape.kind==='ellipse')hit=((p.x-r.x)/(r.w/2)-1)**2+((p.y-r.y)/(r.h/2)-1)**2<=1;
  else hit=p.x>=r.x&&p.x<r.x+r.w&&p.y>=r.y&&p.y<r.y+r.h;
  const i=y*width+x;mask[i]=combineCoverage(mask[i],hit?255:0,shape.mode);
 }
 return mask;
}
export function resizeGeometry(original,handle,delta,proportional=false){
 const a=(original.rotation||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a),dx=delta.x*c+delta.y*s,dy=-delta.x*s+delta.y*c;
 let w=original.w,h=original.h;
 if(handle.includes('e'))w=Math.max(20,w+dx);if(handle.includes('w'))w=Math.max(20,w-dx);
 if(handle.includes('s'))h=Math.max(20,h+dy);if(handle.includes('n'))h=Math.max(20,h-dy);
 if(proportional){if(handle==='n'||handle==='s')w=h*original.w/original.h;else h=w*original.h/original.w;}
 const cx=handle.includes('w')?-(w-original.w)/2:handle.includes('e')?(w-original.w)/2:0,cy=handle.includes('n')?-(h-original.h)/2:handle.includes('s')?(h-original.h)/2:0;
 return {x:original.x+original.w/2+cx*c-cy*s-w/2,y:original.y+original.h/2+cx*s+cy*c-h/2,w,h};
}
