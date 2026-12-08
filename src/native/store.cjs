const {projectNativeRefs}=require('../project-native-refs.mjs');
const filesystem = require('node:fs/promises');
const path = require('node:path');
const {isDeepStrictEqual} = require('node:util');
const {writeAtomicFile,syncDirectory,recoverAtomicCleanup,atomicCleanupHooks} = require('./atomic-file.cjs');

function createStore(root, {fs = filesystem} = {}) {
  let tail = Promise.resolve();
  const pendingAtomic = new Set(), historyReads = new Map();
  const collections = ['designs', 'assets', 'state', 'photos', 'graphs', 'imports', 'history'];
  function directory(kind) {
    if (!collections.includes(kind)) throw Error('Choose a listed Canvas record collection.');
    return path.join(root, kind);
  }
  function file(kind, id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw Error('Choose a valid local record ID.');
    return path.join(directory(kind), id + '.json');
  }
  async function drainHistoryReads(target) {
    for (const [key, readers] of [...historyReads]) if (target === undefined || target === key) {
      for (const owner of [...readers.values()]) await owner.cleanup();
    }
  }
  function enqueue(operation, historyTarget) {
    const result = tail.then(async () => {
      for (const error of pendingAtomic) { await recoverAtomicCleanup(error); pendingAtomic.delete(error); }
      if (historyTarget !== undefined) await drainHistoryReads(historyTarget);
      try { return await operation(); }
      catch (error) { if (atomicCleanupHooks(error).length) pendingAtomic.add(error); throw error; }
    });
    // Return each failure to its caller while leaving the queue available for a retry.
    tail = result.then(() => {}, () => {});
    return result;
  }
  async function readEntry(target) {
    try { return {exists:true,value:JSON.parse(await fs.readFile(target, 'utf8'))}; }
    catch (error) {
      if (error.code === 'ENOENT') return {exists:false,value:null};
      throw Error('Could not read Canvas data. Preserve the local file and retry or recover a backup: ' + error.message, {cause: error});
    }
  }
  async function readFile(target) { return (await readEntry(target)).value; }
  async function assertCoverageUnreferenced(id){
    let bytes=0,count=0;const deadline=Date.now()+30000;
    for(const kind of ['designs','state','photos','graphs']){
      const folder=directory(kind);let names;
      try{names=await fs.readdir(folder);}catch(error){if(error.code==='ENOENT')continue;throw error;}
      for(const name of names.filter(name=>/^[a-zA-Z0-9_-]{1,100}\.json(?:\.[a-f0-9-]+\.tmp)?$/.test(name))){
        const target=path.join(folder,name),stat=await fs.lstat(target);bytes+=stat.size;
        if(!stat.isFile()||stat.size>80*1024*1024||bytes>512*1024*1024||++count>10000||Date.now()>deadline)throw Error('Preserve retained coverage until its saved reference roots can be inspected within the bounded recovery budget.');
        const value=(await readEntry(target)).value,seen=new Set();
        const inspect=node=>{
          if(!node||typeof node!=='object'||seen.has(node))return;seen.add(node);
          if(node.coverageSource!==undefined){const refs=projectNativeRefs({canvasPhoto:{graph:{coverageSource:node.coverageSource}}});if(refs.some(item=>item.ref.id===id)){const error=Error('Saved Canvas work still references this coverage. Preserve its checkpoint and reconcile the committed document before finishing this selection.');error.code='CANVAS_COVERAGE_IN_USE';throw error;}}
          for(const child of Object.values(node))if(child&&typeof child==='object')inspect(child);
        };inspect(value);
      }
    }
  }
  return {
    retainHistoryRead(id, checkpoint, cleanup) {
      const target=file('history',id);
      if(typeof checkpoint!=='string'||!path.isAbsolute(checkpoint)||path.basename(checkpoint)!==id+'.pcraft'||typeof cleanup!=='function')throw Error('Retain an exact history record and its original named checkpoint read owner.');
      return enqueue(async()=>{
        const current=await readEntry(target);
        if(!current.exists||!current.value||typeof current.value!=='object'||Array.isArray(current.value)||current.value.id!==undefined&&current.value.id!==id||current.value.checkpoint!==checkpoint)throw Error('Restore the exact retained history record before opening its owned checkpoint.');
        let readers=historyReads.get(target);if(!readers){readers=new Map();historyReads.set(target,readers);}readers.set(cleanup,{checkpoint,cleanup});
        return ()=>{readers.delete(cleanup);if(!readers.size)historyReads.delete(target);};
      });
    },
    async read(kind, id) { const target = file(kind, id); await enqueue(async () => {}); return readFile(target); },
    write(kind, id, value) {
      const target = file(kind, id);
      const bytes = JSON.stringify(value);
      if (bytes === undefined) throw Error('Save a JSON Canvas record rather than an undefined value.');
      return enqueue(() => writeAtomicFile(target,bytes,{fs}),kind==='history'?target:undefined);
    },
    reconcilePublication(kind, id, candidate, previous, cleanup) {
      if(!(['graphs','imports','history'].includes(kind)||kind==='state'&&candidate?.kind==='coverage-preparation'&&previous===null)||candidate!==null&&(!candidate||typeof candidate!=='object'||Array.isArray(candidate))||previous!==null&&(!previous||typeof previous!=='object'||Array.isArray(previous))||typeof cleanup!=='function')throw Error('Reconcile only an exact owned Graph, import or history publication with its previous record and file cleanup.');
      const target=file(kind,id),expected=candidate===null?null:JSON.parse(JSON.stringify(candidate)),prior=previous===null?null:JSON.parse(JSON.stringify(previous)),priorBytes=prior===null?null:JSON.stringify(prior);
      if(expected!==null&&prior!==null&&isDeepStrictEqual(expected,prior))throw Error('Retain distinct candidate and previous publication snapshots before deleting owned output.');
      return enqueue(async()=>{
        const current=await readEntry(target),already=prior===null?!current.exists:current.exists&&isDeepStrictEqual(current.value,prior);
        if(kind==='history'&&(expected===null||expected.kind==='coverage')&&prior===null)await assertCoverageUnreferenced(id);
        if(!already&&(expected===null||!current.exists||!isDeepStrictEqual(current.value,expected))){const error=Error('The saved record changed during publication recovery. Preserve both checkpoints; this operation cannot replace another writer’s record.');error.code='CANVAS_PUBLICATION_CONFLICT';throw error;}
        if(!already){if(prior===null){await fs.rm(target);await syncDirectory(path.dirname(target),fs);}else await writeAtomicFile(target,priorBytes,{fs});}
        else try{await syncDirectory(path.dirname(target),fs);}catch(error){if(error.code!=='ENOENT')throw error;try{await fs.stat(path.dirname(target));}catch(missing){if(missing.code==='ENOENT'){await cleanup();return {restored:false};}throw missing;}throw error;}
        // Keep metadata reconciliation and owned-file deletion in one writer queue turn.
        // The callback must use filesystem operations only, never this store’s queue.
        await cleanup();return {restored:!already};
      },kind==='history'?target:undefined);
    },
    async coveragePreparations(){
      const folder=directory('state');await enqueue(async () => {});let names;try{names=await fs.readdir(folder);}catch(error){if(error.code==='ENOENT')return [];throw error;}
      names=names.filter(name=>/^coverage-pending-[a-f0-9-]+\.json$/.test(name));if(names.length>512)throw Error('Preserve the pending coverage inventory and recover its bounded ownership receipts before another selection.');
      const result=[];for(const name of names){const target=path.join(folder,name),stat=await fs.lstat(target);if(!stat.isFile()||stat.size>65536)throw Error('Restore a regular, bounded coverage ownership receipt before continuing.');result.push({token:name.slice('coverage-pending-'.length,-5),value:(await readEntry(target)).value});}return result;
    },
    async list(kind) {
      const folder = directory(kind); await enqueue(async () => {});
      let names;
      try { names = await fs.readdir(folder); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
      return Promise.all(names.filter(name => /^[a-zA-Z0-9_-]{1,100}\.json$/.test(name)).sort().map(name => readFile(path.join(folder, name))));
    },
    remove(kind, id) {
      const target = file(kind, id);
      return enqueue(async () => { try { await fs.rm(target); } catch (error) { if (error.code === 'ENOENT') return; throw error; } await syncDirectory(path.dirname(target),fs); },kind==='history'?target:undefined);
    },
    async recoveries() {
      await enqueue(async () => {});
      const result = [];
      for (const kind of collections) {
        let names;
        try { names = await fs.readdir(directory(kind)); }
        catch (error) { if (error.code === 'ENOENT') continue; throw error; }
        for (const name of names.filter(name => /^[a-zA-Z0-9_-]{1,100}\.json\.[a-f0-9-]+\.tmp$/.test(name))) {
          const target = path.join(directory(kind), name), stat = await fs.stat(target);
          let valid = true;
          try { JSON.parse(await fs.readFile(target, 'utf8')); } catch (error) { if (error instanceof SyntaxError) valid = false; else throw Error('Could not inspect the retained recovery snapshot: ' + error.message, {cause:error}); }
          result.push({kind, name, valid, bytes: stat.size, modifiedAt: stat.mtimeMs});
        }
      }
      return result;
    },
    idle: () => enqueue(async () => { await drainHistoryReads(); }),
  };
}
module.exports = {createStore};
