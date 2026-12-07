const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{createStore}=require('../../src/native/store.cjs'),{NativeFiles}=require('../../src/native/files.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Choose the exact bounded display transport candidate.');
test('High entropy 2k native PNG crosses control response limit through exact owned chunks',{timeout:90000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-preview-chunk-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),files=new NativeFiles({engine,root,store});
 try{
  const width=2048,height=2048,data=new Uint8Array(width*height*4);let state=19;
  for(let i=0;i<data.length;i+=4){for(let c=0;c<3;c++){state^=state<<13;state^=state>>>17;state^=state<<5;data[i+c]=state&255;}data[i+3]=255;}
  const source=path.join(root,'actual-noise.png');await fs.writeFile(source,encode({width,height,data,channels:4,depth:8}));
  await engine.request('doc.new',{width:7,height:5,name:'Preserve user session'});const main=await engine.request('session.list');
  const opened=await engine.request('canvas.openImage',{path:source});const active=await engine.request('session.list');
  await assert.rejects(engine.requestRaw('canvas.render',{maxSide:2048,mode:'cpu'}),/response exceeds 8388608 bytes/);
  assert.equal(engine.failure,null);assert.deepEqual(await engine.request('session.list'),active);
  const raw=engine.requestRaw.bind(engine),calls=[];engine.requestRaw=async(method,params)=>{const result=await raw(method,params);if(['canvas.beginPreview','canvas.previewChunk','canvas.finishPreview'].includes(method)){calls.push(method);assert.ok(Buffer.byteLength(JSON.stringify(result))<8*1024*1024);}return result;};
  const preview=await engine.request('canvas.render',{maxSide:2048}),pixels=decode(Buffer.from(preview.base64,'base64'));
  assert.deepEqual(pixels.data,data);assert.ok(preview.base64.length>8*1024*1024);assert.equal(preview.width,width);assert.equal(preview.height,height);assert.deepEqual(preview.previewGeometry.previewSize,[width,height]);assert.equal(engine.previewLease,null);assert.ok(calls.filter(m=>m==='canvas.previewChunk').length>1);assert.equal(calls.at(-1),'canvas.finishPreview');assert.deepEqual(await engine.request('session.list'),active);
  await engine.request('canvas.closeOwnedDocument',{index:opened.index,identity:opened.identity});await engine.request('canvas.activateOwnedDocument',{index:0,identity:main.documents[0].identity,expectedActiveIdentity:main.documents[0].identity});
  const record=await files.import(source);assert.equal(record.width,width);assert.equal(record.height,height);assert.deepEqual(decode(Buffer.from(record.preview.base64,'base64')).data,data);assert.deepEqual(await engine.request('session.list'),main);assert.equal(engine.previewLease,null);
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
});
test('Actual admitted 12MP16-bit noise import preserves exact 2k frame and linear-light area pixels',{timeout:120000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-preview-noise16-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),files=new NativeFiles({engine,root,store});
 try{
  const width=4096,height=3072,data=new Uint16Array(width*height*4);let state=0x12345678;
  for(let i=0;i<data.length;i+=4){for(let c=0;c<3;c++){state^=state<<13;state^=state>>>17;state^=state<<5;data[i+c]=state&65535;}data[i+3]=65535;}
  const source=path.join(root,'noise16.png');await fs.writeFile(source,encode({width,height,data,channels:4,depth:16}));
  await engine.request('doc.new',{width:7,height:5,name:'Retain main'});const before=await engine.request('session.list');
  const imported=await files.import(source),png=decode(Buffer.from(imported.preview.base64,'base64'));
  assert.equal(imported.depth,16);assert.equal(imported.width,width);assert.equal(imported.height,height);assert.equal(png.width,2048);assert.equal(png.height,1536);assert.ok(imported.preview.base64.length>8*1024*1024);
  assert.deepEqual(imported.preview.previewGeometry,{version:1,canvasSize:[width,height],sourceBounds:[0,0,width,height],previewSize:[2048,1536],scale:[0.5,0.5]});
  const linear=new Float64Array(65536);for(let i=0;i<linear.length;i++){const v=i/65535;linear[i]=v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4;}
  const display=v=>Math.round(255*(v<=0.0031308?12.92*v:1.055*v**(1/2.4)-0.055));let maximum=0;
  for(let y=0;y<1536;y++)for(let x=0;x<2048;x++){const a=((y*2)*width+x*2)*4,b=a+width*4,p=(y*2048+x)*4;for(let c=0;c<3;c++){const expected=display((linear[data[a+c]]+linear[data[a+4+c]]+linear[data[b+c]]+linear[data[b+4+c]])/4);maximum=Math.max(maximum,Math.abs(png.data[p+c]-expected));}assert.equal(png.data[p+3],255);}
  assert.ok(maximum<=1,'Preserve every independent linear-light 2×2 area sample within one output quantization unit; actual '+maximum);
  assert.deepEqual(await engine.request('session.list'),before);assert.equal(engine.previewLease,null);console.log(JSON.stringify({sourceBytes:(await fs.stat(source)).size,previewEncodedBytes:Buffer.from(imported.preview.base64,'base64').length,maximumAreaError:maximum}));
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
});
test('Actual cancellation drops a held preview lease only after its own worker exits',{timeout:15000},async()=>{
 const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),{once}=require('node:events');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-preview-cancel-')),main=new PhotoEngine({binary,root});let release,enteredResolve;
 const entered=new Promise(resolve=>{enteredResolve=resolve;}),jobs=new PhotoGraphJobs({createEngine:()=>{
  const engine=new PhotoEngine({binary,root}),raw=engine.requestRaw.bind(engine);
  engine.requestRaw=async(method,params)=>{const result=await raw(method,params);if(method==='canvas.beginPreview'){enteredResolve();await new Promise(resolve=>{release=resolve;});}return result;};return engine;
 }});
 try{
  await main.request('doc.new',{width:7,height:5,name:'Unrelated main'});const before=await main.request('session.list'),token=jobs.register();
  const work=jobs.run(token,async()=>{await jobs.engine.request('doc.new',{width:256,height:256});return jobs.engine.request('canvas.render',{maxSide:256});}),rejected=assert.rejects(work,error=>error.name==='AbortError');
  await entered;const native=jobs.native,child=native.child,pid=child.pid,closed=once(child,'close'),cancel=jobs.cancel(token);
  await closed;assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');release();await rejected;assert.deepEqual(await cancel,{requested:true});assert.equal(native.previewLease,null);assert.equal(jobs.busy,false);assert.deepEqual(await main.request('session.list'),before);
 }finally{release?.();await jobs.dispose();const pid=main.child?.pid;await main.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
});
