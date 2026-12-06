// Focused synthetic utility-process lifecycle test, not installed-shell qualification.
const {app}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {LocalModels}=require('../../src/native/models.cjs');
app.whenReady().then(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-electron-model-process-')),models=new LocalModels(root,{manifest:{id:'synthetic',revision:'fixture',files:[]}}),entry='../../test/fixtures/model-process-worker.cjs';
 try{
  const out=await models.run(entry,{bytes:Buffer.from([3,128,255])});assert.deepEqual(out.bytes,[3,128,255]);assert.throws(()=>process.kill(out.pid,0),e=>e.code==='ESRCH');
  const entered=path.join(root,'entered'),job=models.run(entry,{mode:'native',entered}),rejected=assert.rejects(job,/canceled/);let pid;const deadline=Date.now()+5000;
  while(Date.now()<deadline){try{pid=Number(await fs.readFile(entered,'utf8'));break;}catch(error){if(error.code!=='ENOENT')throw error;}await new Promise(resolve=>setTimeout(resolve,5));}
  assert(pid,'Observe the utility process before cancellation.');await new Promise(resolve=>setTimeout(resolve,40));await models.cancel();await rejected;assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');assert.equal(models.busy,false);
  const next=await models.run(entry,{bytes:Buffer.from([9])});assert.deepEqual(next.bytes,[9]);console.log('Electron utility model process: IPC, native-call cancellation, fresh job and owned shutdown passed.');
 }finally{await models.cancel();assert.equal(models.busy,false);await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
}).then(()=>app.exit(0),error=>{console.error(error);app.exit(1);});
