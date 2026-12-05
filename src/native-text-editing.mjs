import {util} from 'fabric';
import {nativeGraphemeIndex} from './native-text-pointer.mjs';
export function nativeEditingTable(object,geometry){
 if(geometry.target!==object.id||geometry.indexUnit!=='unicodeScalar'||!Array.isArray(geometry.lines))throw Error('Restore source-matched native text editing geometry.');
 const maps=[],missing=object._textLines.map((_,i)=>object.missingNewlineOffset(i));
 for(let line=0;line<object._textLines.length;line++){let global=nativeGraphemeIndex(object._textLines,missing,line,0);const stops=new Map([[0,global]]);let scalar=0;for(const grapheme of object._textLines[line]){scalar+=[...grapheme].length;stops.set(scalar,++global);}maps.push(stops);}
 const carets=new Map(),bands=[],path=value=>{if(!Array.isArray(value)||value.length<2||value.some(p=>!Array.isArray(p)||p.length!==2||!p.every(Number.isFinite)))throw Error('Restore finite native text editing paths.');return value;};
 for(const row of geometry.lines){
  const stops=maps[row.line];if(!stops)throw Error('Restore the original visual line for native editing.');
  const keys=[...stops.keys()],boundary=(n,up)=>{if(stops.has(n))return stops.get(n);let lo=0,hi=keys.length;while(lo<hi){const mid=(lo+hi)>>1;if(keys[mid]<n)lo=mid+1;else hi=mid;}return stops.get(keys[Math.max(0,Math.min(keys.length-1,up?lo:lo-1))]);};
  const visible=new Set(row.bands.filter(b=>b.visible).flatMap(b=>[b.start,b.end]));
  for(const caret of row.carets){const index=stops.get(caret.index);if(index===undefined)continue;const item={index,line:row.line,visible:!row.bands.length||visible.has(caret.index),path:path(caret.path)};const list=carets.get(index)||[];list.push(item);carets.set(index,list);}
  for(const band of row.bands){const start=boundary(band.start,false),end=boundary(band.end,true);if(start===undefined||end===undefined||end<=start)continue;bands.push({...band,start,end,line:row.line,path:path(band.path)});}
 }
 if(!carets.size)throw Error('Restore native grapheme insertion paths before editing.');
 return {carets,bands};
}
export function nearestEditingCaret(table,point){
 let best;const visible=[...table.carets.values()].some(list=>list.some(c=>c.visible));
 for(const list of table.carets.values())for(const caret of list){if(visible&&!caret.visible)continue;const path=caret.path;for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy,t=length?Math.max(0,Math.min(1,((point.x-a[0])*dx+(point.y-a[1])*dy)/length)):0,d=(point.x-a[0]-t*dx)**2+(point.y-a[1]-t*dy)**2;if(!best||d<best.distance)best={...caret,distance:d};}}
 return best;
}
const nativeText=o=>typeof o.getSelectionStartFromPointer==='function'&&o.visible!==false&&o.editable!==false;
export function attachNativeTextEditing(canvas,{frame,request,active,notify}){
 const records=new Map();let stopped=false,running=false,pending=null,generation=0;
 const enabled=r=>r&&!stopped&&active()&&r.object.isEditing&&canvas.getActiveObject()===r.object&&canvas.nativeFrame;
 const valid=r=>r&&!stopped&&active()&&r.table&&r.text===r.object.text&&r.token===frame()?.token;
 const ready=r=>enabled(r)&&valid(r);
 const clear=()=>{const ctx=canvas.contextTop;if(ctx){ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height);ctx.restore();}};
 const nativeIndex=(o,start,end=start)=>o.inCompositionMode?o.fromStringToGraphemeSelection(start,end,o.hiddenTextarea?.value??o.text):{selectionStart:start,selectionEnd:end};
 const caretAt=(r,index)=>{const list=r.table.carets.get(index);if(!list?.length)return;const exact=r.affinity?.index===index&&list.find(c=>c.path===r.affinity.path);if(exact)return exact;const line=r.affinity?.index===index?r.affinity.line:r.object.get2DCursorLocation(index).lineIndex;return list.find(c=>c.line===line&&c.visible)||list.find(c=>c.visible)||list.find(c=>c.line===line)||list.at(-1);};
 const world=(r,ctx,draw)=>{ctx.save();ctx.transform(...util.invertTransform(r.object.calcTransformMatrix()));try{draw();}finally{ctx.restore();}};
 const trace=(ctx,path,close=false)=>{ctx.moveTo(...path[0]);for(let i=1;i<path.length;i++)ctx.lineTo(...path[i]);if(close)ctx.closePath();};
 const zoom=()=>Math.hypot(canvas.viewportTransform[0],canvas.viewportTransform[1])||1;
 const anchor=(r,index)=>{
  const caret=caretAt(r,index);if(!caret)return r.anchor;
  const v=canvas.viewportTransform,rect=canvas.upperCanvasEl.getBoundingClientRect(),sx=rect.width/canvas.getWidth(),sy=rect.height/canvas.getHeight(),map=p=>[(v[0]*p[0]+v[2]*p[1]+v[4])*sx,(v[1]*p[0]+v[3]*p[1]+v[5])*sy],points=caret.path.map(map),last=points.at(-1),height=Math.max(1,points.reduce((sum,p,i)=>sum+(i?Math.hypot(p[0]-points[i-1][0],p[1]-points[i-1][1]):0),0)),win=canvas.upperCanvasEl.ownerDocument.defaultView;
  return r.anchor={left:(rect.left+(win?.scrollX||0)+Math.max(0,Math.min(last[0],Math.max(0,rect.width-height))))+'px',top:(rect.top+(win?.scrollY||0)+Math.max(0,Math.min(last[1],Math.max(0,rect.height-height))))+'px',fontSize:height+'px',charHeight:height};
 };
 // Rasterize nested overlay clips in document space; keep Fabric's ordinary clip path.
 function clipMask(ancestors){
  const element=canvas.upperCanvasEl,ratio=canvas.getRetinaScaling(),view=canvas.viewportTransform.map(n=>n*ratio),make=()=>{const el=element.ownerDocument.createElement('canvas');el.width=element.width;el.height=element.height;return el.getContext('2d');};
  const multiply=util.multiplyTransformMatrices,apply=(ctx,mask,inverted)=>{ctx.save();ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation=inverted?'destination-out':'destination-in';ctx.drawImage(mask,0,0);ctx.restore();};
  const paint=(clip,owner,depth=0)=>{
   if(depth>64)throw Error('Keep editing clip paths within sixty-four levels.');
   const ctx=make(),matrix=clip.absolutePositioned?clip.calcOwnMatrix():multiply(owner,clip.calcOwnMatrix()),nested=clip.clipPath,own=Object.hasOwn(clip,'clipPath');
   ctx.setTransform(...multiply(view,matrix));
   // drawObject owns clipping styles; the nested mask gets its own document-space pose.
   clip.clipPath=undefined;try{clip.drawObject(ctx,true,{});}finally{if(own)clip.clipPath=nested;else delete clip.clipPath;}
   if(nested)apply(ctx,paint(nested,matrix,depth+1),nested.inverted);
   return ctx.canvas;
  };
  const result=make();result.fillRect(0,0,result.canvas.width,result.canvas.height);
  for(const owner of ancestors)apply(result,paint(owner.clipPath,owner.calcTransformMatrix()),owner.clipPath.inverted);
  return result.canvas;
 }
 function wrap(object){
  const r={object,originals:new Map(),flagOwn:Object.hasOwn(object,'canvasNativeTextEditing'),flagValue:object.canvasNativeTextEditing,table:null,token:null,text:object.text,interaction:0};records.set(object,r);
  const hook=(name,fn)=>{const original=object[name],own=Object.hasOwn(object,name),wrapped=function(...args){return fn.call(this,original,args);};r.originals.set(name,{original,own,wrapped});object[name]=wrapped;};
  object.canvasNativeTextEditing=true;
  if(typeof object.findAncestorsWithClipPath==='function')hook('findAncestorsWithClipPath',function(original,args){return r.bypassClips?[]:original.apply(this,args);});
  hook('renderCursorOrSelection',function(original,args){
   if(!enabled(r))return original.apply(this,args);
   const ancestors=this.findAncestorsWithClipPath?.()||[];
   if(!ancestors.some(owner=>owner.clipPath?.clipPath))return original.apply(this,args);
   if(!ready(r)){clear();return;}
   const key=JSON.stringify([r.token,canvas.viewportTransform,canvas.getRetinaScaling(),canvas.upperCanvasEl.width,canvas.upperCanvasEl.height]);
   if(r.clipKey!==key){r.clipMask=clipMask(ancestors);r.clipKey=key;}
   r.bypassClips=true;try{original.apply(this,args);}finally{r.bypassClips=false;}
   const ctx=canvas.contextTop;ctx.save();try{ctx.setTransform(1,0,0,1,0,0);ctx.globalCompositeOperation='destination-in';ctx.drawImage(r.clipMask,0,0);}finally{ctx.restore();}
  });
  hook('clearContextTop',function(original,args){if(enabled(r))clear();return original.apply(this,args);});
  hook('_renderCursor',function(original,args){
   if(!enabled(r))return original.apply(this,args);if(!ready(r))return;
   const [ctx,,index]=args,caret=caretAt(r,index);if(!caret)return;
   world(r,ctx,()=>{ctx.beginPath();trace(ctx,caret.path);ctx.strokeStyle=this.cursorColor||'#111111';ctx.globalAlpha=this._currentCursorOpacity??1;ctx.lineWidth=(this.cursorWidth||2)/zoom();ctx.stroke();});
  });
  hook('_renderSelection',function(original,args){
   if(!enabled(r))return original.apply(this,args);if(!ready(r))return;
   const [ctx,selection]=args,range=nativeIndex(this,selection.selectionStart,selection.selectionEnd),start=Math.min(range.selectionStart,range.selectionEnd),end=Math.max(range.selectionStart,range.selectionEnd);
   world(r,ctx,()=>{ctx.beginPath();for(const band of r.table.bands)if(band.visible&&band.start<end&&band.end>start){if(this.inCompositionMode&&band.edges?.length===4)trace(ctx,band.path.slice(band.edges[2],band.edges[3]+1));else trace(ctx,band.path,true);}ctx.globalAlpha=1;if(this.inCompositionMode){ctx.strokeStyle=this.compositionColor||'#111111';ctx.lineWidth=1/zoom();ctx.stroke();}else{ctx.fillStyle=this.selectionColor;ctx.fill('nonzero');}});
  });
  hook('getSelectionStartFromPointer',function(original,args){
   const point=canvas.getScenePoint(args[0]);
   if(!valid(r)){if(active()&&canvas.getActiveObject()===this)r.pendingPoint={point,anchor:r.gesture?.point??point,dragged:!!r.gesture&&Math.hypot(point.x-r.gesture.point.x,point.y-r.gesture.point.y)>1,interaction:r.interaction,shift:!!args[0].shiftKey,start:r.gesture?.start??this.selectionStart,end:r.gesture?.end??this.selectionEnd};return original.apply(this,args);}
   const hit=nearestEditingCaret(r.table,point);if(!hit)return original.apply(this,args);r.affinity={index:hit.index,line:hit.line,path:hit.path};return hit.index;
  });
  hook('updateTextareaPosition',function(original,args){
   if(!enabled(r))return original.apply(this,args);if(!this.hiddenTextarea)return;
   const style=this._calcTextareaPosition();this.hiddenTextarea.style.left=style.left;this.hiddenTextarea.style.top=style.top;if(style.fontSize)this.hiddenTextarea.style.fontSize=style.fontSize;
  });
  hook('_calcTextareaPosition',function(original,args){
   if(!enabled(r))return original.apply(this,args);
   if(!ready(r))return r.anchor||original.apply(this,args);
   const desired=this.inCompositionMode?nativeIndex(this,this.compositionStart).selectionStart:this.selectionStart;
   return anchor(r,Math.min(this._text.length,desired))||r.anchor||original.apply(this,args);
  });
  return r;
 }
 const restore=r=>{if(r.flagOwn)r.object.canvasNativeTextEditing=r.flagValue;else delete r.object.canvasNativeTextEditing;for(const [name,value]of r.originals)if(r.object[name]===value.wrapped){if(value.own)r.object[name]=value.original;else delete r.object[name];}records.delete(r.object);};
 async function flush(){
  running=true;
  try{while(pending&&!stopped){const task=pending;pending=null;
   try{
    const geometry=await request({id:task.source.id,token:task.source.token,target:task.r.object.id});
    const r=task.r;if(stopped||task.generation!==generation||!records.has(r.object)||r.object.text!==task.text||frame()?.token!==task.source.token)continue;
    if(geometry.token!==task.source.token)throw Error('The editing geometry belongs to an older preview.');
    r.table=nativeEditingTable(r.object,geometry);r.token=task.source.token;r.text=task.text;
    const point=r.pendingPoint;r.pendingPoint=null;
    if(point&&point.interaction===r.interaction&&canvas.getActiveObject()===r.object){const hit=nearestEditingCaret(r.table,point.point);if(hit){r.affinity={index:hit.index,line:hit.line,path:hit.path};const first=point.dragged?nearestEditingCaret(r.table,point.anchor):hit;if(point.shift)r.object.setSelectionStartEndWithShift(point.start,point.end,hit.index);else{r.object.selectionStart=Math.min(first.index,hit.index);r.object.selectionEnd=Math.max(first.index,hit.index);}r.object.__selectionStartOnMouseDown=first.index;if(r.object.isEditing){r.object._fireSelectionChanged();r.object._updateTextarea();}}}
    notify({phase:'ready',target:r.object.id,token:r.token,caretCount:r.table.carets.size,bandCount:r.table.bands.length});if(r.object.isEditing){r.object.updateTextareaPosition();r.object.renderCursorOrSelection();}
   }catch(error){if(!stopped&&task.generation===generation&&frame()?.token===task.source.token){task.r.requested=null;notify({phase:'unavailable',target:task.r.object.id,error:error.message});}}
  }}finally{running=false;if(pending&&!stopped)void flush();}
 }
 function sync(){
  if(stopped)return;const all=new Set(),visit=items=>{for(const o of items){if(nativeText(o)){all.add(o);if(!records.has(o))wrap(o);}if(o.getObjects)visit(o.getObjects());}};visit(canvas.getObjects());
  for(const [object,r]of records)if(!all.has(object))restore(r);
  const object=canvas.getActiveObject(),r=records.get(object),source=active()?frame():null;
  for(const [item,record]of records)if(item!==object){record.clipMask=null;record.clipKey=null;}
  if(!r||!source?.targets?.includes(object.id)){if(!r&&active())notify({phase:'idle'});return;}
  if(r.table&&r.token===source.token&&r.text===object.text){notify({phase:'ready',target:object.id,token:r.token,caretCount:r.table.carets.size,bandCount:r.table.bands.length});return;}
  if(pending?.r===r&&pending.source.token===source.token||r.requested===source.token&&r.requestedText===object.text&&r.requestGeneration===generation)return;
  r.table=null;r.token=null;r.requested=source.token;r.requestedText=object.text;r.requestGeneration=++generation;pending={r,source,text:object.text,generation};notify({phase:'updating',target:object.id});if(!running)void flush();
 }
 const input=()=>{for(const r of records.values()){r.interaction++;r.pendingPoint=null;r.gesture=null;r.affinity=null;if(r.object.text!==r.text){r.table=null;r.token=null;}}sync();};
 const key=()=>{for(const r of records.values()){r.interaction++;r.pendingPoint=null;r.gesture=null;r.affinity=null;}};
 const down=({target,e})=>{const r=records.get(target);if(r&&active()&&e.button===0)r.gesture={point:canvas.getScenePoint(e),start:target.selectionStart,end:target.selectionEnd};};
 const changed=()=>{key();sync();};
 const events={'mouse:down:before':down,'object:moving':key,'object:scaling':key,'object:rotating':key,'object:skewing':key,'object:resizing':key,'selection:created':sync,'selection:updated':sync,'selection:cleared':sync,'text:editing:entered':sync,'text:editing:exited':()=>{clear();sync();},'text:changed':input,'text:selection:changed':sync,'object:modified':changed,'after:render':()=>{const r=records.get(canvas.getActiveObject());if(ready(r)){r.object.updateTextareaPosition();r.object.renderCursorOrSelection();}}};
 for(const [name,handler]of Object.entries(events))canvas.on(name,handler);
 const document=canvas.upperCanvasEl.ownerDocument;document.addEventListener('keydown',key,true);document.addEventListener('compositionstart',key,true);
 return {sync,invalidate(){generation++;pending=null;for(const r of records.values()){r.table=null;r.token=null;r.requested=null;r.clipMask=null;r.clipKey=null;}clear();},dispose(){stopped=true;generation++;pending=null;for(const [name,handler]of Object.entries(events))canvas.off(name,handler);document.removeEventListener('keydown',key,true);document.removeEventListener('compositionstart',key,true);for(const r of [...records.values()])restore(r);clear();}};
}
