import {attachNativeVisibleBounds} from './native-visible-bounds.mjs';
import {attachNativeControls} from './native-controls.mjs';
// Native hit areas supplement Fabric's logical text boxes without changing document geometry.
export function attachNativeHitAreas(canvas,geometryOf){
 const original=canvas._checkTarget,own=Object.hasOwn(canvas,'_checkTarget'),collect=canvas.collectObjects,ownCollect=Object.hasOwn(canvas,'collectObjects');const controls=attachNativeControls(canvas),visibleBounds=attachNativeVisibleBounds(canvas,geometryOf);let regions=new Map();
 const wrapped=function(object,point){
  if(original.call(this,object,point))return true;
  const bounds=regions.get(object);
  return !!(bounds&&object.visible&&object.evented&&(!object.isEditing||object.canvasNativeTextEditing)&&!this.perPixelTargetFind&&!object.perPixelTargetFind&&point.x>=bounds[0]&&point.x<=bounds[2]&&point.y>=bounds[1]&&point.y<=bounds[3]);
 };
 const collectWrapped=function(box,options={}){
  const selected=new Set(collect.call(this,box,options));if(!regions.size)return [...selected];
  const right=box.left+box.width,bottom=box.top+box.height,intersecting=options.includeIntersecting!==false;
  return this.getObjects().slice().reverse().filter(object=>{
   const native=regions.get(object);if(!native||object.isEditing)return selected.has(object);
   if(!object.selectable||!object.visible)return false;
   let [left,top,x1,y1]=native;
   // A group's other children must remain part of full-containment selection.
   if(object.getObjects){const b=object.getBoundingRect();left=Math.min(left,b.left);top=Math.min(top,b.top);x1=Math.max(x1,b.left+b.width);y1=Math.max(y1,b.top+b.height);}
   return intersecting?left<=right&&x1>=box.left&&top<=bottom&&y1>=box.top:left>=box.left&&top>=box.top&&x1<=right&&y1<=bottom;
  });
 };
 canvas._checkTarget=wrapped;canvas.collectObjects=collectWrapped;
 return {
  invalidate(){regions.clear();controls.clear();},
  clear(){regions.clear();controls.clear();visibleBounds.clear();},
  set(rows){
   if(!Array.isArray(rows)||rows.length>2000||rows.some(r=>!r||typeof r!=='object'||typeof r.id!=='string'||!r.id.length||r.id.length>200||!Array.isArray(r.bounds)||r.bounds.length!==4||!r.bounds.every(Number.isFinite)||r.bounds[0]>=r.bounds[2]||r.bounds[1]>=r.bounds[3]))throw Error('Restore valid native text hit bounds before selecting deformed text.');
   const objects=new Map(),visit=(items,depth=0)=>{if(depth>64)throw Error('Keep native text hit groups within sixty-four levels.');for(const object of items){if(typeof object.id==='string')objects.set(object.id,objects.has(object.id)?null:object);if(object.getObjects)visit(object.getObjects(),depth+1);}};
   visit(canvas.getObjects());const next=new Map();
   for(const row of rows){const object=objects.get(row.id);if(object)next.set(object,[...row.bounds]);}regions=next;visibleBounds.set(regions);controls.set(regions);
  },
  dispose(){regions.clear();controls.dispose();visibleBounds.dispose();if(canvas._checkTarget===wrapped){if(own)canvas._checkTarget=original;else delete canvas._checkTarget;}if(canvas.collectObjects===collectWrapped){if(ownCollect)canvas.collectObjects=collect;else delete canvas.collectObjects;}}
 };
}
