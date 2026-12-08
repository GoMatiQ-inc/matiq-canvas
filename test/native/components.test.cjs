const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{nativeStroke,nativeMaskStroke}=require('../../src/native/paint.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify actual component painting.');
const data=new Uint8Array(32*24*4);for(let i=0;i<data.length;i+=4)data.set([64,128,96,255],i);
data[(12*32+16)*4+3]=128;
const source='data:image/png;base64,'+Buffer.from(encode({width:32,height:24,channels:4,data})).toString('base64'),stroke=(component,tool='pencil')=>({id:'component-stroke',component,tool,points:[{x:16,y:12}],size:8,color:'#ffffff',settings:{hardness:100}});
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-components-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{await run({root,engine,store,renderer});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
test('Component targets reject malformed names, unsupported tools and mask redirection',()=>{
 for(const value of ['constructor','rgb','Red',null,0,[]])assert.throws(()=>nativeStroke(stroke(value)),/Choose/);
 for(const tool of ['clone','heal','mixerBrush','redEye','historyBrush'])assert.throws(()=>nativeStroke(stroke('red',tool)),/RGB composite/);
 assert.throws(()=>nativeMaskStroke({...stroke('red'),target:'mask'}),/layer masks/);
 assert.deepEqual(nativeStroke(stroke('green')).params.target,{color:1});assert.equal(nativeStroke(stroke(undefined)).params.target,'pixels');
});
test('Native component Brush/Pencil/Eraser preserve every unselected plane and alpha at 8/16/float depth',{timeout:60000},()=>fixture(async({renderer,engine,store})=>{
 for(const depth of [8,16,32]){
 const operations=[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}}],snapshot=await renderer.capture({id:'component-baseline-'+depth,graph:{source,nativeWidth:32,nativeHeight:24,operations},name:'Component baseline'}),baseline=await store.read('history',snapshot.id),base=await engine.request('doc.open',{path:baseline.checkpoint}),sample=()=>engine.request('engine.execute',{command:'document.sampleColor',params:{x:16,y:12,size:'point',sampleLayer:'current'}}),beforeNative=await sample();await engine.request('doc.close',{index:base.index});
 for(const tool of ['brush','pencil','erase'])for(const [component,index]of ['red','green','blue'].entries().map(([i,c])=>[c,i])){
  const graph={source,nativeWidth:32,nativeHeight:24,strokes:[stroke(component,tool)],operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}}]},result=await renderer.render({id:'component-'+depth+'-'+tool+'-'+component,graph}),pixels=decode(Buffer.from(result.base64,'base64')).data,point=(12*32+16)*4,expected=[64,128,96,data[point+3]];expected[index]=255; // Component Eraser paints the retained white background swatch, not image alpha.
  assert.deepEqual(Array.from(pixels.subarray(point,point+4)),expected,depth+' '+tool+' '+component);
  for(let i=0;i<pixels.length;i++)if(i%4!==index)assert.equal(pixels[i],data[i],'Keep unselected components and alpha byte-identical across the full image.');
  const record=await store.read('graphs',result.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('doc.inspect')).depth,depth);const afterNative=await sample();for(let k=0;k<4;k++)if(k!==index)assert.equal(afterNative[k],beforeNative[k],'Preserve actual native samples, not only their 8-bit preview.');const reopened=await engine.request('canvas.render',{maxSide:4096});assert.equal(Buffer.compare(Buffer.from(decode(Buffer.from(reopened.base64,'base64')).data),Buffer.from(pixels)),0);await engine.request('doc.close',{index:opened.index});
 }}
}));
test('Component strokes retain pixel-layer targets and selection clipping after native import',{timeout:20000},()=>fixture(async({root,renderer,engine,store})=>{
 const at=(result,x,y)=>{const p=decode(Buffer.from(result.base64,'base64'));return [...p.data.slice((y*p.width+x)*4,(y*p.width+x)*4+4)];},mask=new Uint8Array(32*24*4);
 for(let y=0;y<24;y++)for(let x=0;x<16;x++)mask.set([255,255,255,255],(y*32+x)*4);
 const selectionSource='data:image/png;base64,'+Buffer.from(encode({width:32,height:24,channels:4,data:mask})).toString('base64');
 const paint={...stroke('red'),points:[{x:8,y:8},{x:24,y:8}],selectionSource,selectionWidth:32,selectionHeight:24};
 const seeded={id:'retained',name:'Component destination',strokes:[{...stroke(undefined),points:[{x:16,y:8}],size:32,color:'#408060'}]};
 const baseline=await renderer.render({id:'component-target-baseline',graph:{source,pixelLayers:[seeded]}});
 const edited=await renderer.render({id:'component-target-owned',graph:{source,pixelLayers:[{...seeded,strokes:[...seeded.strokes,paint]}]}});
 assert.deepEqual(at(edited,8,8),[255,128,96,255]);assert.deepEqual(at(edited,24,8),at(baseline,24,8),'The saved selection must clip component painting.');
 const saved=await store.read('graphs',baseline.nativeProject.id),{NativeFiles}=require('../../src/native/files.cjs'),files=new NativeFiles({engine,root,store}),imported=await files.import(saved.checkpoint);await files.accept(imported.nativeSource.id);
 const target=imported.layers.find(layer=>layer.name===seeded.name),other=imported.layers.find(layer=>layer.id!==target.id);assert(target&&other);
 const graph={source:'data:'+imported.preview.mime+';base64,'+imported.preview.base64,nativeSource:imported.nativeSource,nativeTarget:other.id,strokes:[{...paint,nativeLayer:target.id}]};
 const first=await renderer.render({id:'component-imported-target',graph});assert.equal(first.base64,edited.base64,'Imported component paint must use its retained layer rather than current focus.');
 const second=await renderer.render({id:'component-imported-focus',graph:{...graph,nativeTarget:target.id}});assert.equal(second.base64,first.base64);
}));
test('Component tonal and detail tools match their RGB operation while preserving untouched samples',{timeout:60000},()=>fixture(async({renderer,engine,store})=>{
 const data=new Uint8Array(32*24*4);for(let y=0;y<24;y++)for(let x=0;x<32;x++)data.set([(x%4)*48+48,(y%4)*40+48,((x+y)%4)*48+48,128],(y*32+x)*4);
 const source='data:image/png;base64,'+Buffer.from(encode({width:32,height:24,channels:4,data})).toString('base64');
 for(const depth of [8,16,32]){
  const operations=[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}}],base=await renderer.render({id:'tonal-base-'+depth,graph:{source,operations}}),original=decode(Buffer.from(base.base64,'base64')).data;
  for(const tool of ['blur','sharpen','smudge','dodge','burn','sponge']){
   const normal={tool:'brush',variant:tool,points:[{x:12,y:12},{x:20,y:12}],size:12,settings:{hardness:100,strength:80,exposure:80,range:'midtones'}},rgb=await renderer.render({id:'tonal-rgb-'+depth+'-'+tool,graph:{source,operations,strokes:[normal]}}),expected=decode(Buffer.from(rgb.base64,'base64')).data;
   for(const [index,component]of ['red','green','blue'].entries()){
    const output=await renderer.render({id:'tonal-component-'+depth+'-'+tool+'-'+component,graph:{source,operations,strokes:[{...normal,component}]}}),pixels=decode(Buffer.from(output.base64,'base64')).data;
    for(let k=0;k<pixels.length;k++)assert.equal(pixels[k],k%4===index?expected[k]:original[k],depth+' '+tool+' '+component+' sample '+k);
    const record=await store.read('graphs',output.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('doc.inspect')).depth,depth);const after=await engine.request('engine.execute',{command:'document.sampleColor',params:{x:16,y:12,size:'point',sampleLayer:'current'}});await engine.request('doc.close',{index:opened.index});
    const beforeRecord=await store.read('graphs',base.nativeProject.id),beforeOpened=await engine.request('doc.open',{path:beforeRecord.checkpoint}),before=await engine.request('engine.execute',{command:'document.sampleColor',params:{x:16,y:12,size:'point',sampleLayer:'current'}});for(let k=0;k<4;k++)if(k!==index)assert.equal(after[k],before[k],'Preserve unselected native samples at the working depth.');await engine.request('doc.close',{index:beforeOpened.index});
   }
   assert(expected.some((value,k)=>k%4<3&&value!==original[k]),'The '+tool+' fixture must exercise a real RGB pixel change.');
  }
 }
}));
