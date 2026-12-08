const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{NativeCoverage,inspectCoverageSource}=require('../../src/native/coverage.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to the exact coverage-enabled candidate.');
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-coverage-')),engine=new PhotoEngine({binary,root}),main=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),coverage=new NativeCoverage({engine,root,store}),execute=(command,params={})=>engine.request('engine.execute',{command,params});
 try{await main.request('doc.new',{width:7,height:5,depth:32});const before=await main.request('session.list');await run({root,engine,store,coverage,execute});assert.deepEqual(await main.request('session.list'),before);}
 finally{for(const e of [engine,main]){const pid=e.child?.pid;await e.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
}
function errorChain(error){return [error,...(error.errors||[]).flatMap(errorChain),...(error.cause?errorChain(error.cause):[])];}
const sourceHash='a'.repeat(64);
test('Immutable Gray8 coverage retains all 256 alpha values across native depths and cropped source frames',{timeout:30000},()=>fixture(async({root,engine,coverage,execute,store})=>{
 const width=256,height=3,data=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([255,255,255,x],(y*width+x)*4);
 const file=path.join(root,'alpha.png');await fs.writeFile(file,Buffer.from(encode({width,height,channels:4,data})));
 const original=await engine.request('doc.open',{path:file});const layer=(await engine.request('doc.inspect')).activeLayer;await execute('select.loadSelection',{channel:'transparency',layer});
 const before=await engine.request('doc.inspect'),session=await engine.request('session.list'),ref=await coverage.capture({sourceHash,width,height});
 assert.deepEqual(await engine.request('session.list'),session);assert.deepEqual(await engine.request('doc.inspect'),before);assert.equal(ref.version,1);assert(!JSON.stringify(ref).includes('data:'));const record=await store.read('history',ref.id);assert.equal((await inspectCoverageSource(engine,record)).format,'Gray8');
 for(const depth of [8,16,32])for(const crop of [undefined,{x:100,y:1,w:80,h:2}]){
  const w=crop?.w||width,h=crop?.h||height,doc=await engine.request('doc.new',{width:w,height:h,mode:'rgb',depth,background:'transparent'}),target=(await engine.request('doc.inspect')).activeLayer;
  const loaded=await coverage.load(ref,{sourceHash,width,height},{crop});assert.equal(loaded.selected,true);if(depth===8&&!crop)for(let x=0;x<256;x++)assert.equal((await engine.request('canvas.selectionSample',{x,y:0})).alpha,x,'Read every exact retained alpha byte without rendering RGB.');
  await execute('edit.fill',{layer:target,target:'pixels',contents:'white',opacity:100,mode:'normal'});await execute('select.deselect');
  const actual=decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64'));
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)assert.equal(actual.data[(y*w+x)*4+3],x+(crop?.x||0),'Scalar byte at '+x+'/'+depth);
  await engine.request('doc.close',{index:doc.document});
 }
 await assert.rejects(coverage.record({...ref,checkpointHash:'b'.repeat(64)},{sourceHash,width,height}),/matching/);
 await assert.rejects(coverage.load(ref,{sourceHash:'b'.repeat(64),width,height}),/exact original/);
 const bytes=await fs.readFile(record.checkpoint);await fs.appendFile(record.checkpoint,'mutation');await assert.rejects(inspectCoverageSource(engine,record),/changed/);await fs.writeFile(record.checkpoint,bytes);
 await engine.request('doc.close',{index:original.index});
}));
test('No active selection captures explicit empty coverage and rejects RGB-bearing checkpoints',{timeout:20000},()=>fixture(async({engine,coverage,execute,store,root})=>{
 const doc=await engine.request('doc.new',{width:20,height:15,depth:32}),ref=await coverage.capture({sourceHash,width:20,height:15}),record=await store.read('history',ref.id);
 const result=await coverage.load(ref,{sourceHash,width:20,height:15});assert.equal(result.selected,false);
 const opened=await engine.request('doc.open',{path:record.checkpoint});await execute('edit.fill',{target:'pixels',contents:'white',opacity:100,mode:'normal'});
 await assert.rejects(engine.request('canvas.coverageInfo'),/empty|transparent/);await engine.request('doc.close',{index:opened.index});await engine.request('doc.close',{index:doc.document});
}));

test('Coverage publication reconciles committed directory-sync failures before deleting its exact checkpoint',{timeout:20000},()=>fixture(async({root,engine})=>{
 const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs');
 const recordRoot=path.join(root,'fault-records'),history=path.join(recordRoot,'history'),io=Object.create(fs);let fail=true;
 io.open=async(file,...args)=>{const handle=await fs.open(file,...args);if(file===history){const sync=handle.sync.bind(handle);handle.sync=()=>{if(fail)throw Error('Synthetic committed history directory sync failure');return sync();};}return handle;};
 const store=createStore(recordRoot,{fs:io}),jobs=new PhotoGraphJobs({createEngine:()=>engine}),coverage=new NativeCoverage({engine:jobs.engine,root,store,jobs});
 await engine.request('doc.new',{width:20,height:15,depth:32});const before=await engine.request('session.list');
 try{
  await assert.rejects(coverage.capture({sourceHash,width:20,height:15}),/cleanup|recovery/);assert(jobs.recovery);assert(jobs.busy);
  assert.equal((await fs.readdir(path.join(root,'history'))).length,1,'Checkpoint remains until directory durability is confirmed');
  assert.deepEqual(await engine.request('session.list'),before);
  fail=false;await jobs.recover();assert.equal(jobs.busy,false);assert.deepEqual(await fs.readdir(path.join(root,'history')),[]);assert.deepEqual(await store.list('history'),[]);
 }finally{fail=false;if(jobs.recovery)await jobs.recover();await jobs.dispose();}
}));
test('Fresh-device portable coverage restores immutable alpha independently of the original device',{timeout:20000},()=>fixture(async({root,engine,coverage,store,execute})=>{
 const {NativeProjectArchive}=require('../../src/native/project-archive.cjs');
 const {createHash}=require('node:crypto'),width=30,height=20,original=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4)})),embedded='data:image/png;base64,'+original.toString('base64'),boundHash=createHash('sha256').update(original).digest('hex'),doc=await engine.request('doc.new',{width,height,background:'transparent',depth:32});await execute('select.rect',{x:7,y:4,width:10,height:8,feather:2});
 const ref=await coverage.capture({sourceHash:boundHash,width,height}),graph={source:embedded,coverageSource:ref},document={pages:[{objects:[{canvasPhoto:{graph}}]}]},archive=new NativeProjectArchive({engine,root,store}),bundle=await archive.export(document);
 const wrong=structuredClone(document);wrong.pages[0].objects[0].canvasPhoto.graph.source='data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})).toString('base64');await assert.rejects(archive.export(wrong),/original|source|coverage/);
 assert.equal(bundle.records.length,1);assert.equal(bundle.records[0].record.kind,'coverage');assert(!JSON.stringify(bundle).includes(root));
 const destination=path.join(root,'destination');await fs.mkdir(destination);const other=new PhotoEngine({binary,root:destination}),otherStore=createStore(path.join(destination,'records')),otherArchive=new NativeProjectArchive({engine:other,root:destination,store:otherStore});
 try{
  await assert.rejects(otherArchive.restore(wrong,bundle),/original|source|coverage/);assert.deepEqual(await otherStore.list('history'),[]);
  const restored=await otherArchive.restore(document,bundle),next=restored.document.pages[0].objects[0].canvasPhoto.graph.coverageSource;
  assert.notEqual(next.id,ref.id);assert.equal(next.checkpointHash,ref.checkpointHash);
  await otherArchive.finish(restored.token,true);
  const native=new NativeCoverage({engine:other,root:destination,store:otherStore}),target=await other.request('doc.new',{width,height,depth:32}),loaded=await native.load(next,{sourceHash:boundHash,width,height});assert.equal(loaded.selected,true);
  await other.request('doc.close',{index:target.document});
  for(const mutate of [x=>x.records[0].record.width++,x=>x.records[0].record.checkpointHash='b'.repeat(64),x=>x.records[0].record.sourceHash='b'.repeat(64)]){
   const invalid=structuredClone(bundle);mutate(invalid);await assert.rejects(otherArchive.restore(document,invalid));assert.equal(otherArchive.pending.size,0);
  }
 }finally{for(const token of [...otherArchive.pending.keys()])await otherArchive.finish(token,false);const pid=other.child?.pid;await other.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}
 await engine.request('doc.close',{index:doc.document});
}));

test('Graph paint, masks, channels, gradients and eraser opacity consume the same immutable coverage bytes',{timeout:30000},()=>fixture(async({root,engine,coverage,store,execute})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{createHash}=require('node:crypto');
 const width=32,height=24,pixels=Uint8Array.from({length:width*height*4},(_,i)=>[80,120,160,255][i%4]),bytes=Buffer.from(encode({width,height,channels:4,data:pixels})),source='data:image/png;base64,'+bytes.toString('base64'),hash=createHash('sha256').update(bytes).digest('hex');
 const data=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set([255,255,255,(x*13+y*7)%256],(y*width+x)*4);
 const maskBytes=Buffer.from(encode({width,height,channels:4,data})),mask='data:image/png;base64,'+maskBytes.toString('base64'),file=path.join(root,'mask.png');await fs.writeFile(file,maskBytes);const doc=await engine.request('doc.open',{path:file});await execute('select.loadSelection',{channel:'transparency',layer:(await engine.request('doc.inspect')).activeLayer});
 const ref=await coverage.capture({sourceHash:hash,width,height});await engine.request('doc.close',{index:doc.index});const renderer=new GraphRenderer({engine,root,store});
 const stroke={tool:'brush',points:[{x:5,y:8},{x:25,y:17}],size:15,color:'#ff0000',settings:{hardness:100}};
 const cases=[
  binding=>({strokes:[{...stroke,...binding.stroke}]}),
  binding=>({...binding.root,maskEnabled:true}),
  binding=>({channels:[{id:'coverage',name:'Saved coverage',selection:{width,height,...binding.selection}}]}),
  binding=>({operations:[{label:'Gradient',tool:'gradient',geometry:{points:[{x:0,y:0},{x:32,y:24}]},settings:{style:'linear',paintColor:'#ff0000',endColor:'#00ff00'},selection:{width,height,...binding.selection}}]}),
  binding=>({strokes:[{...stroke,tool:'brush',variant:'backgroundEraser',opacity:58,settings:{...stroke.settings,opacity:58,tolerance:100,sampling:'continuous',limits:'discontiguous'},...binding.stroke}]})
 ];
 const old={stroke:{selectionSource:mask,selectionWidth:width,selectionHeight:height},selection:{source:mask},root:{maskCoverage:mask}},retained={stroke:{coverageSource:ref},selection:{coverageSource:ref},root:{coverageSource:ref}};
 for(let c=0;c<cases.length;c++)for(const depth of ['8-bit','16-bit','32-bit float']){
  const settings={label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth}},a={source,...cases[c](old)},b={source,...cases[c](retained)};a.operations=[settings,...a.operations||[]];b.operations=[settings,...b.operations||[]];
  const expected=await renderer.render({id:'old-'+c+depth,graph:a,preview:true,...(c===2?{channelView:'coverage'}:{})}),actual=await renderer.render({id:'ref-'+c+depth,graph:b,preview:true,...(c===2?{channelView:'coverage'}:{})});
  assert.deepEqual(decode(Buffer.from(actual.base64,'base64')).data,decode(Buffer.from(expected.base64,'base64')).data,'Graph coverage case '+c+'/'+depth);
  if(c===2)assert.deepEqual(decode(Buffer.from(actual.channelPreview.base64,'base64')).data,decode(Buffer.from(expected.channelPreview.base64,'base64')).data);
 }
}));

test('Retained geometric selection uses bounded scalar preview and keeps the native original coordinate frame',{timeout:20000},()=>fixture(async({root,engine,store})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{createHash}=require('node:crypto');
 const width=4096,height=12,bytes=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})),source='data:image/png;base64,'+bytes.toString('base64'),hash=createHash('sha256').update(bytes).digest('hex'),renderer=new GraphRenderer({engine,root,store});
 await renderer.render({id:'coverage-source-frame',graph:{source},preview:true});
 const first=await renderer.prepareSelection({width,height,sourceHash:hash,retainCoverage:true,shape:{kind:'rect',rect:{x:3000,y:0,w:1000,h:12}}});
 assert.equal(first.width,width);assert.equal(first.height,height);assert.equal(first.preview.width,2048);assert.equal(first.preview.height,6);assert.equal(first.base64,undefined);assert.equal(first.coverageSource.width,width);
 const display=decode(Buffer.from(first.preview.base64,'base64'));assert.equal(display.data[(3*2048+1700)*4+3],255);assert.equal(display.data[(3*2048+500)*4+3],0);
 const combined=await renderer.prepareSelection({width,height,sourceHash:hash,retainCoverage:true,existingCoverageSource:first.coverageSource,shape:{kind:'rect',mode:'intersect',rect:{x:3500,y:0,w:500,h:12}}});
 const reopened=await renderer.coveragePreview({coverageSource:combined.coverageSource});assert.deepEqual(decode(Buffer.from(reopened.base64,'base64')).data,decode(Buffer.from(combined.preview.base64,'base64')).data);
 await assert.rejects(renderer.prepareSelection({width,height,sourceHash:'b'.repeat(64),retainCoverage:true,shape:{kind:'rect',rect:{x:0,y:0,w:10,h:10}}}),/original native image preview/);
 assert.equal((await engine.request('session.list')).documents.length,0);
}));
test('History publication recovery refuses every full-metadata conflict without deleting owned coverage',{timeout:10000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-coverage-cas-')),store=createStore(root);try{
  const candidate={kind:'coverage',id:'exact-owned',name:'Canvas coverage',checkpointHash:'a'.repeat(64),createdAt:'2026-12-07T00:00:00.000Z'};
  await store.write('history',candidate.id,candidate);await store.write('history',candidate.id,{...candidate,createdAt:'2026-12-07T00:01:00.000Z'});let deleted=false;
  await assert.rejects(store.reconcilePublication('history',candidate.id,candidate,null,async()=>{deleted=true;}),{code:'CANVAS_PUBLICATION_CONFLICT'});assert.equal(deleted,false);assert.equal((await store.read('history',candidate.id)).createdAt,'2026-12-07T00:01:00.000Z');
 }finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});

test('Retained smart and bucket preparations preserve cropped native selection alpha exactly',{timeout:20000},()=>fixture(async({root,engine,store,coverage,execute})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{createHash}=require('node:crypto');
 const width=32,height=24,pixels=Uint8Array.from({length:width*height*4},(_,i)=>[96,128,64,255][i%4]),bytes=Buffer.from(encode({width,height,channels:4,data:pixels})),source='data:image/png;base64,'+bytes.toString('base64'),hash=createHash('sha256').update(bytes).digest('hex'),renderer=new GraphRenderer({engine,root,store});
 const alpha=png=>{const image=decode(Buffer.from(png.split(',')[1],'base64'));return Uint8Array.from({length:image.width*image.height},(_,i)=>image.data[i*4+3]);};
 const retainedRequest=async operation=>{const png=renderer.coverage.png,request=engine.request.bind(engine);renderer.coverage.png=()=>{throw Error('Do not materialize full coverage PNGs for retained smart or bucket processing.');};engine.request=(method,params)=>{assert(!['canvas.render','canvas.alphaPreview'].includes(method),'Retained preparation must not render or transport full RGBA to inspect scalar coverage.');return request(method,params);};try{return await operation();}finally{renderer.coverage.png=png;engine.request=request;}};
 await renderer.render({id:'smart-source',graph:{source},preview:true});
 const legacy=await renderer.prepareSelection({width,height,shape:{kind:'rect',rect:{x:4,y:4,w:18,h:16}},settings:{feather:1}});
 const retained=await renderer.prepareSelection({width,height,sourceHash:hash,retainCoverage:true,shape:{kind:'rect',rect:{x:4,y:4,w:18,h:16}},settings:{feather:1}});await renderer.finishCoverage(retained.coverageToken,true);
 for(const crop of [undefined,{x:3,y:2,w:24,h:18}]){
  const graph={source,...(crop?{crop}:{})};
  for(const [kind,mode] of [['wand','replace'],['wand','add'],['wand','subtract'],['wand','intersect'],['grow','replace']]){
   const selection={kind,mode,points:kind==='wand'?[{x:12,y:12}]:[],target:{kind:'base'},settings:{sampleAll:true,tolerance:12,antiAlias:true}};
   const expected=await renderer.render({id:'smart-old',graph,preview:true,selectionSample:{...selection,existingSource:'data:image/png;base64,'+legacy.base64}}),actual=await retainedRequest(()=>renderer.render({id:'smart-ref',graph,preview:true,retainCoverage:true,selectionSample:{...selection,existingCoverageSource:retained.coverageSource}}));
   const png=await coverage.png(actual.coverageSource,{sourceHash:hash,width,height});assert.deepEqual(alpha(png),alpha('data:image/png;base64,'+expected.base64),'Retain '+kind+' crop '+!!crop);await renderer.finishCoverage(actual.coverageToken,false);
  }
  const fillSample={target:{kind:'base'},point:{x:12,y:12},settings:{tolerance:12,sampleAll:false,contiguous:true,antiAlias:true,feather:1}};
  const expected=await renderer.render({id:'bucket-old',graph,preview:true,fillSample:{...fillSample,selectionSource:'data:image/png;base64,'+legacy.base64}}),actual=await retainedRequest(()=>renderer.render({id:'bucket-ref',graph,preview:true,retainCoverage:true,fillSample:{...fillSample,coverageSource:retained.coverageSource}}));
  assert.deepEqual(alpha(await coverage.png(actual.coverageSource,{sourceHash:hash,width,height})),alpha(expected.selectionSource),'Retain bucket crop '+!!crop);await renderer.finishCoverage(actual.coverageToken,false);
 }
 const empty=await renderer.prepareSelection({width,height,sourceHash:hash,retainCoverage:true,shape:{kind:'rect',rect:{x:40,y:40,w:8,h:8}}});assert.equal(empty.empty,true);await renderer.finishCoverage(empty.coverageToken,true);
 const emptySmart=await retainedRequest(()=>renderer.render({id:'smart-empty-prior',graph:{source},preview:true,retainCoverage:true,selectionSample:{kind:'grow',mode:'replace',points:[],target:{kind:'base'},existingCoverageSource:empty.coverageSource,settings:{sampleAll:true,tolerance:12,antiAlias:true}}}));assert.equal(emptySmart.empty,true);await renderer.finishCoverage(emptySmart.coverageToken,false);
 const emptyBucket=await retainedRequest(()=>renderer.render({id:'bucket-empty-prior',graph:{source},preview:true,retainCoverage:true,fillSample:{target:{kind:'base'},point:{x:12,y:12},coverageSource:empty.coverageSource,settings:{tolerance:12,sampleAll:false,contiguous:true,antiAlias:true,feather:1}}}));assert.deepEqual(emptyBucket,{empty:true});
 assert.deepEqual(await fs.readdir(path.join(root,'selections')),[],'Read-only mask preparations release their operation-owned PNG staging');
}));
test('Refinement and synthetic removal input consume retained coverage without persisting preview bytes',{timeout:20000},()=>fixture(async({root,engine,store,coverage,execute})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{Refinement}=require('../../src/native/refine.cjs'),{Inpaint}=require('../../src/native/inpaint.cjs'),{createHash}=require('node:crypto'),manifest=require('../../models/lama-fp32.json');
 const width=32,height=24,bytes=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})),source='data:image/png;base64,'+bytes.toString('base64'),hash=createHash('sha256').update(bytes).digest('hex'),renderer=new GraphRenderer({engine,root,store}),files=new NativeFiles({engine,root,store}),refine=new Refinement({engine,root,store,renderer,files});
 await renderer.render({id:'model-source',graph:{source},preview:true});
 const legacy=await renderer.prepareSelection({width,height,shape:{kind:'rect',rect:{x:8,y:6,w:12,h:10}},settings:{feather:1}}),retained=await renderer.prepareSelection({width,height,sourceHash:hash,retainCoverage:true,shape:{kind:'rect',rect:{x:8,y:6,w:12,h:10}},settings:{feather:1}}),selection={source:'data:image/png;base64,'+legacy.base64,width,height},next={coverageSource:retained.coverageSource,width,height};
 for(const crop of [undefined,{x:3,y:2,w:24,h:18}]){
  const graph={source,nativeWidth:width,nativeHeight:height,...(crop?{crop}:{})},input={id:'refine-coverage',graph,target:{kind:'base'},settings:{output:'selection',radius:2,feather:1}};
  const expected=await refine.prepare({...input,selection});await refine.finish(expected.token,false);
  const actual=await refine.prepare({...input,selection:next});await refine.finish(actual.token,false);assert.deepEqual(decode(Buffer.from(actual.selection.base64,'base64')).data,decode(Buffer.from(expected.selection.base64,'base64')).data);
 }
 let captured;const models={busy:false,directory:()=>root,verify:async()=>{},cancel:async()=>({requested:false}),inpaint:async input=>{captured=await fs.readFile(input.mask);throw Error('Synthetic inference boundary: no model weights or model process launched.');}},inpaint=new Inpaint({engine,root,store,renderer,files,models});
 await assert.rejects(inpaint.prepare({id:'synthetic-removal-ref',graph:{source,nativeWidth:width,nativeHeight:height},selection:next,modelRevision:manifest.revision}),/Synthetic inference boundary/);
 const rgba=decode(Buffer.from(legacy.base64,'base64'));assert.deepEqual(captured,Buffer.from(Uint8Array.from({length:width*height},(_,i)=>rgba.data[i*4+3])));assert.equal(inpaint.active,null);assert.equal(inpaint.pending.size,0);assert.deepEqual((await engine.request('session.list')).documents,[]);
 assert(!JSON.stringify((await store.list('history')).filter(record=>record.kind==='coverage')).includes('base64'));
}));

test('Render-owned legacy coverage staging holds exact descriptors until recovery and preserves unowned hash files',{timeout:20000},()=>fixture(async({root,engine,store})=>{
 const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs');
 const width=24,height=16,bytes=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})),source='data:image/png;base64,'+bytes.toString('base64'),folder=path.join(root,'selections');await fs.mkdir(folder);const sentinel=path.join(folder,'unowned-hash.png');await fs.writeFile(sentinel,'preserve preexisting cache');
 const engines=[],jobs=new PhotoGraphJobs({createEngine:()=>{const next=new PhotoEngine({binary,root});engines.push(next);return next;}}),renderer=new GraphRenderer({engine:jobs.engine,jobs,root,store}),graph={source,strokes:[{tool:'pencil',points:[{x:10,y:8}],size:8,color:'#ff0000',selectionSource:source}]},open=fs.open;let held,deny=true;
 fs.open=async(file,...args)=>{const handle=await open(file,...args);if(String(file).startsWith(folder+path.sep)&&String(file).endsWith('.png')&&file!==sentinel){held=handle;const close=handle.close.bind(handle);handle.close=async()=>{if(deny)throw Error('Synthetic persistent render mask close fault');await close();};}return handle;};
 try{
  await assert.rejects(renderer.render({id:'owned-stage-fault',graph,preview:true}),/cleanup|recovery/);assert(held.fd>=0);assert(jobs.recovery);assert.equal((await fs.readdir(folder)).length,2);
  deny=false;await jobs.recover();assert.equal(held.fd,-1);assert.equal(jobs.busy,false);assert.deepEqual(await fs.readdir(folder),['unowned-hash.png']);assert.equal(await fs.readFile(sentinel,'utf8'),'preserve preexisting cache');
  await renderer.render({id:'owned-stage-retry',graph,preview:true});assert.deepEqual(await fs.readdir(folder),['unowned-hash.png']);
 }finally{deny=false;fs.open=open;if(jobs.recovery)await jobs.recover();await jobs.dispose();for(const e of engines){const pid=e.child?.pid;await e.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}}
}));
test('Render mask files are removed only after the exact private worker exits on native close failure',{timeout:20000},()=>fixture(async({root,engine,store})=>{
 const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs');
 const width=24,height=16,source='data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})).toString('base64'),folder=path.join(root,'selections'),jobs=new PhotoGraphJobs({createEngine:()=>engine}),renderer=new GraphRenderer({engine:jobs.engine,jobs,root,store}),request=jobs.engine.request,unlink=fs.unlink;let pid,checked=false,failed=false;
 jobs.engine.request=async(method,params)=>{if(method==='doc.close'&&!failed){failed=true;pid=engine.child.pid;throw Error('Synthetic render close failure');}return request(method,params);};
 fs.unlink=async(file,...args)=>{if(String(file).startsWith(folder+path.sep)){assert(pid);assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');checked=true;}return unlink(file,...args);};
 try{await assert.rejects(renderer.render({id:'owned-native-close',graph:{source,strokes:[{tool:'pencil',points:[{x:10,y:8}],size:8,color:'#ff0000',selectionSource:source}]},preview:true}),/cleanup/);assert(checked);assert.equal(jobs.busy,false);assert.deepEqual(await fs.readdir(folder),[]);}
 finally{jobs.engine.request=request;fs.unlink=unlink;if(jobs.recovery)await jobs.recover();await jobs.dispose();}
}));

test('Full-canvas intersection retains every SAM-style PNG alpha byte and rolls back unpublished references on exact-token cancellation',{timeout:20000},()=>fixture(async({root,store})=>{
 const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createHash}=require('node:crypto'),{once}=require('node:events');
 const width=256,height=1,original=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})),source='data:image/png;base64,'+original.toString('base64'),sourceHash=createHash('sha256').update(original).digest('hex'),data=new Uint8Array(width*height*4);
 for(let x=0;x<width;x++)data.set([255,255,255,x],x*4);const existingSource='data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data})).toString('base64'),engines=[],jobs=new PhotoGraphJobs({createEngine:()=>{const engine=new PhotoEngine({binary,root});engines.push(engine);return engine;}}),renderer=new GraphRenderer({engine:jobs.engine,jobs,root,store}),input={width,height,sourceHash,retainCoverage:true,existingSource,shape:{kind:'rect',mode:'intersect',rect:{x:0,y:0,w:width,h:height}},settings:{feather:0}};
 try{
  await renderer.render({id:'sam-mask-origin',graph:{source},preview:true});const result=await renderer.prepareSelection(input),coverage=new NativeCoverage({engine:jobs.engine,root,store}),png=decode(Buffer.from((await coverage.png(result.coverageSource,{sourceHash,width,height})).split(',')[1],'base64'));
  for(let x=0;x<width;x++)assert.equal(png.data[x*4+3],x);await renderer.finishCoverage(result.coverageToken,false);
  const request=jobs.engine.request;let entered,release;const started=new Promise(resolve=>entered=resolve),gate=new Promise(resolve=>release=resolve);
  jobs.engine.request=async(method,params)=>{const value=await request(method,params);if(method==='canvas.coveragePreview'){entered();await gate;}return value;};
  const work=renderer.prepareSelection(input),failed=assert.rejects(work,/canceled/);await started;const child=jobs.native.child,pid=child.pid,exit=once(child,'exit'),cancel=jobs.cancel(jobs.active.token);await exit;assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');release();await failed;await cancel;assert.deepEqual((await store.list('state')).filter(value=>value.kind==='coverage-preparation'),[]);assert.deepEqual(await store.list('history'),[]);assert.deepEqual(await fs.readdir(path.join(root,'history')),[]);assert.deepEqual(await fs.readdir(path.join(root,'selections')),[]);jobs.engine.request=request;
 }finally{if(jobs.recovery)await jobs.recover();await jobs.dispose();for(const engine of engines){const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}}
}));
test('Refinement selection outputs reuse ordinary durable coverage retention and pending cleanup',{timeout:20000},()=>fixture(async({root,engine,store})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{Refinement}=require('../../src/native/refine.cjs'),{createHash}=require('node:crypto');
 const width=32,height=24,bytes=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})),source='data:image/png;base64,'+bytes.toString('base64'),sourceHash=createHash('sha256').update(bytes).digest('hex'),renderer=new GraphRenderer({engine,root,store}),files=new NativeFiles({engine,root,store}),refine=new Refinement({engine,root,store,renderer,files}),base=await renderer.prepareSelection({width,height,shape:{kind:'rect',rect:{x:8,y:6,w:12,h:10}}}),input={id:'refined-scalar-output',graph:{source},target:{kind:'base'},selection:{width,height,source:'data:image/png;base64,'+base.base64},settings:{output:'selection',radius:2}};
 const prepare=async()=>{const refined=await refine.prepare(input);try{return await renderer.prepareSelection({width,height,sourceHash,retainCoverage:true,existingSource:'data:image/png;base64,'+refined.selection.base64,shape:{kind:'rect',mode:'intersect',rect:{x:0,y:0,w:width,h:height}},settings:{feather:0}});}finally{await refine.finish(refined.token,false);}};
 const result=await prepare();assert(result.coverageSource);assert.equal(result.base64,undefined);assert(result.preview.width<=2048);const record=await store.read('history',result.coverageSource.id);assert(!JSON.stringify(record).includes('base64'));
 const remove=fs.rm;let fail=true;fs.rm=async(file,...args)=>{if(file===record.checkpoint&&fail)throw Error('Synthetic coverage finish unlink failure');return remove(file,...args);};
 try{await assert.rejects(renderer.finishCoverage(result.coverageToken,false),/cleanup needs recovery/);assert(renderer.pendingCoverage.has(result.coverageToken));await fs.access(record.checkpoint);fail=false;await renderer.finishCoverage(result.coverageToken,false);await assert.rejects(fs.access(record.checkpoint),e=>e.code==='ENOENT');assert.equal(renderer.pendingCoverage.size,0);}
 finally{fail=false;fs.rm=remove;for(const token of [...renderer.pendingCoverage.keys()])await renderer.finishCoverage(token,false);}
 const kept=await prepare();await renderer.finishCoverage(kept.coverageToken,true);assert(await store.read('history',kept.coverageSource.id));await files.coverage.discard(await store.read('history',kept.coverageSource.id));assert.deepEqual((await engine.request('session.list')).documents,[]);
}));
test('Pending coverage finish reconciles unknown committed drafts and refuses unreadable recovery roots',{timeout:20000},()=>fixture(async({root,engine})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{createHash,randomUUID}=require('node:crypto');
 const recordRoot=path.join(root,'pending-records'),photoFolder=path.join(recordRoot,'photos'),io=Object.create(fs);let failSave=false;
 io.open=async(file,...args)=>{const handle=await fs.open(file,...args);if(file===photoFolder){const sync=handle.sync.bind(handle);handle.sync=()=>{if(failSave)throw Error('Synthetic photo directory fsync failure after rename');return sync();};}return handle;};
 const store=createStore(recordRoot,{fs:io}),renderer=new GraphRenderer({engine,root,store}),width=24,height=16,bytes=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})),source='data:image/png;base64,'+bytes.toString('base64'),sourceHash=createHash('sha256').update(bytes).digest('hex'),input={width,height,sourceHash,retainCoverage:true,shape:{kind:'rect',rect:{x:4,y:4,w:10,h:8}}};
 await renderer.render({id:'pending-source',graph:{source},preview:true});const result=await renderer.prepareSelection(input);assert(result.coverageToken);assert(renderer.pendingCoverage.has(result.coverageToken));
 const record=await store.read('history',result.coverageSource.id);let writeFailure,fault;
 try{
  failSave=true;await assert.rejects(store.write('photos','unknown-draft',{pages:[{objects:[{type:'image',coverageSource:result.coverageSource}]}]}),error=>{writeFailure=error;return errorChain(error).some(value=>value.message==='Synthetic photo directory fsync failure after rename')&&error.atomicFile?.published===true&&error.atomicFile?.cleanupPending===true;});
  await assert.rejects(store.read('history',result.coverageSource.id),/Atomic file cleanup is still pending/);await assert.rejects(renderer.finishCoverage(result.coverageToken,false),error=>/Atomic file cleanup is still pending/.test(error.message)&&errorChain(error).some(value=>value.message==='Synthetic photo directory fsync failure after rename'));assert(renderer.pendingCoverage.has(result.coverageToken));await fs.access(record.checkpoint);
  failSave=false;assert.deepEqual((await store.read('photos','unknown-draft')).pages[0].objects[0].coverageSource,result.coverageSource);await renderer.finishCoverage(result.coverageToken,true);assert.equal(renderer.pendingCoverage.size,0);await fs.access(record.checkpoint);
  await store.remove('photos','unknown-draft');await renderer.coverage.discard(record);
  const retry=await renderer.prepareSelection(input),saved=await store.read('history',retry.coverageSource.id),folder=path.join(recordRoot,'state');await fs.mkdir(folder,{recursive:true});fault=path.join(folder,'draft.json.'+randomUUID()+'.tmp');await fs.writeFile(fault,'{"pages":');
  await assert.rejects(renderer.finishCoverage(retry.coverageToken,false),/cleanup needs recovery/);assert(renderer.pendingCoverage.has(retry.coverageToken));await fs.access(saved.checkpoint);
  await fs.unlink(fault);fault=null;await renderer.finishCoverage(retry.coverageToken,false);assert.equal(renderer.pendingCoverage.size,0);await assert.rejects(fs.access(saved.checkpoint),e=>e.code==='ENOENT');
 }finally{
  failSave=false;if(writeFailure)await require('../../src/native/atomic-file.cjs').recoverAtomicCleanup(writeFailure);
  if(fault)await fs.unlink(fault);await store.remove('photos','unknown-draft');for(const token of [...renderer.pendingCoverage.keys()])await renderer.finishCoverage(token,false);
 }

}));
test('Coverage admission reuses the per-original source count and byte ceilings before native checkpoint writes',{timeout:20000},()=>fixture(async({root,engine,store,coverage})=>{
 const {randomUUID}=require('node:crypto');await engine.request('doc.new',{width:8,height:8,depth:32});const ref=await coverage.capture({sourceHash,width:8,height:8}),record=await store.read('history',ref.id),folder=path.join(root,'records','history');
 for(let index=1;index<512;index++){const id=randomUUID();await fs.writeFile(path.join(folder,id+'.json'),JSON.stringify({...record,id}));}
 const before=await fs.readdir(path.join(root,'history'));await assert.rejects(coverage.capture({sourceHash,width:8,height:8}),/512-source|128 MiB/);assert.deepEqual(await fs.readdir(path.join(root,'history')),before);
 for(const name of await fs.readdir(folder))if(name!==ref.id+'.json')await fs.unlink(path.join(folder,name));
 const handle=await fs.open(record.checkpoint,'r+');try{await handle.truncate(128*1024*1024);}finally{await handle.close();}
 await assert.rejects(coverage.capture({sourceHash,width:8,height:8}),/512-source|128 MiB/);assert.deepEqual(await fs.readdir(path.join(root,'history')),before);
 await engine.request('doc.close');
}));

test('Durable coverage ownership precedes native writes and backend reload exposes safe pending references',{timeout:20000},()=>fixture(async({root,engine,store})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{createHash}=require('node:crypto');
 const width=24,height=16,bytes=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})),source='data:image/png;base64,'+bytes.toString('base64'),sourceHash=createHash('sha256').update(bytes).digest('hex'),renderer=new GraphRenderer({engine,root,store});await renderer.render({id:'durable-origin',graph:{source},preview:true});
 const request=engine.request.bind(engine);let witnessed=false;
 engine.request=async(method,params)=>{if(method==='doc.save'&&params.path.startsWith(path.join(root,'history')+path.sep)){const token=path.basename(params.path,'.pcraft'),receipt=await store.read('state','coverage-pending-'+token);assert.equal(receipt.phase,'preparing');assert.equal(receipt.nativePid,engine.child.pid);assert.equal(receipt.checkpoint,params.path);witnessed=true;}return request(method,params);};
 let result;try{result=await renderer.prepareSelection({width,height,sourceHash,retainCoverage:true,shape:{kind:'rect',rect:{x:4,y:4,w:10,h:8}}});}finally{engine.request=request;}
 assert(witnessed);const reloaded=new GraphRenderer({engine,root,store}),inventory=await reloaded.pendingCoverageSources();assert.deepEqual(inventory,[{token:result.coverageToken,coverageSource:result.coverageSource,phase:'ready'}]);assert(!JSON.stringify(inventory).includes(root));
 const record=await store.read('history',result.coverageSource.id);await assert.rejects(reloaded.finishCoverage(result.coverageToken,false),/previous native worker/);await fs.access(record.checkpoint);
 await store.write('photos','committed-after-reload',{pages:[{objects:[{type:'image',coverageSource:result.coverageSource}]}]});assert.deepEqual((await store.read('photos','committed-after-reload')).pages[0].objects[0].coverageSource,result.coverageSource);
 await reloaded.finishCoverage(result.coverageToken,true);assert.deepEqual(await reloaded.pendingCoverageSources(),[]);await fs.access(record.checkpoint);await store.remove('photos','committed-after-reload');await reloaded.coverage.discard(record);
}));
test('Incomplete durable preparation is held while its old worker lives, then cleaned only after verified process absence',{timeout:20000},()=>fixture(async({root,engine,store})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{randomUUID}=require('node:crypto');await engine.request('doc.new',{width:8,height:8,depth:32});
 const previous=new GraphRenderer({engine,root,store}),id=randomUUID(),checkpoint=path.join(root,'history',id+'.pcraft');await fs.mkdir(path.dirname(checkpoint));const receipt=await previous.coverage.prepared({id,sourceHash,width:8,height:8,checkpoint,nativePid:engine.child.pid});await store.write('state',previous.coverage.preparationKey(id),receipt);await fs.writeFile(checkpoint,'Synthetic interrupted native checkpoint');
 const reloaded=new GraphRenderer({engine,root,store});assert.deepEqual(await reloaded.pendingCoverageSources(),[{token:id,coverageSource:null,phase:'preparing'}]);await assert.rejects(reloaded.finishCoverage(id,false),/previous native worker/);await fs.access(checkpoint);
 const pid=engine.child.pid;await engine.dispose();assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');const remove=fs.rm;let checked=false;fs.rm=async(file,...args)=>{if(file===checkpoint){assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');checked=true;}return remove(file,...args);};
 try{await reloaded.finishCoverage(id,false);}finally{fs.rm=remove;}assert(checked);await assert.rejects(fs.access(checkpoint),e=>e.code==='ENOENT');assert.deepEqual(await reloaded.pendingCoverageSources(),[]);
}));

test('Coverage capture retains its file and exact retry closure while main-engine native cleanup is uncertain',{timeout:20000},()=>fixture(async({root,engine,coverage})=>{
 await engine.request('doc.new',{width:12,height:8,depth:32});const before=await engine.request('session.list'),request=engine.request.bind(engine);let deny=true,failure,pid;
 engine.request=async(method,params)=>{if(method==='canvas.closeOwnedDocument'&&params.index===before.documents.length&&deny){const session=await request('session.list');assert.equal(params.identity,session.documents[params.index].identity);assert(!before.documents.some(row=>row.identity===params.identity));pid=engine.child.pid;throw Error('Synthetic persistent coverage-owned native close failure');}return request(method,params);};
 try{
  await assert.rejects(coverage.capture({sourceHash,width:12,height:8}),error=>{failure=error;return /recovery/.test(error.message)&&errorChain(error).some(value=>value.message.includes('Synthetic persistent coverage-owned native close failure'));});assert.equal(typeof failure.retryCleanup,'function');assert.equal((await fs.readdir(path.join(root,'history'))).length,1);assert.doesNotThrow(()=>process.kill(pid,0));assert.equal((await request('session.list')).documents.length,before.documents.length+1);
  deny=false;await failure.retryCleanup();assert.deepEqual(await request('session.list'),before);assert.deepEqual(await fs.readdir(path.join(root,'history')),[]);
 }finally{deny=false;engine.request=request;if(failure?.retryCleanup)await failure.retryCleanup();}
 await engine.request('doc.close');
}));
test('Unknown durable receipt write outcomes remain recoverable without starting a native checkpoint write',{timeout:20000},()=>fixture(async({root,engine})=>{
 const {GraphRenderer}=require('../../src/native/graph.cjs'),{createHash}=require('node:crypto'),recordRoot=path.join(root,'receipt-records'),stateFolder=path.join(recordRoot,'state'),io=Object.create(fs);let deny=false,writes=0;
 io.open=async(file,...args)=>{const handle=await fs.open(file,...args);if(file===stateFolder){const sync=handle.sync.bind(handle);handle.sync=()=>{if(deny)throw Error('Synthetic persistent coverage ownership directory sync failure');return sync();};}return handle;};
 const store=createStore(recordRoot,{fs:io}),renderer=new GraphRenderer({engine,root,store}),width=12,height=8,bytes=Buffer.from(encode({width,height,channels:4,data:new Uint8Array(width*height*4).fill(255)})),source='data:image/png;base64,'+bytes.toString('base64'),sourceHash=createHash('sha256').update(bytes).digest('hex');await renderer.render({id:'receipt-origin',graph:{source},preview:true});
 const request=engine.request.bind(engine);engine.request=async(method,params)=>{if(method==='doc.save'&&params.path.startsWith(path.join(root,'history')+path.sep))writes++;return request(method,params);};
 try{
  deny=true;await assert.rejects(renderer.prepareSelection({width,height,sourceHash,retainCoverage:true,shape:{kind:'rect',rect:{x:0,y:0,w:8,h:6}}}),/recovery/);assert.equal(writes,0);
  await assert.rejects(renderer.pendingCoverageSources(),/Atomic file cleanup is still pending/);
  const receipts=(await fs.readdir(stateFolder)).filter(name=>name.startsWith('coverage-pending-')&&name.endsWith('.json'));assert.equal(receipts.length,1);const receipt=JSON.parse(await fs.readFile(path.join(stateFolder,receipts[0]),'utf8'));assert.equal(receipt.phase,'preparing');assert.equal(receipt.nativePid,engine.child.pid);assert.equal(receipt.checkpoint,path.join(root,'history',receipt.token+'.pcraft'));
  deny=false;const pending=await renderer.pendingCoverageSources();assert.equal(pending.length,1);assert.equal(pending[0].token,receipt.token);assert.equal(pending[0].phase,'preparing');assert.equal(pending[0].coverageSource,null);await renderer.finishCoverage(pending[0].token,false);assert.deepEqual(await renderer.pendingCoverageSources(),[]);assert.equal((await fs.readdir(path.join(root,'history')).catch(e=>{if(e.code==='ENOENT')return [];throw e;})).length,0);
 }finally{deny=false;engine.request=request;for(const pending of await renderer.pendingCoverageSources())await renderer.finishCoverage(pending.token,false);}
}));

test('Full-white coverage pads expanded negative-origin Smart contents with exact zero alpha',{timeout:20000},()=>fixture(async({root,engine,coverage,store,execute})=>{
 const width=32,height=24,original=await engine.request('doc.new',{width,height,mode:'rgb',depth:32,background:'white'});await execute('select.all');const ref=await coverage.capture({sourceHash,width,height}),record=await store.read('history',ref.id),before=await fs.readFile(record.checkpoint);assert.equal((await inspectCoverageSource(engine,record)).format,'Gray8');await engine.request('doc.close',{index:original.document});
 const file=path.join(root,'expanded-smart.png');await fs.writeFile(file,Buffer.from(encode({width:42,height:32,channels:4,data:Uint8Array.from({length:42*32*4},(_,i)=>[32,160,64,255][i%4])})));
 const parent=await engine.request('doc.new',{width,height,mode:'rgb',depth:32,background:'transparent'}),placed=await engine.request('doc.place',{path:file,fit:false,scale:100,center:[16,12]});assert.deepEqual(placed.bounds,[-5,-4,37,28]);await execute('layer.select',{layer:placed.layer});assert.equal((await engine.request('doc.inspect')).layers.find(layer=>layer.id===placed.layer).kind,'Smart Object');const contents=await execute('layer.smartObjects.editContents',{layer:placed.layer}),info=await engine.request('doc.inspect');assert.deepEqual([info.width,info.height],[42,32],'Preserve the entire expanded native Smart source box.');
 for(const layer of info.layers)await execute('layer.setProps',{layer:layer.id,visible:false});const blank=await execute('layer.new.layer',{name:'Inspect scalar Smart padding'});const loaded=await coverage.load(ref,{sourceHash,width,height},{crop:{x:-5,y:-4,w:42,h:32}});assert.equal(loaded.selected,true);await execute('edit.fill',{layer:blank.layer,target:'pixels',contents:'white',opacity:100,mode:'normal'});await execute('select.deselect');
 const png=decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64'));assert.deepEqual([png.width,png.height],[42,32]);for(let y=0;y<32;y++)for(let x=0;x<42;x++)assert.equal(png.data[(y*42+x)*4+3],x>=5&&x<37&&y>=4&&y<28?255:0,'Keep Smart padding alpha exact at '+x+','+y);
 await engine.request('doc.close',{index:contents.document});await engine.request('doc.close',{index:parent.document});assert.deepEqual(await fs.readFile(record.checkpoint),before);
}));


test('An unreturned temporary native document keeps coverage cleanup uncertain until its exact session is restored',{timeout:20000},()=>fixture(async({root,engine,coverage})=>{
 await engine.request('doc.new',{width:12,height:8,depth:32});const before=await engine.request('session.list'),request=engine.request.bind(engine);let failure,opened;
 engine.request=async(method,params)=>{const result=await request(method,params);if(method==='doc.new'&&params.name==='Canvas coverage'){opened={index:result.document,identity:result.identity};throw Error('Synthetic delivered native open followed by a lost local reply');}return result;};
 try{
  await assert.rejects(coverage.capture({sourceHash,width:12,height:8}),error=>{failure=error;return /recovery/.test(error.message);});
  assert.equal(typeof failure.retryCleanup,'function');assert.equal((await request('session.list')).documents.length,before.documents.length+1);assert.deepEqual(await fs.readdir(path.join(root,'history')),[]);
  await assert.rejects(failure.retryCleanup(),error=>errorChain(error).some(value=>/unconfirmed file document/.test(value.message))&&errorChain(error).some(value=>/Synthetic delivered native open/.test(value.message)));
  assert.equal((await request('session.list')).documents.length,before.documents.length+1,'Never close a native document whose returned owner was lost.');
  await request('canvas.closeOwnedDocument',opened);await failure.retryCleanup();assert.deepEqual(await request('session.list'),before);
 }finally{engine.request=request;if(opened!==undefined){const session=await request('session.list'),index=session.documents.findIndex(row=>row.identity===opened.identity);if(index>=0)await request('canvas.closeOwnedDocument',{index,identity:opened.identity});}if(failure?.retryCleanup)await failure.retryCleanup();}
 await engine.request('doc.close');
}));

test('Owned graph coverage confirms worker exit before cleaning an unreturned native document',{timeout:20000},()=>fixture(async({root,engine,store})=>{
 const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),jobs=new PhotoGraphJobs({createEngine:()=>engine}),coverage=new NativeCoverage({engine:jobs.engine,root,store,jobs});
 await jobs.engine.request('doc.new',{width:12,height:8,depth:32});const request=engine.request.bind(engine),pid=engine.child.pid,remove=fs.rm;let checked=false;
 engine.request=async(method,params)=>{const result=await request(method,params);if(method==='doc.new'&&params.name==='Canvas coverage')throw Error('Synthetic owned open completed before local reply loss');return result;};
 fs.rm=async(file,...args)=>{if(String(file).startsWith(path.join(root,'history')+path.sep)){assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');checked=true;}return remove(file,...args);};
 try{await assert.rejects(coverage.capture({sourceHash,width:12,height:8}),/recovery/);assert(checked);assert.equal(jobs.busy,false);assert.equal(jobs.recovery,null);assert.deepEqual(await store.list('history'),[]);assert.deepEqual(await fs.readdir(path.join(root,'history')),[]);}
 finally{engine.request=request;fs.rm=remove;await jobs.dispose();}
}));
