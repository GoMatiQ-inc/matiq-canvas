// Comparative Linux performance qualification, separate from portable native conformance.
// Baseline public source: c7cbce7d87f7f8e4d3cd6a25d94ef61f7ec194be (pre-streaming0d6efa behavior).
// Build that revision in a separately owned checkout without changing the active source.
// Run under the host storage guard and finite timeout with CANVAS_NATIVE_ENGINE=current,
// CANVAS_NATIVE_BASELINE=baseline, then node --test test/performance/streamed-psd-import.test.cjs.
if(process.platform!=='linux')throw Error('Run the comparative worker high-water memory qualification on Linux; no substitute or passing skip is provided.');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{nativeLayers}=require('../../src/native/files.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE,baseline=process.env.CANVAS_NATIVE_BASELINE;
if(!binary||!baseline)throw Error('Set CANVAS_NATIVE_ENGINE and CANVAS_NATIVE_BASELINE to compare actual capability-owned PSD import memory.');
const hash=async file=>{const input=await fs.open(file,'r');try{const h=createHash('sha256'),buffer=Buffer.alloc(65536);for(;;){const {bytesRead}=await input.read(buffer,0,buffer.length,null);if(!bytesRead)return h.digest('hex');h.update(buffer.subarray(0,bytesRead));}}finally{await input.close();}};
const highWater=async pid=>{const text=await fs.readFile('/proc/'+pid+'/status','utf8'),value=text.match(/^VmHWM:\s+(\d+) kB$/m);assert(value,'Read the actual owned Linux worker high-water mark');return Number(value[1])*1024;};
async function sourceHandlesAbsent(pid,file){for(const item of await fs.readdir('/proc/'+pid+'/fd')){let target;try{target=await fs.readlink('/proc/'+pid+'/fd/'+item);}catch(e){if(e.code==='ENOENT')continue;throw e;}assert(target!==file&&target!==file+' (deleted)','Close the exact imported file descriptor before publication');}}
test('Capability-owned PSD streaming removes full encoded copies while preserving main session and immutable source',{timeout:90000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-streamed-psd-')),source=path.join(root,'padded-layered.psd'),engines=[];
 try{
  const seed=new PhotoEngine({binary:baseline,root});engines.push(seed);
  await seed.request('doc.new',{width:64,height:48,mode:'rgb',depth:8,background:'transparent'});
  await seed.request('engine.execute',{command:'layer.new.layer',params:{name:'Retained source paint'}});
  await seed.request('engine.execute',{command:'paint.stroke',params:{points:[[32,24]],size:16,hardness:1,color:'#ff0000'}});
  await seed.request('doc.save',{path:source,format:'psd'});await seed.request('doc.close');
  const seedPid=seed.child.pid;await seed.dispose();assert.throws(()=>process.kill(seedPid,0),e=>e.code==='ESRCH');
  await fs.truncate(source,96*1024*1024);const expectedHash=await hash(source),results=[];
  for(const [label,executable]of [['baseline',baseline],['candidate',binary]]){
   const home=path.join(root,label);await fs.mkdir(home);const engine=new PhotoEngine({binary:executable,root:home});engines.push(engine);
   await engine.request('doc.new',{width:7,height:5,mode:'rgb',depth:32,background:'transparent'});
   const session=await engine.request('session.list'),main=await engine.request('canvas.render',{mode:'cpu',maxSide:4096}),before=await highWater(engine.child.pid);
   const original=path.join(home,'original.psd');await fs.copyFile(source,original);
   const opened=await engine.request('canvas.openImage',{path:original}),info=await engine.request('doc.inspect'),profile=await engine.request('canvas.rgbWorkingProfile');
   await engine.request('canvas.convertRgbProfile',{profile:'srgb',depth:32,intent:'relative',bpc:true});
   const preview=await engine.request('canvas.render',{maxSide:4096});await engine.request('doc.close',{index:opened.index});
   const imported={...opened,depth:info.depth,layers:nativeLayers(info.layers),workingProfile:profile.profile,preview},after=await highWater(engine.child.pid),record={original};
   assert.equal(imported.width,64);assert.equal(imported.height,48);assert(imported.layers.some(row=>row.name==='Retained source paint'));assert.equal(await hash(record.original),expectedHash);
   assert.deepEqual(await engine.request('session.list'),session);assert.equal((await engine.request('canvas.render',{mode:'cpu',maxSide:4096})).base64,main.base64);
   await sourceHandlesAbsent(engine.child.pid,record.original);await sourceHandlesAbsent(engine.child.pid,source);
   results.push({label,before,after,increase:after-before,preview:imported.preview.base64,depth:imported.depth,warnings:imported.warnings,workingProfile:imported.workingProfile,layers:imported.layers.map(row=>({name:row.name,kind:row.kind,depth:row.depth}))});
   const pid=engine.child.pid;await engine.dispose();assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');
  }
  assert.equal(results[1].preview,results[0].preview);assert.equal(results[1].depth,results[0].depth);assert.deepEqual(results[1].warnings,results[0].warnings);assert.deepEqual(results[1].workingProfile,results[0].workingProfile);assert.deepEqual(results[1].layers,results[0].layers);assert.equal(await hash(source),expectedHash);
  assert(results[0].after-results[1].after>64*1024*1024,'Remove at least 64 MiB of actual worker high-water memory for the same 96 MiB layered PSD: '+JSON.stringify(results.map(({preview,...row})=>row)));
  console.log('Actual source/worker memory proof: '+JSON.stringify(results.map(({preview,...row})=>row)));
 }finally{
  for(const engine of engines){const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');
 }
});
