const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {copyAtomicFile}=require('../../src/native/atomic-file.cjs');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-copy-export-'));try{await run(root);}finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}}
test('Native file save copies exact bytes without a whole-file read and atomically replaces the destination',()=>fixture(async root=>{
 const source=path.join(root,'native.png'),target=path.join(root,'chosen.png'),bytes=require('node:crypto').randomBytes(256*1024);await fs.writeFile(source,bytes);await fs.writeFile(target,'previous');
 const traced={...fs,readFile:async()=>{throw Error('A native export must remain file backed.');}};await copyAtomicFile(source,target,{fs:traced});
 assert.deepEqual(await fs.readFile(target),bytes);assert.deepEqual(await fs.readFile(source),bytes);assert.deepEqual((await fs.readdir(root)).sort(),['chosen.png','native.png']);
}));
test('Copy and publication failures retain the previous export and remove only owned temporary copies',()=>fixture(async root=>{
 const source=path.join(root,'native.psd'),target=path.join(root,'chosen.psd');await fs.writeFile(source,'native bytes');await fs.writeFile(target,'previous');
 for(const fail of ['write','rename']){const traced={...fs,...(fail==='rename'?{rename:async()=>{throw Error('Synthetic rename failure.');}}:{open:async(file,...args)=>{const handle=await fs.open(file,...args);if(!file.endsWith('.tmp'))return handle;return new Proxy(handle,{get(target,key){if(key==='write')return async(...values)=>{await target.write(...values);throw Error('Synthetic write failure.');};const value=Reflect.get(target,key,target);return typeof value==='function'?value.bind(target):value;}});}})};await assert.rejects(copyAtomicFile(source,target,{fs:traced}),new RegExp('Synthetic '+fail));assert.equal(await fs.readFile(target,'utf8'),'previous');assert.equal(await fs.readFile(source,'utf8'),'native bytes');assert.deepEqual((await fs.readdir(root)).sort(),['chosen.psd','native.psd']);}
}));
test('A failed owned temporary cleanup remains visible alongside the original copy failure',()=>fixture(async root=>{
 const target=path.join(root,'chosen.exr');await fs.writeFile(target,'previous');const traced={...fs,open:async(file,...args)=>{if(!file.endsWith('.tmp')&&file.endsWith('native.exr'))throw Error('Synthetic copy failure.');return fs.open(file,...args);},unlink:async()=>{throw Error('Synthetic cleanup failure.');}};
 await assert.rejects(copyAtomicFile(path.join(root,'native.exr'),target,{fs:traced}),error=>error instanceof AggregateError&&error.errors.length===2&&error.errors.every(e=>/Synthetic/.test(e.message)));assert.equal(await fs.readFile(target,'utf8'),'previous');
}));
