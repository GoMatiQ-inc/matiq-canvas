import {Color,util} from 'fabric';
export class UnsupportedDesign extends Error{}
const rgba=(value:any,opacity=1)=>{const c=new Color(value);if(c.isUnrecognised)throw Error('Restore a recognized local gradient color.');const [r,g,b,a]=c.getSource();return [r/255,g/255,b/255,a*opacity];};
export function designPaint(value:any,o:any,scale:number,color:(v:any)=>any){
 if(!value||typeof value==='string')return color(value);
 if(value.type==='pattern'){const source=value.source;if(!source||typeof source.src!=='string')throw new UnsupportedDesign('non-image pattern sources');const frame=[1,0,0,1,-o.width/2+(value.offsetX||0),-o.height/2+(value.offsetY||0)],matrix=util.multiplyTransformMatrices(o.calcTransformMatrix(),util.multiplyTransformMatrices(frame as any,value.patternTransform||[1,0,0,1,0,0])).map((v:number)=>v*scale);return {kind:'pattern',matrix,repeat:value.repeat||'repeat',source:value.canvasSource||source.src};}
 if(!['linear','radial'].includes(value.type)||!Array.isArray(value.colorStops))throw new UnsupportedDesign('Native pattern fills are still being connected.');
 const g=value,c=g.coords,percentage=g.gradientUnits==='percentage',frame=[percentage?o.width:1,0,0,percentage?o.height:1,-o.width/2+(g.offsetX||0),-o.height/2+(g.offsetY||0)];
 const matrix=util.multiplyTransformMatrices(o.calcTransformMatrix(),util.multiplyTransformMatrices(frame as any,g.gradientTransform||[1,0,0,1,0,0])).map((v:number)=>v*scale);
 return {kind:g.type,matrix,coords:g.type==='linear'?[c.x1,c.y1,c.x2,c.y2]:[c.x1,c.y1,c.x2,c.y2,c.r1,c.r2],stops:g.colorStops.map((s:any)=>[s.offset,...rgba(s.color,s.opacity??1)])};
}
export function roundedRectPath(width:number,height:number,rx:number,ry:number){
 if(![width,height,rx,ry].every(v=>Number.isFinite(v)&&v>=0))throw Error('Restore finite, nonnegative rectangle dimensions and corner radii.');
 const w=width/2,h=height/2,x=Math.min(rx,w),y=Math.min(ry,h),k=.5522847498307936;
 if(!x||!y)return {subpaths:[{closed:true,knots:[[-w,-h],[w,-h],[w,h],[-w,h]].map(anchor=>({anchor}))}]};
 return {subpaths:[{closed:true,knots:[{anchor:[-w+x,-h]},{anchor:[w-x,-h],out:[w-x+k*x,-h]},{anchor:[w,-h+y],in:[w,-h+y-k*y]},{anchor:[w,h-y],out:[w,h-y+k*y]},{anchor:[w-x,h],in:[w-x+k*x,h]},{anchor:[-w+x,h],out:[-w+x-k*x,h]},{anchor:[-w,h-y],in:[-w,h-y+k*y]},{anchor:[-w,-h+y],out:[-w,-h+y-k*y]},{anchor:[-w+x,-h],in:[-w+x-k*x,-h]}]}]};
}
export function circlePath(radius:number,start=0,end=360,counterClockwise=false){
 if(![radius,start,end].every(Number.isFinite)||radius<0||radius>100000||Math.abs(start)>1e6||Math.abs(end)>1e6)throw Error('Restore finite, bounded circle angles and a nonnegative radius.');
 let sweep=end-start;
 if(!counterClockwise&&sweep>=360)sweep=360;else if(counterClockwise&&sweep<=-360)sweep=-360;
 else if(!counterClockwise&&sweep<0)sweep=360-(-sweep%360);else if(counterClockwise&&sweep>0)sweep=-360+sweep%360;
 if(!radius||!sweep)return null;
 const count=Math.ceil(Math.abs(sweep)/45),step=sweep/count*Math.PI/180,angle=start*Math.PI/180,knots:any[]=[{anchor:[radius*Math.cos(angle),radius*Math.sin(angle)]}];
 for(let i=0;i<count;i++){
  const a=angle+i*step,b=a+step,k=4/3*Math.tan(step/4),previous=knots.at(-1),anchor=[radius*Math.cos(b),radius*Math.sin(b)];
  previous.out=[previous.anchor[0]-k*radius*Math.sin(a),previous.anchor[1]+k*radius*Math.cos(a)];
  knots.push({anchor,in:[anchor[0]+k*radius*Math.sin(b),anchor[1]-k*radius*Math.cos(b)]});
 }
 return {subpaths:[{closed:false,knots}]};
}
export function designDecorations(o:any,scale:number,pathData:(o:any)=>any,maskSource?:(clip:any,matrix:number[])=>any){
 const styles:any[]=[],clips:any[]=[];const shadow=o.shadow;
 if(shadow){const scaling=o.getObjectScaling(),sx=shadow.nonScaling?1:scaling.x,sy=shadow.nonScaling?1:scaling.y,dx=shadow.offsetX*sx*scale,dy=shadow.offsetY*sy*scale;styles.push({kind:'dropShadow',color:rgba(shadow.color),size:shadow.blur*(sx+sy)/2*scale,distance:Math.hypot(dx,dy),angle:Math.atan2(dy,-dx)*180/Math.PI});}
 const outline=o.effects?.outline;if(outline&&!('fontFamily' in o))styles.push({kind:'stroke',color:rgba(outline.color),size:outline.width*scale});
 const visit=(clip:any,parent:any,depth=0)=>{if(depth>16)throw Error('Keep native clip nesting within sixteen levels.');const matrix=clip.absolutePositioned?clip.calcTransformMatrix():util.multiplyTransformMatrices(parent,clip.calcOwnMatrix());let path;
 if(clip.getObjects){const combined:any[]=[];for(const child of clip.getObjects()){combined.push(visit(child,matrix,depth+1));}const tree:any={children:combined,inverted:!!clip.inverted};if(clip.clipPath)tree.clip=visit(clip.clipPath,matrix,depth+1);return tree;}
 if(['text','i-text','textbox','image'].includes(clip.type)&&maskSource){const mask={...maskSource(clip,matrix),inverted:!!clip.inverted};if(clip.clipPath)mask.clip=visit(clip.clipPath,matrix,depth+1);return mask;}
 if(clip.type==='path'){path=pathData({...clip,fill:null});for(const sub of path.subpaths)sub.closed=true;}else if(clip.type==='rect')path=roundedRectPath(clip.width,clip.height,clip.rx??0,clip.ry??0);
 else if(clip.type==='circle'){path=circlePath(clip.radius,clip.startAngle,clip.endAngle,clip.counterClockwise)||roundedRectPath(0,0,0,0);for(const sub of path.subpaths)sub.closed=true;}
 else if(clip.type==='ellipse'){const x=clip.width/2,y=clip.height/2,k=.5522847498307936;path={subpaths:[{closed:true,knots:[{anchor:[x,0],in:[x,-k*y],out:[x,k*y]},{anchor:[0,y],in:[k*x,y],out:[-k*x,y]},{anchor:[-x,0],in:[-x,k*y],out:[-x,-k*y]},{anchor:[0,-y],in:[-k*x,-y],out:[k*x,-y]}]}]};}
 else if(['polygon','polyline','triangle'].includes(clip.type)){const points=clip.type==='triangle'?[[0,-clip.height/2],[clip.width/2,clip.height/2],[-clip.width/2,clip.height/2]]:clip.points.map((p:any)=>[p.x-clip.pathOffset.x,p.y-clip.pathOffset.y]);path={subpaths:[{closed:true,knots:points.map((anchor:any)=>({anchor}))}]};}else throw new UnsupportedDesign('This native clip geometry is still being connected.');
 const point=(p:number[])=>[(matrix[0]*p[0]+matrix[2]*p[1]+matrix[4])*scale,(matrix[1]*p[0]+matrix[3]*p[1]+matrix[5])*scale];for(const sub of path.subpaths)for(const knot of sub.knots)for(const key of ['anchor','in','out'])if(knot[key])knot[key]=point(knot[key]);path.fillRule=clip.fillRule||'nonzero';path.inverted=!!clip.inverted;if(clip.clipPath)path.clip=visit(clip.clipPath,matrix,depth+1);return path;};
 if(o.clipPath)clips.push(visit(o.clipPath,o.calcTransformMatrix()));return {styles,clips};
}
