const test=require('node:test'),assert=require('node:assert/strict');
const {beginPhotoReplay,appendPhotoReplay,deletePhotoReplayStyle,compilePhotoReplay}=require('../src/photo-replay.mjs'),{validateNativeStyleTargets}=require('../src/photo-style-targets.mjs');
const rows=[{id:1,kind:'Group',parent:null,depth:0,name:'Group'},{id:2,kind:'Type',parent:1,depth:1,name:'Words'},{id:3,kind:'Adjustment',parent:1,depth:1,name:'Exposure'}];
function graph(){const image={source:'data:image/png;base64,AA==',importedLayers:structuredClone(rows)};beginPhotoReplay(image,'a'.repeat(64));return image;}
function style(image,id){appendPhotoReplay(image,'styleCreate',null,{operation:{id:'style-'+id,label:'Layer styles',target:{kind:'native',id},settings:{effect:'drop shadow',size:1},enabled:false}});}
const compiled=image=>compilePhotoReplay(image,{styles:true});
test('Native style source admission uses native content kinds and its actual event lifetime even after deletion',()=>{
 for(const id of [3,404]){const image=graph();style(image,id);deletePhotoReplayStyle(image,'style-'+id);assert.throws(()=>validateNativeStyleTargets(compiled(image),rows),id===3?/drawable native/:/existing native style target/);}
 const image=graph();style(image,2);appendPhotoReplay(image,'native',null,{action:{kind:'delete',layer:1},consumed:[],changes:[],imageProps:{}});assert.doesNotThrow(()=>validateNativeStyleTargets(compiled(image),rows));
 const deleted=graph();appendPhotoReplay(deleted,'native',null,{action:{kind:'delete',layer:2},consumed:[],changes:[],imageProps:{}});style(deleted,2);assert.throws(()=>validateNativeStyleTargets(compiled(deleted),rows),/original chronological position/);
});
test('Native copy, conversion and group declarations preserve correct style target liveness and Adjustment refusal',()=>{
 const image=graph();appendPhotoReplay(image,'native',null,{action:{kind:'duplicate',layer:3,name:'Exposure copy',members:[{source:3,id:-1}]},consumed:[],changes:[],imageProps:{}});style(image,-1);assert.throws(()=>validateNativeStyleTargets(compiled(image),rows),/drawable native/);
 const converted=graph();appendPhotoReplay(converted,'native',null,{action:{kind:'convertSmart',layer:1,masks:[]},consumed:[],changes:[],imageProps:{}});style(converted,2);assert.throws(()=>validateNativeStyleTargets(compiled(converted),rows),/existing native style target/);
 const root=graph();appendPhotoReplay(root,'native',null,{action:{kind:'convertSmart',layer:1,masks:[]},consumed:[],changes:[],imageProps:{}});style(root,1);assert.doesNotThrow(()=>validateNativeStyleTargets(compiled(root),rows));
 const spoofed=graph();spoofed.nativeLayerChanges=[{id:3,kind:'Pixel'}];spoofed.replay.initial.nativeLayerChanges=structuredClone(spoofed.nativeLayerChanges);style(spoofed,3);assert.throws(()=>validateNativeStyleTargets(compiled(spoofed),rows),/drawable native/);
});

test('A retained original Adjustment cannot hide behind a disabled base style target',()=>{const image={source:'data:image/png;base64,AA==',nativeTarget:3,importedLayers:structuredClone(rows)};beginPhotoReplay(image,'a'.repeat(64));appendPhotoReplay(image,'styleCreate',null,{operation:{id:'base-style',label:'Layer styles',target:{kind:'base'},settings:{effect:'drop shadow'},enabled:false}});assert.throws(()=>validateNativeStyleTargets(compiled(image),rows),/drawable native/);});
