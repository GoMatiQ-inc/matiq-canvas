const {test}=require('node:test'),assert=require('node:assert/strict');
const {beginPhotoReplay,appendPhotoReplay,compilePhotoReplay,replayResourceGraph}=require('../src/photo-replay.mjs');
const {compileFilterLifetimes}=require('../src/photo-filter-lifetime.mjs');
const fresh=()=>{const image={source:'retained',operations:[],nativeEdits:[]};beginPhotoReplay(image,'a'.repeat(64),{styles:true});return image;};
const create=(id='blur',wrapper=-1,source=7)=>({operation:{id,label:'Gaussian blur',target:{kind:'native',id:wrapper},settings:{radius:2},enabled:true,opacity:100},preparation:{group:{kind:'group',layer:source,id:wrapper,name:'Editable blur source'},convert:{action:{kind:'convertSmart',layer:wrapper,masks:[]},consumed:[],changes:[],imageProps:{}}}});
test('Filter lifetimes atomically retain wrapper conversion and immutable original-origin settings',()=>{
 const image=fresh(),value=create(),initial=JSON.stringify(image.replay.initial);
 appendPhotoReplay(image,'filterCreate',null,value);const bytes=JSON.stringify(image.replay.payloads);
 assert.deepEqual(image.nativeEdits.map(action=>action.kind),['group','convertSmart']);assert.equal(image.operations[0].target.id,-1);
 appendPhotoReplay(image,'nativeProps',{kind:'native',id:-1},{opacity:.4});
 appendPhotoReplay(image,'filterRevision',null,{id:'blur',origin:'e1',patch:{settings:{radius:5},opacity:60}});
 assert.throws(()=>compilePhotoReplay(image,{styles:true}),/chronological filter interpreter/);
 const program=compilePhotoReplay(image,{styles:true,filters:true});assert.equal(program.events[0].value.operation.settings.radius,5);
 assert.equal(program.events[0].value.preparation.group.layer,7);assert.equal(program.originalEvents[0].value.operation.settings.radius,2);
 assert.equal(JSON.stringify(image.replay.initial),initial);assert.equal(JSON.stringify(Object.fromEntries(Object.entries(image.replay.payloads).slice(0,1))),bytes);
 assert.deepEqual([...program.filterChecks].map(operation=>operation.settings.radius),[2,5]);
 const resources=replayResourceGraph(image,program);assert(resources.operations.some(operation=>operation.settings.radius===2));assert(resources.operations.some(operation=>operation.settings.radius===5));
 appendPhotoReplay(image,'filterDelete',null,{id:'blur',origin:'e1'});assert.equal(image.operations.length,0);assert.equal(image.nativeEdits.length,2);
 assert.equal(compilePhotoReplay(image,{styles:true,filters:true}).events[0].value.operation.enabled,false);
});
test('Hidden malformed filter descriptors, wrong origins and reused wrapper identities fail atomically',()=>{
 const image=fresh(),before=structuredClone(image);for(const mutate of [
  value=>value.operation.target.kind='__proto__',
  value=>value.operation.settings.radius=NaN,
  value=>value.preparation.group.id=-2,
  value=>value.preparation.convert.action.masks=[{layer:7,enabled:true},{layer:7,enabled:false}],
  value=>value.preparation.convert.consumed=[{kind:'__proto__',id:'hidden'}]
 ]){const value=create();mutate(value);assert.throws(()=>appendPhotoReplay(image,'filterCreate',null,value));assert.deepEqual(image,before);}
 appendPhotoReplay(image,'filterCreate',null,create());const created=structuredClone(image);
 assert.throws(()=>appendPhotoReplay(image,'filterRevision',null,{id:'blur',origin:'e2',patch:{opacity:50}}),/matching filter source/);assert.deepEqual(image,created);
 assert.throws(()=>appendPhotoReplay(image,'filterCreate',null,create('other',-1)),/fresh native wrapper/);assert.deepEqual(image,created);
 appendPhotoReplay(image,'filterDelete',null,{id:'blur',origin:'e1'});assert.throws(()=>appendPhotoReplay(image,'filterCreate',null,create('blur',-2)),/reuse/);
 const hidden=structuredClone(image);hidden.replay.payloads.p1.operation.settings.radius=Infinity;
 assert.throws(()=>compileFilterLifetimes(hidden.replay),/finite/);
});
test('Filter source revisions never change creation targets, selections or wrapper preparation',()=>{
 const image=fresh();appendPhotoReplay(image,'filterCreate',null,create());
 for(const patch of [{target:{kind:'native',id:2}},{selection:null},{preparation:{}},{settings:{radius:3},unsetSettings:['radius']}])assert.throws(()=>appendPhotoReplay(image,'filterRevision',null,{id:'blur',origin:'e1',patch}));
 appendPhotoReplay(image,'filterRevision',null,{id:'blur',origin:'e1',patch:{settings:{distance:4},unsetSettings:['radius'],enabled:false}});
 const source=compilePhotoReplay(image,{styles:true,filters:true}).events[0].value;assert.deepEqual(source.operation.settings,{distance:4});assert.equal(source.operation.enabled,false);assert.equal(source.preparation.group.layer,7);
});

test('Native filter producer derives one atomic wrapper event and preserves caller state on incompatible source',()=>{
 const {createNativePhotoFilter}=require('../src/photo-filter-source.mjs'),image={source:'retained',nativeSource:{sourceHash:'a'.repeat(64)},importedLayers:[{id:7,name:'Pixels',kind:'Pixel',depth:0,parent:null,visible:true,opacity:1}],operations:[]},operation={id:'producer-blur',label:'Gaussian blur',settings:{radius:2},enabled:true,opacity:100};
 createNativePhotoFilter(image,operation,7);assert.equal(image.replay.events.length,1);assert.equal(image.nativeTarget,-1);assert.deepEqual(image.nativeEdits.map(action=>action.kind),['group','convertSmart']);assert.equal(image.operations[0].target.id,-1);
 const bytes=structuredClone(image);assert.throws(()=>createNativePhotoFilter(image,{...operation,id:'missing'},90),/drawable/);assert.deepEqual(image,bytes);
 createNativePhotoFilter(image,{...operation,id:'second'},-1);assert.equal(image.nativeTarget,-2);assert.equal(image.replay.events.length,2);assert.equal(compilePhotoReplay(image,{styles:true,filters:true}).events[1].value.preparation.group.layer,-1);
});

test('Recorded filter parameter edits and subsequent native properties preserve typed lifetimes and rollback unsupported additions',()=>{
 const {createNativePhotoFilter}=require('../src/photo-filter-source.mjs'),{recordPhotoReplay}=require('../src/photo-replay.mjs'),image={source:'retained',nativeSource:{sourceHash:'a'.repeat(64)},importedLayers:[{id:7,name:'Pixels',kind:'Pixel',depth:0,parent:null,visible:true,opacity:1}],operations:[]};
 createNativePhotoFilter(image,{id:'recorded-filter',label:'Gaussian blur',settings:{radius:2},enabled:true,opacity:100},7);
 const before=structuredClone(image);image.operations[0].settings.radius=6;recordPhotoReplay(before,image,{styleEvents:true,filterLifetimes:true});assert.equal(image.replay.events.at(-1).kind,'filterRevision');assert.equal(compilePhotoReplay(image,{styles:true,filters:true}).events[0].value.operation.settings.radius,6);
 const prior=structuredClone(image);image.nativeLayerChanges=[{id:-1,opacity:.6}];recordPhotoReplay(prior,image,{styleEvents:true,filterLifetimes:true});assert.equal(image.replay.events.at(-1).kind,'nativeProps');
 const invalid=structuredClone(image);invalid.operations.push({id:'undeclared-filter',label:'Gaussian blur',target:{kind:'native',id:-1},settings:{radius:2}});const journal=structuredClone(invalid.replay);assert.throws(()=>recordPhotoReplay(image,invalid,{styleEvents:true,filterLifetimes:true}),/style|filter/);assert.deepEqual(invalid.replay,journal);
});

test('Generated filters retain their original logical layer, exact parent and each explicit mask-baking boundary',()=>{
 const {createGeneratedPhotoFilter}=require('../src/photo-filter-source.mjs'),image={source:'retained',pixelLayers:[{id:'paint',name:'Paint',strokes:[],mask:[{id:'old-mask'}],maskPresent:true}],vectorLayers:[{id:'letters',type:'text',text:'Original',font:'Inter',x:1,y:1,w:8,h:5,size:3,color:'#222222'}],operations:[]},operation={id:'generated-blur',label:'Gaussian blur',settings:{radius:2},enabled:true,opacity:100};
 createGeneratedPhotoFilter(image,operation,{kind:'vector',id:'letters'},'a'.repeat(64));assert.equal(image.vectorLayers.length,1);assert.equal(image.vectorLayers[0].id,'letters');assert.equal(image.vectorLayers[0].transforms.length,1);assert.equal(image.nativeEdits,undefined);
 createGeneratedPhotoFilter(image,{...operation,id:'second-blur'},{kind:'vector',id:'letters'});assert.equal(image.vectorLayers[0].transforms.length,2);assert.equal(image.replay.payloads.p2.preparation.generated.marker.operationId,'second-blur');
 createGeneratedPhotoFilter(image,{...operation,id:'pixel-blur'},{kind:'pixel',id:'paint'});assert.equal(image.pixelLayers[0].moves[0].afterMask,1);assert.equal(image.pixelLayers[0].maskPresent,false);assert.equal(image.pixelLayers[0].mask.length,1);
 const program=compilePhotoReplay(image,{styles:true,filters:true});assert.equal(program.events[0].value.operation.target.id,'letters');assert.equal(program.originalInitial.vectorLayers[0].text,'Original');
 const changed=structuredClone(image),before=structuredClone(changed);changed.vectorLayers[0].text='Late source';const {recordPhotoReplay}=require('../src/photo-replay.mjs');assert.throws(()=>recordPhotoReplay(image,changed,{styleEvents:true,filterLifetimes:true,sourceRevision:{kind:'vector',id:'letters'}}),/smart-object contents/);assert.deepEqual(changed.replay,before.replay);
});

test('Original-only and all-layer producers retain exact source inventories and atomic base Smart identity',()=>{
 const {createScenePhotoFilter}=require('../src/photo-filter-source.mjs'),{baseIsSmart}=require('../src/photo-smart-convert.mjs'),{photoPlacementStack}=require('../src/photo-placement.mjs'),image={source:'retained',baseVisible:false,pixelLayers:[{id:'paint',strokes:[],moves:[]}],vectorLayers:[{id:'type',type:'text',text:'Ab',size:3,x:1,y:1,w:8,h:4,font:'Inter'}]},operation={id:'base-blur',label:'Gaussian blur',settings:{radius:2},enabled:true,opacity:100};
 createScenePhotoFilter(image,operation,{sourceHash:'a'.repeat(64)});assert(baseIsSmart(image));assert.equal(image.pixelLayers.length,1);assert.equal(image.baseVisible,false);assert.equal(image.replay.payloads.p1.preparation.group.all,false);
 createScenePhotoFilter(image,{...operation,id:'scene-blur'},{all:true});assert.equal(image.pixelLayers.length,0);assert.equal(image.vectorLayers.length,0);assert.equal(image.baseVisible,true);assert.equal(photoPlacementStack(image).filter(row=>row.depth===0).length,1);assert.equal(image.nativeEdits.filter(action=>action.kind==='groupSources').length,2);
 assert.doesNotThrow(()=>compilePhotoReplay(image,{styles:true,filters:true}));
 const bytes=structuredClone(image);assert.throws(()=>appendPhotoReplay(image,'native',null,{action:{kind:'groupSources',id:-9,members:[{kind:'base'}],all:true},consumed:[],changes:[],imageProps:{}}),/atomic typed/);assert.deepEqual(image,bytes);
 const invalid=structuredClone(image),event=invalid.replay.events[1],value=invalid.replay.payloads[event.payload];value.preparation.convert.consumed=[];assert.throws(()=>compilePhotoReplay(invalid,{styles:true,filters:true}),/Consume every generated/);
});

test('Native property timing requires the same declared projection before a source filter can normalize it',()=>{
 const image=fresh(),before=structuredClone(image),value={action:{kind:'props',layer:7,patch:{opacity:.5}},consumed:[],changes:[],imageProps:{}};
 assert.throws(()=>appendPhotoReplay(image,'native',null,value),/matching native property projection/);assert.deepEqual(image,before);
 value.changes=[{id:7,patch:{opacity:.5}}];appendPhotoReplay(image,'native',null,value);assert.equal(image.nativeLayerChanges[0].opacity,.5);
});

test('Copied filter origins retain the exact copy-time parameters and reject forged source/member bindings',()=>{
 const image=fresh();appendPhotoReplay(image,'filterCreate',null,create());
 const member={key:'native:-1',parent:null,kind:'Smart Object',name:'Editable blur source',depth:0,visible:true,opacity:1,locked:false,blend:'normal',hasMask:false,hasVectorMask:false,maskEnabled:true,maskLinked:true,bounds:[0,0,8,8],smartFilterHash:'d'.repeat(64)},reference={id:'00000000-0000-4000-8000-000000000001',layer:'native:-1',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),contextHash:'c'.repeat(64)};
 appendPhotoReplay(image,'native',null,{action:{kind:'duplicate',layer:-1,name:'Filter copy',members:[{source:-1,id:-2}],generatedMembers:[],nativeCopySource:reference,copyMetadata:{version:1,root:'native:-1',members:[member]}},consumed:[],changes:[],imageProps:{}});
 const value={operation:{...structuredClone(image.operations[0]),id:'copied-blur',target:{kind:'native',id:-2}},preparation:{retainedCopy:{event:'e2',source:'blur',origin:'e1',member:'native:-1',index:0}}};appendPhotoReplay(image,'filterCreate',null,value);
 appendPhotoReplay(image,'filterRevision',null,{id:'blur',origin:'e1',patch:{settings:{radius:9}}});appendPhotoReplay(image,'filterRevision',null,{id:'copied-blur',origin:'e3',patch:{settings:{radius:4}}});
 const program=compilePhotoReplay(image,{styles:true,filters:true});assert.equal(program.events[0].value.operation.settings.radius,9);assert.equal(program.events[2].value.operation.settings.radius,4);assert.equal(program.originalEvents[2].value.operation.settings.radius,2);
 for(const mutate of [v=>v.preparation.retainedCopy.origin='e2',v=>v.preparation.retainedCopy.member='native:7',v=>v.operation.settings.radius=9,v=>v.operation.target.id=-3]){const bad=structuredClone(image);mutate(bad.replay.payloads[bad.replay.events[2].payload]);assert.throws(()=>compilePhotoReplay(bad,{styles:true,filters:true}),/copied filter|source lifetime|copied native/);}
});

test('Copied-filter producer publishes one complete source transaction and preserves original bytes on refusal',()=>{
 const {createNativePhotoFilter,copyFilteredPhotoSubtree}=require('../src/photo-filter-source.mjs'),image={...require('../src/model.mjs').image({source:'retained'}),nativeSource:{id:'00000000-0000-4000-8000-000000000001',sourceHash:'a'.repeat(64)},importedLayers:[{id:7,kind:'Shape',parent:null,depth:0,name:'Shape',visible:true,opacity:1,blend:'normal'}]};
 createNativePhotoFilter(image,{id:'blur',label:'Gaussian blur',tool:'brush',geometry:null,selection:null,native:'pending-native-validation',settings:{radius:2},enabled:true,opacity:70},7);const id=image.operations[0].target.id,capture={reference:{id:'00000000-0000-4000-8000-000000000002',layer:'native:'+id,sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),contextHash:'c'.repeat(64)},metadata:{version:1,root:'native:'+id,members:[{key:'native:'+id,parent:null,kind:'Smart Object',name:'Editable gaussian blur source',depth:0,visible:true,opacity:1,locked:false,blend:'normal',hasMask:false,hasVectorMask:false,maskEnabled:true,maskLinked:true,bounds:[0,0,8,8],smartFilterHash:'d'.repeat(64)}]}};
 const before=JSON.stringify(image),bad=structuredClone(capture);delete bad.metadata.members[0].smartFilterHash;assert.throws(()=>copyFilteredPhotoSubtree(image,id,bad),/typed independent filter/);assert.equal(JSON.stringify(image),before);
 const prior=structuredClone(image);copyFilteredPhotoSubtree(image,id,capture);require('../src/photo-replay.mjs').recordPhotoReplay(prior,image,{sourceRevision:undefined,styleEvents:true,filterLifetimes:true});const program=compilePhotoReplay(image,{styles:true,filters:true});assert.deepEqual(program.originalEvents.map(row=>row.event.kind),['filterCreate','native','filterCreate']);assert.equal(program.originalEvents[2].value.preparation.retainedCopy.source,'blur');assert.equal(image.operations.length,2);assert.equal(image.operations[0].settings.radius,2);assert.deepEqual(require('../src/photo-placement.mjs').photoPlacementStack(image).map(row=>row.key),['native:-2','native:-1']);
});

test('Chronological masked filters accept exact coverage references and refuse dual or mismatched selection bindings',()=>{
 const {filterOperation}=require('../src/photo-filter-lifetime.mjs'),ref={version:1,id:'12345678-1234-4123-8123-123456789abc',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),width:24,height:16},operation={id:'masked-ref',label:'Gaussian blur',target:{kind:'native',id:-1},settings:{radius:2,useSelection:true},selection:{coverageSource:ref,width:24,height:16}};assert.deepEqual(filterOperation(operation),operation);assert.throws(()=>filterOperation({...operation,selection:{...operation.selection,source:'data:image/png;base64,AA=='}}),/one authoritative/);assert.throws(()=>filterOperation({...operation,selection:{...operation.selection,width:25}}),/matching retained/);const missing={...operation};delete missing.selection;assert.throws(()=>filterOperation(missing),/exact selection/);
});

test('A copied Lens can retain an existing source snapshot after channel deletion but a forged adoption still refuses admission',()=>{
 const image=fresh(),ref={version:1,id:'12345678-1234-4123-8123-123456789abc',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),width:24,height:16};appendPhotoReplay(image,'channelCreate',{kind:'channel',id:'depth'},{channel:{id:'depth',name:'Depth',selection:{coverageSource:ref,width:24,height:16}}});const value=create('lens');value.operation.label='Lens blur';value.operation.settings={radius:2,depth:'channel',depthChannel:'depth',focal:0};appendPhotoReplay(image,'filterCreate',null,value);appendPhotoReplay(image,'channelDelete',{kind:'channel',id:'depth'},null);const copied={operation:{...structuredClone(value.operation),id:'copy-lens',target:{kind:'native',id:-2}},preparation:{retainedCopy:{event:'e99',source:'lens',origin:'e2',member:'native:-1',index:0}}},before=structuredClone(image);const unknown=structuredClone(copied);unknown.preparation.retainedCopy.source='missing';assert.throws(()=>appendPhotoReplay(image,'filterCreate',null,unknown),/live saved alpha/);assert.deepEqual(image,before);appendPhotoReplay(image,'filterCreate',null,copied);assert.throws(()=>compilePhotoReplay(image,{styles:true,filters:true}),/exact copied filter parameters/);
});


test('First external Lens enable captures late depth without rewriting a disabled creation',()=>{
 const {createGeneratedPhotoFilter}=require('../src/photo-filter-source.mjs'),{lensNeedsFirstDepthCapture}=require('../src/photo-filter-lifetime.mjs'),graph={source:'retained',channels:[{id:'depth',name:'Depth',selection:{source:'retained',width:4,height:3}}],vectorLayers:[{id:'ink',type:'shape',shape:'rect',x:0,y:0,w:4,h:3,fill:'#203040'}]};
 createGeneratedPhotoFilter(graph,{id:'lens',label:'Lens blur',enabled:false,opacity:73,settings:{depth:'channel',depthChannel:'depth',radius:2}},{kind:'vector',id:'ink'},'a'.repeat(64));
 const event=graph.replay.events.find(event=>event.kind==='filterCreate'),raw=JSON.stringify(graph.replay.payloads[event.payload]),operation=graph.operations[0];
 assert(lensNeedsFirstDepthCapture(graph,operation));assert(!lensNeedsFirstDepthCapture(graph,{...operation,enabled:true}));assert(!lensNeedsFirstDepthCapture(graph,{...operation,settings:{depth:'none'}}));assert(lensNeedsFirstDepthCapture(graph,{...operation,nativeDepthSource:{id:'already-retained'}}));
 const reference={version:1,id:'00000000-0000-4000-8000-000000000001',role:'lens-depth',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),contextHash:'c'.repeat(64),width:4,height:3,source:{kind:'channel',id:'depth'},sourceOrigin:[0,0]};
 appendPhotoReplay(graph,'filterDepthSource',null,{id:'lens',origin:event.id,operation:{...operation,enabled:true,nativeDepthSource:reference}});
 const program=compilePhotoReplay(graph,{styles:true,filters:true,channels:true,depthSources:true});assert.equal(program.events.find(row=>row.event.id===event.id).value.operation.enabled,false);assert.equal(program.events.at(-1).value.operation.enabled,true);assert.equal(JSON.stringify(graph.replay.payloads[event.payload]),raw);
});


test('Enabling an already captured disabled Lens retains its earlier source but its actual late visibility time',()=>{
 const {createGeneratedPhotoFilter}=require('../src/photo-filter-source.mjs'),graph={source:'retained',channels:[{id:'depth',name:'Depth',selection:{source:'retained',width:4,height:3}}],vectorLayers:[{id:'ink',type:'shape',shape:'rect',x:0,y:0,w:4,h:3,fill:'#203040'}]};
 createGeneratedPhotoFilter(graph,{id:'lens',label:'Lens blur',enabled:false,settings:{depth:'channel',depthChannel:'depth',radius:2}},{kind:'vector',id:'ink'},'a'.repeat(64));const origin=graph.replay.events[0].id,reference={version:1,id:'00000000-0000-4000-8000-000000000001',role:'lens-depth',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),contextHash:'c'.repeat(64),width:4,height:3,source:{kind:'channel',id:'depth'},sourceOrigin:[0,0]};
 const captured=appendPhotoReplay(graph,'filterDepthSource',null,{id:'lens',origin,operation:{...graph.operations[0],nativeDepthSource:reference}}),bytes=JSON.stringify(graph.replay.payloads[captured.payload]);appendPhotoReplay(graph,'channelDelete',{kind:'channel',id:'depth'},null);
 const value={id:'lens',origin,sourceEvent:captured.id,operation:{...graph.operations[0],enabled:true}},before=JSON.stringify(graph);
 for(const patch of [{sourceEvent:'e999'},{sourceEvent:origin},{operation:{...value.operation,nativeDepthSource:{...reference,checkpointHash:'d'.repeat(64)}}}]){assert.throws(()=>appendPhotoReplay(graph,'filterDepthSource',null,{...value,...patch}),/earlier immutable|original filter|currently retained/);assert.equal(JSON.stringify(graph),before);}
 const enabled=appendPhotoReplay(graph,'filterDepthSource',null,value),program=compilePhotoReplay(graph,{styles:true,filters:true,channels:true,depthSources:true});assert.equal(program.events.find(row=>row.event.id===captured.id).value.operation.enabled,false);assert.equal(program.events.find(row=>row.event.id===enabled.id).value.operation.enabled,true);assert.equal(JSON.stringify(graph.replay.payloads[captured.payload]),bytes);
 const stable=JSON.stringify(graph);assert.throws(()=>appendPhotoReplay(graph,'filterDepthSource',null,{...value,sourceEvent:enabled.id}),/chained/);assert.equal(JSON.stringify(graph),stable);
 const foreign=structuredClone(graph);createGeneratedPhotoFilter(foreign,{id:'foreign',label:'Lens blur',enabled:false,settings:{depth:'none',radius:2}},{kind:'vector',id:'ink'},'a'.repeat(64));const foreignOrigin=foreign.replay.events.at(-1).id,foreignBefore=JSON.stringify(foreign);assert.throws(()=>appendPhotoReplay(foreign,'filterDepthSource',null,{id:'foreign',origin:foreignOrigin,sourceEvent:captured.id,operation:{...foreign.operations.at(-1),settings:{depth:'channel',depthChannel:'depth'},nativeDepthSource:reference,enabled:true}}),/copy lineage/);assert.equal(JSON.stringify(foreign),foreignBefore);
 const sorted=JSON.parse(JSON.stringify(graph,(key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).reverse()):value));assert.equal(compilePhotoReplay(sorted,{styles:true,filters:true,channels:true,depthSources:true}).events.at(-1).value.operation.enabled,true);
});
