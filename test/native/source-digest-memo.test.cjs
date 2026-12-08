const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {GraphSourceCache}=require('../../src/native/graph-source-cache.cjs');
const hash=b=>createHash('sha256').update(b).digest('hex');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-digest-memo-'));try{await run(root);}finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}}
function cache(root){const calls=[],jobs={generation:1,check(){},signal:undefined};return {cache:new GraphSourceCache({root,jobs,store:{},engine:{request:async(method,params)=>{calls.push({method,params});return {index:0};}}}),jobs,calls};}
test('Scoped digest is read once per unchanged generation and forwards the exact FD identity',()=>fixture(async root=>{
 const bytes=Buffer.alloc(1024*1024,17),file=path.join(root,'source.png');await fs.writeFile(file,bytes);const digest=hash(bytes),{cache:c,jobs,calls}=cache(root);
 const first=await c.sourceKey(file,{sourceHash:digest});await c.open(first,file);assert.equal(c.stats.hashReads,1);assert.equal(calls[0].method,'canvas.openRetainedSource');
 const stat=await fs.stat(file,{bigint:true});for(const field of ['dev','ino','size','mtimeNs','ctimeNs'])assert.equal(calls[0].params.identity[field],stat[field].toString());
 assert.equal(await c.sourceKey(file,{sourceHash:digest}),first);assert.equal(c.stats.hashReads,1);assert.equal(c.stats.hashHits,1);
 jobs.generation++;assert.notEqual(await c.sourceKey(file,{sourceHash:digest}),first);assert.equal(c.stats.hashReads,2);
}));
test('Same-size mutation with restored mtime refuses instead of using the previous digest',()=>fixture(async root=>{
 const file=path.join(root,'source.png'),bytes=Buffer.alloc(65536,31),{cache:c}=cache(root);await fs.writeFile(file,bytes);await c.hash(file,hash(bytes));const before=await fs.stat(file);await fs.writeFile(file,Buffer.alloc(bytes.length,47));await fs.utimes(file,before.atime,before.mtime);
 await assert.rejects(c.hash(file,hash(bytes)),/source or retained original has changed/);assert.equal(c.stats.hashHits,0);assert.equal(c.witnesses.size,0);
}));
test('Replacement exact bytes rehash; missing and symlink namespaces never hit memo',()=>fixture(async root=>{
 const file=path.join(root,'source.png'),other=path.join(root,'other.png'),bytes=Buffer.alloc(65536,53),{cache:c}=cache(root);await fs.writeFile(file,bytes);await c.hash(file,hash(bytes));await fs.writeFile(other,bytes);await fs.rename(other,file);assert.equal(await c.hash(file,hash(bytes)),hash(bytes));assert.equal(c.stats.hashReads,2);
 await fs.rename(file,other);await assert.rejects(c.hash(file,hash(bytes)),{code:'ENOENT'});await fs.symlink(other,file);await assert.rejects(c.hash(file,hash(bytes)),/regular retained source/);assert.equal(c.stats.hashHits,0);
}));
test('Failed actual FD close does not publish a digest memo and keeps exact retry ownership',()=>fixture(async root=>{
 const file=path.join(root,'source.png'),bytes=Buffer.alloc(65536,61),{cache:c}=cache(root);await fs.writeFile(file,bytes);const open=fs.open;let fail=true,owned;
 fs.open=async function(...args){const handle=await open(...args);if(args[0]===file){owned=handle;const close=handle.close.bind(handle);handle.close=async()=>{if(fail)throw Error('Synthetic retained read close failure');return close();};}return handle;};
 let pending;
 try{await assert.rejects(c.hash(file,hash(bytes)),error=>{pending=error;return error instanceof AggregateError&&typeof error.retryCleanup==='function';});assert(owned.fd>=0);assert.equal(c.witnesses.size,0);await assert.rejects(pending.retryCleanup(),/verified descriptor and temporary-file release/);fail=false;await pending.retryCleanup();assert.equal(owned.fd,-1);}
 finally{fail=false;fs.open=open;if(pending)await pending.retryCleanup();}
 assert.equal(await c.hash(file,hash(bytes)),hash(bytes));assert.equal(c.witnesses.size,1);
}));
test('Digest witnesses stay bounded and do not synthesize missing legacy checkpoint hashes',()=>fixture(async root=>{
 const {cache:c}=cache(root),bytes=Buffer.from('scoped hash only');for(let i=0;i<65;i++){const file=path.join(root,i+'.png');await fs.writeFile(file,bytes);await c.hash(file,hash(bytes));}
 assert.equal(c.witnesses.size,64);const file=path.join(root,'0.png');await c.hash(file,hash(bytes));assert.equal(c.stats.hashReads,66);
 const legacy={checkpoint:file};assert.equal(await c.sourceKey(file,{sourceHash:hash(bytes),imported:legacy}),null);assert.equal(legacy.checkpointHash,undefined);
}));
test('Cancellation or replaced generation after real FD close cannot commit a witness',()=>fixture(async root=>{
 for(const mode of ['canceled','generation']){
  const file=path.join(root,mode+'.png'),bytes=Buffer.alloc(65536,71),{cache:c,jobs}=cache(root);await fs.writeFile(file,bytes);const open=fs.open;let closed=false;
  fs.open=async function(...args){const handle=await open(...args);if(args[0]===file){const close=handle.close.bind(handle);handle.close=async()=>{await close();closed=true;if(mode==='generation')jobs.generation++;else jobs.check=()=>{throw Object.assign(Error('Synthetic source canceled'),{name:'AbortError'});};};}return handle;};
  try{await assert.rejects(c.hash(file,hash(bytes)),mode==='generation'?/replaced native generation/:{name:'AbortError'});assert.equal(closed,true);assert.equal(c.witnesses.size,0);}
  finally{fs.open=open;}
 }
}));
