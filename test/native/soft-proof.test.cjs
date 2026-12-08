const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify native display-only soft proofing.');
test('Coated CMYK proof changes display while retaining working pixels, alpha, saved output and session',{timeout:60000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-soft-proof-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),colors=[[255,0,0],[0,255,0],[0,0,255],[255,255,255],[0,0,0],[0,255,255],[255,0,255],[255,255,0]],data=new Uint8Array(64*32*4);
 for(let y=0;y<32;y++)for(let x=0;x<64;x++)data.set([...colors[Math.floor(x/8)],y<16?255:128],(y*64+x)*4);
 const source='data:image/png;base64,'+Buffer.from(encode({width:64,height:32,channels:4,data})).toString('base64');
 try{
  await engine.request('doc.new',{width:7,height:5});const main=await engine.request('session.list');
  for(const profile of ['sRGB','Display P3','Adobe RGB','ProPhoto RGB'])for(const depth of ['8-bit','16-bit','32-bit float']){
   const graph=proof=>({source,operations:[{label:'Image color and depth',settings:{model:'RGB',profile,depth,proof}}]}),id=profile+'-'+depth;
   const off=await renderer.render({id,graph:graph(false),preview:true}),on=await renderer.render({id,graph:graph(true),preview:true}),a=decode(Buffer.from(off.base64,'base64')),b=decode(Buffer.from(on.base64,'base64'));
   assert.equal(off.proof,undefined);assert.equal(on.proof.enabled,true);assert.equal(on.proof.target,'coated-cmyk');assert.equal(on.sourceHash,off.sourceHash);
   let changed=0;for(let i=0;i<a.data.length;i++){if(i%4===3)assert.equal(b.data[i],a.data[i],'Proof keeps exact display alpha.');else if(a.data[i]!==b.data[i])changed++;}assert(changed>0,profile+' '+depth+' should show the proof transform.');
   const saved=await renderer.render({id,graph:graph(true)});assert.equal(saved.base64,off.base64,'Photo Apply and export retain unproofed working data.');
   const record=await store.read('graphs',saved.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});const reopened=await engine.request('canvas.render',{maxSide:2048});assert.equal(reopened.base64,off.base64,'Native reopening does not burn the display proof into pixels.');
   if(profile==='sRGB'&&depth==='32-bit float'){
    const cpu=await engine.request('canvas.render',{maxSide:2048,proof:true,mode:'cpu'}),gpu=await engine.request('canvas.render',{maxSide:2048,proof:true,mode:'auto'});assert.equal(gpu.rendering.backend,'gpu');const c=decode(Buffer.from(cpu.base64,'base64')),g=decode(Buffer.from(gpu.base64,'base64'));for(let i=0;i<c.data.length;i++)assert(Math.abs(c.data[i]-g.data[i])<=3,'CPU/GPU proof display channel '+i);
    await assert.rejects(engine.request('canvas.render',{proof:'yes'}),/explicit.*proof/);await assert.rejects(engine.request('canvas.render',{proof:true,matte:'white',jpeg:{quality:90}}),/display preview/);
   }
   await engine.request('doc.close');
  }
  assert.deepEqual(await engine.request('session.list'),main);await engine.request('doc.close');
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});
