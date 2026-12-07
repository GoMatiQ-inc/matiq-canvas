const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify edited native color sampling.');
test('Edited color samples reuse native size/layer averaging and preserve originals, working values and session',{timeout:45000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-color-sample-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});
 const data=new Uint8Array(16*12*4);for(let i=0;i<data.length;i+=4)data.set([0,0,255,255],i);
 const source='data:image/png;base64,'+Buffer.from(encode({width:16,height:12,channels:4,data})).toString('base64'),shape={id:'red',name:'Sample edited foreground',type:'shape',shape:'rect',x:0,y:0,w:8,h:12,fill:'#ff0000'},original={source,vectorLayers:[shape],operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:'8-bit'}}]};
 const close=(a,b,epsilon=1/255)=>a.forEach((value,i)=>assert(Math.abs(value-b[i])<=epsilon,JSON.stringify([a,b])));
 try{
  await engine.request('doc.new',{width:7,height:5});const before=await engine.request('session.list'),main=await engine.request('canvas.render',{maxSide:32});
  const sample=(graph,x,y,size=1,which='all layers',target={kind:'base'})=>renderer.render({id:'sample-only',graph,preview:true,colorSample:{x,y,size,sample:which,target}});
  close((await sample(original,7,6)).rgba,[1,0,0,1]);close((await sample(original,7,6,3)).rgba,[2/3,0,1/3,1]);
  close((await sample(original,7,6,1,'current layer')).rgba,[0,0,1,1]);
  close((await sample(original,7,6,1,'current layer',{kind:'vector',id:'red'})).rgba,[1,0,0,1]);
  close((await sample({...original,crop:{x:8,y:2,w:8,h:8}},8,6,3)).rgba,[0,0,1,1]);
  close((await sample({...original,opacity:25},3,6)).rgba,[1,0,0,0.25]);
  assert.equal(await store.read('graphs','sample-only'),null);assert.equal(original.source,source);
  for(const [point,size,which] of [[[-1,0],1,'all layers'],[[0,0],2,'all layers'],[[0,0],1,'unknown']])await assert.rejects(sample(original,...point,size,which),/Sample|sample/);
  for(const profile of ['sRGB','Display P3','Adobe RGB','ProPhoto RGB'])for(const depth of ['8-bit','16-bit','32-bit float']){
   const graph={...original,operations:[{label:'Image color and depth',settings:{model:'RGB',profile,depth}}]},result=await sample(graph,3,6);
   close(result.srgb,[1,0,0,1],2/255);assert.equal(result.depth,Number(depth.split('-')[0]));assert(result.rgba.every(Number.isFinite));
  }
  assert.deepEqual(await engine.request('session.list'),before);assert.equal((await engine.request('canvas.render',{maxSide:32})).base64,main.base64);
  await engine.request('doc.close');
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});
