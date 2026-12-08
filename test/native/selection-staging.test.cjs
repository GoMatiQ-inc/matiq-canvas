const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{once}=require('node:events'),{encode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify actual selection staging ownership.');
const width=64,height=48,coverage=()=>{const data=new Uint8Array(width*height*4);for(let at=0;at<data.length;at+=4)data.set([255,255,255,128],at);return'data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data})).toString('base64');},input=()=>({width,height,existingSource:coverage(),shape:{kind:'rect',mode:'add',rect:{x:8,y:8,w:12,h:12}}});
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-selection-stage-')),main=new PhotoEngine({binary,root}),engines=[],jobs=new PhotoGraphJobs({createEngine:()=>{const e=new PhotoEngine({binary,root});engines.push(e);return e;}}),renderer=new GraphRenderer({engine:jobs.engine,jobs,root,store:createStore(path.join(root,'records'))}),folder=path.join(root,'selections'),legacy=path.join(folder,'previous-shared-hash.png');await fs.mkdir(folder);await fs.writeFile(legacy,'preserve existing unowned cache');
 try{await main.request('doc.new',{width:7,height:5,mode:'rgb',depth:32});const before=await main.request('session.list');await run({root,main,jobs,renderer,folder,legacy,before});assert.deepEqual(await main.request('session.list'),before);assert.equal(await fs.readFile(legacy,'utf8'),'preserve existing unowned cache');}
 finally{if(jobs.recovery)await jobs.recover();await jobs.dispose();for(const e of [main,...engines]){const pid=e.child?.pid;await e.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');}await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
}
const staged=async folder=>(await fs.readdir(folder)).filter(name=>name!=='previous-shared-hash.png');
test('Repeated combined selections and failed mask decode release only unique owned staging',{timeout:20000},()=>fixture(async({renderer,folder,jobs})=>{
 for(let count=0;count<4;count++){await renderer.prepareSelection(input());assert.deepEqual(await staged(folder),[]);}
 const bad=Buffer.alloc(32);Buffer.from([137,80,78,71,13,10,26,10]).copy(bad);bad.writeUInt32BE(width,16);bad.writeUInt32BE(height,20);
 await assert.rejects(renderer.prepareSelection({...input(),existingSource:'data:image/png;base64,'+bad.toString('base64')}));assert.deepEqual(await staged(folder),[]);assert.equal(jobs.busy,false);await renderer.prepareSelection(input());assert.deepEqual(await staged(folder),[]);
}));
test('Real unclosed staging handle holds recovery until exact close succeeds, without deleting old cache',{timeout:20000},()=>fixture(async({renderer,folder,jobs})=>{
 const original=fs.open;let held,deny=true;
 fs.open=async(...args)=>{const handle=await original(...args);if(String(args[0]).endsWith('/coverage.png')){held=handle;const close=handle.close.bind(handle);handle.close=async()=>{if(deny)throw Error('Synthetic persistent owned descriptor close fault');await close();};}return handle;};
 try{
  await assert.rejects(renderer.prepareSelection(input()),/cleanup|recovery/);assert(jobs.recovery);assert(jobs.busy);assert(held.fd>=0);assert.equal((await staged(folder)).length,1);
  await assert.rejects(renderer.prepareSelection(input()),/Serialize|recovery/);assert(held.fd>=0);
  deny=false;await jobs.recover();assert.equal(held.fd,-1);assert.equal(jobs.busy,false);assert.deepEqual(await staged(folder),[]);
 }finally{deny=false;fs.open=original;if(jobs.recovery)await jobs.recover();}
 await renderer.prepareSelection(input());assert.deepEqual(await staged(folder),[]);
}));
test('Failed owned native close confirms worker exit before removing selection staging',{timeout:20000},()=>fixture(async({renderer,jobs,folder})=>{
 const request=jobs.engine.request,unlink=fs.unlink;let failed=false,pid,checked=false;
 jobs.engine.request=async(method,params)=>{if(method==='doc.close'&&!failed){failed=true;pid=jobs.native.child.pid;throw Error('Synthetic owned document close failure');}return request(method,params);};
 fs.unlink=async(file,...args)=>{if(String(file).endsWith('/coverage.png')){assert(pid);assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');checked=true;}return unlink(file,...args);};
 try{await assert.rejects(renderer.prepareSelection(input()),/cleanup|recovery/);assert(failed);assert(checked);assert.equal(jobs.busy,false);assert.deepEqual(await staged(folder),[]);}
 finally{jobs.engine.request=request;fs.unlink=unlink;}
 await renderer.prepareSelection(input());assert.notEqual(jobs.native.child.pid,pid);assert.deepEqual(await staged(folder),[]);
}));
test('Cancellation retains a real syncing staging handle until closed and stops only the owned worker',{timeout:20000},()=>fixture(async({renderer,jobs,folder,main})=>{
 const original=fs.open;let held,release,entered;const started=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);let block=true;
 fs.open=async(...args)=>{const handle=await original(...args);if(String(args[0]).endsWith('/coverage.png')&&block){held=handle;const sync=handle.sync.bind(handle);handle.sync=async()=>{await sync();entered();await gate;};}return handle;};
 let work,cancel;
 try{
  work=renderer.prepareSelection(input());const rejected=assert.rejects(work,/canceled/);await started;const child=jobs.native.child,pid=child.pid,exited=once(child,'exit'),token=jobs.active.token;
  cancel=jobs.cancel(token);await exited;assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');assert(held.fd>=0);assert.equal((await staged(folder)).length,1);assert.doesNotThrow(()=>process.kill(main.child.pid,0));
  release();await rejected;await cancel;assert.equal(held.fd,-1);assert.equal(jobs.busy,false);assert.deepEqual(await staged(folder),[]);
 }finally{block=false;release();fs.open=original;if(work)await work.catch(()=>{});if(cancel)await cancel;if(jobs.recovery)await jobs.recover();}
 await renderer.prepareSelection(input());assert.deepEqual(await staged(folder),[]);
}));
