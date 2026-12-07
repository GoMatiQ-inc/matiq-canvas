const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {PhotoEngine}=require('../../src/native/photo.cjs');
async function fixture(run,timeout=2000){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-transport-')),engine=new PhotoEngine({binary:process.execPath,root,timeout,args:[path.join(__dirname,'transport-worker.cjs'),root]});let pid;try{await run(engine);pid=engine.child?.pid;}finally{pid||=engine.child?.pid;if(engine.cleanupPending&&!engine.failure){await engine.request('allowCleanup');await engine.request('canvas.recoverWorkspaceCleanup',{});}await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
test('Concurrent first requests share one owned worker and matching response IDs',{timeout:5000},()=>fixture(async engine=>{const values=await Promise.all([engine.request('first',{value:1}),engine.request('second',{value:2})]);assert.equal(values[0].pid,values[1].pid);assert.equal(values[0].params.value,1);assert.equal(values[1].params.value,2);assert.equal(engine.busy,false);}));
test('Native operation errors remain visible and permit a subsequent request',{timeout:5000},()=>fixture(async engine=>{await assert.rejects(engine.request('error'),/Synthetic operation failed/);assert.equal((await engine.request('next',{ok:true})).params.ok,true);}));
test('Malformed replies fail every pending request and stop the owned worker',{timeout:5000},()=>fixture(async engine=>{const results=await Promise.allSettled([engine.request('invalid'),engine.request('other')]);assert(results.every(result=>result.status==='rejected'));await assert.rejects(engine.request('next'),/invalid response/);}));
test('Timeouts retain an explicit unknown-edit recovery instruction',{timeout:5000},()=>fixture(async engine=>{await assert.rejects(engine.request('hang'),/do not repeat an unconfirmed edit/);assert.equal(engine.busy,false);},80));
test('Unexpected worker exit never leaves a live transport success state',{timeout:5000},()=>fixture(async engine=>{await assert.rejects(engine.request('exit'),/engine exited/);await assert.rejects(engine.request('next'),/engine exited/);}));
test('Cancel during worker startup rejects the pending request without leaving a process',{timeout:5000},()=>fixture(async engine=>{
 const pending=engine.request('hang'),rejected=assert.rejects(pending,/canceled/);
 await engine.abort(Error('Owned job canceled.'));await rejected;assert.equal(engine.child,null);assert.equal(engine.busy,false);await assert.rejects(engine.request('next'),/canceled/);
}));
test('Concurrent owned-worker aborts settle requests once and verify shutdown',{timeout:5000},()=>fixture(async engine=>{
 await engine.request('ready');const pid=engine.child.pid,pending=engine.request('hang'),rejected=assert.rejects(pending,/canceled/);
 await Promise.all([engine.abort(Error('Owned job canceled.')),engine.abort(Error('Owned job canceled.'))]);await rejected;assert.equal(engine.child,null);assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await engine.abort(Error('Owned job canceled.'));
}));

test('Native cleanup metadata retains its live owner until exact recovery without failing the main session',{timeout:5000},()=>fixture(async engine=>{
 await engine.request('ready');const pid=engine.child.pid;await assert.rejects(engine.request('cleanupPending'),error=>error.code==='CANVAS_NATIVE_CLEANUP_PENDING'&&error.nativeCleanupFailed===true);assert(engine.cleanupPending);assert.equal(engine.failure,null);await fs.stat(path.join(engine.root,'owned-native-save.tmp'));
 await assert.rejects(engine.abort(Error('Cancel')),/Recover the owned native save/);await assert.rejects(engine.dispose(),/Recover the owned native save/);assert.equal((await engine.request('readonly')).pid,pid);await engine.request('refuseCleanup');await assert.rejects(engine.request('canvas.recoverWorkspaceCleanup',{}),/still held/);assert(engine.cleanupPending);await fs.stat(path.join(engine.root,'owned-native-save.tmp'));await engine.request('allowCleanup');assert.deepEqual(await engine.request('canvas.recoverWorkspaceCleanup',{}),{clean:true});assert.equal(engine.cleanupPending,false);await assert.rejects(fs.stat(path.join(engine.root,'owned-native-save.tmp')),{code:'ENOENT'});assert.equal((await engine.request('next')).pid,pid);
}));
test('Error text and unrelated metadata cannot forge native cleanup ownership',{timeout:5000},()=>fixture(async engine=>{
 for(const method of ['codeText','otherCode']){await assert.rejects(engine.request(method),error=>!error.nativeCleanupFailed);assert.equal(engine.cleanupPending,false);assert.equal(engine.failure,null);assert((await engine.request('next')).pid);}
}));

test('A slow cleanup acknowledgement retains its response ID and live descriptor instead of killing its owner',{timeout:5000},()=>fixture(async engine=>{
 await engine.request('ready');const pid=engine.child.pid;await assert.rejects(engine.request('cleanupPending'),/needs recovery/);await engine.request('delayCleanup',{milliseconds:100});engine.timeout=10;await assert.rejects(engine.request('canvas.recoverWorkspaceCleanup',{}),error=>error.nativeCleanupFailed===true);assert.equal(engine.failure,null);assert.equal(engine.child.pid,pid);assert(engine.cleanupPending&&engine.busy);await fs.stat(path.join(engine.root,'owned-native-save.tmp'));await assert.rejects(engine.request('canvas.recoverWorkspaceCleanup',{}),/still running/);await assert.rejects(engine.abort(Error('Cancel')),/Recover the owned native save/);
 engine.timeout=2000;const deadline=Date.now()+2000;while(engine.busy&&Date.now()<deadline)await new Promise(resolve=>setTimeout(resolve,10));assert.equal(engine.busy,false);assert.equal(engine.cleanupPending,false);assert.equal(engine.failure,null);assert.equal((await engine.request('next')).pid,pid);await assert.rejects(fs.stat(path.join(engine.root,'owned-native-save.tmp')),{code:'ENOENT'});
}));
