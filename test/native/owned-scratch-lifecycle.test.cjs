const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {ScratchPhotoEngine}=require('../../src/native/owned-scratch-photo.cjs');
const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs');
const child=path.join(__dirname,'../fixtures/owned-scratch-child.cjs');
const wait=async check=>{for(let n=0;n<100;n++){if(await check())return;await new Promise(r=>setTimeout(r,10));}throw Error('Observe the owned synthetic child boundary before the finite deadline.');};
async function fixture(mode,run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-scratch-photo-'));let jobs; jobs=new PhotoGraphJobs({createEngine:()=>new ScratchPhotoEngine({jobs,binary:process.execPath,args:[child,root,mode],root,timeout:5000})});
 const native=jobs.ensureEngine();try{await run({root,jobs,native});}finally{await native.abort(Error('Owned fixture cleanup'));await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
}
async function checkGone(root,owner,pid){await assert.rejects(fs.stat(owner.directory),{code:'ENOENT'});assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');const calls=(await fs.readFile(path.join(root,'child-calls.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);assert.equal(calls.filter(x=>x.method==='canvas.configureOwnedScratch').length,1);return calls;}
test('Synthetic lifecycle: scratch config precedes document open; actual dispose closes original child and anonymous FD before namespace cleanup',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture('good',async({root,jobs,native})=>{
 await jobs.engine.request('doc.new',{});const owner=native.scratchOwner,pid=native.child.pid,held=JSON.parse(await fs.readFile(path.join(root,'held.json')));assert.match(await fs.readlink('/proc/'+pid+'/fd/'+held.fd),/tiles.scratch.*deleted/);
 await assert.rejects(owner.retryCleanup(),/exact scratch worker/);await jobs.dispose();const calls=await checkGone(root,owner,pid);assert(calls.findIndex(x=>x.method==='canvas.configureOwnedScratch')<calls.findIndex(x=>x.method==='doc.new'));assert.equal(jobs.native,null);
}));
test('Synthetic lifecycle: unknown ACK retains owner and never repeats configure; dispose releases only after exact child exit',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture('unknown',async({root,native})=>{
 await assert.rejects(native.request('doc.new'),/staging needs recovery/);const owner=native.scratchOwner,pid=native.child.pid;await fs.stat(owner.directory);await assert.rejects(native.request('doc.new'),/staging needs recovery/);await assert.rejects(owner.retryCleanup(),/exact scratch worker/);await native.dispose();const calls=await checkGone(root,owner,pid);assert(!calls.some(x=>x.method==='doc.new'));
}));
test('Synthetic lifecycle: abort during unacknowledged configuration waits actual exit and settled response before cleanup; replacement is never commanded',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture('inflight',async({root,jobs,native})=>{
 const pending=native.request('doc.new').then(()=>assert.fail('No unacknowledged configure success.'),error=>error);await wait(async()=>{try{await fs.stat(path.join(root,'held.json'));return true;}catch{return false;}});
 const owner=native.scratchOwner,pid=native.child.pid;assert.equal(owner.settled,false);await assert.rejects(native.dispose(),/configuration to settle or abort/);await fs.stat(owner.directory);const abort=native.abort(Error('Cancel original isolated worker'));await new Promise(r=>setTimeout(r,20));await fs.stat(owner.directory);process.kill(pid,0);assert.equal(owner.settled,true,'Abort rejects the outstanding RPC before process exit; the exit owner must still hold.');await assert.rejects(owner.retryCleanup(),/exact scratch worker/);
 const replacement={request:()=>assert.fail('No replacement commands'),child:{pid:999999}};jobs.native=replacement;jobs.generation++;await abort;await pending;await checkGone(root,owner,pid);assert.equal(jobs.native,replacement);await owner.retryCleanup();
}));

test('Synthetic typed sticky failure preserves the original Error and GraphJobs aborts the exact poisoned worker before releasing its owner',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture('good',async({root,jobs,native})=>{
 await jobs.engine.request('doc.new',{});const owner=native.scratchOwner,pid=native.child.pid;let original;
 await assert.rejects(jobs.within(async()=>{try{await jobs.engine.request('test.scratchFailure');}catch(error){original=error;assert.equal(error.code,'CANVAS_OWNED_SCRATCH_FAILED');assert.equal(native.failure,error);throw error;}}),error=>error===original);
 assert.equal(jobs.native,null);assert.equal(jobs.active,null);assert.equal(jobs.recovery,null);const calls=await checkGone(root,owner,pid);assert.equal(calls.filter(x=>x.method==='test.scratchFailure').length,1);assert.equal(calls.at(-1).method,'test.scratchFailure');
}));

for (const [phase, heldReply] of [['before configuring', 1], ['after configuring', 3]]) {
 test('Exact cancellation '+phase+' scratch returns the owned abort and waits for cleanup', {timeout: 15000}, () => fixture('good', async ({root,jobs,native}) => {
  const requestRaw = native.requestRaw.bind(native);
  let pid, release, replies = 0;
  const settle = new Promise(resolve => { release = resolve; });
  native.requestRaw = async (method, params) => {
   const result = await requestRaw(method, params);
   if (method === 'session.list' && ++replies === heldReply) {
    pid = native.child.pid;
    await settle;
   }
   return result;
  };
  const token = jobs.register();
  const result = jobs.run(token, () => jobs.engine.request('doc.new')).then(
   () => assert.fail('Canceled scratch setup must not open a document.'),
   error => error,
  );
  try {
   await wait(() => pid !== undefined);
   const owner = native.scratchOwner;
   const stopping = jobs.cancel(token).then(value => ({value}), error => ({error}));
   release();
   assert.equal((await result).name, 'AbortError');
   assert.deepEqual(await stopping, {value: {requested: true}});
   assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
   const calls = (await fs.readFile(path.join(root,'child-calls.jsonl'),'utf8')).trim().split('\n').map(JSON.parse);
   assert(!calls.some(call => call.method === 'doc.new'));
   if (heldReply === 1) {
    assert.deepEqual(calls.map(call => call.method), ['session.list']);
    await assert.rejects(fs.stat(path.join(root,'source-stages')), {code:'ENOENT'});
   } else {
    assert.equal(owner.workerExited, true);
    await assert.rejects(fs.stat(owner.directory), {code:'ENOENT'});
   }
   assert.equal(jobs.busy, false);
  } finally {
   release();
   await result;
  }
 }));
}

test('Exact cancellation during durable scratch witnessing removes only the unused owned stage', {timeout: 15000, skip: process.platform !== 'linux'}, () => fixture('good', async ({root,jobs,native}) => {
 const readFile = fs.readFile;
 let pid, release;
 const proceed = new Promise(resolve => { release = resolve; });
 fs.readFile = async (file, ...args) => {
  if (native.child && file === '/proc/'+native.child.pid+'/stat') {
   pid = native.child.pid;
   await proceed;
  }
  return readFile(file, ...args);
 };
 const token = jobs.register();
 const result = jobs.run(token, () => jobs.engine.request('doc.new')).then(
  () => assert.fail('Cancellation must leave scratch unconfigured.'),
  error => error,
 );
 try {
  await wait(() => pid !== undefined);
  const owner = native.scratchOwner;
  const stopping = jobs.cancel(token).then(value => ({value}), error => ({error}));
  await native.exited;
  release();
  assert.equal((await result).name, 'AbortError');
  assert.deepEqual(await stopping, {value: {requested: true}});
  assert.throws(() => process.kill(pid, 0), error => error.code === 'ESRCH');
  assert.equal(owner.nativeUsed, false);
  await assert.rejects(fs.stat(owner.directory), {code: 'ENOENT'});
  assert.equal(jobs.busy, false);
 } finally {
  release();
  fs.readFile = readFile;
  await result;
 }
}));
