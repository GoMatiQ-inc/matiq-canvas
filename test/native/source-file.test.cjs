const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const {readSourceFile,SOURCE_LIMIT}=require('../../src/native/source-file.cjs');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-source-file-'));try{await run(root);}finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}}
test('Stream-retained originals keep exact bytes, digest, private mode and bounded read chunks',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'source.psd'),target=path.join(root,'retained','original.psd'),block=Buffer.alloc(65536,91);block.write('8BPS');const hash=createHash('sha256'),handle=await fs.open(source,'wx');
 try{for(let i=0;i<48;i++){hash.update(block);await handle.writeFile(block);}}finally{await handle.close();}
 const expected=hash.digest('hex'),open=fs.open;let largest=0;
 fs.open=async(...args)=>{const h=await open(...args);if(args[0]===source){const read=h.read.bind(h);h.read=async(...params)=>{largest=Math.max(largest,params[2]);return read(...params);};}return h;};
 let result;try{result=await readSourceFile(source,{target,expectedSourceHash:expected});}finally{fs.open=open;}
 assert.equal(result.sourceHash,expected);assert.equal(result.size,48*65536);assert.equal(result.prefix.toString('ascii',0,4),'8BPS');assert(largest<=65536);
 assert.equal((await readSourceFile(target)).sourceHash,expected);assert.equal((await fs.stat(target)).mode&0o777,0o600);assert.deepEqual(await fs.readdir(path.dirname(target)),['original.psd']);
}));
test('A wrong retained digest or existing target cannot replace the previous original',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'input.pdf'),target=path.join(root,'original.pdf');await fs.writeFile(source,'%PDF-test');await fs.writeFile(target,'previous-original');
 await assert.rejects(readSourceFile(source,{target,expectedSourceHash:'0'.repeat(64)}),/original has changed/);assert.equal(await fs.readFile(target,'utf8'),'previous-original');
 await assert.rejects(readSourceFile(source,{target}),{code:'EEXIST'});assert.equal(await fs.readFile(target,'utf8'),'previous-original');assert.deepEqual((await fs.readdir(root)).sort(),['input.pdf','original.pdf']);
}));
test('Source mutation during streaming fails before a partial original is published',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'source'),target=path.join(root,'original');await fs.writeFile(source,Buffer.alloc(128*1024,1));const open=fs.open;let changed=false;
 fs.open=async(...args)=>{const h=await open(...args);if(args[0]===source){const read=h.read.bind(h);h.read=async(...params)=>{const result=await read(...params);if(!changed){changed=true;await fs.appendFile(source,Buffer.from([2]));}return result;};}return h;};
 try{await assert.rejects(readSourceFile(source,{target}),/changed/);}finally{fs.open=open;}
 assert(changed);await assert.rejects(fs.stat(target),{code:'ENOENT'});assert.deepEqual(await fs.readdir(root),['source']);
}));
test('Admission rejects oversized or nonregular sources before publishing files',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'oversized'),target=path.join(root,'retained','original');await fs.writeFile(source,'');await fs.truncate(source,SOURCE_LIMIT+1);
 await assert.rejects(readSourceFile(source,{target}),/below 128 MiB/);await assert.rejects(readSourceFile(root,{target}),/regular/);await assert.rejects(fs.stat(path.dirname(target)),{code:'ENOENT'});
}));

test('Legal short reads retain a complete format prefix without changing digest or bytes',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'source.pdf'),target=path.join(root,'retained.pdf'),bytes=Buffer.from('%PDF-small source');await fs.writeFile(source,bytes);const open=fs.open;
 fs.open=async(...args)=>{const h=await open(...args);if(args[0]===source){const read=h.read.bind(h);h.read=(buffer,offset,length,position)=>read(buffer,offset,Math.min(length,3),position);}return h;};
 let result;try{result=await readSourceFile(source,{target});}finally{fs.open=open;}
 assert.deepEqual(result.prefix,bytes.subarray(0,8));assert.equal(result.sourceHash,createHash('sha256').update(bytes).digest('hex'));assert.deepEqual(await fs.readFile(target),bytes);
}));
