const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const {LocalModels}=require('../../src/native/models.cjs');
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-model-verification-')),source=path.join(root,'source'),weights=Buffer.alloc(8*1024*1024,23),later=Buffer.from('Later pinned file'),files=[['weights.bin',weights],['later.bin',later]],manifest={id:'synthetic',revision:'fixture',totalBytes:weights.length+later.length,files:files.map(([name,data])=>({path:name,bytes:data.length,sha256:createHash('sha256').update(data).digest('hex')}))},models=new LocalModels(root,{manifest});
 await fs.mkdir(source);for(const [name,data]of files)await fs.writeFile(path.join(source,name),data);
 try{await run({root,source,models,files});}finally{await models.cancel();assert.equal(models.busy,false);await fs.rm(root,{recursive:true});await assert.rejects(fs.lstat(root),error=>error.code==='ENOENT');}
}
async function watch(models,file,run,{denyOutput}={}){
 const open=fs.open,handles=[];let bytes=0,canceling;
 fs.open=async(name,flags,...args)=>{
  if(denyOutput&&String(name)===denyOutput)throw Object.assign(Error('Synthetic output-open refusal.'),{code:'EACCES'});
  const handle=await open(name,flags,...args);
  if(String(name)===file&&flags==='r'){
   handles.push(handle);
   if(!denyOutput){const stream=handle.createReadStream.bind(handle);handle.createReadStream=options=>{const value=stream(options);value.on('data',chunk=>{bytes+=chunk.length;if(!canceling)canceling=models.cancel();});return value;};}
  }
  return handle;
 };
 try{await run(()=>({bytes,handles}));if(canceling)await canceling;}
 finally{fs.open=open;for(const handle of handles)await handle.close();}
}
test('Inference admission stops package verification on cancellation without starting a worker',{timeout:8000},()=>fixture(async({models,files})=>{
 await fs.mkdir(models.directory(),{recursive:true});for(const [name,data]of files)await fs.writeFile(path.join(models.directory(),name),data);
 await watch(models,path.join(models.directory(),'weights.bin'),async observed=>{
  await assert.rejects(models.run('../../test/fixtures/model-process-worker.cjs',{}),/canceled/);
  assert(observed().bytes<files[0][1].length,'Stop reading the canceled package instead of hashing its entire first file.');assert.equal(models.worker,null);assert.equal(models.busy,false);for(const handle of observed().handles)await assert.rejects(handle.stat(),error=>error.code==='EBADF');
 });
 const next=await models.run('../../test/fixtures/model-process-worker.cjs',{bytes:Buffer.from([4,9])});assert.deepEqual(next.bytes,[4,9]);assert.throws(()=>process.kill(next.pid,0),error=>error.code==='ESRCH');
}));
test('Installation cancellation stops source verification before staging or publishing',{timeout:8000},()=>fixture(async({source,models,files,root})=>{
 await watch(models,path.join(source,'weights.bin'),async observed=>{
  await assert.rejects(models.install(source,{consent:true,licenseAccepted:true}),/canceled/);
  assert(observed().bytes<files[0][1].length,'Stop source verification after cancellation.');assert.equal(models.busy,false);await assert.rejects(fs.lstat(models.directory()),error=>error.code==='ENOENT');assert.equal(JSON.parse(await fs.readFile(path.join(root,'progress.json'),'utf8')).status,'canceled');
 });
 await models.verify(source);
}));
test('Installation cancellation stops staging verification and leaves a removable uncommitted stage',{timeout:8000},()=>fixture(async({source,models,files,root})=>{
 const stage=path.join(root,'.staging-'+models.manifest.id);
 await watch(models,path.join(stage,'weights.bin'),async observed=>{
  await assert.rejects(models.install(source,{consent:true,licenseAccepted:true}),/canceled/);
  assert(observed().bytes<files[0][1].length,'Stop staging verification after cancellation.');await assert.rejects(fs.lstat(models.directory()),error=>error.code==='ENOENT');assert.equal(models.busy,false);
 });
 await models.remove();await assert.rejects(fs.lstat(stage),error=>error.code==='ENOENT');await models.verify(source);
}));
test('Installation output-open failure closes its already-open input and preserves the source',{timeout:8000},()=>fixture(async({source,models,root})=>{
 await watch(models,path.join(source,'weights.bin'),async observed=>{
  await assert.rejects(models.install(source,{consent:true,licenseAccepted:true}),/Synthetic output-open refusal/);
  assert(observed().handles.length>=2);for(const handle of observed().handles)await assert.rejects(handle.stat(),error=>error.code==='EBADF','Close every owned input even if output creation fails.');assert.equal(models.busy,false);
 },{denyOutput:path.join(root,'.staging-'+models.manifest.id,'weights.bin.partial')});
 await models.verify(source);
}));
test('Uncanceled synthetic package installation still verifies, reopens and detects corruption',{timeout:8000},()=>fixture(async({source,models})=>{
 await models.install(source,{consent:true,licenseAccepted:true});assert.equal((await new LocalModels(models.root,{manifest:models.manifest}).state()).installed,true);await models.verify(models.directory());
 await fs.writeFile(path.join(models.directory(),'later.bin'),Buffer.from('Wrong pinned file'));await assert.rejects(models.verify(models.directory()),/exact pinned model file|integrity verification/);await models.remove();await models.verify(source);
}));

test('Canceling existing-package verification preserves the already installed verified package',{timeout:8000},()=>fixture(async({source,models,files})=>{
 await models.install(source,{consent:true,licenseAccepted:true});
 await watch(models,path.join(models.directory(),'weights.bin'),async observed=>{
  await assert.rejects(models.install(source,{consent:true,licenseAccepted:true}),error=>{assert.match(error.message,/canceled/);assert(!error.message.includes('damaged installed'));return true;});
  assert(observed().bytes<files[0][1].length,'Stop existing-package verification promptly.');assert.equal(models.busy,false);
 });
 await models.verify(models.directory());assert.equal((await models.state()).installed,true);await models.verify(source);
}));
