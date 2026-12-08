const {test}=require('node:test'),assert=require('node:assert/strict');
const {lensDepthReference,lensDepthRecord}=require('../src/photo-lens-depth-source.mjs');
const reference={version:1,id:'12345678-1234-4123-8123-123456789abc',role:'lens-depth',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),contextHash:'c'.repeat(64),width:1024,height:1024,source:{kind:'channel',id:'depth'},sourceOrigin:[0,0]};
test('Lens scalar artifacts retain strict hashes, original frame, precision role and declared source identity',()=>{
 for(const source of [{kind:'channel',id:'depth'},{kind:'layerMask',id:'native:-4'},{kind:'layerMask',id:'pixel:paint'},{kind:'layerMask',id:'base'}]){const value={...reference,source},before=JSON.stringify(value);assert.equal(lensDepthReference(value),value);assert.equal(JSON.stringify(value),before);}
 const record={schema:1,layers:{},id:reference.id,kind:'lens-depth',name:'Canvas Lens depth',sourceHash:reference.sourceHash,checkpointHash:reference.checkpointHash,contextHash:reference.contextHash,width:1024,height:1024,source:reference.source,sourceOrigin:[0,0],depth:32,checkpoint:'/owned/history/source.pcraft',createdAt:new Date(0).toISOString()};
 assert.equal(lensDepthRecord(reference,record),record);
 for(const patch of [{depth:8},{width:1023},{source:{kind:'channel',id:'other'}},{checkpointHash:'d'.repeat(64)},{kind:'coverage'}])assert.throws(()=>lensDepthRecord(reference,{...record,...patch}));
});
test('Malformed hidden Lens references fail without mutation or precision and transport cap increases',()=>{
 for(const patch of [{role:'coverage'},{width:1025},{width:4097,height:1},{height:0},{height:1.5},{sourceHash:'a'},{path:'/outside'},{source:{kind:'channel',id:undefined}},{sourceOrigin:new Array(2)},{sourceOrigin:[0,Infinity]},{sourceOrigin:[0,0,0]},{sourceOrigin:[100001,0]},{source:{kind:'layerMask',id:'native:01'}},{source:{kind:'layerMask',id:'native:9007199254740992'}},{source:{kind:'channel',id:'bad:id'}},{source:{kind:'layerMask',id:'adjustment:tone'}},{source:{kind:'__proto__',id:'base'}},{source:{kind:'channel',id:'depth',index:0}}]){const value={...reference,...patch},before=structuredClone(value);assert.throws(()=>lensDepthReference(value));assert.deepEqual(value,before);}
 assert.throws(()=>lensDepthReference(Object.create(reference)));assert.throws(()=>lensDepthReference({...reference,source:Object.create(reference.source)}));
});

test('Late Lens scalar sources keep earlier rendering immutable while later parameter edits revise the latest source boundary',()=>{
 const {beginPhotoReplay,appendPhotoReplay,compilePhotoReplay,replayResourceGraph}=require('../src/photo-replay.mjs');
 const graph={source:'retained',operations:[],nativeEdits:[],channels:[{id:'depth',name:'Depth',selection:{source:'data:image/png;base64,AAAA',width:1024,height:1024}}]};beginPhotoReplay(graph,'a'.repeat(64),{styles:true});
 appendPhotoReplay(graph,'filterCreate',null,{operation:{id:'lens',label:'Lens blur',target:{kind:'native',id:-1},settings:{radius:2,depth:'none'},enabled:true,opacity:100},preparation:{group:{kind:'group',layer:7,id:-1,name:'Lens source'},convert:{action:{kind:'convertSmart',layer:-1,masks:[]},consumed:[],changes:[],imageProps:{}}}});
 const original=JSON.stringify(graph.replay.payloads.p1),operation={...graph.operations[0],settings:{radius:4,depth:'channel',depthChannel:'depth'},nativeDepthSource:reference};
 appendPhotoReplay(graph,'filterDepthSource',null,{id:'lens',origin:'e1',operation});
 appendPhotoReplay(graph,'filterRevision',null,{id:'lens',origin:'e1',patch:{settings:{radius:7}}});
 assert.throws(()=>compilePhotoReplay(graph,{filters:true,styles:true}),/immutable Lens source interpreter/);
 const program=compilePhotoReplay(graph,{filters:true,styles:true,depthSources:true});
 assert.equal(program.events[0].value.operation.settings.radius,2);assert.equal(program.events[0].value.operation.settings.depth,'none');
 assert.equal(program.events[1].value.operation.settings.radius,7);assert.equal(program.events[1].value.operation.nativeDepthSource.checkpointHash,reference.checkpointHash);
 assert.equal(JSON.stringify(graph.replay.payloads.p1),original);
 assert(replayResourceGraph(graph,program).operations.some(operation=>operation.nativeDepthSource?.id===reference.id));
 const before=JSON.stringify(graph);
 assert.throws(()=>appendPhotoReplay(graph,'filterDepthSource',null,{id:'lens',origin:'e9',operation}));assert.equal(JSON.stringify(graph),before);
 assert.throws(()=>appendPhotoReplay(graph,'filterDepthSource',null,{id:'lens',origin:'e1',operation:{...operation,target:{kind:'native',id:-2}}}));assert.equal(JSON.stringify(graph),before);
 assert.throws(()=>appendPhotoReplay(graph,'filterDepthSource',null,{id:'lens',origin:'e1',operation:{...operation,settings:{...operation.settings,depthChannel:'other'}}}));assert.equal(JSON.stringify(graph),before);
 const intrinsic={...graph.operations[0],settings:{...graph.operations[0].settings,depth:'transparency'}};delete intrinsic.nativeDepthSource;
 appendPhotoReplay(graph,'filterDepthSource',null,{id:'lens',origin:'e1',operation:intrinsic});
 appendPhotoReplay(graph,'filterRevision',null,{id:'lens',origin:'e1',patch:{settings:{radius:9}}});
 const later=compilePhotoReplay(graph,{filters:true,styles:true,depthSources:true});assert.equal(later.events[0].value.operation.settings.radius,2);assert.equal(later.events[1].value.operation.settings.radius,7);assert.equal(later.events[3].value.operation.settings.radius,9);assert.equal(later.events[3].value.operation.nativeDepthSource,undefined);
 assert(require('../src/project-native-refs.mjs').projectNativeRefs({canvasPhoto:{graph}}).some(({ref})=>ref.id===reference.id),'Historical scalar source remains retained after explicit intrinsic removal.');

});

test('Scalar refs retain enclosing Graph contexts, hidden history and portable UUID-only remapping',()=>{
 const {projectNativeRefs,lensDepthGraphBindings,remapProjectNative}=require('../src/project-native-refs.mjs');
 const graph={source:'current',operations:[{nativeDepthSource:reference}],modelOriginalGraph:{source:'original',replay:{payloads:{hidden:{operation:{nativeDepthSource:{...reference,id:'23456789-1234-4123-8123-123456789abc'}}}}}}};
 const document={canvasPhoto:{graph}},refs=projectNativeRefs(document);assert.equal(refs.length,2);assert.deepEqual(refs.map(row=>row.kind),['history','history']);
 const bindings=lensDepthGraphBindings(document);assert.equal(bindings[0].graph.source,'original');assert.equal(bindings[1].graph.source,'current');
 const replacements=new Map(refs.map(({ref},i)=>['history:'+ref.id,(i?'456789ab':'3456789a')+'-1234-4123-8123-123456789abc'])),copy=remapProjectNative(document,replacements),after=projectNativeRefs(copy);
 assert(after.every(({ref})=>ref.id!==reference.id));assert.equal(after[1].ref.checkpointHash,reference.checkpointHash);assert.equal(projectNativeRefs(document)[1].ref.id,reference.id);
});

test('Scalar capture unknown-open replies hold exact ownership and expose retry cleanup without closing an unidentified document',async()=>{
 const {captureLensDepth}=require('../src/native/lens-depth-sources.cjs'),before={active:0,documents:[{index:0,name:'Original',width:24,height:16}]},after={active:1,documents:[...before.documents,{index:1,name:'Lost Lens reply',width:24,height:16}]};let state=before,closes=0;const jobs={active:{},track(){},forget(){},async skipNativeCleanup(){return false;}},engine={request:async(method)=>{if(method==='session.list')return structuredClone(state);if(method==='canvas.captureLensDepth'){state=after;throw Error('Owned capture reply failed.');}if(method==='doc.close'){closes++;throw Error('Do not close an unknown native tail.');}return {};}};
 let failure;await assert.rejects(captureLensDepth({engine,jobs,params:{channel:0},save:async()=>{throw Error('Do not save an unreturned native source.');}}),error=>(failure=error,error instanceof AggregateError));
 assert.equal(jobs.active.nativeCleanupFailed,true);assert.equal(closes,0);assert.equal(typeof failure.retryCleanup,'function');await assert.rejects(failure.retryCleanup,/exact temporary native owner/);assert.equal(closes,0);state=before;await failure.retryCleanup();assert.equal(closes,0);
});
test('Archive refuses forged Lens metadata and enclosing-source associations before file or native access',async()=>{
 const {NativeProjectArchive}=require('../src/native/project-archive.cjs');let calls=0;
 const record={schema:1,layers:{},id:reference.id,kind:'lens-depth',name:'Canvas Lens depth',sourceHash:reference.sourceHash,checkpointHash:reference.checkpointHash,contextHash:reference.contextHash,width:reference.width,height:reference.height,source:reference.source,sourceOrigin:reference.sourceOrigin,depth:32,checkpoint:'/unused/history/source.pcraft',createdAt:new Date(0).toISOString()},engine={request:async()=>{calls++;throw Error('Do not start native work for forged scalar metadata.');}};
 const document={canvasPhoto:{graph:{source:'data:image/png;base64,AAAA',operations:[{nativeDepthSource:reference}]}}},archive=new NativeProjectArchive({root:'/unused',engine,store:{read:async()=>record}});
 await assert.rejects(archive.export(document),/enclosing graph original source/);assert.equal(calls,0);
 const other=new NativeProjectArchive({root:'/unused',engine,store:{read:async()=>({...record,depth:8})}});await assert.rejects(other.export(document),/RGB32 checkpoint/);assert.equal(calls,0);
});

test('Lens context hashes semantic selectors independently of JSON property order while preserving existing canonical digests',async()=>{
 const {lensDepthContext}=require('../src/native/lens-depth-sources.cjs'),sourceHash='a'.repeat(64);let reads=0;
 const graph={replay:{sourceHash,initialTarget:null,initial:{},events:[],payloads:{}}},args={root:'/unused-lens-context-order',store:{read(){reads++;throw Error('Do not read native sources for this pure context-order regression.');}},graph,sourceHash,operation:'lens',target:'native:-1',sourceOrigin:[0,0]};
 const first=await lensDepthContext({...args,source:{kind:'channel',id:'depth'}}),second=await lensDepthContext({...args,source:{id:'depth',kind:'channel'}});
 assert.equal(first,'2ecc79b6a03251974d17118f0c752eb4c3d3a176237f91aa44c64d1a89ac6cf6','Preserve the exact previously observed canonical hash.');assert.equal(second,first);assert.equal(reads,0);
});
