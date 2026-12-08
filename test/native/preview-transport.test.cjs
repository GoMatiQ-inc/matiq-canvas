const {test}=require('node:test'),assert=require('node:assert/strict'),{EventEmitter,once}=require('node:events'),{createHash}=require('node:crypto'),{encode}=require('fast-png');
const {renderPreview,displayPreview,CHUNK_BYTES}=require('../../src/native/preview-transport.cjs');
function fixture({width=16,height=12}={}){
 const pixels=new Uint8Array(width*height*4);let state=17;for(let i=0;i<pixels.length;i++){state^=state<<13;state^=state>>>17;state^=state<<5;pixels[i]=state&255;}
 const bytes=Buffer.from(encode({width,height,data:pixels,channels:4,depth:8})),calls=[],child=new EventEmitter(),engine={child,jobGeneration:7,start:async()=>{},exited:once(child,'close')};
 let token,position=0;engine.requestRaw=async(method,params)=>{
  calls.push({method,params,child:engine.child});
  if(method==='canvas.beginPreview'){assert.equal(token,undefined);token=params.token;return {previewToken:token,encodedBytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),mime:'image/png',width,height,profile:'sRGB',previewGeometry:{version:1},rendering:{mode:'cpu'}};}
  if(method==='canvas.previewChunk'){assert.equal(params.token,token);assert.equal(params.offset,position);const data=bytes.subarray(position,position+CHUNK_BYTES);position+=data.length;return {offset:params.offset,base64:data.toString('base64')};}
  assert.equal(method,'canvas.finishPreview');assert.equal(params.token,token);token=undefined;return {finished:true};
 };return {engine,bytes,calls,child};
}
test('Display routing preserves larger previews and explicit export encoders',()=>{
 assert.equal(displayPreview({}),true);assert.equal(displayPreview({maxSide:2048}),true);assert.equal(displayPreview({maxSide:4096}),false);assert.equal(displayPreview({maxSide:0}),false);assert.equal(displayPreview({jpeg:{quality:90}}),false);assert.equal(displayPreview({avif:{quality:90}}),false);
});
test('Large exact PNG uses bounded chunks without exposing lease metadata',{timeout:15000},async()=>{
 const {engine,bytes,calls}=fixture({width:1024,height:2048});assert.ok(bytes.toString('base64').length>8*1024*1024);
 const result=await renderPreview(engine,{maxSide:2048});assert.deepEqual(Buffer.from(result.base64,'base64'),bytes);assert.equal(result.previewToken,undefined);assert.equal(result.encodedBytes,undefined);assert.equal(result.sha256,undefined);assert.equal(engine.previewLease,null);assert.deepEqual(engine.renderInfo,{mode:'cpu'});
 for(const call of calls)assert.ok(Buffer.byteLength(JSON.stringify(call.params))<1024*1024);
 assert.ok(calls.filter(c=>c.method==='canvas.previewChunk').length>1);
});
test('Changed chunk and digest are rejected after exact owner release',async()=>{
 for(const mode of ['chunk','digest']){
  const {engine,calls}=fixture(),raw=engine.requestRaw;
  engine.requestRaw=async(method,params)=>{const result=await raw(method,params);if(mode==='digest'&&method==='canvas.beginPreview')result.sha256='0'.repeat(64);if(mode==='chunk'&&method==='canvas.previewChunk')result.base64=Buffer.alloc(Buffer.from(result.base64,'base64').length).toString('base64');return result;};
  await assert.rejects(renderPreview(engine,{maxSide:2048}),/changed native PNG/);assert.equal(engine.previewLease,null);assert.equal(calls.at(-1).method,'canvas.finishPreview');assert.equal(engine.renderInfo,undefined);
 }
});
test('Domain read errors release only the exact owned preview',async()=>{
 const {engine,calls}=fixture(),raw=engine.requestRaw;engine.requestRaw=(method,params)=>method==='canvas.previewChunk'?Promise.reject(Error('Synthetic read failure')):raw(method,params);
 await assert.rejects(renderPreview(engine,{maxSide:2048}),/Synthetic read failure/);assert.equal(engine.previewLease,null);assert.equal(calls.at(-1).method,'canvas.finishPreview');
});
test('Failed finish retains a retry closure and blocks foreign rendering',async()=>{
 const {engine}=fixture(),raw=engine.requestRaw;let fail=true;
 engine.requestRaw=(method,params)=>method==='canvas.finishPreview'&&fail?Promise.reject(Error('Synthetic finish failure')):raw(method,params);
 let held;await assert.rejects(renderPreview(engine,{maxSide:2048}),error=>{held=error;return error instanceof AggregateError&&typeof error.retryCleanup==='function';});
 assert.ok(engine.previewLease);await assert.rejects(renderPreview(engine,{maxSide:2048}),/Finish the owned/);fail=false;await held.retryCleanup();assert.equal(engine.previewLease,null);
});
test('Generation or child replacement never sends finish to the replacement worker',async()=>{
 for(const kind of ['generation','child']){
  const {engine,child,calls}=fixture(),raw=engine.requestRaw;let replacement;
  engine.requestRaw=async(method,params)=>{const reply=await raw(method,params);if(method==='canvas.previewChunk'){if(kind==='generation')engine.jobGeneration++;else engine.child=replacement=new EventEmitter();}return reply;};
  let held;await assert.rejects(renderPreview(engine,{maxSide:2048}),error=>{held=error;return error instanceof AggregateError;});
  assert.ok(engine.previewLease);assert.equal(calls.filter(c=>c.method==='canvas.finishPreview').length,0);child.emit('close');await held.retryCleanup();assert.equal(engine.previewLease,null);if(replacement)assert.equal(engine.child,replacement);
 }
});
test('Lost transport releases the lease only after original child close',async()=>{
 const {engine,child,calls}=fixture(),raw=engine.requestRaw;
 engine.requestRaw=(method,params)=>{if(method==='canvas.previewChunk'){engine.failure=Error('Synthetic transport failure');queueMicrotask(()=>child.emit('close'));return Promise.reject(engine.failure);}return raw(method,params);};
 await assert.rejects(renderPreview(engine,{maxSide:2048}),/Synthetic transport failure/);assert.equal(engine.previewLease,null);assert.equal(calls.filter(c=>c.method==='canvas.finishPreview').length,0);
});
