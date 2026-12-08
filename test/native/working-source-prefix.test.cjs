const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {NativeFiles}=require('../../src/native/files.cjs'),{PhotoEngine}=require('../../src/native/photo.cjs'),{PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{GraphSourceCache}=require('../../src/native/graph-source-cache.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Choose the exact native candidate before testing working-source reuse.');
test('Working-source identity includes every CMS option and never upgrades unwitnessed sources',()=>{
 const cache=new GraphSourceCache({}),base='a'.repeat(64),options={profile:'srgb',depth:8,intent:'relative',bpc:true},key=cache.workingKey(base,options);
 for(const patch of [{profile:'display-p3'},{depth:16},{intent:'absolute'},{bpc:false}])assert.notEqual(cache.workingKey(base,{...options,...patch}),key);
 assert.equal(cache.workingKey(null,options),null);assert.notEqual(cache.workingKey('b'.repeat(64),options),key);
 for(const patch of [{profile:'custom'},{depth:12},{intent:'unknown'},{bpc:'yes'}])assert.throws(()=>cache.workingKey(base,{...options,...patch}),/complete native working/);
 assert.throws(()=>cache.workingKey('legacy',options),/immutable original/);
});
test('Changed working-color previews clone the exact converted prefix without repeating CMS and retain cold pixels/session state',{timeout:90000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-working-prefix-')),referenceRoot=path.join(root,'reference'),calls=[],states=[],main=new PhotoEngine({binary,root:path.join(root,'main')}),referenceEngine=new PhotoEngine({binary,root:referenceRoot});
 let previousPrefix;
 const state=async request=>{const d=await request('doc.inspect'),paths=await request('canvas.savedPaths',{includeGeometry:true});return Object.fromEntries([...['mode','depth','resolution','activeLayer','selectedLayers','isolatedLayers','hasSelection','selectionBounds','channels','quickMask','layerMaskView'].map(k=>[k,d[k]]),['paths',paths]]);};
 const jobs=new PhotoGraphJobs({createEngine:()=>{
  const engine=new PhotoEngine({binary,root}),request=engine.request.bind(engine);
  engine.request=async(method,params)=>{
   calls.push({method,params:structuredClone(params)});
   if(method==='canvas.sourceCache'&&params.action==='retain')previousPrefix=await state(request);
   const result=await request(method,params);
   if(method==='canvas.sourceCache'&&params.action==='clone'&&result.cached){const copied=await state(request);assert.deepEqual(copied,previousPrefix,'Preserve cold active-layer/channel/selection/path state after cloning the converted prefix.');states.push(copied);}
   return result;
  };return engine;
 }});
 try{
  await main.request('doc.new',{width:7,height:5,depth:32,background:'white'});const mainSession=await main.request('session.list'),mainDoc=await main.request('doc.inspect'),mainPixels=(await main.request('canvas.render',{})).base64;
  const store=createStore(path.join(root,'records')),renderer=new GraphRenderer({root,engine:jobs.engine,store,jobs}),reference=new GraphRenderer({root:referenceRoot,engine:referenceEngine,store:createStore(path.join(referenceRoot,'records'))});
  const width=128,height=96,data=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([30+x,40+y,110,(x+y)%3?255:128],(y*width+x)*4);
  const source='data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data})).toString('base64'),profiles=['sRGB','Display P3','Adobe RGB','ProPhoto RGB'],intents=['relative colorimetric','perceptual','saturation','absolute colorimetric'];
  const count=method=>calls.filter(row=>row.method===method).length;let cases=0;
  for(const [p,profile]of profiles.entries())for(const [n,depth]of [8,16,32].entries()){
   const settings={model:'RGB',profile,depth:depth===32?'32-bit float':depth+'-bit',intent:intents[(p+n)%4],bpc:!!(n%2)},graph={source,operations:[{label:'Image color and depth',settings}],strokes:[{id:'pixel',tool:'pencil',points:[{x:40,y:30}],size:12,color:'#bb4433',settings:{hardness:100}}]},id='working-prefix-'+p+'-'+depth;
   const cold=await renderer.render({id,graph,preview:true}),cms=count('canvas.convertRgbProfile'),opens=count('doc.open')+count('canvas.openRetainedSource'),before=structuredClone(graph);
   graph.strokes[0].color='#3377bb';const changed=await renderer.render({id,graph,preview:true});
   assert.equal(count('canvas.convertRgbProfile'),cms,'A changed edit in the same working context must skip the completed CMS prefix.');assert.equal(count('doc.open')+count('canvas.openRetainedSource'),opens);
   const expected=await reference.render({id,graph,preview:true});assert.deepEqual(decode(Buffer.from(changed.base64,'base64')),decode(Buffer.from(expected.base64,'base64')));assert.notEqual(changed.base64,cold.base64);
   assert.equal(before.strokes[0].color,'#bb4433');assert.equal(graph.strokes[0].color,'#3377bb');assert.deepEqual((await jobs.engine.request('session.list')).documents,[]);cases++;
   if(p===0&&n===0){const changedContext=structuredClone(graph);changedContext.operations[0].settings.bpc=!settings.bpc;const prior=count('canvas.convertRgbProfile');await renderer.render({id,graph:changedContext,preview:true});assert.equal(count('canvas.convertRgbProfile'),prior+1,'Changed BPC must use a fresh verified original and conversion.');}
  }
  for(const format of ['pcraft','psd']){
   await referenceEngine.request('doc.new',{width:64,height:48,background:'white'});await referenceEngine.request('engine.execute',{command:'layer.new.layer',params:{name:'Top'}});
   await referenceEngine.request('canvas.syncSavedPaths',{expectedNames:[],paths:[{name:'Working clip',path:{subpaths:[{closed:true,knots:[{anchor:[4,5]},{anchor:[55,5]},{anchor:[55,40]},{anchor:[4,40]}]}]}}]});await referenceEngine.request('engine.execute',{command:'path.clippingPath.set',params:{name:'Working clip',flatness:2.5}});
   await referenceEngine.request('engine.execute',{command:'select.rect',params:{x:5,y:6,width:30,height:20,feather:0,antiAlias:false}});
   const file=path.join(referenceRoot,'layered.'+format);await referenceEngine.request('doc.save',{path:file,format});await referenceEngine.request('doc.close');const sourceBytes=await fs.readFile(file);
   const files=new NativeFiles({root,engine:jobs.engine,store,jobs}),refFiles=new NativeFiles({root:referenceRoot,engine:referenceEngine,store:reference.store}),imported=await files.import(file),refImport=await refFiles.import(file);
   for(const [targetStore,value,targetFiles]of [[store,imported,files],[reference.store,refImport,refFiles]]){if(value.warnings.length)await targetFiles.accept(value.nativeSource.id);const record=await targetStore.read('imports',value.nativeSource.id);if(format==='psd'){record.clippingRestored=false;await targetStore.write('imports',record.id,record);}}
   const graph={nativeSource:imported.nativeSource,importedLayers:imported.layers,operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'Display P3',depth:'16-bit'}}],strokes:[{id:'paint',tool:'pencil',points:[{x:20,y:20}],size:8,color:'#bb4433'}]};
   await renderer.render({id:'layered-prefix-'+format,graph,preview:true});const cms=count('canvas.convertRgbProfile'),restore=count('canvas.clippingMetadata');
   assert(previousPrefix.paths.paths.length>0);if(format==='pcraft')assert.equal(previousPrefix.hasSelection,true);
   graph.strokes[0].color='#3377bb';const warm=await renderer.render({id:'layered-prefix-'+format,graph,preview:true});assert.equal(count('canvas.convertRgbProfile'),cms);assert.equal(count('canvas.clippingMetadata'),restore);
   const expected=await reference.render({id:'layered-reference-'+format,graph:{...graph,nativeSource:refImport.nativeSource,importedLayers:refImport.layers},preview:true});assert.deepEqual(decode(Buffer.from(warm.base64,'base64')),decode(Buffer.from(expected.base64,'base64')));assert.deepEqual(await fs.readFile(file),sourceBytes);
  }
  assert.equal(cases,12);assert.equal(states.length,14);assert.deepEqual(await main.request('session.list'),mainSession);assert.deepEqual(await main.request('doc.inspect'),mainDoc);assert.equal((await main.request('canvas.render',{})).base64,mainPixels);console.log(JSON.stringify({workingContexts:cases,layeredImportContexts:2,exactFreshWorkerPixelComparisons:cases+2,convertedStateComparisons:states.length,note:'Focused prefix reuse; minimum-hardware and24MP qualification remain separate.'}));
 }finally{
  if(jobs.active)await jobs.cancel(jobs.active.token);const pids=[jobs.native?.child?.pid,referenceEngine.child?.pid,main.child?.pid].filter(Boolean);await jobs.dispose();await referenceEngine.dispose();await main.dispose();for(const pid of pids)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');console.log('Owned working-prefix root/processes absent:',root,pids.join(','));
 }
});
