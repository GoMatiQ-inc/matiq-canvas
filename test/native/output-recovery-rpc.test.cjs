const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Choose the exact output-recovery native candidate.');
test('Actual cleanup RPC is parameter-bounded and leaves unrelated native documents unchanged',{timeout:15000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-output-recovery-rpc-')),engine=new PhotoEngine({binary,root});
 try{
  await engine.request('doc.new',{width:7,height:5,depth:32,background:'white'});await engine.request('engine.execute',{command:'select.rect',params:{x:1,y:1,width:3,height:2}});
  const session=await engine.request('session.list'),doc=await engine.request('doc.inspect'),pixels=(await engine.request('canvas.render',{})).base64;
  assert.deepEqual(await engine.request('canvas.recoverWorkspaceCleanup',{}),{clean:true});assert.equal(engine.cleanupPending,false);
  for(const params of [null,[],{path:'../unowned-output'}])await assert.rejects(engine.request('canvas.recoverWorkspaceCleanup',params),error=>/empty parameter object/.test(error.message)&&!error.nativeCleanupFailed);
  await assert.rejects(engine.request('CANVAS_NATIVE_CLEANUP_PENDING',{}),error=>!error.nativeCleanupFailed);
  assert.equal(engine.cleanupPending,false);assert.equal(engine.failure,null);assert.deepEqual(await engine.request('session.list'),session);assert.deepEqual(await engine.request('doc.inspect'),doc);assert.equal((await engine.request('canvas.render',{})).base64,pixels);
 }finally{
  const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');
 }
});
