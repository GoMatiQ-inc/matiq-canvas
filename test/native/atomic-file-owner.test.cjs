const {assertOwnedFileHandle,assertClosedFileHandle}=require('../fixtures/file-handle-owner.cjs');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {writeAtomicFile,copyAtomicFile,syncDirectory,recoverAtomicCleanup,atomicCleanupHooks}=require('../../src/native/atomic-file.cjs');
const {createStore}=require('../../src/native/store.cjs'),{PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs');
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-atomic-owner-')),handles=[];
 const hold=handle=>{handles.push(handle);return handle;};
 try{await run(root,hold);}finally{for(const handle of handles)try{await handle.close();}catch{}await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
}
function proxy(handle,overrides){return new Proxy(handle,{get(target,key){if(overrides[key])return overrides[key];const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});}
async function failure(promise){try{await promise;assert.fail('Expected an owned filesystem failure.');}catch(error){if(error.code==='ERR_ASSERTION')throw error;return error;}}
function messages(error){return [error.message,...(error.errors||[]).flatMap(messages),...(error.cause?messages(error.cause):[])];}
test('Real write and copy handles stay owned until confirmed close; only copy candidates are removed',()=>fixture(async(root,hold)=>{
 for(const copy of [false,true]){
  const directory=path.join(root,String(copy));await fs.mkdir(directory);const target=path.join(directory,'target'),source=path.join(directory,'source');await fs.writeFile(target,'OLD');await fs.writeFile(source,'NEW');
  let blocked=true,temp,raw,renames=0;
  const injected={...fs,rename:async(...args)=>{renames++;return fs.rename(...args);},open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(!file.endsWith('.tmp'))return handle;temp=file;raw=handle;return proxy(handle,{close:async()=>{if(blocked)throw Error('held real close');return handle.close();}});}};
  const error=await failure(copy?copyAtomicFile(source,target,{fs:injected}):writeAtomicFile(target,'NEW',{fs:injected}));
  assert.equal(atomicCleanupHooks(error).length,1);assert.equal(error.atomicFile.published,false);assert.equal(error.atomicFile.cleanupPending,true);
  await assertOwnedFileHandle(raw,temp);if(process.platform==='linux')assert.equal(await fs.readFile('/proc/self/fd/'+raw.fd,'utf8'),'NEW');assert.equal(await fs.readFile(target,'utf8'),'OLD');assert.equal(await fs.readFile(temp,'utf8'),'NEW');
  await assert.rejects(recoverAtomicCleanup(error),/pending/);blocked=false;
  const fd=raw.fd;await Promise.all([error.retryCleanup(),recoverAtomicCleanup(error)]);assert.equal(error.atomicFile.cleanupPending,false);assert.equal(renames,0);
  await assertClosedFileHandle(raw,fd);
  if(copy)await assert.rejects(fs.stat(temp),{code:'ENOENT'});else assert.equal(await fs.readFile(temp,'utf8'),'NEW');
  assert.equal(await fs.readFile(target,'utf8'),'OLD');assert.equal(await recoverAtomicCleanup(Error('ordinary')),false);
 }
}));
test('After publication only pending directory sync/close recovers; replacement target is never replayed',()=>fixture(async(root,hold)=>{
 const target=path.join(root,'target');await fs.writeFile(target,'OLD');let blocked=true,raw,renames=0,syncs=0;
 const injected={...fs,rename:async(...args)=>{renames++;return fs.rename(...args);},open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(file!==root)return handle;raw=handle;return proxy(handle,{sync:async()=>{syncs++;if(blocked)throw Error('original directory sync');return handle.sync();},close:async()=>{if(blocked)throw Error('directory close');return handle.close();}});}};
 const error=await failure(writeAtomicFile(target,'NEW',{fs:injected}));assert.equal(error.atomicFile.published,true);assert.equal(error.atomicFile.directorySyncPending,true);assert(messages(error).some(s=>s.includes('original directory sync')));
 assert.equal(await fs.readFile(target,'utf8'),'NEW');await raw.stat();await fs.writeFile(target,'OTHER-WRITER');blocked=false;
 const fd=raw.fd;await recoverAtomicCleanup(error);assert.equal(renames,1);assert.equal(syncs,3);assert.equal(await fs.readFile(target,'utf8'),'OTHER-WRITER');await assertClosedFileHandle(raw,fd);
}));
test('A directory close failure after successful fsync retries close without another sync',()=>fixture(async(root,hold)=>{
 let blocked=true,syncs=0,raw;
 const injected={...fs,open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));raw=handle;return proxy(handle,{sync:async()=>{syncs++;return handle.sync();},close:async()=>{if(blocked)throw Error('held directory close');return handle.close();}});}};
 const error=await failure(syncDirectory(root,injected));await raw.stat();assert.equal(syncs,1);blocked=false;await recoverAtomicCleanup(error);assert.equal(syncs,1);assert.equal(raw.fd,-1);
}));
test('Atomic copy never adopts or removes an EEXIST foreign candidate',()=>fixture(async(root,hold)=>{
 const source=path.join(root,'source'),target=path.join(root,'target');await fs.writeFile(source,'SOURCE');await fs.writeFile(target,'OLD');let foreign;
 const injected={...fs,open:async(file,...args)=>{if(file.endsWith('.tmp')){foreign=file;await fs.writeFile(file,'FOREIGN');throw Object.assign(Error('already occupied'),{code:'EEXIST'});}return hold(await fs.open(file,...args));}};
 const error=await failure(copyAtomicFile(source,target,{fs:injected}));await recoverAtomicCleanup(error);
 assert.equal(await fs.readFile(foreign,'utf8'),'FOREIGN');assert.equal(await fs.readFile(target,'utf8'),'OLD');assert.equal(await fs.readFile(source,'utf8'),'SOURCE');
}));
test('Copy cleanup preserves a replaced candidate until exact inode ownership is restored',()=>fixture(async(root,hold)=>{
 const source=path.join(root,'source'),target=path.join(root,'target'),moved=path.join(root,'owned-moved'),foreign=path.join(root,'foreign-retained');await fs.writeFile(source,'SOURCE');await fs.writeFile(target,'OLD');let temp;
 const injected={...fs,open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(!file.endsWith('.tmp'))return handle;temp=file;return proxy(handle,{write:async(...values)=>{await handle.write(...values);await fs.rename(file,moved);await fs.writeFile(file,'FOREIGN');throw Error('copy failed after namespace replacement');}});}};
 const error=await failure(copyAtomicFile(source,target,{fs:injected}));assert.equal(await fs.readFile(temp,'utf8'),'FOREIGN');assert.equal(await fs.readFile(moved,'utf8'),'SOURCE');await assert.rejects(recoverAtomicCleanup(error),/pending/);
 await fs.rename(temp,foreign);await fs.rename(moved,temp);await recoverAtomicCleanup(error);
 await assert.rejects(fs.stat(temp),{code:'ENOENT'});assert.equal(await fs.readFile(foreign,'utf8'),'FOREIGN');assert.equal(await fs.readFile(target,'utf8'),'OLD');
}));
test('Bounded copy handles partial writes and never calls whole-file read or copyFile',()=>fixture(async(root,hold)=>{
 const source=path.join(root,'source'),target=path.join(root,'target'),bytes=Buffer.alloc(160123,71);await fs.writeFile(source,bytes);let largest=0,writes=0;
 const injected={...fs,readFile:async()=>{throw Error('whole-file read forbidden');},copyFile:async()=>{throw Error('path-owned copy forbidden');},open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(!file.endsWith('.tmp'))return handle;return proxy(handle,{write:async(buffer,offset,length,position)=>{largest=Math.max(largest,buffer.length);writes++;return handle.write(buffer,offset,Math.min(length,997),position);}});}};
 await copyAtomicFile(source,target,{fs:injected});assert.equal(largest,65536);assert(writes>160);assert.deepEqual(await fs.readFile(target),bytes);
}));
test('Actual GraphJobs retains recovery and a real handle until atomic cleanup succeeds',()=>fixture(async(root,hold)=>{
 const source=path.join(root,'source'),target=path.join(root,'target');await fs.writeFile(source,'NEW');await fs.writeFile(target,'OLD');let blocked=true,raw;
 const injected={...fs,open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(!file.endsWith('.tmp'))return handle;raw=handle;return proxy(handle,{close:async()=>{if(blocked)throw Error('held graph copy');return handle.close();}});}};
 const jobs=new PhotoGraphJobs({createEngine:()=>({renderMode:'cpu',cleanupPending:false,async abort(){},async dispose(){}})});
 await assert.rejects(jobs.within(()=>copyAtomicFile(source,target,{fs:injected})),/recovery/);assert.equal(jobs.busy,true);assert(jobs.recovery);await raw.stat();blocked=false;
 await jobs.recover();assert.equal(jobs.busy,false);assert.equal(raw.fd,-1);assert.equal(await fs.readFile(target,'utf8'),'OLD');await jobs.dispose();
}));
test('Store later reads, writes, removal and reconciliation drain held atomic ownership without deadlock',()=>fixture(async(root,hold)=>{
 const normal=createStore(root);await normal.write('graphs','saved',{old:true});let blocked=true,raw;
 const injected={...fs,open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(!file.endsWith('.tmp'))return handle;raw=handle;return proxy(handle,{close:async()=>{if(blocked)throw Error('held store write');return handle.close();}});}};
 const store=createStore(root,{fs:injected});await assert.rejects(store.write('graphs','saved',{new:true}),/cleanup/);await raw.stat();
 await assert.rejects(store.read('graphs','saved'),/pending/);await assert.rejects(store.write('graphs','next',{}),/pending/);await assert.rejects(store.remove('graphs','saved'),/pending/);let deleted=false;
 await assert.rejects(store.reconcilePublication('graphs','saved',{old:true},null,async()=>{deleted=true;}),/pending/);assert.equal(deleted,false);
 blocked=false;assert.deepEqual(await store.read('graphs','saved'),{old:true});assert.equal(raw.fd,-1);const snapshots=await store.recoveries();assert.equal(snapshots.length,1);assert.equal(snapshots[0].valid,true);
 await store.write('graphs','next',{});await store.remove('graphs','next');await store.reconcilePublication('graphs','saved',{old:true},null,async()=>{deleted=true;});assert(deleted);await store.idle();
}));
test('A close that throws after closing is confirmed by fd without losing its primary error',()=>fixture(async(root,hold)=>{
 let count=0;
 const injected={...fs,open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(!file.endsWith('.tmp'))return handle;return proxy(handle,{close:async()=>{count++;await handle.close();throw Error('closed then failed');}});}};
 const error=await failure(writeAtomicFile(path.join(root,'target'),'NEW',{fs:injected}));assert(messages(error).some(s=>s.includes('closed then failed')));await recoverAtomicCleanup(error);assert.equal(count,1);assert.equal(error.atomicFile.cleanupPending,false);
}));
test('Project backup retains its outer staging until a real nested copy close recovers',()=>fixture(async(root,hold)=>{
 const {exportProjectFile}=require('../../src/native/project-file.cjs'),target=path.join(root,'chosen.mqcanvas'),recovery=new Map(),originalOpen=fs.open;await fs.writeFile(target,'OLD');let blocked=true,raw;
 const options={archive:{async exportEntries(){return {records:[]};}},store:{async read(){return {title:'Owned',document:{pages:[]}};}},id:'11111111-1111-4111-8111-111111111111',assetIds:[],root,target,recovery};
 fs.open=async(file,...args)=>{const handle=hold(await originalOpen(file,...args));if(!file.endsWith('.tmp'))return handle;raw=handle;return proxy(handle,{close:async()=>{if(blocked)throw Error('held project export copy');return handle.close();}});};
 try{
  await assert.rejects(exportProjectFile(options),/cleanup/);assert.equal(recovery.size,1);const directory=[...recovery.keys()][0];await fs.stat(directory);await raw.stat();assert.equal(await fs.readFile(target,'utf8'),'OLD');
  await assert.rejects([...recovery.values()][0](),/pending/);await fs.stat(directory);blocked=false;
  await exportProjectFile(options);assert.equal(recovery.size,0);await assert.rejects(fs.stat(directory),{code:'ENOENT'});assert.equal(raw.fd,-1);assert.equal((await fs.readFile(target)).subarray(0,2).toString(),'PK');
 }finally{fs.open=originalOpen;}
}));
test('A copy source close failure retains its source and destination handles until later cleanup',()=>fixture(async(root,hold)=>{
 const source=path.join(root,'source'),target=path.join(root,'target');await fs.writeFile(source,'SOURCE');await fs.writeFile(target,'OLD');let blocked=true,raw;
 const injected={...fs,open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(file!==source)return handle;raw=handle;return proxy(handle,{close:async()=>{if(blocked)throw Error('held source close');return handle.close();}});}};
 const error=await failure(copyAtomicFile(source,target,{fs:injected}));await raw.stat();assert.equal(await fs.readFile(source,'utf8'),'SOURCE');assert.equal(await fs.readFile(target,'utf8'),'OLD');assert.equal((await fs.readdir(root)).filter(name=>name.endsWith('.tmp')).length,1);
 blocked=false;await recoverAtomicCleanup(error);assert.equal(raw.fd,-1);assert.deepEqual((await fs.readdir(root)).sort(),['source','target']);
}));
test('Replaced parent namespace is refused before publication and preserved during cleanup',()=>fixture(async(root,hold)=>{
 const folder=path.join(root,'save'),moved=path.join(root,'owned-directory'),foreign=path.join(root,'foreign-directory');await fs.mkdir(folder);const source=path.join(root,'source'),target=path.join(folder,'target');await fs.writeFile(source,'SOURCE');await fs.writeFile(target,'OLD');let changed=false;
 const injected={...fs,open:async(file,...args)=>{const handle=hold(await fs.open(file,...args));if(!file.endsWith('.tmp'))return handle;return proxy(handle,{sync:async()=>{await handle.sync();if(!changed){changed=true;await fs.rename(folder,moved);await fs.mkdir(folder);await fs.writeFile(target,'FOREIGN');}}});}};
 const error=await failure(copyAtomicFile(source,target,{fs:injected}));assert.equal(error.atomicFile.published,false);assert.equal(await fs.readFile(target,'utf8'),'FOREIGN');await assert.rejects(recoverAtomicCleanup(error),/pending/);
 await fs.rename(folder,foreign);await fs.rename(moved,folder);await recoverAtomicCleanup(error);
 assert.equal(await fs.readFile(target,'utf8'),'OLD');assert.equal(await fs.readFile(path.join(foreign,'target'),'utf8'),'FOREIGN');assert.deepEqual(await fs.readdir(folder),['target']);
}));
test('Inspection owners retain real atomic handles and their directories until exact retry cleanup',()=>fixture(async(root,hold)=>{
 const {inspectFont}=require('../../src/native/font-inspection.cjs'),{inspectPatternLibrary}=require('../../src/native/pattern-library.cjs'),originalOpen=fs.open;
 for(const kind of ['font','pattern']){
  const directory=path.join(root,kind);let blocked=true,raw,temp;
  fs.open=async(file,...args)=>{const handle=hold(await originalOpen(file,...args));if(!file.endsWith('.tmp'))return handle;temp=file;raw=handle;return proxy(handle,{close:async()=>{if(blocked)throw Error('held inspection file');return handle.close();}});};
  try{
   const error=await failure(kind==='font'?inspectFont({binary:'/not-started',root:directory,base64:Buffer.from('bounded font bytes').toString('base64')}):inspectPatternLibrary({binary:'/not-started',root:directory,bytes:Buffer.from('bounded pattern bytes')}));
   await raw.stat();await fs.stat(path.dirname(temp));assert.equal(require('../../src/native/atomic-file.cjs').atomicCleanupPending(error),true);
   await assert.rejects(recoverAtomicCleanup(error),/pending/);await fs.stat(path.dirname(temp));blocked=false;
   await recoverAtomicCleanup(error);assert.equal(raw.fd,-1);await assert.rejects(fs.stat(path.dirname(temp)),{code:'ENOENT'});assert.equal(require('../../src/native/atomic-file.cjs').atomicCleanupPending(error),false);
  }finally{fs.open=originalOpen;}
 }
}));
test('Model progress failures remain owned and block removal until recovery closes their real handle',()=>fixture(async(root,hold)=>{
 const {LocalModels}=require('../../src/native/models.cjs'),originalOpen=fs.open,models=new LocalModels(root,{manifest:{id:'test-package',revision:'pinned',files:[]}});let blocked=true,raw;
 fs.open=async(file,...args)=>{const handle=hold(await originalOpen(file,...args));if(!file.endsWith('.tmp'))return handle;raw=handle;return proxy(handle,{close:async()=>{if(blocked)throw Error('held model progress');return handle.close();}});};
 try{
  await assert.rejects(models.saveProgress({status:'failed'}),/cleanup/);assert.equal(models.busy,true);await raw.stat();await assert.rejects(models.remove(),/pending/);
  blocked=false;await models.cancel();assert.equal(models.busy,false);assert.equal(raw.fd,-1);
  await models.saveProgress({status:'ready'});assert.equal(JSON.parse(await fs.readFile(path.join(root,'progress.json'),'utf8')).status,'ready');
 }finally{fs.open=originalOpen;}
}));
test('Moved parent directories retain exact copy cleanup ownership through real close and unlink failures',()=>fixture(async(root,hold)=>{
 for(const mode of ['close','unlink']){
  const folder=path.join(root,mode),moved=path.join(root,mode+'-moved'),source=path.join(root,mode+'-source');await fs.mkdir(folder);const target=path.join(folder,'target');await fs.writeFile(source,'SOURCE');await fs.writeFile(target,'OLD');
  let temp,raw,blocked=true,shifted=false;
  const move=async()=>{if(!shifted){shifted=true;await fs.rename(folder,moved);}};
  const injected={...fs,unlink:async file=>{if(mode==='unlink'&&file===temp){await move();return fs.unlink(file);}return fs.unlink(file);},open:async(file,...args)=>{
   const handle=hold(await fs.open(file,...args));if(!file.endsWith('.tmp'))return handle;temp=file;raw=handle;
   return proxy(handle,{write:async(...args)=>{const result=await handle.write(...args);if(mode==='unlink')throw Error('copy failed before owned unlink');return result;},close:async()=>{if(mode==='close'&&blocked){await move();throw Error('held moved copy close');}return handle.close();}});
  }};
  const error=await failure(copyAtomicFile(source,target,{fs:injected}));const owned=path.join(moved,path.basename(temp));
  assert.equal(await fs.readFile(owned,'utf8'),'SOURCE');assert.equal(await fs.readFile(path.join(moved,'target'),'utf8'),'OLD');
  if(mode==='close')await raw.stat();blocked=false;
  await assert.rejects(recoverAtomicCleanup(error),/pending/);assert.equal(error.atomicFile.cleanupPending,true);assert.equal(error.atomicFile.tempRetained,true);assert.equal(raw.fd,-1);
  await fs.rename(moved,folder);
  const retained=path.join(folder,'retained-owned'),foreign=path.join(folder,'foreign');await fs.rename(temp,retained);await fs.writeFile(temp,'FOREIGN');
  await assert.rejects(recoverAtomicCleanup(error),/pending/);assert.equal(error.atomicFile.cleanupPending,true);assert.equal(await fs.readFile(temp,'utf8'),'FOREIGN');assert.equal(await fs.readFile(retained,'utf8'),'SOURCE');
  await fs.rename(temp,foreign);await fs.rename(retained,temp);await recoverAtomicCleanup(error);
  assert.equal(error.atomicFile.cleanupPending,false);await assert.rejects(fs.stat(temp),{code:'ENOENT'});assert.equal(await fs.readFile(foreign,'utf8'),'FOREIGN');assert.equal(await fs.readFile(target,'utf8'),'OLD');assert.equal(await fs.readFile(source,'utf8'),'SOURCE');
 }
}));
