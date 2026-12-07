const {test}=require('node:test'),assert=require('node:assert/strict');
const {beginPhotoReplay,appendPhotoReplay,compilePhotoReplay,recordPhotoReplay,replayResourceGraph}=require('../src/photo-replay.mjs');
const hash='a'.repeat(64),pixel=id=>({id,name:id,strokes:[],moves:[],opacity:100,visible:true});
test('Chronological source retains consumed payloads, stable events and exact legacy prefix without raster snapshots',()=>{
 const graph={nativeLayerChanges:[{id:1,visible:false}],pixelLayers:[pixel('first')]},before=structuredClone(graph);beginPhotoReplay(graph,hash);
 appendPhotoReplay(graph,'create',{kind:'pixel',id:'second'},{layer:pixel('second')});
 appendPhotoReplay(graph,'native',null,{action:{kind:'transform',layer:1,matrix:[1,0,0,1,4,0]},consumed:[],changes:[],imageProps:{}});
 appendPhotoReplay(graph,'paint',{kind:'pixel',id:'second'},{id:'stroke',tool:'brush',points:[{x:2,y:3}],size:4,color:'#cc4400'});
 appendPhotoReplay(graph,'native',null,{action:{kind:'convertSmart',layer:1,masks:[]},consumed:[{kind:'pixel',id:'second'}],changes:[],imageProps:{}});
 const program=compilePhotoReplay(graph);assert.deepEqual(program.initial.pixelLayers,before.pixelLayers);assert.deepEqual([...program.steps].map(step=>step.event.kind),['create','native','paint','native']);assert.deepEqual(graph.pixelLayers,before.pixelLayers);
 assert.equal(replayResourceGraph(graph,program).pixelLayers.find(layer=>layer.id==='second').id,'second');assert.equal(replayResourceGraph(graph,program).strokes.find(stroke=>stroke.id==='stroke').id,'stroke');assert.equal(graph.replay.events.filter(event=>event.kind==='create').length,1);assert.equal(Object.values(graph.replay.payloads).filter(payload=>payload?.layer?.id==='second').length,1);
 const tampered=structuredClone(graph);tampered.pixelLayers[0].opacity=12;assert.throws(()=>compilePhotoReplay(tampered),/projection differ/);assert.deepEqual(before,{nativeLayerChanges:[{id:1,visible:false}],pixelLayers:[pixel('first')]});
});
test('Replay transaction capture records pixel append, properties and native ordering and refuses unrecorded fields atomically',()=>{
 const image={pixelLayers:[pixel('first')]};beginPhotoReplay(image,hash);const before=structuredClone(image);image.pixelLayers[0].strokes.push({id:'one',tool:'brush',points:[{x:1,y:2}],size:4,color:'#cc4400'});image.pixelLayers[0].opacity=45;recordPhotoReplay(before,image);assert.deepEqual([...compilePhotoReplay(image).steps].map(step=>step.event.kind),['props','paint']);
 const previous=structuredClone(image);image.pixelLayers[0].nativeLayerSource={id:'unsafe',layer:1};const original=structuredClone(image.replay);assert.throws(()=>recordPhotoReplay(previous,image),/typed event/);assert.deepEqual(image.replay,original);
});
test('Replay admission rejects unknown versions, future payloads, excess events and active operation baselines',()=>{
 assert.throws(()=>beginPhotoReplay({operations:[{label:'Layer styles'}]},hash),/operation-history/);
 const graph={};beginPhotoReplay(graph,hash);const before=structuredClone(graph);assert.throws(()=>appendPhotoReplay(graph,'paint',{kind:'pixel',id:'missing'},{}),/existing replay target/);assert.deepEqual(graph,before);
 for(const change of [value=>value.version=2,value=>value.events=[{id:'e1',kind:'create',payload:'missing'}],value=>value.events=Array(16385).fill({})]){const invalid=structuredClone(graph);change(invalid.replay);assert.throws(()=>compilePhotoReplay(invalid));}
});
test('Replay creates update explicit stacking order atomically and mixed producers require explicit event sequencing',()=>{
 const image={pixelLayers:[pixel('first')],layerOrder:['pixel:first']};beginPhotoReplay(image,hash);appendPhotoReplay(image,'create',{kind:'pixel',id:'second'},{layer:pixel('second')});assert.deepEqual(image.layerOrder,['pixel:first','pixel:second']);compilePhotoReplay(image);
 const before=structuredClone(image);image.nativeEdits=[{kind:'props',layer:3,patch:{visible:false}}];image.nativeBaselineChanges=[];image.pixelLayers.push(pixel('mixed'));image.layerOrder.push('pixel:mixed');assert.throws(()=>recordPhotoReplay(before,image),/explicit typed sequence/);assert.deepEqual(image.replay,before.replay);
});
test('Chronological appearance and view selection remain distinct; unsupported source fields cannot silently escape the journal',()=>{
 const image={nativeTarget:5,nativeLayerChanges:[{id:5,visible:true,opacity:.8}]};beginPhotoReplay(image,hash);const previous=structuredClone(image);image.nativeTarget=6;image.nativeLayerChanges[0].maskPresent=true;image.nativeLayerChanges[0].maskEnabled=false;recordPhotoReplay(previous,image);assert.equal(image.replay.events.length,1);assert.equal(image.replay.events[0].kind,'nativeProps');assert.equal(compilePhotoReplay(image).initial.nativeTarget,5);
 const old=structuredClone(image);image.channels=[{id:'untracked'}];assert.throws(()=>recordPhotoReplay(old,image),/unrecorded chronological fields/);assert.deepEqual(image.replay,old.replay);
});

test('Replay target discriminants and historical identities reject inherited names and ambiguous keys atomically',()=>{
 const image={};beginPhotoReplay(image,hash);const before=structuredClone(image);
 for(const kind of ['constructor','__proto__'])assert.throws(()=>appendPhotoReplay(image,'create',{kind,id:'safe'},{layer:pixel('safe')}),/target identity/);
 for(const id of ['bad:id','bad\0id'])assert.throws(()=>appendPhotoReplay(image,'create',{kind:'pixel',id},{layer:pixel(id)}),/target identity/);
 assert.deepEqual(image,before);
 const hidden=structuredClone(image);hidden.replay.payloads.p1={layer:pixel('safe')};hidden.replay.payloads.p2=null;hidden.replay.events=[{id:'e1',kind:'create',target:{kind:'constructor',id:'safe'},payload:'p1'},{id:'e2',kind:'delete',target:{kind:'constructor',id:'safe'},payload:'p2'}];assert.throws(()=>compilePhotoReplay(hidden),/target identity/);
});

test('Chronological root rendering fields refuse unrecorded mask coverage, vector mask and source changes before persistence',()=>{
 const image={source:'data:image/png;base64,original',maskCoverage:'old-coverage',pixelLayers:[pixel('first')]};beginPhotoReplay(image,hash);
 for(const [key,value]of [['maskCoverage','new-coverage'],['vectorMasks',[]],['source','data:image/png;base64,replacement'],['nativeSource',{id:'different',sourceHash:hash}],['importedLayers',[]]]){const candidate=structuredClone(image),before=structuredClone(candidate.replay);candidate[key]=value;assert.throws(()=>recordPhotoReplay(image,candidate),/unrecorded chronological fields|original .* binding/);assert.deepEqual(candidate.replay,before);}
 const unsupported=structuredClone(image);unsupported.vectorMasks=[];assert.throws(()=>compilePhotoReplay(unsupported),/Root vector masks/);
 const discarded=structuredClone(image);delete discarded.replay;assert.throws(()=>recordPhotoReplay(image,discarded),/discarding its history/);
 const output=structuredClone(image);output.crop={x:1,y:1,w:2,h:2};output.opacity=40;output.nativeTarget=3;recordPhotoReplay(image,output);assert.deepEqual(output.replay,image.replay);assert.equal(compilePhotoReplay(output).initial.maskCoverage,'old-coverage');
});

test('Verified imported content identity survives archive UUID remapping and explicit original restoration validates an old program',()=>{
 const original={source:'preview',nativeSource:{id:'old-store-id',sourceHash:hash},pixelLayers:[pixel('first')]};beginPhotoReplay(original,hash);
 const remapped=structuredClone(original);remapped.nativeSource.id='archive-store-id';remapped.source='restored-preview';recordPhotoReplay(original,remapped);assert.deepEqual(remapped.replay,original.replay);
 const current=structuredClone(original);appendPhotoReplay(current,'props',{kind:'pixel',id:'first'},{opacity:35});const restored=structuredClone(original);recordPhotoReplay(current,restored,{producer:'restoreOriginal'});assert.deepEqual(restored,original);
 const invalid=structuredClone(original);invalid.pixelLayers[0].opacity=13;assert.throws(()=>recordPhotoReplay(current,invalid,{producer:'restoreOriginal'}),/projection differ/);
 const legacy={source:'retained-original'};recordPhotoReplay(current,legacy,{producer:'restoreOriginal'});assert.deepEqual(legacy,{source:'retained-original'});
});
