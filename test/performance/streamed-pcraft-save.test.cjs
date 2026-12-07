// Comparative Linux worker-memory qualification, separate from portable conformance.
// Baseline public source: e90304bc7348ecaf4c0985e7d738d7e8835fafe8 (byte-buffer native save).
// Use the storage guard and finite timeout; set CANVAS_NATIVE_ENGINE=current and
// CANVAS_NATIVE_BASELINE=that baseline and CANVAS_NATIVE_SERIAL=the preserved serial
// reference, then node --test this file.
if(process.platform!=='linux')throw Error('Run actual worker high-water comparison on Linux; no passing skip is provided.');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto'),{createReadStream}=require('node:fs'),{encode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE,baseline=process.env.CANVAS_NATIVE_BASELINE,serial=process.env.CANVAS_NATIVE_SERIAL;
if(!binary||!baseline||!serial)throw Error('Set exact candidate, preserved serial and original baseline native workers before comparing checkpoint saves.');
async function hash(file){const digest=createHash('sha256');for await(const bytes of createReadStream(file,{highWaterMark:65536}))digest.update(bytes);return digest.digest('hex');}
async function highWater(pid){const text=await fs.readFile('/proc/'+pid+'/status','utf8'),match=text.match(/^VmHWM:\s+(\d+) kB$/m);assert(match,'Read the actual owned Linux worker high-water mark');return Number(match[1])*1024;}
async function closedSource(pid,files){for(const descriptor of await fs.readdir('/proc/'+pid+'/fd')){let target;try{target=await fs.readlink('/proc/'+pid+'/fd/'+descriptor);}catch(error){if(error.code==='ENOENT')continue;throw error;}assert(!files.some(file=>target===file||target===file+' (deleted)'),'Close every owned source/output descriptor before releasing the checkpoint');}}
test('Streamed capability checkpoint saves retain exact ZIP bytes while removing encoded-payload accumulation',{timeout:120000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-pcraft-save-memory-')),engines=[];console.log('Owned comparative checkpoint root:',root);
 try{
  const hashes={baseline:await hash(baseline),serial:await hash(serial),candidate:await hash(binary)};assert.equal(new Set(Object.values(hashes)).size,3,'Choose the three distinct original, serial and bounded-parallel implementations');
  const width=512,height=512,data=new Uint8Array(width*height*4);let random=0x6d2b79f5;
  for(let pixel=0;pixel<data.length;pixel+=4){for(let channel=0;channel<3;channel++){random^=random<<13;random^=random>>>17;random^=random<<5;data[pixel+channel]=random&255;}data[pixel+3]=255;}
  const png=path.join(root,'noise.png');await fs.writeFile(png,encode({width,height,data,channels:4}));
  const seed=new PhotoEngine({binary:baseline,root});engines.push(seed);await seed.request('canvas.openImage',{path:png});assert.equal(await hash('/proc/'+seed.child.pid+'/exe'),hashes.baseline);
  for(let layer=1;layer<64;layer++){
   await seed.request('engine.execute',{command:'layer.duplicate',params:{inPlace:true,name:'Distinct noise '+layer}});
   await seed.request('engine.execute',{command:'image.adjustments.exposure',params:{exposure:.02}});
  }
  assert.equal((await seed.request('doc.inspect')).layers.length,64);
  const source=path.join(root,'frame.pcraft');await seed.request('doc.save',{path:source,format:'pcraft'});const sourceBytes=(await fs.stat(source)).size;assert(sourceBytes>24<<20&&sourceBytes<=128<<20,'Use distinct actual encoded layer data inside the existing source allowance');const sourceHash=await hash(source),seedPid=seed.child.pid;await seed.dispose();assert.throws(()=>process.kill(seedPid,0),e=>e.code==='ESRCH');
  const results=[],home=path.join(root,'same-source');await fs.mkdir(home);await fs.mkdir(path.join(home,'output'));const input=path.join(home,'frame.pcraft'),output=path.join(home,'output/frame.pcraft');await fs.copyFile(source,input);
  for(const [label,executable]of [['baseline',baseline],['serial',serial],['candidate',binary]]){
   await fs.rm(output,{force:true});
   const engine=new PhotoEngine({binary:executable,root:home});engines.push(engine);
   await engine.request('doc.new',{width:7,height:5,depth:32,background:'white'});await engine.request('engine.execute',{command:'select.rect',params:{x:1,y:1,width:3,height:2}});
   assert.equal(await hash('/proc/'+engine.child.pid+'/exe'),hashes[label]);
   const session=await engine.request('session.list'),main=await engine.request('canvas.render',{maxSide:64}),opened=await engine.request('doc.open',{path:input}),info=await engine.request('doc.inspect'),before=await highWater(engine.child.pid),start=performance.now();
   await engine.request('doc.save',{index:opened.index,path:output,format:'pcraft'});const milliseconds=performance.now()-start,after=await highWater(engine.child.pid),outputHash=await hash(output);
   assert.equal(await hash(input),sourceHash);await closedSource(engine.child.pid,[input,output]);
   await engine.request('doc.close',{index:opened.index});assert.deepEqual(await engine.request('session.list'),session);assert.equal((await engine.request('canvas.render',{maxSide:64})).base64,main.base64);
   results.push({label,before,after,milliseconds,outputHash,width:info.width,height:info.height,depth:info.depth,layers:info.layers});
   const pid=engine.child.pid;await engine.dispose();assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');
  }
  for(const result of results.slice(1)){assert.equal(result.outputHash,results[0].outputHash,'Keep exact ZIP entry order, headers, CRCs and compressed payload bytes');assert.deepEqual(result.layers,results[0].layers);}
  assert.equal(await hash(source),sourceHash);assert.equal(await hash(baseline),hashes.baseline);assert.equal(await hash(serial),hashes.serial);assert.equal(await hash(binary),hashes.candidate);
  const original=results[0],one=results[1],two=results[2],diagnostic=JSON.stringify(results.map(({layers,...result})=>result));
  assert(original.after-two.after>=32<<20,'Remove at least 32 MiB of worker peak memory compared with the original whole-buffer save: '+diagnostic);
  assert(two.after<=one.after+(16<<20),'Keep added two-worker peak memory within 16 MiB of the serial reference: '+diagnostic);
  assert(two.milliseconds<=one.milliseconds*.9,'Recover at least ten percent of serial save latency with the bounded two-worker pipeline: '+diagnostic);
  console.log('Actual checkpoint worker comparison:',JSON.stringify({workers:hashes,sourceHash,sourceBytes,results:results.map(({layers,...result})=>result)}));
 }finally{
  for(const engine of engines){const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');
 }
});
