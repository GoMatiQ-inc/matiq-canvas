const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{nativeStroke}=require('../../src/native/paint.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for actual native painting qualification.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-paint-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{const data=new Uint8Array(64*48*4);for(let i=0;i<data.length;i+=4)data.set([64,128,96,255],i);await run({engine,store,renderer,source:'data:image/png;base64,'+Buffer.from(encode({width:64,height:48,data,channels:4})).toString('base64')});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
const stroke=(tool='brush',extra={})=>({tool,points:[{x:32,y:24}],size:16,color:'#ff0000',opacity:100,settings:{hardness:100},...extra});
const pixel=(result,x=32,y=24)=>{const png=decode(Buffer.from(result.base64,'base64'));return [...png.data.slice((y*png.width+x)*4,(y*png.width+x)*4+4)];};
test('Native brush, pencil, pixel erasing and layer opacity survive exact editable reopen',{timeout:30000},()=>fixture(async({engine,store,renderer,source})=>{
 const graph={source,strokes:[],adjustments:[],pixelLayers:[{name:'Native retouch',opacity:100,visible:true,strokes:[stroke(),stroke('erase',{size:4})]}]},before=structuredClone(graph),result=await renderer.render({id:'paint-layer',graph});assert.deepEqual(graph,before);assert.deepEqual(pixel(result),[64,128,96,255]);assert.deepEqual(pixel(result,36,24),[255,0,0,255]);
 const record=await store.read('graphs',result.nativeProject.id);assert.deepEqual(record.graph,graph);await engine.request('doc.open',{path:record.checkpoint});const doc=await engine.request('doc.inspect');assert(doc.layers.some(layer=>layer.name==='Native retouch'&&layer.kind==='Pixel'));assert.deepEqual((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close');
 const half=await renderer.render({id:'opacity-layer',graph:{source,pixelLayers:[{opacity:50,strokes:[stroke('pencil')]}]}});assert(pixel(half)[0]>64&&pixel(half)[0]<255);assert(pixel(half)[1]>0&&pixel(half)[1]<128);
 const hidden=await renderer.render({id:'hidden-layer',graph:{source,pixelLayers:[{visible:false,strokes:[stroke()]}]}});assert.deepEqual(pixel(hidden),[64,128,96,255]);
}));
test('Native brush dynamics replay deterministically and selection clips paint and masks',{timeout:30000},()=>fixture(async({renderer,source})=>{
 const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<32;x++)data.set([255,255,255,255],(y*64+x)*4);const mask='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,data,channels:4})).toString('base64');
 const selected=stroke('brush',{points:[{x:20,y:24},{x:45,y:24}],selectionSource:mask});const clipped=await renderer.render({id:'clipped-paint',graph:{source,strokes:[selected]}});assert.deepEqual(pixel(clipped,24,24),[255,0,0,255]);assert.deepEqual(pixel(clipped,40,24),[64,128,96,255]);
 const erased=await renderer.render({id:'clipped-mask',graph:{source,mask:[{...selected,size:32}]}});assert.equal(pixel(erased,24,24)[3],0);assert.equal(pixel(erased,40,24)[3],255);
 const graph={source,strokes:[stroke('brush',{points:[{x:12,y:12,pressure:.25},{x:50,y:30,pressure:1}],settings:{pressure:true,hardness:80},brush:{'Shape dynamics':true,'Size jitter':25,Scattering:true,'Scatter distance':50,count:2,Transfer:true,'Flow jitter':30}})]};const first=await renderer.render({id:'dynamics-1',graph}),second=await renderer.render({id:'dynamics-2',graph});assert.equal(first.base64,second.base64);assert.notDeepEqual(pixel(first,30,22),[64,128,96,255]);
}));
test('Native smart filters change pixels, retain filter parameters and reopen unchanged',{timeout:30000},()=>fixture(async({engine,store,renderer,source})=>{
 const graph={source,strokes:[stroke('pencil')],operations:[{label:'Gaussian blur',settings:{radius:3},opacity:100,enabled:true},{label:'Add noise',settings:{amount:12,distribution:'uniform',monochromatic:true},opacity:50}]},result=await renderer.render({id:'smart-stack',graph});assert.notDeepEqual(pixel(result),[255,0,0,255]);const record=await store.read('graphs',result.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});const info=await engine.request('doc.inspect'),smart=info.layers.find(layer=>layer.kind==='Smart Object');assert(smart);assert.equal(smart.smartFilters.length,2);assert.deepEqual((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close');
 const disabled=await renderer.render({id:'disabled-filter',graph:{source,operations:[{label:'Unknown requested filter',enabled:false}]}});assert.deepEqual(pixel(disabled),[64,128,96,255]);
}));
test('Unsupported native brush settings and malformed inputs fail visibly',()=>{
 for(const value of [stroke('brush',{brush:{Texture:true}}),stroke('brush',{settings:{tip:'textured'}}),stroke('brush',{points:[{x:NaN,y:0}]}),stroke('clone'),stroke('brush',{size:Infinity})])assert.throws(()=>nativeStroke(value),/Use|Choose|qualif|source|tip/);
});
test('Connected retouch and tonal tools execute real native strokes',{timeout:60000},()=>fixture(async({renderer,source})=>{
 for(const tool of ['clone','heal','spotHeal','remove','dodge','burn','sponge','blur','sharpen','smudge','mixerBrush','colorReplacement']){
  const points=['dodge','burn','sponge'].includes(tool)?[{x:8,y:8}]:[{x:32,y:24},{x:40,y:24}];
  const graph={source,strokes:[stroke('pencil'),stroke(tool,{points,source:{x:4,y:4},settings:{hardness:100,strength:75,fingerPainting:true}})]};
  if(tool==='colorReplacement')graph.operations=[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:'16-bit'}}];
  const result=await renderer.render({id:'tool-'+tool,graph});assert.equal(decode(Buffer.from(result.base64,'base64')).width,64,tool);assert(result.nativeProject.revision,tool+' must save a real editable checkpoint.');if(tool==='clone')assert.deepEqual(pixel(result),[64,128,96,255]);if(['heal','spotHeal','remove'].includes(tool))assert(pixel(result)[0]<255,tool+' must repair the red target with surrounding source content.');if(tool==='dodge')assert(pixel(result,8,8)[0]>64);if(tool==='burn')assert(pixel(result,8,8)[0]<64);if(tool==='sponge'){const color=pixel(result,8,8);assert(Math.max(...color.slice(0,3))-Math.min(...color.slice(0,3))<64);}
 }
}));
test('Connected smart filter families execute and keep a native filter record',{timeout:60000},()=>fixture(async({renderer,store,engine,source})=>{
 for(const [label,settings] of [['Gaussian blur',{}],['Motion blur',{}],['Radial blur',{}],['Surface blur',{}],['Lens blur',{}],['Average',{}],['Unsharp mask',{}],['Smart sharpen',{}],['High pass',{}],['Add noise',{}],['Reduce noise',{}],['Dust and scratches',{}],['Median',{}],['Ripple',{}],['Wave',{}],['Twirl',{angle:45}],['Emboss',{}],['Find edges',{}],['Oil paint',{}],['Mosaic',{}]]){
  const result=await renderer.render({id:'filter-'+label,graph:{source,strokes:[stroke('pencil')],operations:[{label,settings}]}}),record=await store.read('graphs',result.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});const doc=await engine.request('doc.inspect');assert.equal(doc.layers.find(layer=>layer.kind==='Smart Object').smartFilters.length,1,label);await engine.request('doc.close');
 }
}));
test('Model coverage survives native checkpointing and filter masks do not leak into later filters',{timeout:30000},()=>fixture(async({renderer,source})=>{
 const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<32;x++)data.set([255,255,255,255],(y*64+x)*4);const mask='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,data,channels:4})).toString('base64');
 const covered=await renderer.render({id:'model-mask',graph:{source,maskCoverage:mask,pixelLayers:[{strokes:[stroke()]}],operations:[{label:'Gaussian blur',settings:{radius:1}}]}});assert.equal(pixel(covered,10,24)[3],255);assert.equal(pixel(covered,50,24)[3],0);
 const noise={label:'Add noise',settings:{amount:20,distribution:'uniform',monochromatic:true}};
 const result=await renderer.render({id:'masked-filter-stack',graph:{source,strokes:[stroke()],operations:[{label:'Average',settings:{useSelection:true},selection:{source:mask}},noise]}}),reference=await renderer.render({id:'filter-reference',graph:{source,strokes:[stroke()],operations:[noise]}});pixel(result,50,24).forEach((value,i)=>assert(Math.abs(value-pixel(reference,50,24)[i])<=1,'A previous filter mask must not mask the following global filter.'));
}));

test('Editable native vector shapes and paths retain geometry, pixels and exact checkpoints',{timeout:30000},()=>fixture(async({renderer,source,engine,store})=>{
 const rectangle={type:'shape',shape:'rect',name:'Editable rectangle',x:8,y:8,w:24,h:16,fill:'#ff0000',opacity:100};
 const graph={source,vectorLayers:[rectangle]},result=await renderer.render({id:'vector-rectangle',graph});assert.deepEqual(pixel(result,16,16),[255,0,0,255]);assert.deepEqual(pixel(result,2,2),[64,128,96,255]);
 const saved=await store.read('graphs',result.nativeProject.id);await engine.request('doc.open',{path:saved.checkpoint});const doc=await engine.request('doc.inspect'),shape=doc.layers.find(l=>l.name===rectangle.name);assert.equal(shape.kind,'Shape');const info=await engine.request('engine.execute',{command:'shape.info',params:{layer:shape.id}});assert.deepEqual(info.bounds,[8,8,24,16]);assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);const psd=path.join(path.dirname(saved.checkpoint),'editable-shape.psd');const exported=await engine.request('doc.save',{path:psd,format:'psd'});assert.deepEqual(exported.warnings||[],[]);await engine.request('doc.close');await engine.request('doc.open',{path:psd});assert((await engine.request('doc.inspect')).layers.some(l=>l.name===rectangle.name&&l.kind==='Shape'));await engine.request('doc.close');
 const colored=await renderer.render({id:'vector-color',graph:{source,vectorLayers:[{...rectangle,fill:'#225588'}]}});assert.deepEqual(pixel(colored,16,16),[34,85,136,255]);
 const hidden=await renderer.render({id:'hidden-vector',graph:{source,vectorLayers:[{...rectangle,visible:false}]}});assert.deepEqual(pixel(hidden,16,16),[64,128,96,255]);
 const rotated=await renderer.render({id:'rotated-vector',graph:{source,vectorLayers:[{...rectangle,rotation:90}]}});assert.deepEqual(pixel(rotated,20,6),[255,0,0,255]);assert.deepEqual(pixel(rotated,9,9),[64,128,96,255]);
 for(const shape of ['ellipse','triangle','polygon','star','customShape','line','roundedRect']){const out=await renderer.render({id:'vector-'+shape,graph:{source,vectorLayers:[{...rectangle,shape,radius:2}]}});assert.notEqual(out.base64,hidden.base64,shape+' must render native pixels.');}
 const bezierPath={type:'path',name:'Editable curve',x:0,y:0,w:64,h:48,points:[{x:4,y:24},{x:20,y:4},{x:40,y:44},{x:60,y:24}],curved:true,stroke:'#ff0000',strokeWidth:4};
 const curved=await renderer.render({id:'vector-curve',graph:{source,vectorLayers:[bezierPath]}});assert.notEqual(curved.base64,hidden.base64);assert.deepEqual(graph.vectorLayers,[rectangle]);
 const filtered=await renderer.render({id:'filtered-vector',graph:{source,vectorLayers:[rectangle],operations:[{label:'Gaussian blur',settings:{radius:3}}]}});assert.notEqual(filtered.base64,result.base64);
}));

test('Native painting and vector colors match sRGB at every supported working depth',{timeout:30000},()=>fixture(async({renderer,source})=>{
 for(const depth of [8,16,32]){const operations=[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}}];
  const paint=await renderer.render({id:'paint-color-'+depth,graph:{source,operations,strokes:[stroke('pencil',{color:'#225588'})]}});
  const vector=await renderer.render({id:'shape-color-'+depth,graph:{source,operations,vectorLayers:[{type:'shape',shape:'rect',x:24,y:16,w:16,h:16,fill:'#225588'}]}});
  for(const [kind,result] of [['paint',paint],['vector',vector]])pixel(result).forEach((v,i)=>assert(Math.abs(v-[34,85,136,255][i])<=1,kind+' '+depth+'-bit color channel '+i+' was '+v));
 }
}));

test('Native gradient styles retain endpoints, color, selection, opacity and filter ordering',{timeout:30000},()=>fixture(async({renderer,source,engine,store})=>{
 const gradient={tool:'gradient',label:'Gradient',settings:{paintColor:'#225588',dither:false},geometry:{points:[{x:0,y:0},{x:63,y:0}]}},result=await renderer.render({id:'gradient',graph:{source,operations:[gradient]}});
 pixel(result,0,24).forEach((v,i)=>assert(Math.abs(v-[34,85,136,255][i])<=1));pixel(result,63,24).forEach((v,i)=>assert(Math.abs(v-255)<=1));
 const reversed=await renderer.render({id:'reverse-gradient',graph:{source,operations:[{...gradient,settings:{...gradient.settings,reverse:true}}]}});assert.equal(pixel(reversed,0,24)[0],255);
 const hidden=await renderer.render({id:'transparent-gradient',graph:{source,operations:[{...gradient,opacity:0}]}});assert.deepEqual(pixel(hidden),[64,128,96,255]);
 for(const style of ['radial','angle','reflected','diamond']){const out=await renderer.render({id:'gradient-'+style,graph:{source,operations:[{...gradient,settings:{...gradient.settings,style}}]}});assert.notEqual(out.base64,hidden.base64,style);}
 const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<32;x++)data.set([255,255,255,255],(y*64+x)*4);const mask='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,data,channels:4})).toString('base64');
 const clipped=await renderer.render({id:'gradient-selection',graph:{source,operations:[{...gradient,selection:{source:mask}}]}});assert.deepEqual(pixel(clipped,50,24),[64,128,96,255]);
 const filtered=await renderer.render({id:'gradient-filter-stack',graph:{source,operations:[{label:'Average'},gradient,{label:'Gaussian blur',tool:'gradient',settings:{radius:2}}]}});const record=await store.read('graphs',filtered.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,filtered.base64);await engine.request('doc.close');
}));
