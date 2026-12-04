const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer,validateGraph}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{photoLayerBlendModes}=require('../../src/photo-layer-blends.mjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for real native layer blend tests.');
const width=12,height=10,source='data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data:Uint8Array.from({length:width*height*4},(_,i)=>[64,128,96,255][i%4])})).toString('base64');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-layer-blends-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),files=new NativeFiles({engine,root,store});try{await run({root,engine,store,renderer,files});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
const at=result=>{const f=decode(Buffer.from(result.base64,'base64'));return [...f.data.subarray((5*width+6)*4,(5*width+6)*4+4)];};
test('Pixel and vector layer blend wiring matches independent Multiply/Screen equations at each depth',{timeout:30000},()=>fixture(async({renderer})=>{
 for(const depth of [8,16,32])for(const blend of ['multiply','screen'])for(const kind of ['pixel','vector']){
  const layer={id:'blend',name:'Blend layer',blend,opacity:100},graph={source,operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}}]};
  if(kind==='pixel')graph.pixelLayers=[{...layer,strokes:[{tool:'pencil',points:[{x:6,y:5}],size:8,color:'#8040a0'}]}];else graph.vectorLayers=[{...layer,type:'shape',shape:'rect',x:0,y:0,w:width,h:height,fill:'#8040a0'}];
  const before=structuredClone(graph),result=await renderer.render({id:kind+depth+blend,graph}),actual=at(result),linear=x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4,encoded=x=>x<=.0031308?x*12.92:1.055*x**(1/2.4)-.055;
  for(let c=0;c<3;c++){let a=[64,128,96][c]/255,b=[128,64,160][c]/255;if(depth===32){a=linear(a);b=linear(b);}let value=blend==='multiply'?a*b:1-(1-a)*(1-b);if(depth===32)value=encoded(value);assert(Math.abs(actual[c]-Math.round(value*255))<=2,'Apply the blend on the editable layer, in its working sample space.');}assert.equal(actual[3],255);assert.deepEqual(graph,before);
 }
}));
test('All 27 layer modes survive pixel/vector/adjustment native replay and editable PSD export',{timeout:90000},()=>fixture(async({root,engine,renderer,files})=>{
 for(const [blend]of photoLayerBlendModes){
  const graph={source,pixelLayers:[{id:'pixel',name:'Pixel mode',blend,opacity:75,strokes:[{tool:'pencil',points:[{x:6,y:5}],size:6,color:'#8040a0'}]}],vectorLayers:[{id:'vector',name:'Vector mode',blend,type:'shape',shape:'rect',x:2,y:2,w:4,h:4,fill:'#204080',opacity:80}],adjustments:[{id:'adjust',kind:'Exposure',blend,value:20,enabled:true,opacity:60}]},result=await renderer.render({id:'modes-'+blend,graph});
  for(const format of ['pcraft','psd']){const bytes=(await files.export(result.nativeProject,format)).bytes,file=path.join(root,blend+'.'+format);await fs.writeFile(file,bytes);const doc=await engine.request('doc.open',{path:file});try{const info=await engine.request('doc.inspect'),states=await engine.request('canvas.layerStates');for(const name of ['Pixel mode','Vector mode','Exposure']){const layer=info.layers.find(l=>l.name===name);assert(layer,name);assert.equal(states.find(s=>s.id===layer.id).blend,blend);}}finally{await engine.request('doc.close',{index:doc.index});}}
 }
}));
test('Unknown blend modes fail before native execution',()=>{
 for(const kind of ['pixelLayers','vectorLayers','adjustments']){const layer=kind==='pixelLayers'?{strokes:[]}:kind==='vectorLayers'?{type:'shape',shape:'rect',w:4,h:4}:{kind:'Exposure',enabled:true,value:0};for(const blend of ['fake',null,1,'passThrough'])assert.throws(()=>validateGraph({source,[kind]:[{...layer,blend}]}),/blend/i);}
});
