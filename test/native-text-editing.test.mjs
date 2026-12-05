import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {attachNativeTextEditing,nativeEditingTable,nearestEditingCaret} from '../src/native-text-editing.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const path=x=>[[x,10],[x,30]];
const band=(start,end,a,b)=>({start,end,visible:true,edges:[0,1,2,3],path:[[a,10],[b,10],[b,30],[a,30],[a,10]]});
const geometry=()=>({token:'frame',target:'type',indexUnit:'unicodeScalar',lines:[{line:0,carets:[{index:0,path:path(10)},{index:1,path:path(20)},{index:2,path:path(30)},{index:3,path:path(50)},{index:4,path:path(70)}],bands:[band(0,2,10,30),band(2,3,30,50),band(3,4,50,70)]}]});
function fixture(){
 const canvas=new EventEmitter(),document=new EventTarget(),pending=[],states=[],calls=[];
 document.defaultView={scrollX:10,scrollY:20};
 const ctx={canvas:{width:400,height:300},save(){},restore(){},setTransform(){},transform(...v){calls.push(['transform',...v]);},clearRect(...v){calls.push(['clear',...v]);},beginPath(){calls.push(['begin']);},moveTo(...v){calls.push(['move',...v]);},lineTo(...v){calls.push(['line',...v]);},closePath(){},stroke(){calls.push(['stroke']);},fill(){calls.push(['fill']);}};
 const object={id:'type',text:'ábc',_text:['á','b','c'],_textLines:[['á','b','c']],canvasTextWarp:{warpStyle:'arc',bend:45},selectionStart:0,selectionEnd:0,isEditing:true,cursorColor:'#ff00ff',cursorWidth:2,_currentCursorOpacity:1,selectionColor:'#ff00ff',hiddenTextarea:{value:'ábc',style:{},selectionStart:0,selectionEnd:0},getSelectionStartFromPointer(){return 0;},missingNewlineOffset(){return 1;},get2DCursorLocation(i){return {lineIndex:0,charIndex:i};},calcTransformMatrix(){return [1,0,0,1,0,0];},clearContextTop(){return ctx;},_renderCursor(){calls.push(['flat cursor']);},_renderSelection(){calls.push(['flat selection']);},_calcTextareaPosition(){return {left:'0px',top:'0px'};},_fireSelectionChanged(){},_updateTextarea(){},updateTextareaPosition(){if(this.selectionStart===this.selectionEnd)Object.assign(this.hiddenTextarea.style,this._calcTextareaPosition());},renderCursorOrSelection(){this.clearContextTop();if(this.selectionStart===this.selectionEnd&&!this.inCompositionMode)this._renderCursor(ctx,{},this.selectionStart);else this._renderSelection(ctx,this.inCompositionMode?{selectionStart:this.hiddenTextarea.selectionStart,selectionEnd:this.hiddenTextarea.selectionEnd}:{selectionStart:this.selectionStart,selectionEnd:this.selectionEnd},{});},fromStringToGraphemeSelection(a,b,text){const size=s=>[...new Intl.Segmenter('en',{granularity:'grapheme'}).segment(s)].length;return {selectionStart:size(text.slice(0,a)),selectionEnd:size(text.slice(0,b))};},setSelectionStartEndWithShift(start,end,index){this.selectionStart=Math.min(start,index);this.selectionEnd=Math.max(end,index);}};
 canvas.nativeFrame={};canvas.contextTop=ctx;canvas.viewportTransform=[2,0,0,2,5,7];canvas.upperCanvasEl={ownerDocument:document,getBoundingClientRect:()=>({left:100,top:200,width:400,height:300})};canvas.getWidth=()=>400;canvas.getHeight=()=>300;canvas.getObjects=()=>[object];canvas.getActiveObject=()=>canvas.selected;canvas.selected=object;canvas.getScenePoint=e=>e.point;
 const f={canvas,object,document,pending,states,calls,source:{id:'job',token:'frame',targets:['type']},active:true};
 f.controller=attachNativeTextEditing(canvas,{active:()=>f.active,frame:()=>f.source,request:input=>new Promise((resolve,reject)=>pending.push({input,resolve,reject})),notify:s=>states.push(s)});
 return f;
}
test('Native editing geometry filters interior grapheme stops and maps selection ranges atomically',()=>{
 const object={id:'type',_textLines:[['á','b','c']],missingNewlineOffset:()=>1},table=nativeEditingTable(object,geometry());
 assert.deepEqual([...table.carets.keys()],[0,1,2,3]);assert.equal(table.carets.get(1)[0].path[0][0],30);assert.equal(nearestEditingCaret(table,{x:52,y:15}).index,2);
 const g=geometry();g.lines[0].bands=[band(1,2,20,30)];assert.equal(nativeEditingTable(object,g).bands[0].start,0);
});
test('Native caret, selection, IME anchor and synchronous pointer use the same source geometry',async()=>{
 const f=fixture();try{f.controller.sync();await tick();assert.deepEqual(f.pending[0].input,{id:'job',token:'frame',target:'type'});f.pending[0].resolve(geometry());await tick();
  f.calls.length=0;f.object.selectionStart=f.object.selectionEnd=1;f.object.renderCursorOrSelection();assert(f.calls.some(c=>c[0]==='move'&&c[1]===30));assert(!f.calls.some(c=>c[0]==='flat cursor'));assert(f.calls.some(c=>c[0]==='clear'&&c[3]===400&&c[4]===300));
  f.object.updateTextareaPosition();assert.equal(f.object.hiddenTextarea.style.left,'175px');assert.equal(f.object.hiddenTextarea.style.top,'287px');
  f.object.selectionStart=0;f.object.selectionEnd=2;f.object.renderCursorOrSelection();assert(f.calls.some(c=>c[0]==='fill'));assert(!f.calls.some(c=>c[0]==='flat selection'));
  f.object.isEditing=false;assert.equal(f.object.getSelectionStartFromPointer({point:{x:52,y:15}}),2);assert.equal(f.pending.length,1);
 }finally{f.controller.dispose();}
});
test('Composition uses grapheme offsets and native bottom-edge underlines',async()=>{
 const f=fixture();try{f.controller.sync();await tick();f.pending[0].resolve(geometry());await tick();f.object.selectionStart=f.object.selectionEnd=1;f.object.updateTextareaPosition();f.object.selectionStart=0;f.object.selectionEnd=3;f.calls.length=0;f.object.inCompositionMode=true;f.object.hiddenTextarea.selectionStart=0;f.object.hiddenTextarea.selectionEnd=2;f.object.compositionStart=0;f.object.updateTextareaPosition();assert.equal(f.object.hiddenTextarea.style.left,'135px');f.object.renderCursorOrSelection();assert(f.calls.some(c=>c[0]==='move'&&c[1]===30&&c[2]===30));assert(f.calls.some(c=>c[0]==='line'&&c[1]===10&&c[2]===30));assert(!f.calls.some(c=>c[0]==='fill'));}finally{f.controller.dispose();}
});
test('Late geometry cannot overwrite typed input or a newer preview, and pending pointers respect key input',async()=>{
 const f=fixture();try{f.controller.sync();await tick();f.object.getSelectionStartFromPointer({point:{x:52,y:15}});f.document.dispatchEvent(new Event('keydown'));f.object.selectionStart=f.object.selectionEnd=1;f.pending[0].resolve(geometry());await tick();assert.equal(f.object.selectionStart,1);
  f.controller.invalidate();f.source={...f.source,token:'new'};f.controller.sync();await tick();f.source=null;f.object.text+='!';f.canvas.emit('text:changed');f.pending[1].resolve({...geometry(),token:'new'});await tick();assert.notEqual(f.states.at(-1).phase,'ready');f.calls.length=0;f.object.renderCursorOrSelection();assert(!f.calls.some(c=>c[0]==='stroke'));
 }finally{f.controller.dispose();}
});
test('Geometry failure is visible, and disposal restores object hooks and runtime flags',async()=>{
 const f=fixture(),original=f.object._renderCursor;f.controller.sync();await tick();f.pending[0].reject(Error('fixture failure'));await tick();assert.equal(f.states.at(-1).phase,'unavailable');assert.match(f.states.at(-1).error,/fixture failure/);f.controller.dispose();assert.equal(f.object._renderCursor,original);assert(!Object.hasOwn(f.object,'canvasNativeTextEditing'));
});
test('A selection drag begun before geometry arrives retains its native anchor, and transforms cancel correction',async()=>{
 for(const move of [false,true]){
  const f=fixture();try{f.controller.sync();await tick();f.canvas.emit('mouse:down:before',{target:f.object,e:{button:0,point:{x:10,y:15}}});f.object.getSelectionStartFromPointer({point:{x:10,y:15}});f.object.getSelectionStartFromPointer({point:{x:52,y:15}});if(move)f.canvas.emit('object:moving');f.pending[0].resolve(geometry());await tick();assert.equal(f.object.selectionStart,0);assert.equal(f.object.selectionEnd,move?0:2);}finally{f.controller.dispose();}
 }
});
test('Ordinary native text uses the same geometry pipeline without a warp',async()=>{
 const f=fixture();try{delete f.object.canvasTextWarp;f.controller.sync();await tick();assert(f.object.canvasNativeTextEditing);f.pending[0].resolve(geometry());await tick();f.calls.length=0;f.object.renderCursorOrSelection();assert(f.calls.some(c=>c[0]==='stroke'));assert(!f.calls.some(c=>c[0]==='flat cursor'));}finally{f.controller.dispose();}
});


test('Pointer affinity retains the clicked subpath when a boundary has two visual carets',async()=>{
 for(const delayed of [false,true]){
  const f=fixture();try{
   const g=geometry();g.lines=[{line:0,carets:[{index:0,path:path(10)},{index:2,path:path(30)}],bands:[band(0,2,10,30)]},{line:0,carets:[{index:2,path:path(130)},{index:3,path:path(150)}],bands:[band(2,3,130,150)]}];
   f.controller.sync();await tick();if(delayed)f.object.getSelectionStartFromPointer({point:{x:130,y:15}});f.pending[0].resolve(g);await tick();
   const at=delayed?f.object.selectionStart:f.object.getSelectionStartFromPointer({point:{x:130,y:15}});assert.equal(at,1);f.object.selectionStart=f.object.selectionEnd=at;f.calls.length=0;f.object.renderCursorOrSelection();assert(f.calls.some(c=>c[0]==='move'&&c[1]===130),'Keep the selected visual boundary instead of taking its first source row.');
   f.document.dispatchEvent(new Event('keydown'));f.calls.length=0;f.object.renderCursorOrSelection();assert(f.calls.some(c=>c[0]==='move'&&c[1]===30),'Keyboard navigation clears pointer affinity.');
  }finally{f.controller.dispose();}
 }
});

test('Native mask decoding cannot apply after selection, source or controller changes',async()=>{
 for(const change of ['selection','source','dispose']){
  const f=fixture();let resume;f.document.defaultView.Image=class{naturalWidth=1;naturalHeight=1;decode(){return new Promise(resolve=>resume=resolve);}};
  try{f.controller.sync();await tick();f.pending[0].resolve({...geometry(),clipMask:{mime:'image/png',width:1,height:1,base64:'fixture'}});await tick();assert(resume);
   if(change==='selection'){f.canvas.selected=null;f.canvas.emit('selection:cleared');}else if(change==='source')f.source={...f.source,token:'new'};else f.controller.dispose();
   const before=f.states.length;resume();await tick();assert.equal(f.states.length,before,'A decoded old mask must not publish ready state.');assert.notEqual(f.states.at(-1).phase,'ready');
  }finally{f.controller.dispose();}
 }
});
test('Malformed native editing mask dimensions fail visibly before image allocation',async()=>{
 const f=fixture();try{f.controller.sync();await tick();f.pending[0].resolve({...geometry(),clipMask:{mime:'image/png',width:4097,height:1,base64:'fixture'}});await tick();assert.equal(f.states.at(-1).phase,'unavailable');assert.match(f.states.at(-1).error,/bounded native PNG/);}finally{f.controller.dispose();}
});
