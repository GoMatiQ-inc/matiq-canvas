const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {retainSourceBytes}=require('../../src/native/source-file.cjs');
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-retained-source-bytes-'));try{await run(root);}finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}}
test('Buffer retention publishes exact bytes and refuses overwrite without a second full source copy',{timeout:10000},()=>fixture(async root=>{
 const bytes=Buffer.alloc(3*65536,93),target=path.join(root,'retained.png'),expected=digest(bytes),result=await retainSourceBytes(bytes,{target,expectedSourceHash:expected});
 assert.equal(result.sourceHash,expected);assert.equal(result.size,bytes.length);assert.deepEqual(await fs.readFile(target),bytes);assert.equal((await fs.stat(target)).mode&0o777,0o600);
 await assert.rejects(retainSourceBytes(Buffer.from('foreign'),{target,expectedSourceHash:digest(Buffer.from('foreign'))}),{code:'EEXIST'});assert.deepEqual(await fs.readFile(target),bytes);assert.deepEqual(await fs.readdir(root),['retained.png']);
}));
test('Mutable source buffers fail exact identity before publication',{timeout:10000},()=>fixture(async root=>{
 const bytes=Buffer.alloc(3*65536,93),expected=digest(bytes),target=path.join(root,'retained.png'),open=fs.open;let changed=false;
 fs.open=async function(...args){const handle=await open(...args);if(args[1]==='wx'){const write=handle.writeFile.bind(handle);handle.writeFile=async chunk=>{await write(chunk);if(!changed){changed=true;bytes.fill(17,65536);}};}return handle;};
 try{await assert.rejects(retainSourceBytes(bytes,{target,expectedSourceHash:expected}),/has changed/);}finally{fs.open=open;}
 assert.equal(changed,true);assert.deepEqual(await fs.readdir(root),[]);
}));
test('Source retention cancellation preserves the original namespace without a partial publish',{timeout:10000},()=>fixture(async root=>{
 const bytes=Buffer.alloc(65536,33),target=path.join(root,'retained.png'),abort=new AbortController();abort.abort(Error('Canceled owned source creation'));
 await assert.rejects(retainSourceBytes(bytes,{target,expectedSourceHash:digest(bytes),signal:abort.signal}),/Canceled owned source creation/);assert.deepEqual(await fs.readdir(root),[]);
}));

test('Foreign replacement of a positively created temp is retained until exact owned inode is restored',{timeout:10000},()=>fixture(async root=>{
 const bytes=Buffer.from('verified owned buffer'),target=path.join(root,'retained.png'),saved=path.join(root,'owned-saved.tmp'),foreignSaved=path.join(root,'foreign-preserved.tmp'),open=fs.open;let temporary,replaced=false;
 fs.open=async function(...args){const handle=await open(...args);if(args[1]==='wx'){temporary=String(args[0]);const close=handle.close.bind(handle);handle.close=async()=>{await close();if(!replaced){replaced=true;await fs.rename(temporary,saved);await fs.writeFile(temporary,'foreign replacement bytes');}};}return handle;};
 let failure;try{await retainSourceBytes(bytes,{target,expectedSourceHash:digest(bytes)});}catch(error){failure=error;}finally{fs.open=open;}
 assert.equal(typeof failure?.retryCleanup,'function');assert.equal(await fs.readFile(temporary,'utf8'),'foreign replacement bytes');assert.equal(await fs.readFile(saved,'utf8'),bytes.toString());await assert.rejects(fs.stat(target),{code:'ENOENT'});
 await assert.rejects(failure.retryCleanup(),/cleanup still needs/);assert.equal(await fs.readFile(temporary,'utf8'),'foreign replacement bytes');
 await fs.rename(temporary,foreignSaved);await fs.rename(saved,temporary);await failure.retryCleanup();await assert.rejects(fs.stat(temporary),{code:'ENOENT'});assert.equal(await fs.readFile(foreignSaved,'utf8'),'foreign replacement bytes');
}));
test('Unknown output identity retains the exact live descriptor and temp until stat and close recover',{timeout:10000},()=>fixture(async root=>{
 const bytes=Buffer.from('verified owned buffer'),target=path.join(root,'retained.png'),open=fs.open;let handle,originalStat,temporary,fail=true;
 fs.open=async function(...args){const result=await open(...args);if(args[1]==='wx'){handle=result;temporary=String(args[0]);originalStat=result.stat.bind(result);result.stat=async(...params)=>{if(fail)throw Object.assign(Error('Injected temporary identity lookup failure'),{code:'EIO'});return originalStat(...params);};}return result;};
 let failure;try{await retainSourceBytes(bytes,{target,expectedSourceHash:digest(bytes)});}catch(error){failure=error;}finally{fs.open=open;}
 assert.equal(typeof failure?.retryCleanup,'function');assert(handle.fd>=0);assert.equal((await fs.stat(temporary)).isFile(),true);await assert.rejects(fs.stat(target),{code:'ENOENT'});
 await assert.rejects(failure.retryCleanup(),/cleanup still needs/);assert(handle.fd>=0);fail=false;await failure.retryCleanup();assert.equal(handle.fd,-1);await assert.rejects(fs.stat(temporary),{code:'ENOENT'});await assert.rejects(fs.stat(target),{code:'ENOENT'});
}));
