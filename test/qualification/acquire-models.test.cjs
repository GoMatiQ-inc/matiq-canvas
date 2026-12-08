const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {acquire,acquireFile,verify,sources,manifests,referenceFiles}=require('./acquire-models.cjs');
const entry=(data)=>({path:'model.bin',bytes:data.length,sha256:createHash('sha256').update(data).digest('hex'),url:'https://example.invalid/pinned-model'});
async function owned(fn){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-model-acquisition-'));try{await fn(root);}finally{await fs.rm(root,{recursive:true,force:true});}}
const response=(data)=>({ok:true,status:200,body:(async function*(){yield data.subarray(0,2);yield data.subarray(2);})()});
test('Explicit qualification consent and create-new destination are mandatory before any network or conversion',async()=>owned(async root=>{
 let calls=0;const deps={fetcher:async()=>{calls++;throw Error('Do not fetch.');},convert:async()=>{calls++;}};
 await assert.rejects(acquire('--implicit',path.join(root,'implicit'),'python',deps),/explicit qualification consent/);
 await assert.rejects(acquire('--explicit-qualification-consent',path.join(root,'missing-python'),null,deps),/explicit qualification consent/);
 await assert.rejects(acquire('--explicit-qualification-consent',root,'python',deps),/EEXIST/);
 assert.equal(calls,0);assert.deepEqual(await fs.readdir(root),[]);
}));
test('Streamed acquisition checks exact bytes and SHA before publishing a package file',async()=>owned(async root=>{
 const data=Buffer.from('pinned-model-bytes'),pin=entry(data);
 await acquireFile(root,pin,async(url,options)=>{assert.equal(url,pin.url);assert(options.signal);return response(data);});
 assert.deepEqual(await fs.readFile(path.join(root,pin.path)),data);await verify(root,[pin]);
 assert.deepEqual(await fs.readdir(root),['model.bin']);
}));
test('Hash, short response, overflow and HTTP failure leave no published or partial file',async()=>owned(async root=>{
 const data=Buffer.from('pinned-model-bytes'),pin=entry(data);
 for(const bad of [
  {...response(Buffer.from('wrong-model-bytes'))},
  response(data.subarray(0,-1)),response(Buffer.concat([data,Buffer.from('!')])),
  {ok:false,status:403,body:null}
 ]){
  await assert.rejects(acquireFile(root,pin,async()=>bad),/integrity|exceeded|acquisition failed/);
  assert.deepEqual(await fs.readdir(root),[]);
 }
}));
test('Acquisition refuses occupied targets and partial files without replacing their bytes',async()=>owned(async root=>{
 const data=Buffer.from('pinned-model-bytes'),pin=entry(data),target=path.join(root,pin.path);
 await fs.writeFile(target,'FOREIGN');await assert.rejects(acquireFile(root,pin,async()=>response(data)),/EEXIST/);
 assert.equal(await fs.readFile(target,'utf8'),'FOREIGN');assert.deepEqual(await fs.readdir(root),['model.bin']);
 await fs.writeFile(target+'.partial','FOREIGN-PARTIAL');
 await assert.rejects(acquireFile(root,pin,async()=>{throw Error('Must not fetch.');}),/EEXIST/);
 assert.equal(await fs.readFile(target+'.partial','utf8'),'FOREIGN-PARTIAL');
}));
test('Package verification rejects same-size corruption and symlinks',async()=>owned(async root=>{
 const data=Buffer.from('pinned-model-bytes'),pin=entry(data),target=path.join(root,pin.path);
 await fs.writeFile(target,Buffer.alloc(data.length));await assert.rejects(verify(root,[pin]),/SHA-256 mismatch/);
 await fs.unlink(target);await fs.writeFile(path.join(root,'outside'),data);await fs.symlink('outside',target);
 await assert.rejects(verify(root,[pin]),/size\/type mismatch/);
}));
test('All download URLs and copied notices preserve existing pinned sources and hashes',async()=>{
 for(const name of ['sam','lama','depth']){
  const plan=sources(name);assert.equal(plan.length,manifests[name].files.length);
  for(const file of plan){
   if(file.local){const data=await fs.readFile(file.local);assert.equal(data.length,file.bytes);assert.equal(createHash('sha256').update(data).digest('hex'),file.sha256);}
   else {const url=new URL(file.url);assert.equal(url.protocol,'https:');assert.equal(url.hostname,'huggingface.co');assert(url.pathname.includes('/resolve/'+manifests[name].revision+'/'));}
  }
 }
 assert.equal(referenceFiles.length,2);
 const upstream=require('../../vendor/realesrgan/source.json'),weights=upstream.files.find(x=>x.path.endsWith('.pth'));
 assert.equal(weights.sha256,manifests.realesrgan.conversion.weightsSha256);
 assert.equal(weights.url,'https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesr-general-x4v3.pth');
});
test('Workflow binds all four model packages and current engine to the suite and both journeys',async()=>{
 const yaml=await fs.readFile(path.join(__dirname,'../../.github/workflows/native-development.yml'),'utf8');
 assert.match(yaml,/timeout 150 node --test test\/models\/sam2\.test\.cjs/);
 assert.match(yaml,/timeout 1200 node --test --test-concurrency=1 test\/models\/\*\.test\.cjs/);
 for(const step of ['Qualify actual optional models','Exercise the actual standalone SDK','Exercise the actual hosted SDK']){
  const block=yaml.slice(yaml.indexOf('- name: '+step)).split('\n      - name:')[0];
  for(const name of ['CANVAS_NATIVE_ENGINE','CANVAS_SAM2_ROOT','CANVAS_LAMA_ROOT','CANVAS_DEPTH_ROOT','CANVAS_REALESRGAN_ROOT'])assert(block.includes(name+':'),step+' requires '+name);
 }
});
