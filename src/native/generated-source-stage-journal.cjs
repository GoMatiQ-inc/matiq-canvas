const filesystem=require('node:fs/promises'),path=require('node:path');
const JOURNAL='.owner.json',LIMIT=64*1024;
const same=(a,b)=>a&&b&&String(a.dev)===String(b.dev)&&String(a.ino)===String(b.ino);
const binding=b=>({path:b.path,dev:String(b.stat.dev),ino:String(b.stat.ino)});
async function processStat(pid){if(!Number.isSafeInteger(pid)||pid<1)throw Error('Retain a positive owned process ID.');const text=await filesystem.readFile('/proc/'+pid+'/stat','utf8'),end=text.lastIndexOf(') '),fields=text.slice(end+2).trim().split(/\s+/);if(end<0||!['Z','X'].includes(fields[0])&&!/^[A-Za-z]$/.test(fields[0])||!/^[0-9]+$/.test(fields[19]||''))throw Error('Restore a precise Linux process-start witness before source cleanup.');return {state:fields[0],startTicks:fields[19],threads:Number(fields[17])};}
async function linuxProcessIdentity(pid){
 if(process.platform!=='linux')throw Error('Qualify an exact process-start and boot witness on this platform before durable source staging.');
 const stat=await processStat(pid);if(['Z','X'].includes(stat.state))throw Object.assign(Error('Retain the source owner: its process exited before the durable witness.'),{code:'ESRCH'});
 return {pid,startTicks:stat.startTicks,bootId:(await filesystem.readFile('/proc/sys/kernel/random/boot_id','utf8')).trim(),namespace:await filesystem.readlink('/proc/'+pid+'/ns/pid')};
}
async function linuxProcessGone(witness){
 if(process.platform!=='linux')throw Error('Qualify this platform’s exact process-start recovery before adopting a stage.');
 if(!witness||!Number.isSafeInteger(witness.pid)||witness.pid<1||!/^[0-9]+$/.test(witness.startTicks||'')||!(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(witness.bootId||''))||!(/^pid:\[[0-9]+\]$/.test(witness.namespace||'')))throw Error('Restore a complete durable process-start witness.');
 const boot=(await filesystem.readFile('/proc/sys/kernel/random/boot_id','utf8')).trim();if(boot!==witness.bootId)return true;
 if(await filesystem.readlink('/proc/self/ns/pid')!==witness.namespace)throw Error('Preserve the stage: its original process namespace is not this recovery namespace.');
 let stat;try{stat=await processStat(witness.pid);}catch(error){if(error.code==='ENOENT'||error.code==='ESRCH')return true;throw error;}
 if(stat.startTicks!==witness.startTicks)return true;
 if(['Z','X'].includes(stat.state)&&stat.threads===1){const [tasks,fds]=await Promise.all([filesystem.readdir('/proc/'+witness.pid+'/task'),filesystem.readdir('/proc/'+witness.pid+'/fd')]);if(tasks.length===1&&fds.length===0)return true;}
 return false;
}
function processProvider(engine){return process.platform==='darwin'?require('./generated-source-stage-process.cjs').darwinProcessProvider(engine):process.platform==='win32'?require('./generated-source-stage-process.cjs').windowsProcessProvider(engine):{identity:linuxProcessIdentity,gone:linuxProcessGone};}
async function persistStageJournal(owner){
 const fs=owner.fs,provider=processProvider(owner.engine),signal=owner.jobs?.signal;
 signal?.throwIfAborted();
 let controller,worker;
 try{
  [controller,worker]=await Promise.all([provider.identity(process.pid),provider.identity(owner.child.pid)]);
 }catch(error){
  // The owned worker may already have exited while the exact job is being canceled.
  if(error.code==='ENOENT'||error.code==='ESRCH')signal?.throwIfAborted();
  throw error;
 }
 signal?.throwIfAborted();
 const journal={name:JOURNAL,path:path.join(owner.directory,JOURNAL),identity:null,handle:null};const handle=await fs.open(journal.path,'wx',0o600);journal.handle=handle;owner.handles.add(handle);owner.journal=journal;journal.identity=await handle.stat({bigint:true});
 const record={version:1,complete:true,root:binding(owner.rootBinding),parent:binding(owner.parent),directory:binding(owner.binding),controller,worker,...owner.expected,stageRole:owner.stageRole,files:owner.files.map(file=>({... (['deferred-open','tile-spill'].includes(owner.stageRole)?{slot:file.slot}:{token:file.token}),name:file.name,dev:String(file.identity.dev),ino:String(file.identity.ino),mtimeNs:String(file.identity.mtimeNs),ctimeNs:String(file.identity.ctimeNs),size:0})),journal:{name:JOURNAL,dev:String(journal.identity.dev),ino:String(journal.identity.ino)}};
 const bytes=Buffer.from(JSON.stringify(record)+'\n');if(bytes.length>LIMIT)throw Error('Keep a complete stage ownership journal within64KiB.');
 await handle.writeFile(bytes);await handle.sync();await owner.close(handle);journal.handle=null;
 if(process.platform==='win32')await syncWindowsStageDirectory(owner);
 else{await owner.directoryHandle.sync();const parent=await fs.open(owner.parent.path,'r');owner.handles.add(parent);await parent.sync();await owner.close(parent);}
 owner.journalRecord=record;return record;
}
async function checkedBinding(fs,b){const stat=await fs.lstat(b.path,{bigint:true});if(!stat.isDirectory()||stat.isSymbolicLink()||!same(stat,b)||await fs.realpath(b.path)!==b.path)throw Error('Preserve the stage until its original directory binding is restored.');}
function descriptorFailure(errors,handle){
 let tail=Promise.resolve();const retryCleanup=()=>{const next=tail.then(async()=>{if(handle.fd!==-1)await handle.close();});tail=next.catch(()=>{});return next;};
 const failure=new AggregateError(errors.filter(Boolean),'Source recovery descriptor cleanup needs retry. Retain this exact owner before another recovery pass.');failure.retryCleanup=retryCleanup;Object.defineProperty(failure,'atomicFile',{get:()=>({cleanupPending:handle.fd!==-1})});return failure;
}
async function readJournal(fs,file){
 const named=await fs.lstat(file,{bigint:true});if(!named.isFile()||named.isSymbolicLink()||named.nlink!==1n||named.size>BigInt(LIMIT))throw Error('Preserve the stage: its ownership journal is not a bounded regular file.');
 const handle=await fs.open(file,'r');let primary;try{const stat=await handle.stat({bigint:true});if(!same(named,stat))throw Error('Preserve the replaced stage journal.');const bytes=Buffer.alloc(LIMIT+1),{bytesRead}=await handle.read(bytes,0,bytes.length,0);if(bytesRead>LIMIT)throw Error('Keep the stage ownership journal bounded.');return {record:JSON.parse(bytes.subarray(0,bytesRead).toString()),stat};}catch(error){primary=error;throw error;}finally{try{await handle.close();}catch(close){throw descriptorFailure([primary,close],handle);}}
}
async function recoverGeneratedSourceStages(root,{fs=filesystem,engine,processWitnessProvider=processProvider(engine)}={}){
 const canonical=await fs.realpath(root);if(canonical!==path.resolve(root))throw Error('Recover source stages only in the exact original native root.');
 const parent=path.join(canonical,'source-stages');let entries;try{entries=await fs.readdir(parent,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')return {cleaned:[],held:[]};throw error;}
 const result={cleaned:[],held:[]};
 for(const entry of entries){
  const directory=path.join(parent,entry.name);let directoryHandle;
  try{
   if(!entry.isDirectory()||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(entry.name))throw Error('Preserve the unknown stage entry.');
   const {record:r,stat:journalStat}=await readJournal(fs,path.join(directory,JOURNAL));
   if(r.version!==1||r.complete!==true||r.root?.path!==canonical||r.parent?.path!==parent||r.directory?.path!==directory||r.journal?.name!==JOURNAL||!same(r.journal,journalStat)||!Array.isArray(r.files)||r.files.length>64||![undefined,'deferred-open','tile-spill'].includes(r.stageRole)||(r.stageRole==='tile-spill'&&r.files.length!==1)||r.controller?.bootId!==r.worker?.bootId||r.controller?.namespace!==r.worker?.namespace)throw Error('Preserve the incomplete or substituted ownership journal.');
   for(const b of [r.root,r.parent,r.directory])await checkedBinding(fs,b);
   const names=new Set([JOURNAL]);for(const [index,file] of r.files.entries()){const named=r.stageRole==='tile-spill'?file.slot===0&&file.name==='tiles.scratch':r.stageRole==='deferred-open'?file.slot===index&&file.name==='slot-'+String(index).padStart(3,'0')+'.pcraft':typeof file.token==='string'&&/^[1-9][0-9]{0,19}$/.test(file.token)&&file.name==='source-'+file.token+'.pcraft';if(!named||names.has(file.name)||!/^[0-9]+$/.test(file.dev||'')||!/^[0-9]+$/.test(file.ino||'')||file.size!==0||!/^[0-9]+$/.test(file.mtimeNs||'')||!/^[0-9]+$/.test(file.ctimeNs||''))throw Error('Preserve invalid or duplicate stage witnesses.');names.add(file.name);}
   if(!await processWitnessProvider.gone(r.controller)||!await processWitnessProvider.gone(r.worker))throw Error('Wait for the positively identified original stage processes to exit.');
   const actual=await fs.readdir(directory);if(actual.some(name=>!names.has(name)))throw Error('Preserve the occupied stage: an unowned entry is present.');
   for(const file of r.files){try{const stat=await fs.lstat(path.join(directory,file.name),{bigint:true});if(!stat.isFile()||stat.isSymbolicLink()||!same(stat,file))throw Error('Preserve the replaced stage leaf.');}catch(error){if(error.code!=='ENOENT')throw error;}}
   directoryHandle=await fs.open(directory,'r');if(!same(await directoryHandle.stat({bigint:true}),r.directory))throw Error('Preserve the replaced stage directory.');
   for(const file of r.files){for(const b of [r.root,r.parent,r.directory])await checkedBinding(fs,b);try{const target=path.join(directory,file.name),stat=await fs.lstat(target,{bigint:true});if(!stat.isFile()||stat.isSymbolicLink()||!same(stat,file))throw Error('Preserve the replaced stage leaf.');await fs.unlink(target);}catch(error){if(error.code!=='ENOENT')throw error;}}
   for(const b of [r.root,r.parent,r.directory])await checkedBinding(fs,b);const final=await fs.lstat(path.join(directory,JOURNAL),{bigint:true});if(!same(final,r.journal))throw Error('Preserve the replaced ownership journal.');await fs.unlink(path.join(directory,JOURNAL));await fs.rmdir(directory);await directoryHandle.close();directoryHandle=null;result.cleaned.push(directory);
  }catch(error){if(error.atomicFile?.cleanupPending&&typeof error.retryCleanup==='function')throw error;if(directoryHandle){const handle=directoryHandle;try{await handle.close();}catch(close){throw descriptorFailure([error,close],handle);}}result.held.push({directory,reason:error.message});}
 }
 return result;
}
module.exports={persistStageJournal,recoverGeneratedSourceStages,linuxProcessIdentity,linuxProcessGone};



async function syncWindowsStageDirectory(owner){
 const result=await owner.engine.request('canvas.syncOwnedSourceStage',{stageDirectory:owner.directory,bindings:[binding(owner.rootBinding),binding(owner.parent),binding(owner.binding)]});
 if(result?.synced!==true||result.directories!==3)throw Error('Retain the owned stage until its exact three-directory journal sync is acknowledged.');
}
module.exports.syncWindowsStageDirectory=syncWindowsStageDirectory;
