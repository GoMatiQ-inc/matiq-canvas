const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{nativeStroke}=require('../../src/native/paint.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set the exact staged native worker before testing the visible tonal Pen pressure control.');
const tools=['blur','sharpen','smudge','dodge','burn','sponge'],points=[{x:16,y:16,pressure:.2},{x:32,y:24,pressure:.7},{x:48,y:32,pressure:1}],settings={hardness:75,flow:70,spacing:10,smoothing:0,strength:50,range:'midtones',exposure:50,protectTones:true,vibrance:true,fingerPainting:false},digest=v=>createHash('sha256').update(v).digest('hex');
function source(){const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<64;x++)data.set([48+(x%7)*25,64+(y%5)*24,48+((x+y)%6)*28,128],(y*64+x)*4);return 'data:image/png;base64,'+Buffer.from(encode({width:64,height:48,channels:4,data})).toString('base64');}
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-tonal-pressure-test-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),execute=(command,params={})=>engine.request('engine.execute',{command,params});try{await run({root,engine,store,renderer,execute});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}}
test('Visible tonal pressure OFF preserves legacy constant input and ON matches pinned pressure pixels at every depth',{timeout:60000},async()=>{
 const replay=[];await fixture(async({root,engine,store,renderer,execute})=>{
  const file=path.join(root,'source.png');await fs.writeFile(file,Buffer.from(source().split(',')[1],'base64'));
  const direct=async(tool,depth,pressure)=>{const opened=await engine.request('doc.open',{path:file});try{
   await engine.request('canvas.convertRgbProfile',{profile:'srgb',depth,intent:'relative',bpc:true});await execute('layer.new.layerFromBackground',{ifPresent:true,select:false});await execute('channel.target',{channel:'composite'});await execute('tools.setBrush',{reset:true});
   if(pressure)await execute('tools.setBrush',{pressureSize:true,pressureOpacity:false,shapeDynamics:{enabled:true,size:{control:'penPressure'}}});
   await execute('paint.'+tool,{points:points.map(p=>[p.x,p.y,pressure?p.pressure:1]),size:16,hardness:75,flow:70,opacity:80,spacing:10,smoothing:0,target:'pixels',strength:50,range:'midtones',exposure:50,protectTones:true,mode:tool==='sponge'?'desaturate':'normal',vibrance:true,fingerPainting:false});
   return (await engine.request('canvas.render',{maxSide:4096})).base64;
  }finally{await execute('tools.setBrush',{reset:true});await engine.request('doc.close',{index:opened.index});}};
  for(const depth of [8,16,32])for(const tool of tools){
   const frames=[];for(const pressure of [false,true]){
    const stroke={tool,points,size:16,opacity:80,settings:{...settings,mode:tool==='sponge'?'desaturate':'normal',pressure}},operation=nativeStroke(stroke,{depth});
    if(!pressure){assert.equal(operation.brushState,undefined,'Keep the legacy native default brush path when pressure is OFF.');assert.deepEqual(operation.params.points.map(p=>p[2]),[1,1,1]);const implicit=structuredClone(stroke);delete implicit.settings.pressure;assert.deepEqual(nativeStroke(implicit,{depth}),operation);}
    else assert.deepEqual(operation.params.points.map(p=>p[2]),[.2,.7,1]);
    const graph={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}}],strokes:[stroke]},before=structuredClone(graph),prior=await execute('brush.get'),result=await renderer.render({id:'tonal-'+tool+'-'+depth+'-'+pressure,graph});
    assert.deepEqual(graph,before);assert.deepEqual(await execute('brush.get'),prior);assert.equal(digest(result.base64),digest(await direct(tool,depth,pressure)),'The actual visible flag must control the native result: '+tool+' '+depth+' '+pressure);
    const pixels=decode(Buffer.from(result.base64,'base64'));for(let i=3;i<pixels.data.length;i+=4)assert.equal(pixels.data[i],128);
    const record=await store.read('graphs',result.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close',{index:opened.index});
    frames.push(result.base64);if(depth===32)replay.push({graph,base64:result.base64});
   }assert.notEqual(digest(frames[0]),digest(frames[1]),tool+' must consume varying pressure only when the control is ON.');
  }
 });await fixture(async({renderer})=>{for(const [i,{graph,base64}]of replay.entries())assert.equal((await renderer.render({id:'fresh-tonal-'+i,graph})).base64,base64);});
});
test('Tonal pressure accepts only explicit bounded pressure while other advanced brushes stay refused',()=>{
 for(const tool of tools){
  const stroke={tool,points,size:16,settings:{...settings,pressure:true}};
  for(const pressure of ['true',1,null])assert.throws(()=>nativeStroke({...stroke,settings:{...settings,pressure}}),/explicit Pen pressure/);
  for(const pressure of [-.1,1.1,NaN,Infinity])assert.throws(()=>nativeStroke({...stroke,points:[{x:16,y:16,pressure}]}),/pen pressure/);
  for(const brush of [{Texture:true},{'Dual brush':true},{'Wet edges':true},{tilt:true},{rotation:true},{'Color dynamics':true},{preset:'Dry bristle'},{pressure:'soft'}])assert.throws(()=>nativeStroke({...stroke,brush}),/Brush studio|basic brush|round brush/);
 }
});

test('Enabling tonal pressure preserves the exact selected region and unselected pixels',{timeout:30000},()=>fixture(async({renderer})=>{
 const mask=new Uint8Array(64*48*4).fill(255);for(let y=0;y<48;y++)for(let x=32;x<64;x++)mask[(y*64+x)*4+3]=0;
 const selectionSource='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,channels:4,data:mask})).toString('base64'),base={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:'8-bit'}}]},baseline=decode(Buffer.from((await renderer.render({id:'tonal-selected-source',graph:base})).base64,'base64'));
 for(const tool of tools){
  const graph={...base,strokes:[{tool,points,size:16,opacity:80,settings:{...settings,mode:tool==='sponge'?'desaturate':'normal',pressure:true},selectionSource,selectionWidth:64,selectionHeight:48}]},before=structuredClone(graph),actual=decode(Buffer.from((await renderer.render({id:'selected-'+tool,graph})).base64,'base64'));assert.deepEqual(graph,before);let changed=0;
  for(let y=0;y<48;y++)for(let x=0;x<64;x++){const i=(y*64+x)*4;if(x>=32)assert.deepEqual([...actual.data.slice(i,i+4)],[...baseline.data.slice(i,i+4)],'Pen pressure must not deselect or paint beyond its retained region: '+tool);else if(actual.data.slice(i,i+4).some((v,k)=>v!==baseline.data[i+k]))changed++;}
  assert(changed>0,tool+' must still edit selected pixels with pressure enabled.');
 }
}));
