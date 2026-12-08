const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createReadStream}=require('node:fs'),{createHash}=require('node:crypto'),{unzipSync}=require('fflate');
const {PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Use the exact directory-enabled native candidate for capability checkpoint checks.');
async function sha(file){const hash=createHash('sha256');for await(const chunk of createReadStream(file,{highWaterMark:65536}))hash.update(chunk);return hash.digest('hex');}
test('Capability-owned tiled directory checkpoints preserve native content without implicit write-back or ambient reads',{timeout:30000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-directory-native-')),outside=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-directory-outside-')),engine=new PhotoEngine({binary,root}),execute=(command,params={})=>engine.request('engine.execute',{command,params});
 const beforeWorker=await fs.stat(binary,{bigint:true}),workerHash=await sha(binary);console.log('Exact native directory candidate:',workerHash);
 try{
  await engine.request('doc.new',{name:'Directory checkpoint source',width:32,height:24,depth:32,background:'transparent'});await execute('select.rect',{x:3,y:2,width:14,height:11,feather:1});await execute('edit.fill',{contents:'color',color:[0.25,0.5,0.75,0.8],opacity:100});await execute('select.deselect');const original=await engine.request('doc.inspect'),pixels=(await engine.request('canvas.render',{})).base64,file=path.join(root,'source.pcraft');await engine.request('doc.save',{path:file,format:'pcraft'});await engine.request('doc.close');
  const entries=unzipSync(await fs.readFile(file)),directory=path.join(root,'retained.pcraft'),external=path.join(outside,'external.pcraft');
  for(const folder of [directory,external])for(const [name,bytes]of Object.entries(entries)){assert(!name.startsWith('/')&&!name.split('/').includes('..'));const target=path.join(folder,name);await fs.mkdir(path.dirname(target),{recursive:true});await fs.writeFile(target,bytes);}
  const manifest=await fs.readFile(path.join(directory,'manifest.json'));
  await engine.request('doc.new',{name:'Preserve main session',width:7,height:5,depth:32,background:'white'});await execute('select.rect',{x:1,y:1,width:3,height:2});const main=await engine.request('doc.inspect'),session=await engine.request('session.list'),mainPixels=(await engine.request('canvas.render',{})).base64;
  const opened=await engine.request('doc.open',{path:directory}),loaded=await engine.request('doc.inspect');assert.equal(opened.index,session.documents.length);assert.deepEqual([loaded.width,loaded.height,loaded.depth],[32,24,32]);assert.deepEqual(loaded.layers,original.layers);assert.equal((await engine.request('canvas.render',{})).base64,pixels);assert.equal((await engine.request('session.list')).documents.at(-1).path,null);
  await assert.rejects(engine.request('doc.save',{}),/path/);assert.deepEqual(await fs.readFile(path.join(directory,'manifest.json')),manifest);await engine.request('doc.close',{index:opened.index});
  for(const chosen of [external,root+'/../'+path.basename(outside)+'/external.pcraft'])await assert.rejects(engine.request('doc.open',{path:chosen}),/denied|root|outside|authority|escap/i);
  await assert.rejects(engine.request('canvas.openImage',{path:directory}),/regular file/);
  if(process.platform!=='win32'){
   const alias=path.join(root,'escape.pcraft');await fs.symlink(external,alias);await assert.rejects(engine.request('doc.open',{path:alias}),/denied|root|outside|authority|escap/i);
   const malformed=path.join(root,'malformed.pcraft');await fs.mkdir(malformed);await fs.symlink(path.join(external,'manifest.json'),path.join(malformed,'manifest.json'));await assert.rejects(engine.request('doc.open',{path:malformed}));
  }
  assert.deepEqual(await engine.request('session.list'),session);assert.deepEqual(await engine.request('doc.inspect'),main);assert.equal((await engine.request('canvas.render',{})).base64,mainPixels);assert.deepEqual(await fs.readFile(path.join(directory,'manifest.json')),manifest);const afterWorker=await fs.stat(binary,{bigint:true});for(const key of ['dev','ino','size','mtimeNs','ctimeNs'])assert.equal(afterWorker[key],beforeWorker[key]);assert.equal(await sha(binary),workerHash);
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');for(const folder of [root,outside]){await fs.rm(folder,{recursive:true,force:true});await assert.rejects(fs.stat(folder),e=>e.code==='ENOENT');}}
});
