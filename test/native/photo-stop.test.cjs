const {test}=require('node:test'),assert=require('node:assert/strict');
const {stopOwnedProcess}=require('../../src/native/photo.cjs');
test('Exited native children still require bounded stream-close confirmation',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let kills=0,finish;const child={kill(){kills++;}},exited=new Promise(resolve=>finish=resolve);
 const stopped=stopOwnedProcess(child,exited,()=>true),checked=assert.rejects(stopped,/streams have not closed/);
 t.mock.timers.tick(5000);await checked;assert.equal(kills,0,'Do not signal an already exited process identity.');
 finish();await stopOwnedProcess(child,exited,()=>true);assert.equal(kills,0,'Permit cleanup retry after closure is confirmed.');
});
test('Delayed native stream closure settles cleanup without signaling an exited child',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 let finish,kills=0;const exited=new Promise(resolve=>finish=resolve),stopped=stopOwnedProcess({kill(){kills++;}},exited,()=>true);
 t.mock.timers.tick(4000);finish();await stopped;assert.equal(kills,0);
});
