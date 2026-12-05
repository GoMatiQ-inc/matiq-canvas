import {Point,util} from 'fabric';
const pose=['left','top','scaleX','scaleY','angle','skewX','skewY','flipX','flipY','originX','originY'];
export function attachNativeVisibleBounds(canvas,geometryOf=object=>object.toObject()){
 const original=canvas.nativeObjectBounds,own=Object.hasOwn(canvas,'nativeObjectBounds');let entries=new Map();
 const signature=object=>{const data={...geometryOf(object)};for(const key of pose)delete data[key];return JSON.stringify(data);};
 const union=boxes=>{const left=Math.min(...boxes.map(b=>b.left)),top=Math.min(...boxes.map(b=>b.top));return {left,top,width:Math.max(...boxes.map(b=>b.left+b.width))-left,height:Math.max(...boxes.map(b=>b.top+b.height))-top};};
 function managed(object){
  const entry=entries.get(object);
  if(entry){
   if(signature(object)!==entry.signature)return;
   const points=entry.local.map(p=>p.transform(object.calcTransformMatrix())),left=Math.min(...points.map(p=>p.x)),top=Math.min(...points.map(p=>p.y)),bounds={left,top,width:Math.max(...points.map(p=>p.x))-left,height:Math.max(...points.map(p=>p.y))-top};
   return object.getObjects?union([bounds,object.getBoundingRect()]):bounds;
  }
  if(object.getObjects){const children=object.getObjects(),native=children.map(managed);if(native.some(Boolean))return union(children.map((child,i)=>native[i]||child.getBoundingRect()));}
 }
 const read=object=>managed(object)||original?.call(canvas,object);canvas.nativeObjectBounds=read;
 return {
  set(regions){const next=new Map();for(const [object,b]of regions){if(typeof object.calcTransformMatrix!=='function')continue;const inverse=util.invertTransform(object.calcTransformMatrix());next.set(object,{signature:signature(object),local:[[b[0],b[1]],[b[2],b[1]],[b[2],b[3]],[b[0],b[3]]].map(([x,y])=>new Point(x,y).transform(inverse))});}entries=next;},
  clear(){entries.clear();},
  dispose(){entries.clear();if(canvas.nativeObjectBounds===read){if(own)canvas.nativeObjectBounds=original;else delete canvas.nativeObjectBounds;}}
 };
}
