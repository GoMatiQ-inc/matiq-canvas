const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const lifecycle=require('@matiq-solutions/sdk/fixture-lifecycle.cjs');
const {PhotoEngine}=require('../../src/native/photo.cjs');
async function withNativeOwner({root,signal},run){
 const engines=new Set(),services=new Set(),browsers=new Set(),owned=new Map(),start=PhotoEngine.prototype.start,inside=engine=>engine.root===root||engine.root?.startsWith(root+path.sep);
 const check=()=>signal?.throwIfAborted();
 PhotoEngine.prototype.start=async function(...args){if(inside(this)){check();engines.add(this);}const result=await start.apply(this,args);if(inside(this)&&this.child?.pid)owned.set(this.child.pid,{pid:this.child.pid,ports:[]});return result;};
 let stopping,primary;
 const stop=()=>{for(const engine of engines)if(engine.child?.pid)owned.set(engine.child.pid,{pid:engine.child.pid,ports:[]});stopping=Promise.allSettled([...services].flatMap(service=>[...service.active.keys()].map(id=>service.cancel(id))).concat([...engines].map(engine=>engine.abort(signal.reason)),[...browsers].map(browser=>browser.close())));};
 signal?.addEventListener('abort',stop,{once:true});
 const owner={check,service(value){services.add(value);return value;},async browser(value){browsers.add(value);for(const child of lifecycle.captureTree({pid:process.pid,ports:[]}))if(child.pid!==process.pid)owned.set(child.pid,child);if(signal?.aborted){await value.close();check();}return value;}};
 try{check();return await run(owner);}
 catch(error){primary=error;throw error;}
 finally{
  signal?.removeEventListener('abort',stop);
  const errors=[],attempt=async action=>{try{await action();}catch(error){errors.push(error);}};
  try{
   if(stopping)for(const result of await stopping)if(result.status==='rejected')errors.push(result.reason);
   for(const browser of browsers)await attempt(()=>browser.close());
   for(const service of services){for(const id of [...service.active.keys()])await attempt(()=>service.cancel(id));await attempt(()=>service.dispose());}
   for(const engine of engines)await attempt(()=>engine.dispose());
   for(const child of owned.values())await attempt(()=>lifecycle.verifyStopped(child));
   if(!errors.length)await attempt(async()=>{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');});
  }finally{PhotoEngine.prototype.start=start;}
  console.log('Native fixture owned cleanup',JSON.stringify({root,pids:[...owned.keys()],rootRemoved:!errors.length,errors:errors.map(error=>error.message)}));
  if(errors.length)throw new AggregateError([primary,...errors].filter(Boolean),'Native fixture cleanup remains unresolved. Preserve its root and exact owners.');
 }
}
module.exports={withNativeOwner};
