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
 const old=structuredClone(image);image.channels=[{id:'untracked'}];assert.throws(()=>recordPhotoReplay(old,image),/saved-channel producer/);assert.deepEqual(image.replay,old.replay);
});

test('Replay target discriminants and historical identities reject inherited names and ambiguous keys atomically',()=>{
 const image={};beginPhotoReplay(image,hash);const before=structuredClone(image);
 for(const kind of ['constructor','__proto__'])assert.throws(()=>appendPhotoReplay(image,'create',{kind,id:'safe'},{layer:pixel('safe')}),/target identity/);
 for(const id of ['bad:id','bad\0id'])assert.throws(()=>appendPhotoReplay(image,'create',{kind:'pixel',id},{layer:pixel(id)}),/target identity/);
 assert.deepEqual(image,before);
 const hidden=structuredClone(image);hidden.replay.payloads.p1={layer:pixel('safe')};hidden.replay.payloads.p2=null;hidden.replay.events=[{id:'e1',kind:'create',target:{kind:'constructor',id:'safe'},payload:'p1'},{id:'e2',kind:'delete',target:{kind:'constructor',id:'safe'},payload:'p2'}];assert.throws(()=>compilePhotoReplay(hidden),/target identity/);
});

test('Chronological root mask coverage has a typed lifetime while vector mask and source changes remain guarded',()=>{
 const coverage=alpha=>'data:image/png;base64,'+Buffer.from(require('fast-png').encode({width:1,height:1,data:Uint8Array.from([255,255,255,alpha]),channels:4})).toString('base64'),oldCoverage=coverage(0),newCoverage=coverage(255);
 const image={source:'data:image/png;base64,original',maskCoverage:oldCoverage,pixelLayers:[pixel('first')]};beginPhotoReplay(image,hash);
 for(const [key,value]of [['vectorMasks',[]],['source','data:image/png;base64,replacement'],['nativeSource',{id:'different',sourceHash:hash}],['importedLayers',[]]]){const candidate=structuredClone(image),before=structuredClone(candidate.replay);candidate[key]=value;assert.throws(()=>recordPhotoReplay(image,candidate),/unrecorded chronological fields|original .* binding/);assert.deepEqual(candidate.replay,before);}
 const unsupported=structuredClone(image);unsupported.vectorMasks=[];assert.throws(()=>compilePhotoReplay(unsupported),/Root vector masks/);
 const discarded=structuredClone(image);delete discarded.replay;assert.throws(()=>recordPhotoReplay(image,discarded),/discarding its history/);
 const output=structuredClone(image);output.crop={x:1,y:1,w:2,h:2};output.opacity=40;output.nativeTarget=3;recordPhotoReplay(image,output);assert.deepEqual(output.replay,image.replay);assert.equal(compilePhotoReplay(output).initial.maskCoverage,oldCoverage);
 const revised=structuredClone(image);revised.maskCoverage=newCoverage;recordPhotoReplay(image,revised);assert.equal(revised.replay.events.at(-1).kind,'baseMaskRevision');assert.equal(compilePhotoReplay(revised).initial.maskCoverage,oldCoverage);assert.equal(compilePhotoReplay(revised).events.at(-1).value.mask.maskCoverage,newCoverage);
});

test('Verified imported content identity survives archive UUID remapping and explicit original restoration validates an old program',()=>{
 const original={source:'preview',nativeSource:{id:'old-store-id',sourceHash:hash},pixelLayers:[pixel('first')]};beginPhotoReplay(original,hash);
 const remapped=structuredClone(original);remapped.nativeSource.id='archive-store-id';remapped.source='restored-preview';recordPhotoReplay(original,remapped);assert.deepEqual(remapped.replay,original.replay);
 const current=structuredClone(original);appendPhotoReplay(current,'props',{kind:'pixel',id:'first'},{opacity:35});const restored=structuredClone(original);recordPhotoReplay(current,restored,{producer:'restoreOriginal'});assert.deepEqual(restored,original);
 const invalid=structuredClone(original);invalid.pixelLayers[0].opacity=13;assert.throws(()=>recordPhotoReplay(current,invalid,{producer:'restoreOriginal'}),/projection differ/);
 const legacy={source:'retained-original'};recordPhotoReplay(current,legacy,{producer:'restoreOriginal'});assert.deepEqual(legacy,{source:'retained-original'});
});
test('Explicit vector source revisions keep original origins and independent copies immutable while replaying later events',()=>{
 const {duplicatePhotoLayer}=require('../src/photo-duplicate.mjs'),vector={id:'source',name:'Source',type:'shape',shape:'rect',x:1,y:2,w:8,h:6,fill:'#cc4400',mask:[],transforms:[]},image={vectorLayers:[vector]};beginPhotoReplay(image,hash);const initial=structuredClone(image.replay.initial);
 const beforeCopy=structuredClone(image);duplicatePhotoLayer(image,'vector','source','copy');recordPhotoReplay(beforeCopy,image);const copied=structuredClone(image.replay.payloads[image.replay.events.find(event=>event.kind==='create').payload]);
 const before=structuredClone(image);image.vectorLayers[0].x=7;image.vectorLayers[0].fill='#0044cc';assert.throws(()=>recordPhotoReplay(before,image),/typed event/);recordPhotoReplay(before,image,{sourceRevision:{kind:'vector',id:'source'}});
 const program=compilePhotoReplay(image);assert.equal(program.initial.vectorLayers[0].x,7);assert.equal(program.originalInitial.vectorLayers[0].x,1);assert.deepEqual(image.replay.initial,initial);assert.deepEqual(image.replay.payloads[image.replay.events.find(event=>event.kind==='create').payload],copied);assert.equal(image.vectorLayers[1].fill,'#cc4400');assert.equal(image.replay.events.at(-1).kind,'sourceRevision');assert.equal(image.replay.payloads[image.replay.events.at(-1).payload].origin,'initial');
 const fresh={vectorLayers:[]};beginPhotoReplay(fresh,hash);appendPhotoReplay(fresh,'create',{kind:'vector',id:'created'},{layer:{...vector,id:'created'}});const original=structuredClone(fresh.replay.payloads);const old=structuredClone(fresh);fresh.vectorLayers[0].w=10;recordPhotoReplay(old,fresh,{sourceRevision:{kind:'vector',id:'created'}});const compiled=compilePhotoReplay(fresh);assert.equal(compiled.events[0].value.layer.w,10);assert.equal(compiled.originalEvents[0].value.layer.w,8);assert.deepEqual(fresh.replay.payloads.p1,original.p1);
});
test('Vector mask and outer transform events stay ordered and malformed source revisions cannot repair hidden history',()=>{
 const {revisePhotoReplaySource}=require('../src/photo-replay.mjs'),image={vectorLayers:[{id:'shape',type:'shape',shape:'rect',x:1,y:1,w:6,h:5,fill:'#cc4400',mask:[],transforms:[]}]};beginPhotoReplay(image,hash);const before=structuredClone(image);image.vectorLayers[0].mask.push({id:'mask',tool:'brush',points:[{x:3,y:3}],size:1});image.vectorLayers[0].transforms.push({matrix:[1,0,0,1,2,0],afterMask:1});recordPhotoReplay(before,image);assert.deepEqual(image.replay.events.map(event=>event.kind),['mask','transform']);
 for(const patch of [{w:-2},{x:NaN},{mask:[]},{shape:'unknown'},{fill:'javascript:bad'}]){const old=structuredClone(image);assert.throws(()=>revisePhotoReplaySource(image,{kind:'vector',id:'shape'},patch));assert.deepEqual(image,old);}
 const invalid=structuredClone(image);invalid.replay.payloads.p3={origin:'initial',patch:{w:-2}};invalid.replay.payloads.p4={origin:'initial',patch:{w:6}};invalid.replay.events.push({id:'e3',kind:'sourceRevision',target:{kind:'vector',id:'shape'},payload:'p3'},{id:'e4',kind:'sourceRevision',target:{kind:'vector',id:'shape'},payload:'p4'});assert.throws(()=>compilePhotoReplay(invalid),/native bounds/);
});

test('Effective origin metadata keeps the latest source parameters at every earlier revision marker without modifying a frozen copy',()=>{
 const {duplicatePhotoLayer}=require('../src/photo-duplicate.mjs'),image={vectorLayers:[]};beginPhotoReplay(image,hash);appendPhotoReplay(image,'create',{kind:'vector',id:'shape'},{layer:{id:'shape',type:'shape',shape:'rect',w:6,h:5,fill:'#cc4400'}});
 let before=structuredClone(image);image.vectorLayers[0].w=8;recordPhotoReplay(before,image,{sourceRevision:{kind:'vector',id:'shape'}});before=structuredClone(image);duplicatePhotoLayer(image,'vector','shape','copy');recordPhotoReplay(before,image);before=structuredClone(image);image.vectorLayers[0].w=12;recordPhotoReplay(before,image,{sourceRevision:{kind:'vector',id:'shape'}});
 for(const step of compilePhotoReplay(image).steps)assert.equal(step.after.vectorLayers.find(row=>row.id==='shape').w,12);
 assert.equal(image.vectorLayers.find(row=>row.id==='copy').w,8);
});

test('Source-origin and reused-identity refusal preserve complete caller bytes, and late compile failure never publishes a replacement journal',()=>{
 const image={source:'retained-original-bytes',vectorLayers:[{id:'shape',type:'shape',shape:'rect',w:6,h:5,fill:'#cc4400'}]};beginPhotoReplay(image,hash);
 for(const origin of ['e999','e1']){const before=JSON.stringify(image);assert.throws(()=>appendPhotoReplay(image,'sourceRevision',{kind:'vector',id:'shape'},{origin,patch:{w:8}}),/original creation event/);assert.equal(JSON.stringify(image),before);}
 appendPhotoReplay(image,'delete',{kind:'vector',id:'shape'},null);const before=JSON.stringify(image);assert.throws(()=>appendPhotoReplay(image,'create',{kind:'vector',id:'shape'},{layer:{id:'shape',type:'shape',shape:'rect',w:8,h:5,fill:'#cc4400'}}),/Never reuse/);assert.equal(JSON.stringify(image),before);
 const invalid={source:'same-retained-original',pixelLayers:[pixel('pixel')]};beginPhotoReplay(invalid,hash);invalid.replay.sourceHash='invalid';const prior=structuredClone(invalid);invalid.pixelLayers[0].opacity=45;const attempted=JSON.stringify(invalid),journal=invalid.replay;assert.throws(()=>recordPhotoReplay(prior,invalid),/source identity/);assert.equal(invalid.replay,journal);assert.equal(JSON.stringify(invalid),attempted);assert.equal(invalid.source,'same-retained-original');
});
test('Later generated Smart actions require a real prior conversion and isolated validation never adds source history',()=>{
 for(const kind of ['pixel','vector']){
  const field=kind==='pixel'?'pixelLayers':'vectorLayers',image={[field]:[kind==='pixel'?{id:'source',strokes:[],mask:[],moves:[]}:{id:'source',type:'shape',shape:'rect',w:6,h:5,mask:[],transforms:[]}]},target={kind,id:'source'};beginPhotoReplay(image,hash);
  const position=kind==='pixel'?{after:0,afterMask:0}:{afterMask:0};
  for(const action of ['resetSmart','replaceContents','embedSmart']){const bytes=JSON.stringify(image);assert.throws(()=>appendPhotoReplay(image,'transform',target,{kind:action,...position}),/before its later/);assert.equal(JSON.stringify(image),bytes);}
  appendPhotoReplay(image,'transform',target,{kind:'convertSmart',...position,maskPresent:false,maskEnabled:true});appendPhotoReplay(image,'transform',target,{kind:'resetSmart',...position});appendPhotoReplay(image,'transform',target,{kind:'replaceContents',nativeSource:{id:'replacement',sourceHash:hash},...position});appendPhotoReplay(image,'transform',target,{kind:'embedSmart',...position});
  compilePhotoReplay(image);assert.equal(image.replay.events.length,4);assert.deepEqual(image[field][0][kind==='pixel'?'moves':'transforms'].map(action=>action.kind),['convertSmart','resetSmart','replaceContents','embedSmart']);
  const bytes=JSON.stringify(image);assert.throws(()=>appendPhotoReplay(image,'transform',target,{kind:'convertSmart',...position,maskPresent:false,maskEnabled:true}),/once/);assert.equal(JSON.stringify(image),bytes);
 }
});
