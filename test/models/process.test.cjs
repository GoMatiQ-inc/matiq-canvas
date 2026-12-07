const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {LocalModels}=require('../../src/native/models.cjs');
const entry='../../test/fixtures/model-process-worker.cjs';
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-model-process-')),models=new LocalModels(root,{manifest:{id:'synthetic',revision:'fixture',files:[]}});try{await run({root,models});}finally{await models.cancel();assert.equal(models.busy,false);await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}}
async function entered(file){const deadline=Date.now()+3000;while(Date.now()<deadline){try{const pid=Number(await fs.readFile(file,'utf8'));await new Promise(resolve=>setTimeout(resolve,40));return pid;}catch(error){if(error.code!=='ENOENT')throw error;}await new Promise(resolve=>setTimeout(resolve,5));}throw Error('Observe the synthetic native call before testing cancellation.');}
test('Model process preserves worker data and waits for owned process exit before success',{timeout:8000},()=>fixture(async({models})=>{
 const result=await models.run(entry,{bytes:Buffer.from([0,128,255])});assert.deepEqual(result.bytes,[0,128,255]);assert.equal(result.root,models.directory());assert.throws(()=>process.kill(result.pid,0),e=>e.code==='ESRCH');assert.equal(models.busy,false);
}));
test('Model cancellation physically stops a synchronous native call and permits a fresh job',{timeout:8000},()=>fixture(async({root,models})=>{
 const file=path.join(root,'entered'),pending=models.run(entry,{mode:'native',entered:file}),rejected=assert.rejects(pending,/canceled/),pid=await entered(file);
 await assert.rejects(models.remove(),/Cancel/);await Promise.all([models.cancel(),models.cancel()]);await rejected;assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');assert.equal(models.busy,false);
 const next=await models.run(entry,{bytes:Buffer.from([7])});assert.deepEqual(next.bytes,[7]);
}));
test('Model deadline stops native processing and reports timeout rather than success',{timeout:8000},()=>fixture(async({root,models})=>{
 const file=path.join(root,'entered'),pending=models.run(entry,{mode:'native',entered:file},{timeout:400,label:'Synthetic native inference'}),rejected=assert.rejects(pending,/time limit.*stopped/),pid=await entered(file);
 await rejected;assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');assert.equal(models.busy,false);
}));
test('Model errors and empty worker exits remain visible and recoverable',{timeout:8000},()=>fixture(async({models})=>{
 await assert.rejects(models.run(entry,{mode:'error'}),/Synthetic model failure/);await assert.rejects(models.run(entry,{mode:'empty'}),/verified result/);assert.equal(models.busy,false);
}));
test('Concurrent startup cancellation never sends work or leaves a model process',{timeout:8000},async()=>{
 const {ModelProcess}=require('../../src/native/model-process.cjs'),worker=new ModelProcess(require.resolve('../fixtures/model-process-worker.cjs'),{workerData:{bytes:Buffer.from([1])}}),pid=worker.pid,messages=[];worker.on('message',value=>messages.push(value));const failures=[];worker.on('error',error=>failures.push(error));
 await Promise.all([worker.terminate(),worker.terminate()]);assert.equal(worker.closed,true);assert.deepEqual(messages,[]);assert.deepEqual(failures,[]);assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');
});

test('Utility fatal errors stay actionable and private until exit while Node errors retain identity',{timeout:8000},async()=>{
 const source=String.raw`
 const assert=require('node:assert/strict'),{EventEmitter}=require('node:events'),Module=require('node:module');
 const load=Module._load,descriptor=Object.getOwnPropertyDescriptor(process.versions,'electron'),children=[];
 const child=()=>{const value=new EventEmitter();value.pid=process.pid;children.push(value);return value;};
 Module._load=function(id,...args){if(id==='electron')return {utilityProcess:{fork:child}};if(id==='node:child_process')return {fork:child};return load.call(this,id,...args);};
 const {LocalModels}=require(${JSON.stringify(require.resolve('../../src/native/models.cjs'))});
 const run=async utility=>{
  if(utility)Object.defineProperty(process.versions,'electron',{value:'synthetic',configurable:true});else delete process.versions.electron;
  const models=new LocalModels('synthetic-model-root',{manifest:{id:'synthetic',revision:'fixture',files:[]}}),job=models.run('unused-synthetic-worker',{});let settled=false;
  const rejected=assert.rejects(job,error=>{assert(error instanceof Error);if(utility){assert.match(error.message,/utility process failed.*Preserve the image/);assert(error.message.length<256);const diagnostic=require('node:util').inspect(error);assert(!diagnostic.includes('PRIVATE_REPORT_SENTINEL'));assert(!diagnostic.includes('PRIVATE_LOCATION_SENTINEL'));}else assert.equal(error,failure);return true;}).then(()=>{settled=true;});
  await new Promise(resolve=>setImmediate(resolve));const owned=children.at(-1),failure=new Error('Ordinary Node launch failure');
  owned.emit('error',...(utility?['FatalError','PRIVATE_LOCATION_SENTINEL','PRIVATE_REPORT_SENTINEL']:[failure]));
  await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);assert.equal(models.busy,true);
  owned.emit(utility?'exit':'close',1);await rejected;assert.equal(models.busy,false);
 };
 (async()=>{try{await run(true);await run(false);}finally{Module._load=load;if(descriptor)Object.defineProperty(process.versions,'electron',descriptor);else delete process.versions.electron;}})().catch(error=>{console.error(error);process.exitCode=1;});
 `;
 await require('node:util').promisify(require('node:child_process').execFile)(process.execPath,['-e',source],{timeout:5000,maxBuffer:4096});
});
