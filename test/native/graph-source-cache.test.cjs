const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{once}=require('node:events'),{createHash}=require('node:crypto');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),{createStore}=require('../../src/native/store.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{encode}=require('fast-png');
const {NativeFiles}=require('../../src/native/files.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Choose the exact connected source-cache native candidate.');
test('Connected Graph cache reuses source and pure preview, preserves edits and recovers after actual cancellation',{timeout:45000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-connected-graph-cache-')),calls=[],main=new PhotoEngine({binary,root});let hold=false,entered,release;
 const jobs=new PhotoGraphJobs({createEngine:()=>{const engine=new PhotoEngine({binary,root}),request=engine.request.bind(engine);engine.request=async(method,params)=>{calls.push(method==='canvas.sourceCache'?method+':'+params.action:method);const result=await request(method,params);if(hold&&method==='canvas.render'){hold=false;entered();await new Promise(resolve=>{release=resolve;});}return result;};return engine;}});
 let renderer;
 try{
  const store=createStore(path.join(root,'records'));renderer=new GraphRenderer({root,engine:jobs.engine,store,jobs});
  await main.request('doc.new',{width:7,height:5,depth:32,background:'white'});const mainDoc=await main.request('doc.inspect'),mainPixels=(await main.request('canvas.render',{})).base64,mainChild=main.child;
  const width=512,height=384,data=new Uint8Array(width*height*4);let random=0x6d2b79f5;
  for(let at=0;at<data.length;at+=4){for(let channel=0;channel<3;channel++){random^=random<<13;random^=random>>>17;random^=random<<5;data[at+channel]=random&255;}data[at+3]=255;}
  const bytes=Buffer.from(encode({width,height,data,channels:4})),sourceHash=createHash('sha256').update(bytes).digest('hex'),graph={source:'data:image/png;base64,'+bytes.toString('base64'),strokes:[{id:'paint',tool:'pencil',points:[{x:100,y:80}],size:5,color:'#cc2244'}],operations:[]},file=path.join(root,'originals',sourceHash+'.png');
  const count=method=>calls.filter(value=>value===method||(method==='doc.open'&&['canvas.openRetainedSource','canvas.openRetainedSourceDeferred'].includes(value))).length;
  const firstStart=performance.now(),first=await renderer.render({id:'cached-image',graph,preview:true}),firstMs=performance.now()-firstStart,sourceStat=await fs.stat(file,{bigint:true});
  assert.equal(count('doc.open'),1);assert.equal(count('canvas.render'),1);assert.equal(first.nativeProject,undefined);assert.deepEqual(await store.list('graphs'),[]);
  const sourceClones=count('canvas.sourceCache:clone'),sessions=count('session.list');
  const warmStart=performance.now(),warm=await renderer.render({id:'cached-image',graph,preview:true}),warmMs=performance.now()-warmStart;
  assert.deepEqual(warm,first);assert.equal(count('doc.open'),1);assert.equal(count('canvas.render'),1);assert.equal(renderer.sourceCache.stats.previewHits,1);assert.equal(count('canvas.sourceCache:clone'),sourceClones);assert.equal(count('session.list'),sessions);
  const unchanged=await fs.stat(file,{bigint:true});assert.equal(unchanged.ino,sourceStat.ino);assert.equal(unchanged.ctimeNs,sourceStat.ctimeNs);
  graph.strokes[0].color='#1144cc';const edited=await renderer.render({id:'cached-image',graph,preview:true});assert.notEqual(edited.base64,first.base64);assert.equal(count('doc.open'),1);assert.equal(count('canvas.render'),2);assert.equal(renderer.sourceCache.stats.sourceHits,1);
  graph.strokes[0].color='#33aa44';const ready=new Promise(resolve=>{entered=resolve;});hold=true;const running=renderer.render({id:'cached-image',graph,preview:true});await ready;
  const owned=jobs.native.child,exited=owned.exitCode!==null||owned.signalCode!==null?Promise.resolve():once(owned,'exit'),cancel=jobs.cancel(jobs.active.token);
  await exited;release();await assert.rejects(running,error=>error.name==='AbortError'||/canceled/.test(error.message));await cancel;assert.throws(()=>process.kill(owned.pid,0),error=>error.code==='ESRCH');assert.equal(jobs.busy,false);
  assert.equal(main.child,mainChild);assert.deepEqual(await main.request('doc.inspect'),mainDoc);assert.equal((await main.request('canvas.render',{})).base64,mainPixels);
  const next=await renderer.render({id:'cached-image',graph,preview:true});assert.notEqual(next.base64,edited.base64);assert.notEqual(jobs.native.child,owned);assert.equal(renderer.sourceCache.stats.previewHits,0);assert.deepEqual((await jobs.engine.request('session.list')).documents,[]);
  await fs.writeFile(file,'tampered embedded source');const current=count('canvas.render');await assert.rejects(renderer.render({id:'cached-image',graph,preview:true}),/has changed/);assert.equal(count('canvas.render'),current);assert.equal(await fs.readFile(file,'utf8'),'tampered embedded source');
  console.log(JSON.stringify({firstMs,warmMs,sourceDecodeCalls:count('doc.open'),renderCalls:count('canvas.render'),note:'Actual connected source/pure-preview cache; separate large-source and hardware qualification required.'}));
 }finally{
  if(release)release();if(jobs.active)await jobs.cancel(jobs.active.token);const graphPid=jobs.native?.child?.pid;await jobs.dispose();if(graphPid)assert.throws(()=>process.kill(graphPid,0),error=>error.code==='ESRCH');
  const mainPid=main.child?.pid;await main.dispose();if(mainPid)assert.throws(()=>process.kill(mainPid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');console.log('Owned Graph/main/root absent:',graphPid,mainPid,root);
 }
});

test('New import checkpoint witnesses gate source reuse and legacy records remain unmodified',{timeout:30000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-imported-graph-cache-')),main=new PhotoEngine({binary,root}),calls=[],jobs=new PhotoGraphJobs({createEngine:()=>{const engine=new PhotoEngine({binary,root}),request=engine.request.bind(engine);engine.request=(method,params)=>{calls.push(method);return request(method,params);};return engine;}});
 try{
  const store=createStore(path.join(root,'records')),renderer=new GraphRenderer({root,engine:jobs.engine,store,jobs}),files=new NativeFiles({root,engine:jobs.engine,store,jobs});
  await main.request('doc.new',{width:7,height:5,depth:32,background:'white'});const mainDoc=await main.request('doc.inspect'),mainPixels=(await main.request('canvas.render',{})).base64;
  const width=128,height=96,data=new Uint8Array(width*height*4);for(let at=0;at<data.length;at+=4)data.set([25,100,180,255],at);
  const input=path.join(root,'source.png');await fs.writeFile(input,Buffer.from(encode({width,height,data,channels:4})));
  const imported=await files.import(input),record=await store.read('imports',imported.nativeSource.id),checkpoint=await fs.readFile(record.checkpoint);
  assert(calls.includes('canvas.openImage'),'Ordinary worker imports retain the bounded legacy entry point.');assert(!calls.includes('canvas.openOwnedOriginal'),'Large-source admission requires a configured scratch owner.');
  assert.match(record.checkpointHash,/^[a-f0-9]{64}$/);assert.equal(createHash('sha256').update(checkpoint).digest('hex'),record.checkpointHash);
  const graph={nativeSource:imported.nativeSource,importedLayers:imported.layers,strokes:[{id:'paint',tool:'pencil',points:[{x:40,y:30}],size:5,color:'#cc2244'}],operations:[]},count=method=>calls.filter(value=>value===method||(method==='doc.open'&&['canvas.openRetainedSource','canvas.openRetainedSourceDeferred'].includes(value))).length;
  const first=await renderer.render({id:'imported-cache',graph,preview:true}),opens=count('doc.open'),renders=count('canvas.render'),warm=await renderer.render({id:'imported-cache',graph,preview:true});
  assert.deepEqual(warm,first);assert.equal(count('doc.open'),opens);assert.equal(count('canvas.render'),renders);assert.equal(renderer.sourceCache.stats.previewHits,1);
  await fs.writeFile(record.checkpoint,'changed checkpoint bytes');
  await assert.rejects(renderer.render({id:'imported-cache',graph,preview:true}),/has changed/);assert.equal(count('doc.open'),opens);assert.equal(count('canvas.render'),renders);assert.equal(await fs.readFile(record.checkpoint,'utf8'),'changed checkpoint bytes');
  await fs.writeFile(record.checkpoint,checkpoint);const restored=await renderer.render({id:'imported-cache',graph,preview:true});assert.deepEqual(restored,first);
  const legacy={...record};delete legacy.checkpointHash;await store.write('imports',record.id,legacy);
  const beforeLegacy=count('doc.open'),beforeRenders=count('canvas.render');
  for(let turn=0;turn<2;turn++)assert.equal((await renderer.render({id:'imported-cache',graph,preview:true})).base64,first.base64);
  assert.equal(count('doc.open'),beforeLegacy+2);assert.equal(count('canvas.render'),beforeRenders+2);assert.equal((await store.read('imports',record.id)).checkpointHash,undefined);
  assert.deepEqual(await main.request('doc.inspect'),mainDoc);assert.equal((await main.request('canvas.render',{})).base64,mainPixels);assert.deepEqual((await jobs.engine.request('session.list')).documents,[]);
 }finally{
  if(jobs.active)await jobs.cancel(jobs.active.token);const graphPid=jobs.native?.child?.pid;await jobs.dispose();if(graphPid)assert.throws(()=>process.kill(graphPid,0),error=>error.code==='ESRCH');
  const mainPid=main.child?.pid;await main.dispose();if(mainPid)assert.throws(()=>process.kill(mainPid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');
 }
});

test('Checked Graph cold open refuses a replaced source inode between Node verification and native decode',{timeout:20000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-checked-graph-open-')),main=new PhotoEngine({binary,root});let replace=true,replacedFile,refusals=0;
 const jobs=new PhotoGraphJobs({createEngine:()=>{
  const engine=new PhotoEngine({binary,root}),request=engine.request.bind(engine);
  engine.request=async(method,params)=>{
   if(method==='canvas.openRetainedSource'&&replace){
    replace=false;replacedFile=params.path;const bytes=await fs.readFile(params.path),replacement=params.path+'.replacement';
    await fs.writeFile(replacement,bytes,{flag:'wx'});await fs.rename(replacement,params.path);
    try{return await request(method,params);}catch(error){refusals++;throw error;}
   }return request(method,params);
  };return engine;
 }});
 try{
  await main.request('doc.new',{width:7,height:5,depth:32,background:'white'});const mainDoc=await main.request('doc.inspect'),mainPixels=(await main.request('canvas.render',{})).base64,mainChild=main.child;
  const width=32,height=24,data=new Uint8Array(width*height*4);for(let at=0;at<data.length;at+=4)data.set([11,101,201,255],at);
  const bytes=Buffer.from(encode({width,height,data,channels:4})),graph={source:'data:image/png;base64,'+bytes.toString('base64'),strokes:[],operations:[]},store=createStore(path.join(root,'records')),renderer=new GraphRenderer({root,engine:jobs.engine,store,jobs});
  await assert.rejects(renderer.render({id:'checked-race',graph,preview:true}),/identity changed/);
  assert.equal(refusals,1);assert.deepEqual((await jobs.engine.request('session.list')).documents,[]);assert.deepEqual(await store.list('graphs'),[]);assert.deepEqual(await fs.readFile(replacedFile),bytes);
  const recovered=await renderer.render({id:'checked-race',graph,preview:true});assert.ok(recovered.base64);assert.deepEqual((await jobs.engine.request('session.list')).documents,[]);
  assert.equal(main.child,mainChild);assert.deepEqual(await main.request('doc.inspect'),mainDoc);assert.equal((await main.request('canvas.render',{})).base64,mainPixels);
 }finally{
  if(jobs.active)await jobs.cancel(jobs.active.token);const graphPid=jobs.native?.child?.pid;await jobs.dispose();if(graphPid)assert.throws(()=>process.kill(graphPid,0),error=>error.code==='ESRCH');
  const mainPid=main.child?.pid;await main.dispose();if(mainPid)assert.throws(()=>process.kill(mainPid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');
  console.log('Checked-open owned PIDs/root absent:',graphPid,mainPid,root);
 }
});


test('Pure preview survives actual native source eviction without opening a document and fails visibly on health errors',{timeout:20000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-early-preview-cache-')),calls=[],main=new PhotoEngine({binary,root});let failHealth=false;
 const jobs=new PhotoGraphJobs({createEngine:()=>{
  const engine=new PhotoEngine({binary,root}),request=engine.request.bind(engine);
  engine.request=async(method,params)=>{
   calls.push(method==='canvas.sourceCache'?method+':'+params.action:method);
   if(failHealth&&method==='canvas.sourceCache'&&params.action==='health'){failHealth=false;throw Error('Controlled native health request failure');}
   return request(method,params);
  };return engine;
 }});
 try{
  await main.request('doc.new',{width:7,height:5,depth:32,background:'white'});const mainChild=main.child,mainDoc=await main.request('doc.inspect'),mainPixels=(await main.request('canvas.render',{})).base64;
  const data=new Uint8Array(32*24*4);for(let at=0;at<data.length;at+=4)data.set([10,80,170,255],at);
  const graph={source:'data:image/png;base64,'+Buffer.from(encode({width:32,height:24,data,channels:4})).toString('base64'),strokes:[],operations:[]},store=createStore(path.join(root,'records')),renderer=new GraphRenderer({root,engine:jobs.engine,store,jobs});
  const first=await renderer.render({id:'early-preview',graph,preview:true}),child=jobs.native.child,count=name=>calls.filter(value=>value===name).length;
  await jobs.engine.request('canvas.sourceCache',{action:'clear'});
  const previous={open:count('canvas.openRetainedSource'),clone:count('canvas.sourceCache:clone'),render:count('canvas.render'),session:count('session.list')};
  assert.deepEqual(await renderer.render({id:'early-preview',graph,preview:true}),first);
  assert.equal(count('canvas.openRetainedSource'),previous.open);assert.equal(count('canvas.sourceCache:clone'),previous.clone);assert.equal(count('canvas.render'),previous.render);assert.equal(count('session.list'),previous.session);
  assert.equal(jobs.native.child,child);assert.deepEqual((await jobs.engine.request('session.list')).documents,[]);
  failHealth=true;await assert.rejects(renderer.render({id:'early-preview',graph,preview:true}),/Controlled native health request failure/);
  assert.equal(renderer.sourceCache.result,null);assert.equal(count('canvas.openRetainedSource'),previous.open);assert.equal(count('canvas.render'),previous.render);
  assert.deepEqual(await renderer.render({id:'early-preview',graph,preview:true}),first);assert.equal(count('canvas.openRetainedSource'),previous.open+1);assert.equal(count('canvas.render'),previous.render+1);
  assert.equal(main.child,mainChild);assert.deepEqual(await main.request('doc.inspect'),mainDoc);assert.equal((await main.request('canvas.render',{})).base64,mainPixels);assert.deepEqual(await store.list('graphs'),[]);
 }finally{
  if(jobs.active)await jobs.cancel(jobs.active.token);const graphPid=jobs.native?.child?.pid;await jobs.dispose();if(graphPid)assert.throws(()=>process.kill(graphPid,0),error=>error.code==='ESRCH');
  const mainPid=main.child?.pid;await main.dispose();if(mainPid)assert.throws(()=>process.kill(mainPid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');
  console.log('Early-preview owned PIDs/root absent:',graphPid,mainPid,root);
 }
});
