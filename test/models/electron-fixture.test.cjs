const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path');
const {runModelProcessFixture}=require('../fixtures/model-process-launcher.cjs'),fixture=path.join(__dirname,'../fixtures/model-process-launcher-worker.cjs');
const absent=async root=>assert.rejects(fs.lstat(root),error=>error.code==='ENOENT');
test('Synthetic outer owner sets profiles before readiness and removes descendants and root after exit',{timeout:15000},async()=>{
 const result=await runModelProcessFixture(process.execPath,{fixture,args:['success'],timeout:10000});
 assert.equal(result.electron,null,'A mocked app is not actual Electron qualification.');assert.equal(result.cleanupVerified,true);assert.equal(result.modelPids.length,3);assert(result.stoppedPids.length>0,'Observe and stop the deliberately retained descendant.');
 for(const pid of [...result.modelPids,...result.stoppedPids])assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await absent(result.fixtureRoot);
});
test('Synthetic outer owner cleans its root when startup fails before app readiness',{timeout:8000},async()=>{
 let failure;await assert.rejects(runModelProcessFixture(process.execPath,{fixture,args:['startup-failure'],timeout:3000}),error=>{failure=error;assert.match(error.message,/code 7.*Synthetic startup failure/);return true;});await absent(failure.fixtureRoot);
});
test('Synthetic outer watchdog stops its owned process group and removes the isolated profile',{timeout:8000},async()=>{
 let failure;await assert.rejects(runModelProcessFixture(process.execPath,{fixture,args:['timeout'],timeout:150}),error=>{failure=error;assert.match(error.message,/exceeded its watchdog/);assert(error.observedPids.length>0);for(const pid of error.observedPids)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');return true;});await absent(failure.fixtureRoot);
});

test('Synthetic interruption still completes owned cleanup and restores signal listeners',{timeout:8000},async()=>{
 const listeners=Object.fromEntries(['SIGINT','SIGTERM'].map(signal=>[signal,process.listenerCount(signal)]));let failure;
 const pending=runModelProcessFixture(process.execPath,{fixture,args:['timeout'],timeout:3000}),signal=setTimeout(()=>process.emit('SIGTERM'),150);
 try{await assert.rejects(pending,error=>{failure=error;assert.match(error.message,/interrupted/);return true;});}finally{clearTimeout(signal);}
 await absent(failure.fixtureRoot);for(const pid of failure.observedPids)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');for(const signal of Object.keys(listeners))assert.equal(process.listenerCount(signal),listeners[signal]);
});

test('Synthetic unresponsive child is forcibly stopped before profile cleanup succeeds',{timeout:8000},async()=>{
 let failure;await assert.rejects(runModelProcessFixture(process.execPath,{fixture,args:['ignore-term'],timeout:300}),error=>{failure=error;assert.match(error.message,/exceeded its watchdog/);assert(error.observedPids.length>0);return true;});
 for(const pid of failure.observedPids)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await absent(failure.fixtureRoot);
});

test('Fixture CLI requires an explicitly selected runtime and never launches a fallback',{timeout:5000},async()=>{
 const env={...process.env};delete env.CANVAS_ELECTRON_BINARY;
 await assert.rejects(require('node:util').promisify(require('node:child_process').execFile)(process.execPath,[require.resolve('../fixtures/model-process-launcher.cjs')],{env,timeout:2000,maxBuffer:4096}),error=>{assert.equal(error.code,1);assert.match(error.stderr,/Set CANVAS_ELECTRON_BINARY.*verified absolute Electron45.2.3/);return true;});
});
