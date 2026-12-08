const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{DesignRaster}=require('../../src/native/design-raster.cjs');
for(const kind of ['Design','Print'])test(kind+' cancel confirms an unresponsive owned export worker stopped before reporting success',{timeout:8000},async t=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-design-abort-')),worker=path.join(root,'worker.cjs');
 await fs.writeFile(worker,"process.on('SIGTERM',()=>{});process.stdin.setEncoding('utf8');process.stdin.once('data',line=>{const r=JSON.parse(line);process.stdout.write(JSON.stringify({id:r.id,ok:true,result:{ready:true}})+'\\n');});setInterval(()=>{},1000);");
 const engine=new PhotoEngine({binary:process.execPath,root,args:[worker]}),service=kind==='Design'?new DesignRaster({binary:process.execPath,root,renderer:{root,engine},store:{}}):new (require('../../src/native/print.cjs').PrintService)({binary:process.execPath,root});let pid;
 try{
  assert.equal((await engine.request('ready')).ready,true);pid=engine.child.pid;t.diagnostic(JSON.stringify({kind,ownedRoot:root,ownedPid:pid}));
  const pending=engine.request('hang'),rejected=assert.rejects(pending,/canceled/);service.active.set('owned',{id:'owned',root,engine,jobs:new PhotoGraphJobs({createEngine:()=>engine}),captured:[],settled:false});
  assert.deepEqual(await service.cancel('owned'),{canceled:true});await rejected;
  let timer;try{assert.equal(await Promise.race([engine.exited.then(()=>true),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),1200);})]),true,'Cancellation returned without stopping its SIGTERM-resistant worker.');}finally{clearTimeout(timer);}
  assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');assert.equal(engine.busy,false);
  await service.cancel('owned');service.active.clear();await engine.dispose();
 }finally{
  if(engine.child){engine.fail(Error('Synthetic fixture cleanup'));engine.child.kill('SIGKILL');await engine.exited;}
  await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');t.diagnostic(JSON.stringify({kind,ownedRoot:root,ownedPid:pid,stopped:true,rootRemoved:true}));
 }
});
