const test=require('node:test'),assert=require('node:assert/strict');
const {beginPhotoReplay,appendPhotoReplay,revisePhotoReplayStyle,deletePhotoReplayStyle,compilePhotoReplay,recordPhotoReplay,replayResourceGraph}=require('../src/photo-replay.mjs');
const operation=(id='shadow')=>({id,label:'Layer styles',target:{kind:'base'},settings:{effect:'drop shadow',opacity:70,size:4,paintColor:'#203040'},enabled:true,opacity:100});
const image=()=>{const value={source:'data:image/png;base64,AA=='};beginPhotoReplay(value,'a'.repeat(64));return value;};
test('Style source revisions retain raw bytes and original event positions without copying old large settings',()=>{
 const graph=image(),style=operation();style.settings.patternSource='retained-original-'.repeat(65536);
 appendPhotoReplay(graph,'styleCreate',null,{operation:style});const raw=JSON.stringify(graph.replay.payloads.p1),size=JSON.stringify(graph.replay).length;
 for(let n=0;n<25;n++)revisePhotoReplayStyle(graph,'shadow',{settings:{opacity:n}});
 assert.equal(JSON.stringify(graph.replay.payloads.p1),raw);assert(JSON.stringify(graph.replay).length-size<10000);
 assert.throws(()=>compilePhotoReplay(graph),/native chronological style interpreter/);
 const compiled=compilePhotoReplay(graph,{styles:true});assert.equal(compiled.events[0].value.operation.settings.opacity,24);assert.equal(compiled.originalEvents[0].value.operation.settings.opacity,70);
 const checks=[...compiled.styleChecks];assert.equal(checks.length,26);assert.equal(checks[0].settings.opacity,70);assert.equal(checks.at(-1).settings.opacity,24);assert.equal(checks.at(-1).settings.patternSource,style.settings.patternSource);
 const resource=replayResourceGraph(graph,compiled);assert(resource.operations.some(op=>op.settings.opacity===70));assert(resource.operations.some(op=>op.settings.opacity===24));assert(resource.operations.some(op=>op.settings.opacity===12));
});
test('Initial style disable and deletion revise their source while preserving raw legacy descriptors',()=>{
 const graph={source:'data:image/png;base64,AA==',operations:[operation()]},before=JSON.stringify(graph);assert.throws(()=>beginPhotoReplay(graph,'a'.repeat(64)),/operation-history/);assert.equal(JSON.stringify(graph),before);
 beginPhotoReplay(graph,'a'.repeat(64),{styles:true});const raw=JSON.stringify(graph.replay.initial);
 revisePhotoReplayStyle(graph,'shadow',{enabled:false,settings:{size:8},unsetSettings:['paintColor']});const enabled=compilePhotoReplay(graph,{styles:true});assert.equal(enabled.initial.operations[0].enabled,false);assert.equal(enabled.initial.operations[0].settings.size,8);assert.equal(enabled.initial.operations[0].settings.paintColor,undefined);
 deletePhotoReplayStyle(graph,'shadow');assert.deepEqual(graph.operations,[]);const deleted=compilePhotoReplay(graph,{styles:true});assert.equal(deleted.initial.operations[0].enabled,false);assert.equal(JSON.stringify(graph.replay.initial),raw);
 const frozen=JSON.stringify(graph);assert.throws(()=>revisePhotoReplayStyle(graph,'shadow',{enabled:true}),/live layer-style/);assert.throws(()=>appendPhotoReplay(graph,'styleCreate',null,{operation:operation()}),/Never reuse/);assert.equal(JSON.stringify(graph),frozen);
});
test('Explicit style producer records create/revise/delete atomically and refuses undeclared native mixes or reorder',()=>{
 const before=image(),graph=structuredClone(before);graph.operations=[operation()];const unchanged=JSON.stringify(graph);assert.throws(()=>recordPhotoReplay(before,graph),/operation/);assert.equal(JSON.stringify(graph),unchanged);
 recordPhotoReplay(before,graph,{styleEvents:true});assert.equal(graph.replay.events[0].kind,'styleCreate');
 const prior=structuredClone(graph);graph.operations[0].settings.size=9;delete graph.operations[0].settings.paintColor;recordPhotoReplay(prior,graph,{styleEvents:true});const revision=graph.replay.payloads[graph.replay.events.at(-1).payload];assert.deepEqual(revision.patch,{settings:{size:9},unsetSettings:['paintColor']});
 const old=structuredClone(graph);graph.operations=[];recordPhotoReplay(old,graph,{styleEvents:true});assert.equal(graph.replay.events.at(-1).kind,'styleDelete');compilePhotoReplay(graph,{styles:true});
 const a=image();appendPhotoReplay(a,'styleCreate',null,{operation:operation('a')});appendPhotoReplay(a,'styleCreate',null,{operation:operation('b')});const reordered=structuredClone(a);reordered.operations.reverse();const bytes=JSON.stringify(reordered);assert.throws(()=>recordPhotoReplay(a,reordered,{styleEvents:true}),/ordering/);assert.equal(JSON.stringify(reordered),bytes);
 const mixed=structuredClone(a);mixed.operations[0].settings.size=8;mixed.nativeEdits=[{kind:'props',layer:1,patch:{opacity:.5}}];assert.throws(()=>recordPhotoReplay(a,mixed,{styleEvents:true}),/separately/);
});
test('Style lifetimes refuse malformed hidden parameters, target changes and wrong origins before publishing',()=>{
 for(const change of [op=>op.target={kind:'constructor',id:'x'},op=>op.target={kind:'pixel',id:'missing'},op=>op.settings.size=NaN,op=>op.settings.effect='unimplemented',op=>op.enabled='yes',op=>op.opacity=101,op=>op.path='/outside']){
  const graph=image(),op=operation();change(op);const before=JSON.stringify(graph);assert.throws(()=>appendPhotoReplay(graph,'styleCreate',null,{operation:op}));assert.equal(JSON.stringify(graph),before);
 }
 const graph=image();appendPhotoReplay(graph,'styleCreate',null,{operation:operation()});const bytes=JSON.stringify(graph);
 assert.throws(()=>appendPhotoReplay(graph,'styleRevision',null,{id:'shadow',origin:'e5',patch:{opacity:50}}),/matching style source/);
 assert.throws(()=>revisePhotoReplayStyle(graph,'shadow',{settings:{size:5},unsetSettings:['size']}),/simultaneously/);assert.equal(JSON.stringify(graph),bytes);
 const malformed=structuredClone(graph);malformed.replay.payloads.p1.operation.settings.size=Infinity;assert.throws(()=>compilePhotoReplay(malformed,{styles:true}),/finite/);
});

test('Style-admitted journals preserve admission across later generated edits without enabling the default renderer',()=>{const graph=image();appendPhotoReplay(graph,'styleCreate',null,{operation:operation()});const before=structuredClone(graph);graph.pixelLayers=[{id:'later',strokes:[]}];recordPhotoReplay(before,graph,{styleEvents:true});assert.equal(graph.replay.events.at(-1).kind,'create');compilePhotoReplay(graph,{styles:true});assert.throws(()=>compilePhotoReplay(graph),/native chronological style interpreter/);});

test('Native style admission caches unchanged PNG bytes but validates every historical descriptor',()=>{
 const {nativeStyle}=require('../src/native/styles.cjs'),{patternTile}=require('../src/native/pattern-tile.cjs'),{encode}=require('fast-png'),source='data:image/png;base64,'+Buffer.from(encode({width:1,height:1,channels:4,data:Uint8Array.from([30,60,90,255])})).toString('base64');
 const graph=image(),pattern=operation();pattern.settings={effect:'pattern overlay',pattern:'custom',patternSource:source,scale:100};appendPhotoReplay(graph,'styleCreate',null,{operation:pattern});for(let n=0;n<20;n++)revisePhotoReplayStyle(graph,'shadow',{opacity:n});
 let parses=0;const cache=new Map(),inspectPattern=value=>{if(!cache.has(value)){parses++;cache.set(value,patternTile(value));}return cache.get(value);},raw=JSON.stringify(graph);
 for(const check of compilePhotoReplay(graph,{styles:true}).styleChecks)nativeStyle(check,{inspectPattern});assert.equal(parses,1);assert.equal(JSON.stringify(graph),raw);
 const oversized=structuredClone(graph);revisePhotoReplayStyle(oversized,'shadow',{settings:{size:10000}});revisePhotoReplayStyle(oversized,'shadow',{settings:{size:4}});assert.throws(()=>{for(const check of compilePhotoReplay(oversized,{styles:true}).styleChecks)nativeStyle(check,{inspectPattern});},/style size/);
 const malformed=structuredClone(graph);revisePhotoReplayStyle(malformed,'shadow',{settings:{patternSource:'data:image/png;base64,broken'}});revisePhotoReplayStyle(malformed,'shadow',{settings:{patternSource:source}});assert.throws(()=>{for(const check of compilePhotoReplay(malformed,{styles:true}).styleChecks)nativeStyle(check,{inspectPattern});},/pattern PNG/);assert.equal(parses,2);
});

test('Explicit styled generated deletion ends its owned effect before structural deletion and retains source bytes',()=>{
 const {deletePhotoLayer}=require('../src/photo-delete.mjs'),graph=image();graph.pixelLayers=[{id:'paint',strokes:[]}];graph.replay.initial.pixelLayers=structuredClone(graph.pixelLayers);
 const op=operation();op.target={kind:'pixel',id:'paint'};appendPhotoReplay(graph,'styleCreate',null,{operation:op});const source=JSON.stringify(graph.replay.payloads.p1);
 deletePhotoLayer(graph,'pixel','paint');assert.deepEqual(graph.operations,[]);assert.deepEqual(graph.pixelLayers,[]);assert.deepEqual(graph.replay.events.slice(1,3).map(event=>event.kind),['styleDelete','delete']);assert.equal(JSON.stringify(graph.replay.payloads.p1),source);compilePhotoReplay(graph,{styles:true});
});
