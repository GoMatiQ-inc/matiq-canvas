const {test}=require('node:test'),assert=require('node:assert/strict');
const {validateCoverageSource}=require('../src/photo-coverage-source.mjs'),{projectNativeRefs,remapProjectNative}=require('../src/project-native-refs.mjs'),{beginPhotoReplay,compilePhotoReplay}=require('../src/photo-replay.mjs');
const reference=()=>({version:1,id:'12345678-1234-4123-8123-123456789abc',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),width:32,height:24});
test('Coverage references admit only immutable hash-bound canvas identities',()=>{
 assert.deepEqual(validateCoverageSource(reference()),reference());
 for(const dimensions of [{width:6000,height:4000},{width:12000,height:2000},{width:4096,height:4096}])assert.deepEqual(validateCoverageSource({...reference(),...dimensions}),{...reference(),...dimensions});
 for(const patch of [{preview:'data:image/png;base64,AA=='},{path:'/tmp/mask'},{version:2},{id:'bad'},{width:12001},{width:6000,height:4001},{width:12000,height:2001},{checkpointHash:'B'.repeat(64)},{sourceHash:null}])assert.throws(()=>validateCoverageSource({...reference(),...patch}),/immutable coverage/);
});
test('Portable traversal preserves hidden historical coverage sources and remaps only storage identities',()=>{
 const ref=reference(),graph={source:'retained',coverageSource:structuredClone(ref),strokes:[{coverageSource:structuredClone(ref)}],replay:{initial:{mask:[{coverageSource:structuredClone(ref)}]},payloads:{p1:{operation:{enabled:false,selection:{coverageSource:structuredClone(ref)}}}}}};
 const document={pages:[{objects:[{canvasPhoto:{graph}}]}]};
 assert.equal(projectNativeRefs(document).length,4);const replacement='87654321-4321-4321-8321-cba987654321',mapped=remapProjectNative(document,new Map([['history:'+ref.id,replacement]]));
 for(const item of projectNativeRefs(mapped)){assert.equal(item.kind,'history');assert.deepEqual(item.ref,{...ref,id:replacement});}assert.equal(document.pages[0].objects[0].canvasPhoto.graph.coverageSource.id,ref.id);
 document.pages[0].objects[0].canvasPhoto.graph.replay.payloads.p1.operation.selection.coverageSource.path='hidden';assert.throws(()=>projectNativeRefs(document),/immutable coverage/);
});
test('Replay preserves root coverage and refuses an unrecorded later root-mask source replacement',()=>{
 const image={source:'retained',coverageSource:reference()};beginPhotoReplay(image,'a'.repeat(64));assert.deepEqual(compilePhotoReplay(image).initial.coverageSource,reference());image.coverageSource={...reference(),checkpointHash:'c'.repeat(64)};assert.throws(()=>compilePhotoReplay(image),/projection differ/);
});

test('Coverage bindings inherit their exact original graph across model originals, raw history and reusable components',()=>{
 const {coverageGraphBindings}=require('../src/project-native-refs.mjs'),parent={source:'current pixels',mask:[{coverageSource:reference()}],replay:{payloads:{p1:{operation:{selection:{coverageSource:reference()}}}}}},original={source:'old pixels',coverageSource:reference()},component={source:'component pixels',coverageSource:reference()};parent.modelOriginalGraph=original;const document={pages:[{objects:[{canvasPhoto:{graph:parent}}]}],components:[{objects:[{canvasPhoto:{graph:component}}]}]},bindings=coverageGraphBindings(document);assert.equal(bindings.length,4);assert.equal(bindings.filter(binding=>binding.graph===parent).length,2);assert.equal(bindings.filter(binding=>binding.graph===original).length,1);assert.equal(bindings.filter(binding=>binding.graph===component).length,1);assert(projectNativeRefs(document).every(ref=>Object.keys(ref).sort().join(',')==='kind,ref'));
});
