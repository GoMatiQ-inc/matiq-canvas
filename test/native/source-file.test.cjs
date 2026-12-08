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

test('Canceled streaming reads close descriptors and remove partial copies before publishing an original',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'source.psd'),target=path.join(root,'retained','original.psd'),bytes=Buffer.alloc(256*1024,71);await fs.writeFile(source,bytes);const controller=new AbortController(),open=fs.open;let readBytes=0,closed=false;
 fs.open=async(...args)=>{const handle=await open(...args);if(args[0]===source){const read=handle.read.bind(handle),close=handle.close.bind(handle);handle.read=async(...params)=>{const result=await read(...params);readBytes+=result.bytesRead;controller.abort();return result;};handle.close=async()=>{await close();closed=true;};}return handle;};
 try{await assert.rejects(readSourceFile(source,{target,signal:controller.signal}),{name:'AbortError'});}finally{fs.open=open;}
 assert.equal(readBytes,65536);assert(closed);await assert.rejects(fs.stat(target),{code:'ENOENT'});assert.deepEqual(await fs.readdir(path.dirname(target)),[]);assert.deepEqual(await fs.readFile(source),bytes);
 const preflight=new AbortController();preflight.abort();await assert.rejects(readSourceFile(path.join(root,'missing'),{signal:preflight.signal}),{name:'AbortError'});
}));
test('Cancellation after fsync still cannot publish a retained copy',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'source.png'),target=path.join(root,'retained.png');await fs.writeFile(source,'complete source');const controller=new AbortController(),open=fs.open;
 fs.open=async(...args)=>{const handle=await open(...args);if(args[0].startsWith(target+'.')){const sync=handle.sync.bind(handle);handle.sync=async()=>{await sync();controller.abort();};}return handle;};
 try{await assert.rejects(readSourceFile(source,{target,signal:controller.signal}),{name:'AbortError'});}finally{fs.open=open;}
 assert.deepEqual(await fs.readdir(root),['source.png']);assert.equal(await fs.readFile(source,'utf8'),'complete source');
}));

test('A failed source close retains its exact handle and temporary bytes until explicit cleanup succeeds',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'source.psd'),target=path.join(root,'retained','original.psd');await fs.writeFile(source,Buffer.alloc(128*1024,11));const controller=new AbortController(),open=fs.open;let allowClose=false,handle,failure;
 fs.open=async(...args)=>{const current=await open(...args);if(args[0]===source){handle=current;const read=current.read.bind(current),close=current.close.bind(current);current.read=async(...params)=>{const result=await read(...params);controller.abort();return result;};current.close=async()=>{if(!allowClose)throw Error('Synthetic retained descriptor close failure.');return close();};}return current;};
 try{await assert.rejects(readSourceFile(source,{target,signal:controller.signal}),error=>{failure=error;return error instanceof AggregateError&&typeof error.retryCleanup==='function';});assert(handle.fd>=0);assert((await fs.readdir(path.dirname(target))).some(name=>name.endsWith('.tmp')));await assert.rejects(fs.stat(target),{code:'ENOENT'});allowClose=true;await failure.retryCleanup();assert.equal(handle.fd,-1);assert.deepEqual(await fs.readdir(path.dirname(target)),[]);}finally{fs.open=open;allowClose=true;if(failure)await failure.retryCleanup();}
}));

test('Exclusive-create collisions preserve unidentified real temporary bytes',{timeout:10000},()=>fixture(async root=>{
 const source=path.join(root,'source.bin'),target=path.join(root,'retained.bin'),open=fs.open;let foreign;
 await fs.writeFile(source,'verified synthetic original');
 fs.open=async function(file,flags,...rest){
  if(flags==='wx'&&String(file).startsWith(target+'.')&&String(file).endsWith('.tmp')){
   foreign=String(file);const handle=await open(foreign,'wx',0o600);try{await handle.writeFile('foreign synthetic bytes');}finally{await handle.close();}
   throw Object.assign(Error('Injected actual exclusive-create collision'),{code:'EEXIST'});
  }
  return open.call(this,file,flags,...rest);
 };
 try{await assert.rejects(readSourceFile(source,{target}),{code:'EEXIST'});}finally{fs.open=open;}
 assert.ok(foreign);assert.equal(await fs.readFile(foreign,'utf8'),'foreign synthetic bytes');
 assert.equal(await fs.readFile(source,'utf8'),'verified synthetic original');await assert.rejects(fs.stat(target),{code:'ENOENT'});
}));
