const {test}=require('node:test'),assert=require('node:assert/strict'),{beginPhotoReplay,recordPhotoReplay,appendPhotoReplay,compilePhotoReplay}=require('../src/photo-replay.mjs');
const options={styleEvents:true,filterLifetimes:true,depthSources:true},compile=graph=>compilePhotoReplay(graph,{styles:true,filters:true,depthSources:true}),hash='a'.repeat(64);
const color=()=>({id:'color',label:'Image color and depth',tool:'pencil',settings:{model:'RGB',profile:'Display P3',depth:'16-bit',intent:'relative colorimetric',bpc:true,proof:false},geometry:null,selection:null,enabled:true,opacity:100}),output=()=>({id:'output',label:'Image size and resampling',tool:'pencil',settings:{width:48,height:32,method:'nearest'},geometry:null,selection:null,enabled:true,opacity:100});
function graph(){const value={operations:[]};beginPhotoReplay(value,hash,{styles:true});return value;}
function change(image,fn){const before=structuredClone(image);fn(image);recordPhotoReplay(before,image,options);return before;}
test('Global working-color and output lifetimes retain immutable origins and exact final projection',()=>{
 const image=graph();change(image,n=>n.operations.push(color()));change(image,n=>n.operations.push(output()));const initial=structuredClone(image.replay.initial),birth=structuredClone(image.replay.payloads.p1);
 change(image,n=>{n.operations[0].settings.depth='32-bit float';n.operations[1].settings.method='Lanczos';});
 const program=compile(image);assert.deepEqual(image.replay.initial,initial);assert.deepEqual(image.replay.payloads.p1,birth);assert.equal(program.globalOperationChecks.length,4);assert.equal([...program.steps].at(-1).after.operations[0].settings.depth,'32-bit float');assert.equal([...program.steps].at(-1).after.operations[1].settings.method,'Lanczos');
 change(image,n=>n.operations[1].enabled=false);change(image,n=>n.operations.splice(0,1));assert.equal(compile(image).events.at(-1).event.kind,'globalOperationDelete');assert.equal(image.operations[0].id,'output');
});
test('Legacy global settings without new IDs remain valid immutable prefixes',()=>{
 const operation=color();delete operation.id;const image={operations:[operation]};beginPhotoReplay(image,hash,{styles:true});compile(image);assert.deepEqual(image.replay.initial.operations,[operation]);
});
test('Malformed, hidden, forged and reordered global setting histories fail before mutating the source',()=>{
 for(const operation of [{...color(),settings:{model:'CMYK',profile:'sRGB',depth:'8-bit'}},{...color(),settings:{...color().settings,bpc:'yes'}},{...output(),settings:{width:Infinity,height:32,method:'nearest'}},{...output(),settings:{width:4097,height:32,method:'nearest'}},{...output(),settings:{width:48,height:32,method:'Real-ESRGAN'}}]){
  const image=graph(),before=structuredClone(image);operation.enabled=false;assert.throws(()=>appendPhotoReplay(image,'globalOperationCreate',null,{operation}));assert.deepEqual(image,before);
 }
 const image=graph();change(image,n=>n.operations.push(color()));const before=structuredClone(image);assert.throws(()=>appendPhotoReplay(image,'globalOperationRevision',null,{id:'color',origin:'e99',patch:{enabled:false}}),/matching live/);assert.deepEqual(image,before);
 const swapped=structuredClone(image);swapped.operations[0].label='Image size and resampling';swapped.operations[0].settings=output().settings;assert.throws(()=>recordPhotoReplay(image,swapped,options),/identities and targets fixed/);
 change(image,n=>n.operations.push(output()));const reversed=structuredClone(image);reversed.operations.reverse();assert.throws(()=>recordPhotoReplay(image,reversed,options),/ordering/);
});

test('Existing optional Real-ESRGAN producer settings retain exact model revision through global output history',()=>{
 const image=graph(),operation=output();operation.settings={width:96,height:80,method:'Real-ESRGAN',modelRevision:'realesr-general-x4v3-onnx-fp32-v1',paintColor:'#243d2d'};change(image,n=>n.operations.push(operation));const program=compile(image);assert.equal(program.globalOperationChecks[0].settings.modelRevision,operation.settings.modelRevision);assert.equal(image.operations[0].settings.method,'Real-ESRGAN');change(image,n=>n.operations[0].enabled=false);compile(image);
});
