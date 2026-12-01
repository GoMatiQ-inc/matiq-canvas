const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{nativeAdjustment}=require('../../src/native/adjustments.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for real adjustment-stack qualification.');
const cases=[
 ['Exposure',100,{}],['Brightness',30,{}],['Contrast',30,{}],['Levels',0,{black:16,white:230,gamma:.8}],['Curves',0,{points:[{x:0,y:0},{x:255,y:255}]}],
 ['Saturation',-100,{}],['Hue / saturation',90,{saturation:25}],['Vibrance',50,{}],['Black & white',100,{}],['Color balance',0,{range:'midtones',cyanRed:25}],
 ['Curves',0,{points:[{x:0,y:255},{x:255,y:0}],red:[{x:0,y:0},{x:255,y:255}]}],['Gradient map',0,{gradient:'custom',stops:[[0,'#0000ff'],[1,'#ff0000']]}],['Photo filter',0,{filter:'custom',color:'#ff0080',density:50,luminance:false}],['Hue / saturation',0,{colorize:true,saturation:100}],
 ['Channel mixer',0,{output:'red',red:0,green:100,blue:0}],['Gradient map',0,{gradient:'black to white'}],['Photo filter',0,{filter:'warming',density:50}],
 ['Selective color',0,{colors:'neutrals',black:30}],['Color lookup',0,{lut:'warm film',intensity:80}],['Invert',0,{}],['Posterize',0,{levels:3}],['Threshold',0,{threshold:100}]
];
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-adjustments-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{const data=new Uint8Array(32*24*4);for(let i=0;i<data.length;i+=4)data.set([64,128,96,255],i);await run({renderer,engine,store,source:'data:image/png;base64,'+Buffer.from(encode({width:32,height:24,data,channels:4})).toString('base64')});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
const pixel=result=>[...decode(Buffer.from(result.base64,'base64')).data.slice(0,4)];
const linear=v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4,srgb=v=>v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055;
const inverted=[64,128,96].map(value=>Math.round(srgb(1-linear(value/255))*255));
test('All connected native adjustment families change pixels and retain editable checkpoints',{timeout:60000},()=>fixture(async({renderer,engine,store,source})=>{
 for(const [kind,value,settings]of cases){
  const graph={source,adjustments:[{kind,value,settings,opacity:100,enabled:true,mask:[]}]},before=structuredClone(graph);
  const result=await renderer.render({id:kind,graph});assert.deepEqual(graph,before);const color=pixel(result);assert.notDeepEqual(color,[64,128,96,255],kind+' must produce native changed pixels.');
  if(kind==='Invert'||kind==='Curves'&&!settings.red)for(let c=0;c<3;c++)assert(Math.abs(color[c]-inverted[c])<=1,kind+' must match an independent float sRGB complement.');
  if(kind==='Curves'&&settings.red){assert(Math.abs(color[0]-inverted[0])<=1);assert.deepEqual(color.slice(1),[128,96,255]);}
  if(kind==='Hue / saturation'&&settings.colorize)assert(color[0]>0&&color[1]===0&&color[2]===0);
  if(kind==='Channel mixer')assert.deepEqual(color,[128,128,96,255]);
  if(['Saturation','Black & white','Threshold'].includes(kind)||kind==='Gradient map'&&settings.gradient!=='custom')assert(Math.max(...color.slice(0,3))-Math.min(...color.slice(0,3))<=1,kind+' must produce neutral channels.');
  const record=await store.read('graphs',result.nativeProject.id);assert.deepEqual(record.graph,graph);await engine.request('doc.open',{path:record.checkpoint});const info=await engine.request('doc.inspect');assert.equal(info.depth,32);assert(info.layers.some(layer=>layer.name===kind));const reopened=await engine.request('canvas.render',{maxSide:4096});assert.deepEqual(pixel(reopened),color);await engine.request('doc.close');
 }
}));
test('Native adjustment order, opacity and painted masks preserve the original graph',{timeout:30000},()=>fixture(async({renderer,source})=>{
 const original=await renderer.render({id:'original',graph:{source,adjustments:[]}});
 const double=await renderer.render({id:'double',graph:{source,adjustments:[{kind:'Invert'},{kind:'Invert'}]}});assert.deepEqual(pixel(double),pixel(original));
 const mixed=await renderer.render({id:'opacity',graph:{source,adjustments:[{kind:'Invert',opacity:50}]}});for(const value of pixel(mixed).slice(0,3))assert(Math.abs(value-188)<=1,'Half linear complement must blend to 0.5 linear light.');
 const masked=await renderer.render({id:'masked',graph:{source,adjustments:[{kind:'Invert',mask:[{points:[{x:16,y:12}],size:8,settings:{hardness:100}}]}]}}),pixels=decode(Buffer.from(masked.base64,'base64'));assert.deepEqual([...pixels.data.slice((12*32+16)*4,(12*32+16)*4+4)],[64,128,96,255]);assert.deepEqual(pixel(masked),[...inverted,255]);
}));
test('Invalid native adjustment parameters fail before document processing',()=>{
 for(const adjustment of [{kind:'Levels',settings:{black:230,white:16}},{kind:'Curves',settings:{points:[{x:1,y:0},{x:1,y:255}]}},{kind:'Contrast',value:101},{kind:'Channel mixer',settings:{output:'alpha'}},{kind:'Gradient map',settings:{gradient:'custom',stops:[[0,'#000000']]}},{kind:'Color lookup',settings:{file:'/private/unselected.cube'}},{kind:'White balance'}])assert.throws(()=>nativeAdjustment(adjustment),/Use|Keep|Choose|require|qualified/);
});
