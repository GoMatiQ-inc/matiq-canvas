const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto'),{encode,decode}=require('fast-png');
const {GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{PhotoEngine}=require('../../src/native/photo.cjs'),{nativeStroke}=require('../../src/native/paint.cjs'),{brushPresetDefaults,nativeBrushPreset}=require('../../src/photo-brush-presets.mjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set the exact staged native worker before testing retained retouch brush presets.');
const digest=v=>createHash('sha256').update(v).digest('hex'),points=[{x:24,y:16,pressure:.2},{x:40,y:24,pressure:.7},{x:52,y:32,pressure:1}],settings={pressure:true,hardness:75,flow:70,spacing:10,smoothing:0,sample:'current layer',aligned:true};
function source(){const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<64;x++)data.set([48+(x%7)*25,64+(y%5)*24,48+((x+y)%6)*28,255],(y*64+x)*4);return 'data:image/png;base64,'+Buffer.from(encode({width:64,height:48,channels:4,data})).toString('base64');}
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-retouch-presets-')),engine=new PhotoEngine({binary,root}),execute=(command,params={})=>engine.request('engine.execute',{command,params}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{await run({root,engine,execute,store,renderer});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}}
test('Clone and Healing consume exact pinned preset tips, wet/texture/dynamics and pen pressure',{timeout:60000},()=>fixture(async({root,engine,execute,renderer,store})=>{
 const file=path.join(root,'source.png');await fs.writeFile(file,Buffer.from(source().split(',')[1],'base64'));const presets=(await execute('brush.presets.list',{full:true})).presets;
 const render=async(tool,name,depth,full,constant=false)=>{const opened=await engine.request('doc.open',{path:file});try{
  await engine.request('canvas.convertRgbProfile',{profile:'srgb',depth,intent:'relative',bpc:true});await execute('layer.new.layerFromBackground',{ifPresent:true,select:false});await execute('channel.target',{channel:'composite'});await execute('tools.setBrush',{reset:true});
  const baseline=(await engine.request('canvas.render',{maxSide:4096})).base64,preset=nativeBrushPreset(name),brush=nativeStroke({tool:'brush',points:constant?points.map(p=>({...p,pressure:1})):points,size:24,opacity:80,settings,brush:brushPresetDefaults(name)},{depth}).params;
  if(full)await execute('tools.setBrush',presets.find(p=>p.name===preset).brush);else await execute('tools.setBrush',{preset});await execute('tools.setBrush',{brush:brush.brush});
  await execute(tool==='clone'?'paint.cloneStamp':'paint.healingBrush',{points:brush.points,size:24,hardness:75,flow:70,opacity:80,spacing:10,smoothing:0,target:'pixels',source:[6,8],aligned:true,sampleLayer:'current'});
  const result=(await engine.request('canvas.render',{maxSide:4096})).base64;assert.notEqual(digest(result),digest(baseline),tool+' '+name+' must change real source pixels.');return result;
 }finally{await execute('tools.setBrush',{reset:true});await engine.request('doc.close',{index:opened.index});}};
 for(const depth of [8,16,32])for(const tool of ['clone','heal'])for(const name of ['Dry bristle','Watercolor Wet Edges','Watercolor Wash','Canvas Texture']){
  const named=await render(tool,name,depth,false),raw=await render(tool,name,depth,true);assert.equal(digest(named),digest(raw),'Exact preset selection must equal its full pinned native BrushSettings: '+tool+' '+name+' '+depth);assert.equal(digest(await render(tool,name,depth,false)),digest(named),'Retouch preset replay must be deterministic.');
  if(depth===8)assert.notEqual(digest(await render(tool,name,depth,true,true)),digest(named),'Retouch must consume the actual recorded pressure.');
  const graph={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}}],strokes:[{tool,points,size:24,opacity:80,source:{x:6,y:8},settings,brush:brushPresetDefaults(name)}]},before=structuredClone(graph),prior=await execute('brush.get'),result=await renderer.render({id:'retouch-preset-'+tool+'-'+name+'-'+depth,graph});
  assert.deepEqual(graph,before);assert.deepEqual(await execute('brush.get'),prior);assert.equal(digest(result.base64),digest(raw),'Retained retouch must match the original native preset kernel: '+tool+' '+name+' '+depth);
  const record=await store.read('graphs',result.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close',{index:opened.index});
 }
}));

test('Named Clone and Healing wrap immutable sampling without bypassing its source',{timeout:60000},()=>fixture(async({root,engine,execute,renderer,store})=>{
 const replay=[];for(const [depth,label]of [[8,'8-bit'],[32,'32-bit float']])for(const tool of ['clone','heal'])for(const name of ['Dry bristle','Canvas Texture']){
  const base={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:label}}]},saved=await renderer.captureSampling({id:'frozen-'+depth+'-'+tool+'-'+name,graph:base,target:{kind:'base'},sample:'current layer'}),record=await store.read('history',saved.id),immutable=await fs.readFile(record.checkpoint),ink={tool:'pencil',points:[{x:6,y:8}],size:16,color:'#ff00ff',settings:{hardness:100}},beforeGraph={...base,strokes:[ink]},destination=await renderer.render({id:'destination-'+depth+'-'+tool+'-'+name,graph:beforeGraph}),checkpoint=await store.read('graphs',destination.nativeProject.id);
  const stroke={tool,points,size:24,opacity:80,source:{x:6,y:8},settings,brush:brushPresetDefaults(name),sampleSource:{id:saved.id}},graph={...base,strokes:[ink,stroke]},original=structuredClone(graph);
  // Build an independent pinned native sampling scene: original source below an invisible
  // copy of the current destination. The actual retouch command samples all visible sources.
  const sourceDoc=await engine.request('doc.open',{path:record.checkpoint}),destinationDoc=await engine.request('doc.open',{path:checkpoint.checkpoint});
  const destinationLayer=(await engine.request('doc.inspect')).layers[0].id,copy=await execute('layer.copyToDocument',{source:destinationDoc.index,document:sourceDoc.index,layers:[destinationLayer],offset:[0,0]}),target=copy.layers[0];
  await engine.request('doc.close',{index:destinationDoc.index});let expected;
  try{
   await execute('layer.setProps',{layer:target,opacity:0});await execute('layer.select',{layer:target});
   const preset=(await execute('brush.presets.list',{full:true})).presets.find(p=>p.name===nativeBrushPreset(name));await execute('tools.setBrush',{reset:true});await execute('tools.setBrush',preset.brush);
   const patch=nativeStroke({...stroke,tool:'brush',sampleSource:undefined},{depth}).params.brush;await execute('tools.setBrush',{brush:patch});
   await execute(tool==='clone'?'paint.cloneStamp':'paint.healingBrush',{points:points.map(p=>[p.x,p.y,p.pressure]),size:24,hardness:75,flow:70,opacity:80,spacing:10,smoothing:0,target:'pixels',layer:target,source:[6,8],aligned:true,sampleLayer:'all',sampleAllLayers:true});
   await execute('layer.setProps',{layer:target,opacity:1});expected=(await engine.request('canvas.render',{maxSide:4096})).base64;
  }finally{await execute('tools.setBrush',{reset:true});await engine.request('doc.close',{index:sourceDoc.index});}
  const request=engine.request.bind(engine);let sampled=0;engine.request=async(method,params,...rest)=>{if(method==='canvas.retouchStroke'){sampled++;assert.equal(params.path,record.checkpoint);assert.equal(params.scope,'current layer');}return request(method,params,...rest);};let result;
  try{result=await renderer.render({id:'retained-'+depth+'-'+tool+'-'+name,graph});}finally{engine.request=request;}
  assert.equal(sampled,1,'Named brush state must wrap, rather than bypass, the retained sampling route.');assert.deepEqual(graph,original);assert.equal(digest(result.base64),digest(expected),'Retained sampling must equal the independent native source/destination scene.');assert.deepEqual(await fs.readFile(record.checkpoint),immutable);
  replay.push({graph,base64:result.base64});const current=structuredClone(graph);delete current.strokes[1].sampleSource;assert.notEqual(digest((await renderer.render({id:'current-'+depth+'-'+tool+'-'+name,graph:current})).base64),digest(result.base64),'Frozen sampling must not silently substitute the subsequently painted source.');
 }
 await engine.dispose();const fresh=new PhotoEngine({binary,root});try{const retained=new GraphRenderer({engine:fresh,root,store});for(const [i,{graph,base64}]of replay.entries())assert.equal((await retained.render({id:'fresh-retouch-'+i,graph})).base64,base64,'A fresh worker restores both exact brush identity and immutable sampling resources.');}finally{const pid=fresh.child?.pid;await fresh.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}
}));

test('Clone and Healing coverage options affect pixels while unsupported pose/color settings refuse',{timeout:45000},()=>fixture(async({renderer})=>{
 const variants=[{}, {Texture:true,'Texture depth':100},{'Dual brush':true},{Scattering:true,'Scatter distance':50,count:3},{'Shape dynamics':true,'Size jitter':30},{Transfer:true,'Opacity jitter':40},{'Wet edges':true},{pressure:'soft'}];
 for(const tool of ['clone','heal']){
  const frames=[];for(const [i,brush]of variants.entries()){const graph={source:source(),strokes:[{tool,points,size:24,opacity:80,source:{x:6,y:8},settings,brush}]},before=structuredClone(graph),result=await renderer.render({id:'coverage-'+tool+'-'+i,graph});assert.deepEqual(graph,before);frames.push(digest(result.base64));if(i)assert.notEqual(frames[i],frames[0],tool+' must render recorded '+JSON.stringify(brush)+' coverage rather than silently ignoring it.');}
  for(const brush of [{tilt:true},{rotation:true},{'Color dynamics':true}])assert.throws(()=>nativeStroke({tool,points,size:24,source:{x:6,y:8},settings,brush}),/tilt|rotation|foreground color/);
 }
 for(const tool of ['artHistoryBrush','blur','sharpen','smudge','dodge','burn','sponge','spotHeal','remove'])assert.throws(()=>nativeStroke({tool,points,size:24,settings,brush:brushPresetDefaults('Canvas Texture')}),/basic brush|does not consume/,'Keep the unproved '+tool+' preset refusal explicit.');
}));
