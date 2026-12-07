// Synthetic utility-process probe. Launch through model-process-launcher.cjs, never a normal profile.
const {app}=require('electron'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {claimFixtureProfile,completeFixture}=require('./model-process-profile.cjs');
const root=claimFixtureProfile(app);
const {LocalModels}=require('../../src/native/models.cjs');
app.whenReady().then(async()=>{
 const models=new LocalModels(path.join(root,'models'),{manifest:{id:'synthetic',revision:'fixture',files:[]}}),entry='../../test/fixtures/model-process-worker.cjs',pids=[];
 try{
  const out=await models.run(entry,{bytes:Buffer.from([3,128,255])});pids.push(out.pid);assert.deepEqual(out.bytes,[3,128,255]);assert.throws(()=>process.kill(out.pid,0),e=>e.code==='ESRCH');
  const entered=path.join(root,'entered'),job=models.run(entry,{mode:'native',entered}),rejected=assert.rejects(job,/canceled/);let pid;const deadline=Date.now()+5000;
  while(Date.now()<deadline){try{pid=Number(await fs.readFile(entered,'utf8'));break;}catch(error){if(error.code!=='ENOENT')throw error;}await new Promise(resolve=>setTimeout(resolve,5));}
  assert(Number.isSafeInteger(pid)&&pid>1,'Observe the utility process before cancellation.');pids.push(pid);await new Promise(resolve=>setTimeout(resolve,40));await models.cancel();await rejected;assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');assert.equal(models.busy,false);
  const next=await models.run(entry,{bytes:Buffer.from([9])});pids.push(next.pid);assert.deepEqual(next.bytes,[9]);assert.throws(()=>process.kill(next.pid,0),e=>e.code==='ESRCH');
 }finally{await models.cancel();assert.equal(models.busy,false);}
 completeFixture(root,[...new Set([...pids,...app.getAppMetrics().map(metric=>metric.pid).filter(pid=>pid!==process.pid)])]);
}).then(()=>app.exit(0),error=>{console.error(error);app.exit(1);});
