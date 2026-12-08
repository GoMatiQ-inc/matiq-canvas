const {test}=require('node:test'),assert=require('node:assert/strict');
const {beginPhotoReplay,appendPhotoReplay,recordPhotoReplay,compilePhotoReplay,replayResourceGraph}=require('../src/photo-replay.mjs');
const hash='a'.repeat(64),options={styleEvents:true,filterLifetimes:true,depthSources:true},compile=graph=>compilePhotoReplay(graph,{styles:true,filters:true,depthSources:true});
const gradient=()=>({id:'g',label:'Gradient',tool:'gradient',settings:{paintColor:'#204080',endColor:'#f08020',style:'linear',dither:false},geometry:{points:[{x:0,y:0},{x:32,y:24}],rect:{x:0,y:0,w:32,h:24},channel:'RGB composite'},selection:null,enabled:true,opacity:60});
function graph(){const image={operations:[],pixelLayers:[{id:'p',strokes:[],moves:[],mask:[]}]};beginPhotoReplay(image,hash,{styles:true});return image;}
function change(image,fn){const before=structuredClone(image);fn(image);recordPhotoReplay(before,image,options);return before;}
test('Gradient creation and source revisions preserve immutable birth and exact editable projection',()=>{
 const image=graph(),birth=gradient();change(image,n=>n.operations.push(birth));const original=structuredClone(image.replay.payloads);
 change(image,n=>{n.operations[0].settings.reverse=true;n.operations[0].opacity=25;});
 assert.equal(image.replay.events.at(-1).kind,'gradientRevision');assert.deepEqual(image.replay.payloads.p1,original.p1);
 const program=compile(image);assert.equal(program.events[0].value.operation.settings.reverse,true);assert.equal(program.events[0].value.operation.opacity,25);
 assert.equal(program.gradientChecks.length,2);assert.equal(program.gradientChecks[0].geometry,program.gradientChecks[1].geometry,'Historical checks share immutable birth geometry instead of duplicating every point per revision.');assert.equal(replayResourceGraph(image,program).operations.length,2);
 change(image,n=>n.operations.splice(0,1));assert.equal(compile(image).events[0].value.operation.enabled,false);assert.deepEqual(image.operations,[]);
});
test('Initial legacy Gradient is retained at its original prefix and can be disabled or revised',()=>{
 const image={operations:[gradient()]};beginPhotoReplay(image,hash,{styles:true});change(image,n=>n.operations[0].enabled=false);
 assert.equal(compile(image).initial.operations[0].enabled,false);assert.equal(image.replay.events[0].kind,'gradientRevision');
});
test('Gradient refuses malformed hidden birth, forged origin, geometry/selection replacement and reordered rows atomically',()=>{
 for(const mutate of [g=>g.geometry.points[0].x=Infinity,g=>g.opacity=101,g=>g.settings.reverse='yes',g=>g.selection={coverageSource:{},width:32,height:24},g=>g.target={kind:'base'}]){
  const image=graph(),g=gradient();g.enabled=false;mutate(g);const before=structuredClone(image);assert.throws(()=>appendPhotoReplay(image,'gradientCreate',null,{operation:g}));assert.deepEqual(image,before);
 }
 const image=graph();change(image,n=>n.operations.push(gradient()));const before=structuredClone(image);
 assert.throws(()=>appendPhotoReplay(image,'gradientRevision',null,{id:'g',origin:'e99',patch:{opacity:20}}),/matching live/);assert.deepEqual(image,before);
 for(const mutate of [n=>n.operations[0].geometry.points[0].x=2,n=>n.operations[0].selection={source:'data:image/png;base64,'+Buffer.from(require('fast-png').encode({width:1,height:1,channels:4,data:new Uint8Array([255,255,255,128])})).toString('base64'),width:1,height:1}]){
  const candidate=structuredClone(image);mutate(candidate);assert.throws(()=>recordPhotoReplay(image,candidate,options),/identities and targets fixed/);
 }
 change(image,n=>n.operations.push({...gradient(),id:'g2'}));const reordered=structuredClone(image);reordered.operations.reverse();assert.throws(()=>recordPhotoReplay(image,reordered,options),/ordering/);
});
test('Operation identities cannot be recycled across deleted Gradient and style/filter families',()=>{
 const style={id:'used',label:'Layer styles',settings:{effect:'drop shadow'},enabled:true};
 const image=graph();appendPhotoReplay(image,'styleCreate',null,{operation:style});appendPhotoReplay(image,'styleDelete',null,{id:'used',origin:'e1'});
 assert.throws(()=>appendPhotoReplay(image,'gradientCreate',null,{operation:{...gradient(),id:'used'}}),/across source families/);
 const other=graph();appendPhotoReplay(other,'gradientCreate',null,{operation:gradient()});appendPhotoReplay(other,'gradientDelete',null,{id:'g',origin:'e1'});
 assert.throws(()=>appendPhotoReplay(other,'styleCreate',null,{operation:{...style,id:'g'}}),/across source families/);
 assert.throws(()=>appendPhotoReplay(other,'filterCreate',null,{operation:{id:'g'}}),/across source families/);
 const forged=structuredClone(other);forged.replay.events.push({id:'e3',kind:'gradientCreate',payload:'forged'});forged.replay.payloads.forged={operation:gradient()};assert.throws(()=>compile(forged),/across source families/);
});
test('Unsupported operation families keep their visible chronological refusal',()=>{
 const image=graph(),candidate=structuredClone(image);candidate.operations.push({id:'note',label:'Note',tool:'note',settings:{}});assert.throws(()=>recordPhotoReplay(image,candidate,options),/non-style operation lifetimes/);assert.deepEqual(image.operations,[]);
});
