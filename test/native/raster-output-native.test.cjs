const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{renderOutput}=require('../../src/native/raster-output.cjs');
const {GraphRenderer}=require('../../src/native/graph.cjs'),{DesignRaster}=require('../../src/native/design-raster.cjs'),{createStore}=require('../../src/native/store.cjs'),{randomUUID}=require('node:crypto');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Choose the exact native raster-output candidate.');
test('Native file-backed raster preserves existing PNG JPEG AVIF encoders and noisy full output',{timeout:150000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-raster-native-')),engine=new PhotoEngine({binary,root});try{
  await engine.request('doc.new',{width:32,height:24,background:'white'});const before=await engine.request('session.list');
  for(const params of [{maxSide:4096},{maxSide:4096,matte:'white',jpeg:{quality:100,progressive:true}},{maxSide:4096,avif:{quality:90}}]){
   const legacy=await engine.request('canvas.render',params),output=await renderOutput(engine,root,params);assert.deepEqual(output,legacy);
  }
  await assert.rejects(engine.request('canvas.saveRasterOutput',{path:path.join(root,'..','outside.bin'),render:{maxSide:4096}}),/workspace|outside|authorized|escape/i);
  assert.deepEqual(await engine.request('session.list'),before);
  const width=2048,height=2048,data=new Uint8Array(width*height*4);let seed=0x45678123;
  for(let i=0;i<data.length;i+=4){for(let c=0;c<3;c++){seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;data[i+c]=seed&255;}data[i+3]=(i/4)%3?255:128;}
  const source=path.join(root,'noise.png');await fs.writeFile(source,encode({width,height,data,channels:4,depth:8}));const opened=await engine.request('doc.open',{path:source});await engine.request('canvas.freezePhotoSource');
  const document=await engine.request('doc.inspect'),profile=await engine.request('canvas.rgbWorkingProfile'),states=await engine.request('canvas.layerStates');
  for(const params of [{maxSide:4096},{maxSide:4096,matte:'white',jpeg:{quality:100,progressive:true}}]){
   await assert.rejects(engine.requestRaw('canvas.render',params),/response exceeds 8388608 bytes/);
   const output=await renderOutput(engine,root,params);assert.equal(output.width,width);assert.equal(output.height,height);assert.equal(output.profile,'sRGB');assert(output.base64.length>8*1024*1024);
   if(output.mime==='image/png'){const expected=await engine.request('canvas.render',{maxSide:2048});assert.equal(output.base64,expected.base64);assert.deepEqual(decode(Buffer.from(output.base64,'base64')).data,decode(Buffer.from(expected.base64,'base64')).data);}
   else {assert.equal(output.mime,'image/jpeg');assert.equal(output.progressive,true);}
   assert.deepEqual(await engine.request('doc.inspect'),document);assert.deepEqual(await engine.request('canvas.rgbWorkingProfile'),profile);assert.deepEqual(await engine.request('canvas.layerStates'),states);
   console.log(JSON.stringify({mime:output.mime,width,height,encodedBytes:Buffer.byteLength(output.base64,'base64'),legacyMessageLimitUnchanged:true}));
  }
  const store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),service=new DesignRaster({binary,root:path.join(root,'jobs'),renderer,store});
  const scene={width,height,background:null,fonts:[],objects:[{kind:'image',matrix:[1,0,0,1,width/2,height/2],opacity:1,graph:{source:'data:image/png;base64,'+(await fs.readFile(source)).toString('base64')}}]},original=JSON.stringify(scene),active=await engine.request('session.list');
  try{
   const expected=await engine.request('canvas.render',{maxSide:2048}),result=await service.render(randomUUID(),scene);assert.equal(result.width,width);assert.equal(result.height,height);assert(result.base64.length>8*1024*1024);assert.deepEqual(decode(Buffer.from(result.base64,'base64')).data,decode(Buffer.from(expected.base64,'base64')).data);assert.equal(JSON.stringify(scene),original);assert.deepEqual(await fs.readdir(path.join(root,'jobs')),[]);assert.deepEqual(await store.list('history'),[]);assert.deepEqual(await engine.request('session.list'),active);
   const id=randomUUID(),retained=await service.render(id,scene,{retain:true}),worker=service.retained.engine,filename=worker.rasterOutputPath;assert.deepEqual(decode(Buffer.from(retained.base64,'base64')).data,decode(Buffer.from(expected.base64,'base64')).data);assert.equal(retained.retained.update,'build');const moved=structuredClone(scene);moved.objects[0].matrix[4]+=1;const posed=await service.render(id,moved,{retain:true});assert.equal(posed.retained.update,'pose');assert.equal(service.retained.engine,worker);assert.equal(worker.rasterOutputPath,filename);assert.equal((await fs.readdir(service.retained.root)).filter(name=>name.startsWith('raster-')).length,1);assert.equal(posed.width,width);assert.equal(posed.height,height);assert.deepEqual(await engine.request('session.list'),active);await service.closePreview(id);assert.deepEqual(await fs.readdir(path.join(root,'jobs')),[]);
  }finally{await service.dispose();}
  await engine.request('doc.close',{index:opened.index});assert.deepEqual(await engine.request('session.list'),before);
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
});
