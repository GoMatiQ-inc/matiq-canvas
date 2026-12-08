const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs');
const {GraphRenderer,validateGraph}=require('../../src/native/graph.cjs');
const {createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to test the real graph pipeline.');
function graph(){const data=new Uint8Array(64*48*4);for(let i=0;i<data.length;i+=4)data.set([64,128,96,255],i);return{source:'data:image/png;base64,'+Buffer.from(encode({width:64,height:48,data,channels:4,depth:8})).toString('base64'),adjustments:[{kind:'Exposure',value:100,mask:[{points:[{x:32,y:24}],size:12,settings:{hardness:100}}]}],crop:{x:8,y:4,w:48,h:40}};}
test('Photo graph produces a native masked and cropped preview with an editable checkpoint',{timeout:30000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-graph-')),engine=new PhotoEngine({binary,root,timeout:10000}),store=createStore(path.join(root,'records'));let pid;
 try{const input=graph(),before=structuredClone(input),renderer=new GraphRenderer({engine,root,store}),result=await renderer.render({id:'design:object',graph:input});pid=engine.child.pid;assert.deepEqual(input,before);const png=decode(Buffer.from(result.base64,'base64'));assert.equal(png.width,48);assert.equal(png.height,40);const at=(x,y)=>[...png.data.slice((y*png.width+x)*4,(y*png.width+x)*4+4)];assert.deepEqual(at(24,20),[64,128,96,255]);assert(at(0,0)[0]>64);const saved=await store.read('graphs',result.nativeProject.id);assert.equal(saved.status,'saved');assert.deepEqual(saved.graph,input);await engine.request('doc.open',{path:saved.checkpoint});const info=await engine.request('doc.inspect');assert.equal(info.depth,32);assert(info.layers.some(layer=>layer.name==='Exposure'&&layer.hasMask));const reopened=await engine.request('canvas.render',{maxSide:2048});assert.deepEqual(decode(Buffer.from(reopened.base64,'base64')).data,png.data);await engine.request('doc.close');
 const imageMask={...input,adjustments:[],crop:null,mask:[{points:[{x:32,y:24}],size:12,settings:{hardness:100}}]};const masked=await renderer.render({id:'design:masked-object',graph:imageMask}),pixels=decode(Buffer.from(masked.base64,'base64'));assert.equal(pixels.data[(24*64+32)*4+3],0,'An image-layer mask must make its painted center transparent.');assert.equal(pixels.data[3],255);
 }finally{pid||=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}
});
test('Unsupported edits and invalid numeric input fail before starting a native document',()=>{
 const input=graph();assert.throws(()=>validateGraph({...input,adjustments:[{kind:'Exposure',value:NaN}]}),/exposure/);assert.throws(()=>validateGraph({...input,crop:{x:0,y:0,w:Infinity,h:1}}),/crop/);assert.throws(()=>validateGraph({...input,operations:[{name:'unqualified'}]}),/retained/);assert.throws(()=>validateGraph({...input,cutout:true}),/simulated cutout/);
});
