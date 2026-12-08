const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const {retainSourceBytes}=require('../../src/native/source-file.cjs');
const bytes=Buffer.from('Exact source bytes retained by this test.'),digest=createHash('sha256').update(bytes).digest('hex');
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-source-parent-')),parent=path.join(root,'owned'),moved=path.join(root,'moved'),foreign=path.join(root,'foreign'),originalLink=fs.link,originalOpen=fs.open;
 await fs.mkdir(parent);
 try{await run({root,parent,moved,foreign,target:path.join(parent,'source.png')});}
 finally{
  fs.link=originalLink;fs.open=originalOpen;
  if(process.platform==='linux')for(const fd of await fs.readdir('/proc/self/fd')){let named;try{named=await fs.readlink('/proc/self/fd/'+fd);}catch(error){if(error.code==='ENOENT')continue;throw error;}assert(!named.startsWith(root+path.sep),'Close each owned source descriptor before removing the fixture.');}
  await fs.rm(root,{recursive:true,force:true});
 }
}
for(const replacement of ['missing','directory','symlink'])test('Source retention holds recovery when its parent becomes '+replacement,{timeout:10000},()=>fixture(async({parent,moved,foreign,target})=>{
 const link=fs.link;let ownedTemp;
 fs.link=async from=>{
  ownedTemp=path.basename(from);await fs.rename(parent,moved);
  if(replacement==='directory'){await fs.mkdir(parent);await fs.writeFile(path.join(parent,'foreign.txt'),'Foreign replacement');}
  if(replacement==='symlink'){await fs.mkdir(foreign);await fs.writeFile(path.join(foreign,ownedTemp),'Foreign replacement');await fs.symlink(foreign,parent);}
  throw Error('Synthetic publish failure after the owned parent moved');
 };
 let failure;try{await retainSourceBytes(bytes,{target,expectedSourceHash:digest});}catch(error){failure=error;}finally{fs.link=link;}
 assert.equal(typeof failure?.retryCleanup,'function');assert.deepEqual(await fs.readFile(path.join(moved,ownedTemp)),bytes);
 await assert.rejects(failure.retryCleanup);assert.deepEqual(await fs.readFile(path.join(moved,ownedTemp)),bytes);
 if(replacement==='directory'){assert.equal(await fs.readFile(path.join(parent,'foreign.txt'),'utf8'),'Foreign replacement');await fs.unlink(path.join(parent,'foreign.txt'));await fs.rmdir(parent);}
 if(replacement==='symlink'){assert.equal(await fs.readFile(path.join(foreign,ownedTemp),'utf8'),'Foreign replacement');await fs.unlink(parent);}
 await fs.rename(moved,parent);await failure.retryCleanup();assert.deepEqual(await fs.readdir(parent),[]);
}));
test('Source retention refuses a symlinked parent before creating an outside temporary file',{timeout:10000},()=>fixture(async({parent,foreign,target})=>{
 await fs.rmdir(parent);await fs.mkdir(foreign);await fs.symlink(foreign,parent);
 await assert.rejects(retainSourceBytes(bytes,{target,expectedSourceHash:digest}),/source cleanup|parent directory/i);assert.deepEqual(await fs.readdir(foreign),[]);
}));
test('Source retention preserves a foreign replacement of its published destination',{timeout:10000},()=>fixture(async({parent,target})=>{
 const link=fs.link;fs.link=async(from,to)=>{await link(from,to);await fs.unlink(to);await fs.writeFile(to,'Foreign destination');};
 try{await assert.rejects(retainSourceBytes(bytes,{target,expectedSourceHash:digest}),/changed source destination/);}finally{fs.link=link;}
 assert.equal(await fs.readFile(target,'utf8'),'Foreign destination');assert.deepEqual(await fs.readdir(parent),['source.png']);
}));
test('Source retention retries failed directory sync without replacing its published source',{timeout:10000},()=>fixture(async({parent,target})=>{
 const open=fs.open;let failing=true;
 fs.open=async(file,...args)=>{const handle=await open(file,...args);if(file===parent&&args[0]==='r'){const sync=handle.sync.bind(handle);handle.sync=async()=>{if(failing)throw Error('Synthetic source directory sync failure');return sync();};}return handle;};
 let failure;try{await retainSourceBytes(bytes,{target,expectedSourceHash:digest});}catch(error){failure=error;}
 assert.equal(typeof failure?.retryCleanup,'function');assert.deepEqual(await fs.readFile(target),bytes);const before=await fs.stat(target,{bigint:true});
 await assert.rejects(failure.retryCleanup);failing=false;await failure.retryCleanup();const after=await fs.stat(target,{bigint:true});assert.equal(after.ino,before.ino);assert.equal(after.ctimeNs,before.ctimeNs);assert.deepEqual(await fs.readdir(parent),['source.png']);
}));

test('Source retention keeps a recovery owner until its directory can be opened for durability',{timeout:10000},()=>fixture(async({parent,target})=>{
 const open=fs.open;let failing=true;
 fs.open=async(file,...args)=>{if(file===parent&&args[0]==='r'&&failing)throw Object.assign(Error('Synthetic source directory open failure'),{code:'EACCES'});return open(file,...args);};
 let failure;try{await retainSourceBytes(bytes,{target,expectedSourceHash:digest});}catch(error){failure=error;}
 assert.equal(typeof failure?.retryCleanup,'function');assert.deepEqual(await fs.readFile(target),bytes);
 await assert.rejects(failure.retryCleanup);failing=false;await failure.retryCleanup();assert.deepEqual(await fs.readdir(parent),['source.png']);
}));
