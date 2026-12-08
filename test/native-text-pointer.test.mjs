import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {attachNativeTextPointer,nativeGraphemeIndex} from '../src/native-text-pointer.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const canvas=new EventEmitter(),document=new EventTarget(),pending=[],errors=[];
 const object={id:'type',text:'ábc',_textLines:[['á','b','c']],selectionStart:0,selectionEnd:0,isEditing:false,editable:true,getSelectionStartFromPointer(){},missingNewlineOffset(){return 1;},_fireSelectionChanged(){},_updateTextarea(){this.updated=true;},renderCursorOrSelection(){},selectWord(index){this.word=index;this.selectionStart=index;this.selectionEnd=index+1;}};
 canvas.upperCanvasEl={ownerDocument:document};canvas.selected=object;canvas.getActiveObject=()=>canvas.selected;canvas.getScenePoint=()=>({x:123,y:45});
 const controller=attachNativeTextPointer(canvas,{active:()=>true,frame:()=>({id:'job',token:'frame',targets:['type']}),request:input=>new Promise((resolve,reject)=>pending.push({input,resolve,reject})),notify:error=>errors.push(error)});
 const down=(detail=1)=>canvas.emit('mouse:down:before',{target:object,e:{button:0,detail}});
 return {canvas,document,object,pending,errors,controller,down};
}
test('Native character offsets map through graphemes and soft/hard line boundaries',()=>{
 assert.equal(nativeGraphemeIndex([['á','b'],['c']],[0,1],0,2),1);
 assert.equal(nativeGraphemeIndex([['á','b'],['c']],[0,1],1,0),2);
 assert.equal(nativeGraphemeIndex([['á','b'],['c']],[1,1],1,0),3);
 assert.throws(()=>nativeGraphemeIndex([['á','b']],[1],0,1),/split an editor grapheme/);
});
test('A native pointer reply places the initial editing cursor at the mapped grapheme',async()=>{
 const f=fixture();try{f.down();await tick();assert.deepEqual(f.pending[0].input,{id:'job',token:'frame',target:'type',x:123,y:45});f.object.isEditing=true;f.canvas.emit('text:editing:entered');f.pending[0].resolve({token:'frame',target:'type',line:0,index:2});await tick();assert.equal(f.object.selectionStart,1);assert.equal(f.object.selectionEnd,1);assert(f.object.updated);}finally{f.controller.dispose();}
});
test('Native pointer replies never overwrite typing, composition, transforms or disposed views',async()=>{
 for(const action of ['keydown','compositionstart','text:changed','object:moving','object:modified','dispose','changed text','changed selection']){
  const f=fixture();try{f.down();await tick();if(['keydown','compositionstart'].includes(action))f.document.dispatchEvent(new Event(action));else if(action==='dispose')f.controller.dispose();else if(action==='changed text')f.object.text+='!';else if(action==='changed selection')f.canvas.selected=null;else f.canvas.emit(action);f.pending[0].resolve({token:'frame',target:'type',line:0,index:2});await tick();assert.equal(f.object.selectionStart,0,action);}finally{f.controller.dispose();}
 }
});
test('Only the newest native pointer reply may apply, and double-click word selection uses its native boundary',async()=>{
 const f=fixture();try{f.down();await tick();f.down(2);await tick();f.object.isEditing=true;f.pending[1].resolve({token:'frame',target:'type',line:0,index:3});await tick();f.canvas.emit('mouse:dblclick',{target:f.object});await tick();assert.equal(f.object.word,2);f.pending[0].resolve({token:'frame',target:'type',line:0,index:2});await tick();assert.equal(f.object.word,2);}finally{f.controller.dispose();}
});
test('Wrong-source and failed native pointer replies fail visibly',async()=>{
 for(const invalid of ['source','request','grapheme']){
  const f=fixture();try{f.down();await tick();if(invalid==='request')f.pending[0].reject(Error('fixture failure'));else f.pending[0].resolve({token:invalid==='source'?'old':'frame',target:'type',line:0,index:invalid==='grapheme'?1:2});await tick();assert.match(f.errors.at(-1),/Native text cursor unavailable/);assert.equal(f.object.selectionStart,0);}finally{f.controller.dispose();}
 }
});
