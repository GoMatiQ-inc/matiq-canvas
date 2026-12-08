const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const {renderOutput,MAX_BYTES}=require('../../src/native/raster-output.cjs');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-raster-owned-'));try{await run(root);}finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}}
function producer(root,change){const engine={child:{},failure:null};engine.request=async(method,{path:filename})=>{assert.equal(method,'canvas.saveRasterOutput');const data=Buffer.from('encoded-raster');await fs.writeFile(filename,data);const metadata={mime:'image/png',width:2,height:3,encodedBytes:data.length,sha256:createHash('sha256').update(data).digest('hex')};await change?.(filename,metadata,engine);return metadata;};return engine;}
test('Owned raster byte read rejects changed contents and worker replacement',()=>fixture(async root=>{
 await assert.rejects(renderOutput(producer(root,async file=>fs.writeFile(file,'changed-raster')),root,{}),/changed native raster/);
 await assert.rejects(renderOutput(producer(root,async(file,metadata,engine)=>{engine.child={};}),root,{}),/replaced native export worker/);
}));
test('Owned raster rejects symlinks and oversized declarations before allocation',()=>fixture(async root=>{
 const target=path.join(root,'foreign');await fs.writeFile(target,'encoded-raster');
 await assert.rejects(renderOutput(producer(root,async file=>{await fs.unlink(file);await fs.symlink(target,file);}),root,{}),{code:'ELOOP'});
 await assert.rejects(renderOutput(producer(root,async(file,metadata)=>{metadata.encodedBytes=MAX_BYTES+1;}),root,{}),/bounded native raster/);
 assert.equal(await fs.readFile(target,'utf8'),'encoded-raster');
}));
test('Cancellation during encoded file handoff fails visibly and preserves owned cleanup',()=>fixture(async root=>{
 let canceled=false;const engine=producer(root,async()=>{canceled=true;});
 await assert.rejects(renderOutput(engine,root,{},()=>{if(canceled)throw Error('canceled-owned-export');}),/canceled-owned-export/);
 assert.equal((await fs.readdir(root)).length,1);
}));
test('Design cleanup retains failed native ownership and recovers exact worker before directory removal',()=>fixture(async root=>{
 const {DesignRaster}=require('../../src/native/design-raster.cjs'),calls=[],child={},entry={id:'owned',root,captured:[],jobs:{recovery:null,async dispose(){calls.push('dispose');}},engine:{child,cleanupPending:true,async request(method){calls.push(method);return {clean:false};},async dispose(){throw Error('Dispose through the mandatory jobs owner.');}}},owner={active:new Map([['owned',entry]])};
 await assert.rejects(DesignRaster.prototype.cleanup.call(owner,entry),/exact owned design worker/);assert.equal(owner.active.get('owned'),entry);assert((await fs.stat(root)).isDirectory());assert.deepEqual(calls,['canvas.recoverWorkspaceCleanup']);
 entry.engine.request=async method=>{calls.push(method);entry.engine.cleanupPending=false;return {clean:true};};await DesignRaster.prototype.cleanup.call(owner,entry);assert.equal(owner.active.size,0);assert.equal(calls.at(-1),'dispose');await assert.rejects(fs.stat(root),{code:'ENOENT'});
}));
test('Raster close failure preserves primary hash error and live descriptor for exact retry',()=>fixture(async root=>{
 const {recoverAtomicCleanup,atomicCleanupPending}=require('../../src/native/atomic-file.cjs'),open=fs.open;let handle,close,deny=true,error;
 fs.open=async(...args)=>{const result=await open(...args);if(path.basename(args[0]).startsWith('raster-')){handle=result;close=result.close.bind(result);result.close=async()=>{if(deny)throw Error('controlled-raster-close-denial');return close();};}return result;};
 try{
  try{await renderOutput(producer(root,async file=>fs.writeFile(file,'changed-raster')),root,{});}catch(failure){error=failure;}
  assert(error instanceof AggregateError);assert(error.errors.some(value=>/changed native raster/.test(value.message)));assert(error.errors.some(value=>/controlled-raster-close/.test(value.message)));assert(atomicCleanupPending(error));assert(handle.fd>=0);await assert.rejects(recoverAtomicCleanup(error),/cleanup is still pending/);assert(handle.fd>=0);assert((await fs.stat(root)).isDirectory());deny=false;await recoverAtomicCleanup(error);assert.equal(handle.fd,-1);assert.equal(atomicCleanupPending(error),false);await recoverAtomicCleanup(error);
 }finally{fs.open=open;deny=false;if(handle?.fd>=0)await close();}
}));
test('Image field handoff retains remaining budget and normalized metadata without changing render settings',()=>fixture(async root=>{
 const {renderImageField}=require('../../src/native/raster-output.cjs'),{encode}=require('fast-png'),bytes=Buffer.from(encode({width:1,height:1,channels:4,depth:8,data:new Uint8Array([50,80,120,128])})),renderInfo={backend:'preserved'},engine={child:{},failure:null,renderMode:'auto',renderInfo};let filename;
 engine.request=async(method,params)=>{assert.equal(method,'canvas.saveImageField');assert.deepEqual(Object.keys(params).sort(),['field','path']);assert.deepEqual(params.field,{maxBytes:bytes.length});filename=params.path;await fs.writeFile(filename,bytes);return {mime:'image/png',width:1,height:1,x:0,y:0,normalized:true,normalizedRange:{min:[0,0,0,.5],max:[1,1,1,.5]},encodedBytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};};
 const output=await renderImageField(engine,root,{maxBytes:bytes.length});assert.equal(output.base64,bytes.toString('base64'));assert.equal(output.normalized,true);assert.equal(engine.renderInfo,renderInfo);assert.equal(output.encodedBytes,undefined);assert.equal(engine.rasterOutputPath,filename);
 const request=engine.request;engine.request=async(method,params)=>request(method,{...params,field:{maxBytes:bytes.length}});await assert.rejects(renderImageField(engine,root,{maxBytes:bytes.length-1}),/bounded native raster/);assert.equal((await fs.readdir(root)).filter(name=>name.startsWith('raster-')).length,1);
}));
