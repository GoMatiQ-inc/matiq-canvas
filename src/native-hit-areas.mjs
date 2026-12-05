import {attachNativeVisibleBounds} from './native-visible-bounds.mjs';
import {attachNativeControls} from './native-controls.mjs';
// Native coverage selects painted text; legacy bounds remain available during preview recovery.
export function attachNativeHitAreas(canvas,geometryOf){
 const original=canvas._checkTarget,own=Object.hasOwn(canvas,'_checkTarget'),collect=canvas.collectObjects,ownCollect=Object.hasOwn(canvas,'collectObjects');const controls=attachNativeControls(canvas),visibleBounds=attachNativeVisibleBounds(canvas,geometryOf);let regions=new Map(),coverage=new Map();
 const painted=(runs,point)=>{const x=Math.floor(point.x),y=Math.floor(point.y);let lo=0,hi=runs.length;while(lo<hi){const m=(lo+hi)>>1;if(runs[m][0]<y)lo=m+1;else hi=m;}for(let i=lo;i<runs.length&&runs[i][0]===y;i++)if(x>=runs[i][1]&&x<runs[i][2])return true;return false;};
 const wrapped=function(object,point){
  const runs=coverage.get(object);
  if(runs&&!object.isEditing)return !!(object.visible&&object.evented&&painted(runs,point));
  if(original.call(this,object,point))return true;
  const bounds=regions.get(object);
  return !!(bounds&&object.visible&&object.evented&&(!object.isEditing||object.canvasNativeTextEditing)&&!this.perPixelTargetFind&&!object.perPixelTargetFind&&point.x>=bounds[0]&&point.x<=bounds[2]&&point.y>=bounds[1]&&point.y<=bounds[3]);
 };
 const collectWrapped=function(box,options={}){
  const selected=new Set(collect.call(this,box,options));if(!regions.size&&!coverage.size)return [...selected];
  const right=box.left+box.width,bottom=box.top+box.height,intersecting=options.includeIntersecting!==false;
  return this.getObjects().slice().reverse().filter(object=>{
   const runs=coverage.get(object);if(runs&&!object.isEditing&&intersecting)return !!(object.selectable&&object.visible&&runs.some(([y,x0,x1])=>y<bottom&&y+1>box.top&&x0<right&&x1>box.left));
   if(runs&&!runs.length)return false;
   const native=regions.get(object);if(!native||object.isEditing)return selected.has(object);
   if(!object.selectable||!object.visible)return false;
   let [left,top,x1,y1]=native;
   // A group's other children must remain part of full-containment selection.
   if(object.getObjects&&!runs){const b=object.getBoundingRect();left=Math.min(left,b.left);top=Math.min(top,b.top);x1=Math.max(x1,b.left+b.width);y1=Math.max(y1,b.top+b.height);}
   return intersecting?left<=right&&x1>=box.left&&top<=bottom&&y1>=box.top:left>=box.left&&top>=box.top&&x1<=right&&y1<=bottom;
  });
 };
 canvas._checkTarget=wrapped;canvas.collectObjects=collectWrapped;
 return {
  invalidate(){regions.clear();coverage.clear();controls.clear();},
  clear(){regions.clear();coverage.clear();controls.clear();visibleBounds.clear();},
  set(rows){
   let spanCount=0;const boundsValid=b=>Array.isArray(b)&&b.length===4&&b.every(Number.isFinite)&&b[0]<b[2]&&b[1]<b[3];
   if(!Array.isArray(rows)||rows.length>2000||rows.some(r=>{
    if(!r||typeof r.id!=='string'||!r.id.length||r.id.length>200||(!boundsValid(r.bounds)&&!(r.bounds===null&&Array.isArray(r.spans)&&!r.spans.length)))return true;
    if(r.spans===undefined)return false;
    if(!Array.isArray(r.spans)||(spanCount+=r.spans.length)>250000)return true;
    let lastY=-Infinity,lastEnd=-Infinity;for(const run of r.spans){if(!Array.isArray(run)||run.length!==3||!run.every(Number.isSafeInteger)||Math.abs(run[0])>1e6||Math.abs(run[1])>1e6||Math.abs(run[2])>1e6||run[1]>=run[2]||run[0]<lastY||(run[0]===lastY&&run[1]<lastEnd)||!r.bounds||run[0]<r.bounds[1]||run[0]>=r.bounds[3]||run[1]<r.bounds[0]||run[2]>r.bounds[2])return true;lastY=run[0];lastEnd=run[2];}
    return false;
   }))throw Error('Restore valid native text hit bounds and coverage before selecting deformed text.');
   const objects=new Map(),visit=(items,depth=0)=>{if(depth>64)throw Error('Keep native text hit groups within sixty-four levels.');for(const object of items){if(typeof object.id==='string')objects.set(object.id,objects.has(object.id)?null:object);if(object.getObjects)visit(object.getObjects(),depth+1);}};
   visit(canvas.getObjects());const next=new Map(),masks=new Map();
   for(const row of rows){const object=objects.get(row.id);if(object){if(row.bounds)next.set(object,[...row.bounds]);if(row.spans)masks.set(object,row.spans.map(run=>[...run]));}}regions=next;coverage=masks;visibleBounds.set(regions);controls.set(regions);
  },
  dispose(){regions.clear();coverage.clear();controls.dispose();visibleBounds.dispose();if(canvas._checkTarget===wrapped){if(own)canvas._checkTarget=original;else delete canvas._checkTarget;}if(canvas.collectObjects===collectWrapped){if(ownCollect)canvas.collectObjects=collect;else delete canvas.collectObjects;}}
 };
}
