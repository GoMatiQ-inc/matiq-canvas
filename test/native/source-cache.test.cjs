const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Choose the exact source-cache native candidate.');
test('Owned source cache clones pristine full-frame documents and preserves the unrelated session',{timeout:20000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-source-cache-native-')),engine=new PhotoEngine({binary,root}),key='a'.repeat(64);
 try{
  await engine.request('doc.new',{width:7,height:5,depth:32,background:'white'});const main=await engine.request('doc.inspect'),mainPixels=(await engine.request('canvas.render',{})).base64;
  await engine.request('doc.new',{width:32,height:24,depth:32,background:'white'});const original=await engine.request('doc.inspect'),pixels=(await engine.request('canvas.render',{})).base64;
  const retained=await engine.request('canvas.sourceCache',{action:'retain',key});assert.equal(retained.retained,true);assert.ok(retained.sharedBytes>0);assert.ok(retained.metadataCharge>0);assert.ok(retained.sharedBytes+retained.metadataCharge<=retained.budget);
  await engine.request('doc.close',{index:1});
  for(let index=1;index<=2;index++){
   const clone=await engine.request('canvas.sourceCache',{action:'clone',key});assert.equal(clone.cached,true);assert.equal(clone.index,index);assert.equal(clone.width,32);assert.equal(clone.height,24);
   const doc=await engine.request('doc.inspect');assert.deepEqual(doc.layers,original.layers);assert.equal((await engine.request('canvas.render',{})).base64,pixels);
   if(index===1){await engine.request('engine.execute',{command:'image.crop',params:{x:0,y:0,width:8,height:6,deleteCroppedPixels:false}});assert.equal((await engine.request('doc.inspect')).width,8);}
  }
  const state=await engine.request('session.list');
  await assert.rejects(engine.request('canvas.sourceCache',{action:'clone',key,path:'/outside'}),/only an explicit/);
  await assert.rejects(engine.request('canvas.sourceCache',{action:'clone',key:'invalid'}),/SHA-256/);
  assert.deepEqual(await engine.request('session.list'),state);
  await engine.request('doc.close',{index:2});await engine.request('doc.close',{index:1});assert.deepEqual(await engine.request('doc.inspect'),main);assert.equal((await engine.request('canvas.render',{})).base64,mainPixels);
  assert.deepEqual(await engine.request('canvas.sourceCache',{action:'clear'}),{cleared:true});
  assert.deepEqual(await engine.request('canvas.sourceCache',{action:'clone',key}),{cached:false});assert.deepEqual(await engine.request('doc.inspect'),main);
 }finally{
  const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');
 }
});
