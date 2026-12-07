const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto'),{unzipSync,zipSync}=require('fflate');
const {PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Choose the exact positional native ZIP candidate before running this check.');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
async function reads(pid){const text=await fs.readFile('/proc/'+pid+'/io','utf8');return Number(text.match(/^rchar: (\d+)$/m)[1]);}
test('Native ZIP checkpoints read referenced entries without an encoded-container copy and preserve the main session',{timeout:30000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-pcraft-readat-')),engine=new PhotoEngine({binary,root}),execute=(command,params={})=>engine.request('engine.execute',{command,params});
 try{
  console.log('Exact ReadAt candidate:',hash(await fs.readFile(binary)));
  await engine.request('doc.new',{name:'HDR retained checkpoint',width:32,height:24,depth:32,background:'transparent'});
  await execute('select.rect',{x:3,y:2,width:14,height:11,feather:1});await execute('edit.fill',{contents:'color',color:[0.25,0.5,0.75,0.8],opacity:100});await execute('select.deselect');
  const original=await engine.request('doc.inspect'),pixels=(await engine.request('canvas.render',{})).base64,source=path.join(root,'source.pcraft');
  await engine.request('doc.save',{path:source,format:'pcraft'});await engine.request('doc.close');
  const entries=unzipSync(await fs.readFile(source));entries['unused-padding.bin']=new Uint8Array(16<<20).fill(71);
  const archive=zipSync(entries,{level:0}),file=path.join(root,'retained.PCRAFT');await fs.writeFile(file,archive);const expected=hash(archive);
  await engine.request('doc.new',{name:'Keep current user document',width:7,height:5,depth:32,background:'white'});await execute('select.rect',{x:1,y:1,width:3,height:2});
  const main=await engine.request('doc.inspect'),session=await engine.request('session.list'),mainPixels=(await engine.request('canvas.render',{})).base64;
  for(const method of ['doc.open','canvas.openImage']){
   const before=process.platform==='linux'?await reads(engine.child.pid):null,opened=await engine.request(method,{path:file}),after=process.platform==='linux'?await reads(engine.child.pid):null;
   if(before!==null){console.log(method,'source bytes read:',after-before,'archive bytes:',archive.length);assert(after-before<2<<20,'Read ZIP metadata and referenced blobs; do not read the unreferenced 16 MiB payload');}
   const loaded=await engine.request('doc.inspect');assert.deepEqual(loaded.layers,original.layers);assert.deepEqual([loaded.width,loaded.height,loaded.depth],[32,24,32]);assert.equal((await engine.request('canvas.render',{})).base64,pixels);
   await engine.request('doc.close',{index:opened.index});assert.deepEqual(await engine.request('session.list'),session);assert.deepEqual(await engine.request('doc.inspect'),main);assert.equal((await engine.request('canvas.render',{})).base64,mainPixels);
  }
  assert.equal(hash(await fs.readFile(file)),expected);
 }finally{
  const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');
 }
});
