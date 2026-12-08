const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{NativeProjectArchive}=require('../../src/native/project-archive.cjs'),{createStore}=require('../../src/native/store.cjs');
const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for actual full-source/bounded-display geometry checks.');
const point=(png,x,y)=>Array.from(png.data.subarray((y*png.width+x)*4,(y*png.width+x)*4+4));
test('4096x3072 source uses a 2048 display while far-edge brush/crop, full PNG and portable source stay exact',{timeout:180000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-preview-frame-')),instances=[];
 const open=async name=>{const home=path.join(root,name);await fs.mkdir(home);const engine=new PhotoEngine({binary,root:home}),store=createStore(path.join(home,'records')),files=new NativeFiles({engine,root:home,store}),jobs=new PhotoGraphJobs({createEngine:()=>new PhotoEngine({binary,root:home})}),renderer=new GraphRenderer({engine:jobs.engine,jobs,root:home,store}),archive=new NativeProjectArchive({engine,root:home,store});const value={home,engine,store,files,renderer,archive,jobs};instances.push(value);return value;};
 try{
  const a=await open('a'),width=4096,height=3072,data=new Uint8Array(width*height*4);for(let at=0;at<data.length;at+=4)data.set([64,128,96,255],at);
  const input=path.join(a.home,'large.png');await fs.writeFile(input,encode({width,height,data,channels:4,depth:8}));
  await a.engine.request('doc.new',{width:7,height:5,mode:'rgb',depth:32,background:'transparent'});const main=await a.engine.request('session.list'),mainFrame=await a.engine.request('canvas.render',{maxSide:7});
  const imported=await a.files.import(input),geometry={version:1,canvasSize:[width,height],sourceBounds:[0,0,width,height],previewSize:[2048,1536],scale:[.5,.5]};
  assert.equal(imported.width,width);assert.equal(imported.height,height);assert.deepEqual(imported.previewGeometry,geometry);assert.deepEqual(imported.preview.previewGeometry,geometry);assert.equal(imported.preview.width,2048);assert.equal(imported.preview.height,1536);
  const stored=await a.store.read('imports',imported.nativeSource.id);assert.deepEqual(stored.previewGeometry,geometry);
  const graph={source:'data:image/png;base64,'+imported.preview.base64,nativeSource:imported.nativeSource,nativeWidth:width,nativeHeight:height,nativeTarget:imported.layers.find(row=>row.kind==='Pixel'&&!row.locked).id,strokes:[{points:[{x:3500,y:2500}],size:24,color:'#ff0000',settings:{hardness:100}}]};
  const full=await a.renderer.render({id:'full-source',graph});assert.equal(full.width,2048);assert.equal(full.height,1536);assert.deepEqual(full.previewGeometry,geometry);assert.deepEqual(point(decode(Buffer.from(full.base64,'base64')),1750,1250),[255,0,0,255]);
  const png=decode((await a.files.export(full.nativeProject,'png')).bytes);assert.equal(png.width,width);assert.equal(png.height,height);assert.deepEqual(point(png,3500,2500),[255,0,0,255]);assert.deepEqual(point(png,1750,1250),[64,128,96,255]);
  const cropped=await a.renderer.render({id:'far-source-crop',graph:{...graph,crop:{x:3300,y:2300,w:400,h:400}}}),cropPng=decode((await a.files.export(cropped.nativeProject,'png')).bytes);assert.equal(cropPng.width,400);assert.equal(cropPng.height,400);assert.deepEqual(point(cropPng,200,200),[255,0,0,255]);assert.deepEqual(point(cropPng,40,40),[64,128,96,255]);assert.deepEqual(cropped.previewGeometry,{version:1,canvasSize:[400,400],sourceBounds:[0,0,400,400],previewSize:[400,400],scale:[1,1]});
  const document={pages:[{objects:[{type:'image',canvasPhoto:{graph}}]}]},bundle=await a.archive.export(document);assert.deepEqual(bundle.records.find(row=>row.kind==='imports').record.previewGeometry,geometry);
  const b=await open('b'),restored=await b.archive.restore(document,bundle);await b.archive.finish(restored.token,true);const restoredGraph=restored.document.pages[0].objects[0].canvasPhoto.graph,record=await b.store.read('imports',restoredGraph.nativeSource.id);assert.deepEqual(record.previewGeometry,geometry);
  const reopened=await b.renderer.render({id:'portable-full-source',graph:restoredGraph});assert.equal(reopened.base64,full.base64);assert.deepEqual(reopened.previewGeometry,geometry);
  const bad=structuredClone(bundle);bad.records.find(row=>row.kind==='imports').record.previewGeometry.scale=[1,1];await assert.rejects(b.archive.restore(document,bad),/preview|scale/);
  assert.deepEqual(await a.engine.request('session.list'),main);assert.equal((await a.engine.request('canvas.render',{maxSide:7})).base64,mainFrame.base64);
  console.log('Actual full-source geometry: '+JSON.stringify({source:[width,height],display:[full.width,full.height],stroke:[3500,2500],crop:[3300,2300,400,400],portable:true}));
 }finally{
  for(const {engine,archive,jobs}of instances){const graphPid=jobs.native?.child?.pid;await jobs.dispose();if(graphPid)assert.throws(()=>process.kill(graphPid,0),e=>e.code==='ESRCH');for(const token of [...archive.pending.keys()])await archive.finish(token,false);const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');
 }
});
test('Negative-origin artboard pixels retain the exact canonical canvas and bounded preview frame',{timeout:20000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-preview-origin-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),files=new NativeFiles({engine,root,store});
 try{
  await engine.request('doc.new',{width:7,height:5,mode:'rgb',depth:32,background:'transparent'});const main=await engine.request('session.list');
  const owned=await engine.request('doc.new',{width:64,height:64,mode:'rgb',depth:32,background:'transparent'});
  await engine.request('engine.execute',{command:'layer.new.artboard',params:{rect:[-16,-8,96,520],background:'custom',color:'#804020'}});
  const info=await engine.request('doc.inspect'),preview=await engine.request('canvas.render',{maxSide:64});assert.deepEqual(info.sourceBounds,[0,0,96,520]);assert.deepEqual(preview.previewGeometry.sourceBounds,info.sourceBounds);assert.deepEqual(preview.previewGeometry.canvasSize,[96,520]);assert.deepEqual(preview.previewGeometry.previewSize,[preview.width,preview.height]);assert.deepEqual(preview.previewGeometry.scale,[preview.width/96,preview.height/520]);
  const file=path.join(root,'negative.pcraft');await engine.request('doc.save',{path:file,format:'pcraft'});const full=await engine.request('canvas.render',{maxSide:2048});await engine.request('doc.close',{index:owned.document??owned.index});const original=await fs.readFile(file);
  const imported=await files.import(file);assert.deepEqual(imported.previewGeometry,full.previewGeometry);assert.equal(imported.preview.base64,full.base64);assert.equal(imported.width,96);assert.equal(imported.height,520);assert.deepEqual(await engine.request('session.list'),main);assert.deepEqual(await fs.readFile(file),original);
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});
