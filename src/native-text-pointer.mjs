// Fabric owns editing and IME; native geometry chooses the initial insertion boundary.
export function nativeGraphemeIndex(lines,missingNewline,line,offset){
 if(!Number.isInteger(line)||line<0||line>=lines.length||!Number.isInteger(offset)||offset<0)throw Error('Restore the native cursor line and character offset.');
 let start=0;for(let i=0;i<line;i++)start+=lines[i].length+missingNewline[i];
 let scalar=0;for(let i=0;i<=lines[line].length;i++){if(scalar===offset)return start+i;if(i<lines[line].length)scalar+=[...lines[line][i]].length;}
 throw Error('The native cursor split an editor grapheme. Keep the text open and retry after restoring its font.');
}
export function attachNativeTextPointer(canvas,{frame,request,active,notify}){
 let generation=0,record=null,disposed=false;
 const cancel=()=>{generation++;record=null;};
 const apply=r=>{
  if(disposed||record!==r||r.generation!==generation||!active()||canvas.getActiveObject()!==r.object||r.object.text!==r.text||r.index===undefined)return;
  const object=r.object;
  if(r.word&&object.isEditing)object.selectWord(r.index);
  else object.selectionStart=object.selectionEnd=r.index;
  if(object.isEditing){object._fireSelectionChanged();object._updateTextarea();object.renderCursorOrSelection();}
 };
 const down=({target:object,e})=>{
  cancel();if(!active()||!object||object.canvasNativeTextEditing||object.isEditing||object.editable===false||canvas.getActiveObject()!==object||typeof object.getSelectionStartFromPointer!=='function'||object.getActiveControl?.()||e.button!==0||e.shiftKey||e.altKey||e.ctrlKey||e.metaKey||e.detail>2)return;
  const source=frame();if(!source||!source.targets?.includes(object.id))return;
  const r={generation,object,text:object.text,lines:object._textLines.map(line=>[...line]),missing:object._textLines.map((_,i)=>object.missingNewlineOffset(i)),word:e.detail===2};record=r;notify(null);
  const point=canvas.getScenePoint(e);
  void Promise.resolve().then(()=>request({id:source.id,token:source.token,target:object.id,x:point.x,y:point.y})).then(hit=>{
   if(record!==r||disposed||generation!==r.generation)return;
   if(hit.token!==source.token||hit.target!==object.id)throw Error('The native text cursor belongs to an older preview. Click the current text again.');
   r.index=nativeGraphemeIndex(r.lines,r.missing,hit.line,hit.index);apply(r);
  }).catch(error=>{if(!disposed&&record===r&&generation===r.generation){record=null;notify('Native text cursor unavailable: '+error.message);}});
 };
 const entered=()=>{const r=record;if(r)queueMicrotask(()=>apply(r));};
 const double=({target})=>{const r=record;if(r&&r.object===target){r.word=true;queueMicrotask(()=>apply(r));}};
 const changed=()=>{if(record&&canvas.getActiveObject()!==record.object)cancel();};
 const events={'mouse:down:before':down,'mouse:dblclick':double,'text:editing:entered':entered,'text:editing:exited':cancel,'text:changed':cancel,'object:moving':cancel,'object:scaling':cancel,'object:rotating':cancel,'object:skewing':cancel,'object:resizing':cancel,'object:modified':cancel,'selection:cleared':cancel,'selection:updated':changed};
 for(const [event,handler]of Object.entries(events))canvas.on(event,handler);
 const document=canvas.upperCanvasEl.ownerDocument;
 document.addEventListener('keydown',cancel,true);document.addEventListener('compositionstart',cancel,true);
 return {dispose(){disposed=true;cancel();for(const [event,handler]of Object.entries(events))canvas.off(event,handler);document.removeEventListener('keydown',cancel,true);document.removeEventListener('compositionstart',cancel,true);}};
}
