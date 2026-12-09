const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {GeneratedSourceStage,withGeneratedSources}=require('../../src/native/generated-source-stage.cjs');
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-source-stage-owner-')),held=[],calls=[],identity='11111111-1111-4111-8111-111111111111',engine={root,child:{pid:process.pid},failure:null,cleanupPending:false,request:async(method,value)=>{
  calls.push({method,value});if(method==='session.list')return {active:0,documents:[{index:0,identity}]};
  if(method==='canvas.planGeneratedSources')return {index:0,identity,sources:[1,2].map(token=>({token:String(token),name:'source-'+token+'.pcraft'}))};
  if(method==='canvas.prepareGeneratedSources'){
   for(const file of value.files){const name=path.join(value.stageDirectory,file.name),stat=await fs.lstat(name,{bigint:true});assert.equal(stat.ino.toString(),file.ino);assert.equal(stat.dev.toString(),file.dev);assert.equal(stat.size,0n);assert.equal(stat.ctimeNs.toString(),file.ctimeNs);
    await fs.writeFile(name,Buffer.from('encoded-source-'+file.token),{flag:'r+'});held.push(await fs.open(name,'r'));await fs.unlink(name);
   }return {prepared:true,index:0,identity,count:value.files.length};
  }throw Error('Unexpected synthetic native method: '+method);
 }};
 try{await run({root,engine,calls,held,identity});}
 finally{for(const fd of held)await fd.close();await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
}
test('Exact empty-file witnesses precede native preparation; anonymous source owners outlive the removed directory',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture(async({root,engine,calls,held})=>{
 let writes=0;assert.equal(await withGeneratedSources({root,engine},async()=>{writes++;return 'saved';}),'saved');assert.equal(writes,1);assert.equal(calls.filter(c=>c.method==='canvas.prepareGeneratedSources').length,1);assert.deepEqual(await fs.readdir(path.join(root,'source-stages')),[]);
 for(const [i,fd]of held.entries())assert.equal((await fd.readFile()).toString(),'encoded-source-'+(i+1));
}));
test('Oversized or substituted source plans fail before any stage creation or save',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture(async({root,engine,identity})=>{
 const original=engine.request;let writes=0;
 for(const sources of [Array.from({length:65},(_,i)=>({token:String(i+1),name:'source-'+(i+1)+'.pcraft'})),[{token:'1',name:'../foreign'}],[{token:'1',name:'source-1.pcraft'},{token:'1',name:'source-1.pcraft'}]]){
  engine.request=async(method,value)=>method==='canvas.planGeneratedSources'?{index:0,identity,sources}:original(method,value);
  await assert.rejects(withGeneratedSources({root,engine},async()=>writes++),/bounded|unique/);await assert.rejects(fs.stat(path.join(root,'source-stages')),e=>e.code==='ENOENT');
 }assert.equal(writes,0);
}));
test('Native semantic failure removes only the witnessed partial files and never starts the outer save',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture(async({root,engine})=>{
 const original=engine.request;let writes=0;
 engine.request=async(method,value)=>{if(method==='canvas.prepareGeneratedSources'){await fs.writeFile(path.join(value.stageDirectory,value.files[0].name),'partial',{flag:'r+'});throw Error('synthetic checked encoding failure');}return original(method,value);};
 await assert.rejects(withGeneratedSources({root,engine},async()=>writes++),/checked encoding failure/);assert.equal(writes,0);assert.deepEqual(await fs.readdir(path.join(root,'source-stages')),[]);
}));
test('Foreign create-new collisions remain untouched and hold the occupied directory for exact retry',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture(async({root,engine,calls})=>{
 let foreign;const injected={...fs,open:async(file,...args)=>{if(path.basename(file)==='source-2.pcraft'&&args[0]==='wx'){foreign=file;await fs.writeFile(file,'foreign bytes',{flag:'wx'});}return fs.open(file,...args);}};let failure;
 try{await withGeneratedSources({root,engine,fs:injected},async()=>assert.fail('Do not save after an unowned leaf collision.'));}catch(error){failure=error;}
 assert(failure?.atomicFile.cleanupPending);assert.equal(await fs.readFile(foreign,'utf8'),'foreign bytes');assert.equal(calls.filter(c=>c.method==='canvas.prepareGeneratedSources').length,0);
 await fs.unlink(foreign);await failure.retryCleanup();assert.equal(failure.atomicFile.cleanupPending,false);assert.deepEqual(await fs.readdir(path.join(root,'source-stages')),[]);
}));
test('A replaced owned leaf is refused, and retry never repeats native preparation or the outer save',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture(async({root,engine,calls})=>{
 const original=engine.request;let foreign,moved,failure,preparations=0;
 engine.request=async(method,value)=>{if(method==='canvas.prepareGeneratedSources'){preparations++;foreign=path.join(value.stageDirectory,value.files[0].name);moved=foreign+'.owned';await fs.rename(foreign,moved);await fs.writeFile(foreign,'replacement',{flag:'wx'});throw Error('synthetic replacement during preparation');}return original(method,value);};
 try{await withGeneratedSources({root,engine},async()=>assert.fail('Do not save a substituted source.'));}catch(error){failure=error;}
 assert(failure?.atomicFile.cleanupPending);assert.equal(await fs.readFile(foreign,'utf8'),'replacement');await assert.rejects(failure.retryCleanup(),/not this stage/);
 await fs.unlink(foreign);await fs.rename(moved,foreign);await failure.retryCleanup();assert.equal(failure.atomicFile.cleanupPending,false);assert.equal(preparations,1);
}));
test('Directory descriptor close failure retains one owner and serialized cleanup retries do not rerun preparation',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture(async({root,engine,calls})=>{
 let denied=true,dirHandle;const injected={...fs,open:async(file,...args)=>{const handle=await fs.open(file,...args);if(args[0]==='r'&&path.dirname(file)===path.join(root,'source-stages')){dirHandle=handle;const close=handle.close.bind(handle);handle.close=async()=>{if(denied)throw Error('synthetic directory close denial');return close();};}return handle;}};let failure;
 try{await withGeneratedSources({root,engine,fs:injected},async()=>true);}catch(error){failure=error;}
 assert(failure?.atomicFile.cleanupPending);assert(dirHandle.fd>=0);assert.deepEqual(await fs.readdir(path.join(root,'source-stages')),[]);denied=false;await Promise.all([failure.retryCleanup(),failure.retryCleanup()]);assert.equal(dirHandle.fd,-1);assert.equal(failure.atomicFile.cleanupPending,false);assert.equal(calls.filter(c=>c.method==='canvas.prepareGeneratedSources').length,1);
}));


test('Interrupted preparation keeps witnessed files until the exact worker exit and then cleans without native replay',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture(async({root,engine,calls})=>{
 const original=engine.request;let finish,entered,writes=0,preparations=0;const ready=new Promise(resolve=>entered=resolve);
 engine.request=async(method,value)=>{if(method==='canvas.prepareGeneratedSources'){preparations++;await fs.writeFile(path.join(value.stageDirectory,value.files[0].name),'partial',{flag:'r+'});engine.failure=Error('synthetic interrupted native process');engine.exited=new Promise(resolve=>finish=resolve);entered();throw engine.failure;}return original(method,value);};
 const pending=withGeneratedSources({root,engine},async()=>writes++);const rejected=assert.rejects(pending,/interrupted native process/);await ready;await new Promise(resolve=>setTimeout(resolve,20));const dirs=await fs.readdir(path.join(root,'source-stages'));assert.equal(dirs.length,1);try{assert.equal((await fs.readdir(path.join(root,'source-stages',dirs[0]))).length,3);}finally{engine.child.exitCode=0;finish();}await rejected;assert.equal(writes,0);assert.equal(preparations,1);assert.deepEqual(await fs.readdir(path.join(root,'source-stages')),[]);
}));
test('A stale stage cleanup waits for the old worker and never sends a command to its replacement generation',{timeout:15000,skip:process.platform!=='linux'?'Linux process/descriptor fixture':false},()=>fixture(async({root,engine})=>{
 const original=engine.request,tracked=new Map(),replacement={root,child:{pid:process.pid+1},request:()=>assert.fail('Do not command the replacement worker from an old owner.')},jobs={native:engine,generation:1,ensureEngine(){return this.native;},track(key,fn){tracked.set(key,fn);},forget(key){tracked.delete(key);},skipNativeCleanup:()=>assert.fail('Do not stop a replacement generation for an old stage.')};
 engine.request=async(method,value)=>{if(method==='canvas.prepareGeneratedSources'){engine.failure=Error('old worker stopped');engine.child.exitCode=0;engine.exited=Promise.resolve();jobs.native=replacement;jobs.generation=2;throw engine.failure;}return original(method,value);};
 await assert.rejects(withGeneratedSources({root,engine,jobs},async()=>assert.fail('Do not save after the bound worker exits.')),/old worker stopped/);assert.equal(jobs.native,replacement);assert.equal(tracked.size,0);assert.deepEqual(await fs.readdir(path.join(root,'source-stages')),[]);
}));


test('An exact cancellation during process witnessing fails as AbortError and keeps unrelated lookup errors', {timeout:15000,skip:process.platform!=='linux'?'Linux process witness':false},async()=>{
 const {spawn}=require('node:child_process'),{once}=require('node:events');
 const {persistStageJournal}=require('../../src/native/generated-source-stage-journal.cjs');
 const peer=spawn(process.execPath,['-e','process.exit(0)'],{stdio:'ignore'});
 await once(peer,'exit');
 const controller=new AbortController(),reason=Object.assign(Error('Cancel the exact stage owner.'),{name:'AbortError'});
 const fs={open(){assert.fail('Never publish a journal without a live native process witness.');}};
 const owner={fs,child:{get pid(){controller.abort(reason);return peer.pid;}},jobs:{signal:controller.signal}};
 await assert.rejects(persistStageJournal(owner),error=>error===reason);
 await assert.rejects(persistStageJournal({fs,child:{pid:peer.pid}}),error=>error.code==='ENOENT');
});
