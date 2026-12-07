const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer,validateGraph}=require('../../src/native/graph.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify actual working-profile paint and export.');
const width=64,height=48,png=data=>'data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data})).toString('base64'),source=png(Uint8Array.from({length:width*height*4},(_,i)=>[64,128,96,255][i%4])),alpha=png(Uint8Array.from({length:width*height*4},(_,i)=>[255,255,255,128][i%4])),bottom=png(Uint8Array.from({length:width*height*4},(_,i)=>[255,255,255,Math.floor(i/4/width)>=32?255:0][i%4]));
const profiles=[['sRGB','srgb'],['Display P3','display-p3'],['Adobe RGB','adobe-rgb-compat'],['ProPhoto RGB','prophoto-compat']];
const colorOperation=(profile,depth)=>({label:'Image color and depth',settings:{model:'RGB',profile,depth:depth===32?'32-bit float':depth+'-bit'}});
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-working-color-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),files=new NativeFiles({engine,root,store});try{await run({root,engine,store,renderer,files});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
test('RGB working profiles retain display swatches across paint, vectors, effects, gradients and scalar channels',{timeout:45000},()=>fixture(async({root,engine,renderer,files})=>{
 for(const [profile,id]of profiles)for(const depth of [8,16,32]){
  const graph={source,strokes:[{tool:'pencil',points:[{x:12,y:12}],size:8,color:'#804020',settings:{hardness:100}}],vectorLayers:[{id:'color-shape',type:'shape',shape:'rect',name:'Working vector',x:28,y:8,w:12,h:12,fill:'#0000ff'}],channels:[{id:'scalar',name:'Scalar coverage',selection:{source:alpha,width,height}}],operations:[colorOperation(profile,depth),{label:'Layer styles',target:{kind:'vector',id:'color-shape'},settings:{effect:'color overlay',paintColor:'#804020',opacity:100}},{label:'Gradient',tool:'gradient',geometry:{points:[{x:0,y:32},{x:64,y:32}]},selection:{source:bottom,width,height},settings:{paintColor:'#804020',endColor:'#804020',dither:false}}]},before=structuredClone(graph),result=await renderer.render({id:'working-'+id+'-'+depth,graph}),display=decode(Buffer.from(result.base64,'base64'));
  for(const [x,y,expected]of [[12,12,[128,64,32]],[32,12,[128,64,32]],[50,40,[128,64,32]],[50,12,[64,128,96]]]){const offset=(y*width+x)*4;for(let c=0;c<3;c++)assert(Math.abs(display.data[offset+c]-expected[c])<=3,profile+' '+depth+' swatch at '+x+','+y+' channel '+c+': '+display.data[offset+c]+' vs '+expected[c]);assert.equal(display.data[offset+3],255);}
  assert.deepEqual(graph,before);const exported=await files.export(result.nativeProject,'pcraft'),file=path.join(root,'working.pcraft');await fs.writeFile(file,exported.bytes);const opened=await engine.request('doc.open',{path:file});try{assert.equal((await engine.request('doc.inspect')).depth,depth);const info=await engine.request('engine.execute',{command:'edit.profileInfo',params:{}}),expected=await engine.request('engine.execute',{command:'edit.profileInfo',params:{profile:id}});assert.equal(info.profile.description,expected.profile.description);const scalar=decode(Buffer.from((await engine.request('canvas.alphaPreview',{channel:0})).base64,'base64'));assert.equal(scalar.data[0],128);}finally{await engine.request('doc.close',{index:opened.index});}
 }
 assert.deepEqual((await engine.request('session.list')).documents,[]);
}));
test('Bundled pattern stamps preserve their colors in every RGB working profile',{timeout:30000},()=>fixture(async({renderer})=>{
 for(const depth of [8,16,32]){
  let reference;
  for(const [profile,id]of profiles){const graph={source,strokes:[{tool:'brush',variant:'patternStamp',points:[{x:32,y:24}],size:32,settings:{hardness:100,pattern:'dots'}}],operations:[colorOperation(profile,depth)]},result=decode(Buffer.from((await renderer.render({id:'working-pattern-'+id+'-'+depth,graph})).base64,'base64'));if(!reference)reference=result;else for(let y=20;y<28;y++)for(let x=28;x<36;x++)for(let c=0;c<3;c++){const i=(y*width+x)*4+c;assert(Math.abs(result.data[i]-reference.data[i])<=3,profile+' pattern must retain display color at '+depth+' bits.');}}
 }
}));
test('Unsupported working spaces and soft proof fail before native processing',()=>{
 for(const settings of [{model:'CMYK',profile:'sRGB',depth:'8-bit'},{model:'RGB',profile:'custom ICC',depth:'8-bit'},{model:'RGB',profile:'Display P3',depth:'32-bit float',proof:'yes'}])assert.throws(()=>validateGraph({source,operations:[{label:'Image color and depth',settings}]}),/RGB|profile|proof/);
});

test('History sources preserve color across RGB working profiles and depths',{timeout:45000},()=>fixture(async({renderer,store})=>{
 for(const [profile,id]of profiles){
  const point={x:32,y:24},paint=color=>({tool:'pencil',points:[point],size:20,color,settings:{hardness:100}}),saved=await renderer.capture({id:'working-history-source-'+id,graph:{source,strokes:[paint('#804020')],operations:[colorOperation(profile,32)]},name:'Working colors'}),record=await store.read('history',saved.id),before=await fs.readFile(record.checkpoint);
  for(const [targetProfile,targetId]of profiles)for(const depth of [8,16,32]){const graph={source,strokes:[paint('#0000ff'),{tool:'brush',variant:'historyBrush',points:[point],size:16,color:'#000000',settings:{source:'latest snapshot',hardness:100},historySource:{kind:'snapshot',id:saved.id,layer:'base'}}],operations:[colorOperation(targetProfile,depth)]},result=decode(Buffer.from((await renderer.render({id:'working-history-'+id+'-'+targetId+'-'+depth,graph})).base64,'base64'));for(let c=0;c<3;c++)assert(Math.abs(result.data[(24*width+32)*4+c]-[128,64,32][c])<=3,profile+' history source must retain its color after changing to '+depth+' bits.');}
  assert.deepEqual(await fs.readFile(record.checkpoint),before);
 }
}));

test('Color-valued adjustments use the display swatch in every working profile and depth',{timeout:45000},()=>fixture(async({renderer})=>{
 const white=png(Uint8Array.from({length:width*height*4},()=>255));
 for(const [profile,id]of profiles)for(const depth of [8,16,32])for(const adjustment of [{kind:'Gradient map',settings:{gradient:'custom',stops:[[0,'#804020'],[1,'#804020']]}},{kind:'Photo filter',settings:{filter:'custom',color:'#804020',density:100,luminance:false}}]){
  const result=decode(Buffer.from((await renderer.render({id:'working-adjustment-'+id+'-'+depth+'-'+adjustment.kind,graph:{source:white,adjustments:[adjustment],operations:[colorOperation(profile,depth)]}})).base64,'base64'));
  for(let c=0;c<3;c++)assert(Math.abs(result.data[c]-[128,64,32][c])<=3,profile+' '+depth+' '+adjustment.kind+' display swatch: '+result.data[c]);
 }
}));

test('Component-channel painting remains scalar in wider RGB working profiles',{timeout:15000},()=>fixture(async({engine,renderer,store})=>{
 for(const profile of ['Display P3','ProPhoto RGB']){
  const graph={source,operations:[colorOperation(profile,32)]},baseline=await renderer.render({id:'working-component-source-'+profile,graph}),record=await store.read('graphs',baseline.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});let reference;
  try{await engine.request('engine.execute',{command:'layer.new.layerFromBackground',params:{ifPresent:true}});await engine.request('engine.execute',{command:'paint.pencil',params:{points:[[32,24]],size:8,opacity:1,color:[0.2158605,0,0,1],target:{color:0}}});reference=decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64'));}finally{await engine.request('doc.close',{index:opened.index});}
  const actual=decode(Buffer.from((await renderer.render({id:'working-component-red-'+profile,graph:{...graph,strokes:[{tool:'pencil',component:'red',points:[{x:32,y:24}],size:8,color:'#800000',settings:{hardness:100}}]}})).base64,'base64'));
  for(let c=0;c<4;c++){const i=(24*width+32)*4+c;assert(Math.abs(actual.data[i]-reference.data[i])<=1,'A native component value must not receive an RGB color-space transform.');}
 }
}));

test('RGB swatch requests are bounded, read-only and retain alpha',{timeout:10000},()=>fixture(async({engine})=>{
 await engine.request('doc.new',{width:2,height:2,mode:'rgb',depth:32});const before=await engine.request('doc.inspect'),swatches=await engine.request('canvas.rgbSwatches',{colors:['#80402080','#ffffff']});
 assert(Math.abs(swatches.colors[0][0]-0.2158605)<0.0001);assert(Math.abs(swatches.encoded[0][0]-128/255)<0.0001);assert(Math.abs(swatches.colors[0][3]-128/255)<0.000001);assert.deepEqual(await engine.request('doc.inspect'),before);
 for(const params of [{colors:[]},{colors:Array(4097).fill('#ffffff')},{colors:['#123']},{colors:[null]},{colors:['#804020'],depth:8}]){await assert.rejects(engine.request('canvas.rgbSwatches',params));assert.deepEqual(await engine.request('doc.inspect'),before);}
 await engine.request('doc.close');
}));

test('Retained editable pixel layers preserve colors across profile and depth changes',{timeout:30000},()=>fixture(async({renderer,store})=>{
 for(const sourceProfile of ['sRGB','ProPhoto RGB']){
  const saved=await renderer.capture({id:'working-layer-source-'+sourceProfile,graph:{source,strokes:[{tool:'pencil',points:[{x:32,y:24}],size:16,color:'#804020',settings:{hardness:100}}],operations:[colorOperation(sourceProfile,32)]},name:'Retained editable color'}),record=await store.read('history',saved.id),before=await fs.readFile(record.checkpoint);
  for(const targetProfile of ['Display P3','Adobe RGB'])for(const depth of [8,32]){
   const graph={source,baseVisible:false,pixelLayers:[{id:'restored',name:'Retained color',nativeLayerSource:{id:saved.id,layer:'base'},strokes:[]}],operations:[colorOperation(targetProfile,depth)]},frame=decode(Buffer.from((await renderer.render({id:'working-layer-'+sourceProfile+'-'+targetProfile+'-'+depth,graph})).base64,'base64'));
   for(let c=0;c<3;c++)assert(Math.abs(frame.data[(24*width+32)*4+c]-[128,64,32][c])<=3,'A copied retained layer must keep its displayed color in '+targetProfile+' '+depth+'.');
  }
  assert.deepEqual(await fs.readFile(record.checkpoint),before);
 }
}));
