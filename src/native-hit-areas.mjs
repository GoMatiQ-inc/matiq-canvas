// Native hit areas supplement Fabric's logical text boxes without changing document geometry.
export function attachNativeHitAreas(canvas){
 const original=canvas._checkTarget,own=Object.hasOwn(canvas,'_checkTarget');let regions=new Map();
 const wrapped=function(object,point){
  if(original.call(this,object,point))return true;
  const bounds=regions.get(object);
  return !!(bounds&&object.visible&&object.evented&&!object.isEditing&&!this.perPixelTargetFind&&!object.perPixelTargetFind&&point.x>=bounds[0]&&point.x<=bounds[2]&&point.y>=bounds[1]&&point.y<=bounds[3]);
 };
 canvas._checkTarget=wrapped;
 return {
  clear(){regions.clear();},
  set(rows){
   if(!Array.isArray(rows)||rows.length>2000||rows.some(r=>!r||typeof r!=='object'||typeof r.id!=='string'||!r.id.length||r.id.length>200||!Array.isArray(r.bounds)||r.bounds.length!==4||!r.bounds.every(Number.isFinite)||r.bounds[0]>=r.bounds[2]||r.bounds[1]>=r.bounds[3]))throw Error('Restore valid native text hit bounds before selecting deformed text.');
   const objects=new Map(),visit=(items,depth=0)=>{if(depth>64)throw Error('Keep native text hit groups within sixty-four levels.');for(const object of items){if(typeof object.id==='string')objects.set(object.id,objects.has(object.id)?null:object);if(object.getObjects)visit(object.getObjects(),depth+1);}};
   visit(canvas.getObjects());const next=new Map();
   for(const row of rows){const object=objects.get(row.id);if(object)next.set(object,[...row.bounds]);}regions=next;
  },
  dispose(){regions.clear();if(canvas._checkTarget===wrapped){if(own)canvas._checkTarget=original;else delete canvas._checkTarget;}}
 };
}
