const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {acquire,acquireFile,verify,sources,manifests,referenceFiles,referenceDiagnostic,verifyReference,verifyExport,exportLog,baselinePath}=require('./acquire-models.cjs');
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

async function referenceCase(fn){return owned(async root=>{const output=path.join(root,'realesrgan');await fs.mkdir(output);const baseline=await fs.readFile(baselinePath);await fn({root,output,baseline});});}
test('Exact pinned synthetic reference is accepted without a mismatch diagnostic',async()=>referenceCase(async({root,output,baseline})=>{
 const result=referenceDiagnostic(baseline,baseline);assert.equal(result.maxAbsoluteDifference,0);assert.equal(result.actualSha256,referenceFiles[1].sha256);
 await fs.writeFile(path.join(output,'reference-output.f32'),baseline);await verifyReference(output,root);
 await assert.rejects(fs.stat(path.join(root,'reference-diagnostic.json')),/ENOENT/);
}));
test('One ULP is accepted only by the unchanged raw numeric bound, retaining the fresh bytes',async()=>referenceCase(async({root,output,baseline})=>{
 const changed=Buffer.from(baseline);changed.writeUInt32LE(changed.readUInt32LE(0)+1,0);
 await fs.writeFile(path.join(output,'reference-output.f32'),changed);
 const result=await verifyReference(output,root);
 assert(result.maxAbsoluteDifference>0&&result.maxAbsoluteDifference<3e-5);assert.equal(result.differentFiniteSamples,1);
 assert.equal(result.accepted,true);assert.equal(result.baselineHashRequired,true);assert.equal(result.withinReportedRuntimeBound,true);
 assert.notEqual(result.actualSha256,result.baselineSha256);
 assert.deepEqual(await fs.readFile(path.join(output,'reference-output.f32')),changed);
 assert.deepEqual(await fs.readFile(baselinePath),baseline);
}));
test('Actual captured CI tensor passes the existing raw bound with its own SHA and measured delta',async()=>referenceCase(async({root,output,baseline})=>{
 const file=path.join(__dirname,'reference/realesrgan-output-ci-48050205014.f32'),actual=await fs.readFile(file);
 assert.equal(createHash('sha256').update(actual).digest('hex'),'2b1d224c5e6a268eca15c8ba7a7a6d587f64d9e655408a2b146eaf7f1052741a');
 await fs.writeFile(path.join(output,'reference-output.f32'),actual);
 const result=await verifyReference(output,root);
 assert.equal(result.accepted,true);assert.equal(result.shapeMatches,true);assert.equal(result.finite,true);
 assert.equal(result.maxAbsoluteDifference,2.0265579223632812e-6);assert.equal(result.differentFiniteSamples,9967);assert.equal(result.comparedSamples,10608);
 assert.equal(result.actualSha256,'2b1d224c5e6a268eca15c8ba7a7a6d587f64d9e655408a2b146eaf7f1052741a');
 assert.equal(result.baselineSha256,referenceFiles[1].sha256);
 assert.deepEqual(await fs.readFile(path.join(output,'reference-output.f32')),actual);
 assert.deepEqual(await fs.readFile(baselinePath),baseline);
}));
test('Meaningful corruption, NaN and short references are diagnosed and remain rejected',async()=>{
 for(const mutate of [
  b=>{b.writeFloatLE(b.readFloatLE(0)+.01,0);return b;},
  b=>{b.writeFloatLE(NaN,0);return b;},
  b=>b.subarray(0,b.length-4)
 ])await referenceCase(async({root,output,baseline})=>{
  const changed=mutate(Buffer.from(baseline));await fs.writeFile(path.join(output,'reference-output.f32'),changed);
  await assert.rejects(verifyReference(output,root),/existing <3e-5|Pinned model size\/type mismatch/);
  const result=JSON.parse(await fs.readFile(path.join(root,'reference-diagnostic.json'),'utf8'));
  assert.equal(result.withinReportedRuntimeBound,false);
  if(changed.length!==baseline.length){assert.equal(result.shapeMatches,false);assert.equal(result.maxAbsoluteDifference,null);}
  else if(Number.isNaN(changed.readFloatLE(0))){assert.equal(result.finite,false);assert.equal(result.nonFiniteSamples,1);}
  else assert(result.maxAbsoluteDifference>3e-5);
 });
});
test('Corrupted baseline and diagnostic-write failure cannot mask the original integrity failure',async t=>referenceCase(async({root,output,baseline})=>{
 const changed=Buffer.from(baseline);changed.writeFloatLE(changed.readFloatLE(0)+.01,0);
 const corrupted=Buffer.from(baseline);corrupted[0]^=1;
 assert.throws(()=>referenceDiagnostic(changed,corrupted),/exact pinned synthetic reference baseline/);
 await fs.writeFile(path.join(output,'reference-output.f32'),changed);
 const open=fs.open.bind(fs),messages=[];
 const mock=t.mock.method(fs,'open',async(file,...args)=>{
  const handle=await open(file,...args);
  if(file===baselinePath){const read=handle.read.bind(handle);t.mock.method(handle,'read',async(...args)=>{const result=await read(...args);if(args[3]===0&&result.bytesRead)args[0][0]^=1;return result;});}
  return handle;
 });
 t.mock.method(console,'error',message=>messages.push(message));
 await assert.rejects(verifyReference(output,root),/exact pinned synthetic reference baseline/);
 assert(messages.some(message=>message.includes('exact pinned synthetic reference baseline')));
 mock.mock.restore();
 await fs.writeFile(path.join(root,'reference-diagnostic.json'),'FOREIGN-DIAGNOSTIC');
 await assert.rejects(verifyReference(output,root),/existing <3e-5/);
 assert.equal(await fs.readFile(path.join(root,'reference-diagnostic.json'),'utf8'),'FOREIGN-DIAGNOSTIC');
}));
test('Diagnostic path does not bypass the original model-source gate',async()=>referenceCase(async({root,output,baseline})=>{
 await fs.writeFile(path.join(output,'model.onnx'),'WRONG-MODEL');
 await fs.writeFile(path.join(output,'reference-output.f32'),baseline);
 await assert.rejects(verifyExport(output,root),/Pinned model size\/type mismatch: model.onnx/);
 await assert.rejects(fs.stat(path.join(root,'reference-diagnostic.json')),/ENOENT/);
}));

test('Captured exporter stdout/stderr stays byte-bounded for failure-only artifacts',()=>{
 const output=exportLog({stdout:'a'.repeat(20000),stderr:'é'.repeat(20000)});
 assert(output.length<16500);assert(output.includes(Buffer.from('STDOUT')));assert(output.includes(Buffer.from('STDERR')));
});

test('Oversized and nonregular actual references are never opened or read for diagnostics',async t=>{
 for(const type of ['oversized','directory','symlink'])await referenceCase(async({root,output,baseline})=>{
  const file=path.join(output,'reference-output.f32');
  if(type==='oversized')await fs.writeFile(file,Buffer.alloc(baseline.length+1));
  else if(type==='directory')await fs.mkdir(file);
  else {await fs.writeFile(path.join(root,'foreign'),baseline);await fs.symlink('../foreign',file);}
  let opens=0,reads=0;const open=fs.open.bind(fs),read=fs.readFile.bind(fs);
  const openMock=t.mock.method(fs,'open',async(name,...args)=>{if(name===file||name===baselinePath){opens++;assert.fail('Do not open rejected reference data.');}return open(name,...args);});
  const readMock=t.mock.method(fs,'readFile',async(name,...args)=>{if(name===file||name===baselinePath){reads++;assert.fail('Do not materialize rejected reference data.');}return read(name,...args);});
  try{
   await assert.rejects(verifyReference(output,root),/Pinned model size\/type mismatch: reference-output.f32/);
   assert.equal(opens,0);assert.equal(reads,0);
   const diagnostic=JSON.parse(await read(path.join(root,'reference-diagnostic.json'),'utf8'));
   assert.equal(diagnostic.rawRead,false);assert.equal(diagnostic.maxAbsoluteDifference,null);assert.equal(diagnostic.actualSha256,null);
   assert.equal(diagnostic.actualType,type==='oversized'?'regular':type);
   assert.equal(diagnostic.actualBytes,(await fs.lstat(file)).size);
  }finally{openMock.mock.restore();readMock.mock.restore();}
 });
});
test('Baseline type and exact size are checked before any diagnostic baseline read',async t=>{
 for(const oversized of [false,true])await referenceCase(async({root,output,baseline})=>{
  const file=path.join(output,'reference-output.f32'),changed=Buffer.from(baseline);changed[0]^=1;
  await fs.writeFile(file,changed);
  const lstat=fs.lstat.bind(fs),open=fs.open.bind(fs),read=fs.readFile.bind(fs);let opens=0,reads=0;
  const statMock=t.mock.method(fs,'lstat',async(name,...args)=>name===baselinePath?{isFile:()=>oversized,size:baseline.length+1}:lstat(name,...args));
  const openMock=t.mock.method(fs,'open',async(name,...args)=>{if(name===baselinePath){opens++;assert.fail('Refuse the malformed baseline before opening.');}return open(name,...args);});
  const readMock=t.mock.method(fs,'readFile',async(name,...args)=>{if(name===baselinePath){reads++;assert.fail('Refuse the malformed baseline before reading.');}return read(name,...args);});
  const messages=[],errorMock=t.mock.method(console,'error',message=>messages.push(message));
  try{
   await assert.rejects(verifyReference(output,root),/regular bounded synthetic reference/);
   assert.equal(opens,0);assert.equal(reads,0);assert(messages.some(message=>message.includes('regular bounded synthetic reference')));
  }finally{statMock.mock.restore();openMock.mock.restore();readMock.mock.restore();errorMock.mock.restore();}
 });
});
