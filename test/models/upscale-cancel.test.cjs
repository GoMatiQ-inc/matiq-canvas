const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const {LocalModels}=require('../../src/native/models.cjs'),{Upscale}=require('../../src/native/upscale.cjs'),pinned=require('../../models/realesrgan-general-x4v3.json');
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-upscale-cancel-')),bytes=Buffer.alloc(8*1024*1024,41),manifest={...pinned,totalBytes:bytes.length,files:[{path:'synthetic.bin',bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')}]},models=new LocalModels(path.join(root,'models'),{manifest}),upscale=new Upscale(models),requests=[];
 await fs.mkdir(models.directory(),{recursive:true});const file=path.join(models.directory(),'synthetic.bin');await fs.writeFile(file,bytes);
 const engine={root,async request(method){requests.push(method);return {width:2,height:3};}},settings={modelRevision:pinned.revision,width:2,height:3};
 let inferences=0;models.upscale=async(data,{prepare}={})=>{const result=await models.run('../../test/fixtures/model-process-worker.cjs',data,{prepare,label:'Local upscaling'});assert.throws(()=>process.kill(result.pid,0),error=>error.code==='ESRCH');inferences++;return {model:pinned.id,revision:pinned.revision,width:2,height:3};};
 try{await run({root,file,bytes,models,upscale,engine,settings,requests,inferences:()=>inferences});}
 finally{await upscale.cancel();await models.cancel();assert.equal(upscale.busy,false);await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.lstat(root),error=>error.code==='ENOENT');}
}
test('Owned upscale cancellation aborts real package hashing before any native input or inference and permits a fresh operation',{timeout:8000},()=>fixture(async({root,file,bytes,models,upscale,engine,settings,requests,inferences})=>{
 const open=fs.open,handles=[];let read=0,canceling;
 fs.open=async(name,flags,...args)=>{const handle=await open(name,flags,...args);if(String(name)===file&&flags==='r'){handles.push(handle);const create=handle.createReadStream.bind(handle);handle.createReadStream=options=>{const stream=create(options);stream.on('data',chunk=>{read+=chunk.length;if(!canceling)canceling=upscale.cancel();});return stream;};}return handle;};
 try{await assert.rejects(upscale.apply(engine,settings),error=>{assert.match(error.message,/Local upscaling canceled/);assert(!error.message.includes('Import the exact'));return true;});await canceling;}
 finally{fs.open=open;for(const handle of handles)await handle.close();}
 assert(read>0&&read<bytes.length,'Stop package reads after the owned cancel instead of hashing the complete package.');assert(handles.length>0);for(const handle of handles)assert.equal(handle.fd,-1);
 assert.deepEqual(requests,[]);assert.equal(inferences(),0);assert.equal(models.worker,null);assert.equal(upscale.active,null);await assert.rejects(fs.lstat(path.join(root,'model-jobs')),error=>error.code==='ENOENT');
 await models.verify(models.directory());const result=await upscale.apply(engine,settings);assert.equal(result.revision,pinned.revision);assert.equal(inferences(),1);assert.deepEqual(requests,['canvas.modelInput','canvas.modelOutput']);assert.deepEqual(await fs.readdir(path.join(root,'model-jobs')),[]);
}));
test('Inactive upscale cancellation leaves an unrelated model owner and its abort signal unchanged',{timeout:8000},()=>fixture(async({models,upscale})=>{
 const controller=new AbortController(),owner={controller,cancel:false};models.pending=owner;
 try{assert.deepEqual(await upscale.cancel(),{requested:false});assert.equal(models.pending,owner);assert.equal(owner.cancel,false);assert.equal(controller.signal.aborted,false);}
 finally{models.pending=null;}
}));
test('Committed upscale output cannot be canceled or abort another model operation',{timeout:8000},()=>fixture(async({models,upscale,engine,settings})=>{
 let started,release;const entered=new Promise(resolve=>started=resolve),held=new Promise(resolve=>release=resolve),request=engine.request;
 engine.request=async(method,...args)=>{if(method==='canvas.modelOutput'){started();await held;}return request(method,...args);};
 const running=upscale.apply(engine,settings);try{await entered;const owner=upscale.active,controller=new AbortController();models.pending={controller,cancel:false};
 const result=await upscale.cancel();assert.equal(result.requested,false);assert.match(result.reason,/finishing/);assert.equal(owner.controller.signal.aborted,false);assert.equal(controller.signal.aborted,false);models.pending=null;
 }finally{models.pending=null;release();await running;}
}));

test('Canceled verification preserves an explicit cleanup failure instead of reporting ordinary cancellation',{timeout:8000},()=>fixture(async({models,upscale,engine,settings,requests})=>{
 const failure=new AggregateError([Error('Synthetic retained descriptor cleanup failed.')],'Model verification cleanup needs recovery.');
 models.verify=async()=>{await upscale.cancel();throw failure;};
 await assert.rejects(upscale.apply(engine,settings),error=>error===failure);assert.deepEqual(requests,[]);assert.equal(upscale.active,null);
}));

test('One upscale operation verifies every pinned byte once before native input and never serializes its preparation callback',{timeout:8000},()=>fixture(async({models,file,bytes,upscale,engine,settings,requests,inferences})=>{
 const open=fs.open,handles=[];let read=0,opens=0;
 fs.open=async(name,...args)=>{const handle=await open(name,...args);if(String(name)===file){opens++;handles.push(handle);const create=handle.createReadStream.bind(handle);handle.createReadStream=options=>{const stream=create(options);stream.on('data',chunk=>read+=chunk.length);return stream;};}return handle;};
 const request=engine.request;engine.request=async(...args)=>{assert.equal(read,bytes.length,'Complete the sole pinned verification before touching native input.');if(args[0]==='canvas.modelInput')assert(models.pending);assert.equal(models.worker,null);return request(...args);};
 try{await upscale.apply(engine,settings);}finally{fs.open=open;for(const handle of handles)await handle.close();}
 assert.equal(opens,1);assert.equal(read,bytes.length);assert.equal(inferences(),1);assert.deepEqual(requests,['canvas.modelInput','canvas.modelOutput']);for(const handle of handles)assert.equal(handle.fd,-1);assert.equal(models.busy,false);
}));
test('Missing pinned package refuses before any native input or model-job publication',{timeout:8000},()=>fixture(async({models,file,upscale,engine,settings,requests,root,inferences})=>{
 await fs.unlink(file);await assert.rejects(upscale.apply(engine,settings),/Import the exact optional/);assert.deepEqual(requests,[]);assert.equal(inferences(),0);assert.equal(models.busy,false);await assert.rejects(fs.stat(path.join(root,'model-jobs')),e=>e.code==='ENOENT');
}));
test('Verified native-input preparation keeps the same pending lease cancelable and blocks package removal',{timeout:8000},()=>fixture(async({models,upscale,engine,settings,root,inferences})=>{
 let entered,release;const ready=new Promise(resolve=>entered=resolve),held=new Promise(resolve=>release=resolve),request=engine.request;
 engine.request=async(method,params)=>{if(method==='canvas.modelInput'){await fs.writeFile(params.path,'owned native input');entered();await held;}return request(method,params);};
 const running=upscale.apply(engine,settings),failed=assert.rejects(running,/canceled/);try{await ready;const owner=models.pending;assert(owner);assert.equal(models.worker,null);await assert.rejects(models.remove(),/Cancel and finish/);await upscale.cancel();assert.equal(owner.controller.signal.aborted,true);assert.equal(models.pending,owner);}finally{release();await failed;}
 assert.equal(inferences(),0);assert.equal(models.pending,null);assert.equal(models.worker,null);assert.equal(upscale.active,null);assert.deepEqual(await fs.readdir(path.join(root,'model-jobs')),[]);
}));
test('Preparation and owned-directory cleanup failures remain held until verified cleanup retry',{timeout:8000},()=>fixture(async({models,upscale,engine,settings,root,inferences})=>{
 const failure=Error('Synthetic native input preparation failed.'),rm=fs.rm;let directory;
 engine.request=async(method,params)=>{assert.equal(method,'canvas.modelInput');directory=path.dirname(params.path);await fs.writeFile(params.path,'keep until cleanup');throw failure;};
 fs.rm=async(name,...args)=>{if(name===directory)throw Error('Synthetic owned model directory cleanup refusal.');return rm(name,...args);};
 try{await assert.rejects(upscale.apply(engine,settings),error=>error instanceof AggregateError&&error.errors.includes(failure));assert.equal(upscale.recovering,true);assert.equal(upscale.busy,true);assert.equal(models.pending,null);assert.equal(models.worker,null);assert.equal(inferences(),0);assert((await fs.stat(directory)).isDirectory());await assert.rejects(upscale.cancel(),/cleanup refusal/);assert((await fs.stat(directory)).isDirectory());}
 finally{fs.rm=rm;}await upscale.cancel();assert.equal(upscale.busy,false);assert.deepEqual(await fs.readdir(path.join(root,'model-jobs')),[]);await models.verify(models.directory());
}));

test('A pinned package changed during native input preparation refuses the worker despite same operation lease',{timeout:8000},()=>fixture(async({models,file,bytes,upscale,engine,settings,requests,inferences,root})=>{
 const request=engine.request;engine.request=async(method,...args)=>{if(method==='canvas.modelInput'){const changed=Buffer.from(bytes);changed[0]^=1;await fs.writeFile(file,changed);}return request(method,...args);};
 await assert.rejects(upscale.apply(engine,settings),/changed during input preparation/);assert.equal(inferences(),0);assert.equal(models.worker,null);assert.equal(models.pending,null);assert.deepEqual(requests,['canvas.modelInput']);assert.deepEqual(await fs.readdir(path.join(root,'model-jobs')),[]);await assert.rejects(models.verify(models.directory()),/integrity/);
 await fs.writeFile(file,bytes);engine.request=request;await upscale.apply(engine,settings);assert.equal(inferences(),1);
}));
test('Cancellation during the post-preparation identity check cannot launch a late model worker',{timeout:8000},()=>fixture(async({models,file,upscale,engine,settings,inferences})=>{
 const lstat=fs.lstat;let checked=false;
 fs.lstat=async(name,options)=>{const result=await lstat(name,options);if(String(name)===file&&options?.bigint){checked=true;await upscale.cancel();}return result;};
 try{await assert.rejects(upscale.apply(engine,settings),/canceled/);}finally{fs.lstat=lstat;}assert.equal(checked,true);assert.equal(inferences(),0);assert.equal(models.worker,null);assert.equal(models.pending,null);assert.equal(upscale.active,null);
}));

test('Pinned verification rejects a file rewritten during hashing even when its final bytes match the hash',{timeout:8000},()=>fixture(async({file,bytes,models,upscale,engine,settings,requests,inferences})=>{
 const open=fs.open,handles=[];fs.open=async(name,flags,...args)=>{const handle=await open(name,flags,...args);if(String(name)===file&&flags==='r'){handles.push(handle);let calls=0;const stat=handle.stat.bind(handle);handle.stat=async options=>{if(++calls===2)await fs.writeFile(file,bytes);return stat(options);};}return handle;};
 try{await assert.rejects(upscale.apply(engine,settings),/changed during verification/);}finally{fs.open=open;for(const handle of handles)await handle.close();}
 assert.deepEqual(requests,[]);assert.equal(inferences(),0);assert.equal(models.pending,null);for(const handle of handles)assert.equal(handle.fd,-1);await models.verify(models.directory());
}));

test('Canceling a completed model result held by its upscale never adopts a later unrelated pending owner',{timeout:8000},()=>fixture(async({models,upscale,engine,settings})=>{
 const infer=models.upscale.bind(models);let entered,release;const ready=new Promise(resolve=>entered=resolve),held=new Promise(resolve=>release=resolve);models.upscale=async(...args)=>{const result=await infer(...args);entered();await held;return result;};
 const running=upscale.apply(engine,settings),failed=assert.rejects(running,/canceled/);try{await ready;const foreign={controller:new AbortController(),cancel:false};models.pending=foreign;await upscale.cancel();assert.equal(models.pending,foreign);assert.equal(foreign.cancel,false);assert.equal(foreign.controller.signal.aborted,false);}
 finally{release();await failed;models.pending=null;}
}));

test('A real unclosed verification descriptor stays owned and blocks package removal until cancel retry closes it',{timeout:8000},()=>fixture(async({models,file,upscale,engine,settings,requests,inferences})=>{
 const open=fs.open;let held,deny=true;
 fs.open=async(name,flags,...args)=>{const handle=await open(name,flags,...args);if(String(name)===file&&flags==='r'){held=handle;const close=handle.close.bind(handle);handle.close=async()=>{if(deny)throw Error('Synthetic real verification descriptor close refusal.');return close();};}return handle;};
 try{await assert.rejects(upscale.apply(engine,settings),error=>error instanceof AggregateError&&/cleanup/i.test(error.message));assert(held.fd>=0);assert.equal(upscale.recovering,true);assert.equal(models.busy,true);assert.equal(models.verificationCleanup.size,1);assert.deepEqual(requests,[]);assert.equal(inferences(),0);await assert.rejects(models.remove(),/Cancel and finish/);await assert.rejects(upscale.cancel(),/close refusal/);assert(held.fd>=0);}
 finally{deny=false;fs.open=open;}await upscale.cancel();assert.equal(held.fd,-1);assert.equal(models.verificationCleanup.size,0);assert.equal(models.busy,false);assert.equal(upscale.active,null);await models.verify(models.directory());
}));
