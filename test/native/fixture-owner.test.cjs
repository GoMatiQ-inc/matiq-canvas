const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {chromium}=require('playwright/test'),{PhotoEngine}=require('../../src/native/photo.cjs'),{withNativeOwner}=require('../fixtures/native-owner.cjs');
async function worker(root){const file=path.join(root,'owned-worker.cjs');await fs.writeFile(file,`process.on('SIGTERM',()=>{});process.stdin.on('end',()=>process.exit(0));let data='';process.stdin.setEncoding('utf8');process.stdin.on('data',part=>{data+=part;let end;while((end=data.indexOf('\\n'))>=0){const value=JSON.parse(data.slice(0,end));data=data.slice(end+1);if(value.method==='ready')process.stdout.write(JSON.stringify({id:value.id,ok:true,result:{ready:true}})+'\\n');}});setInterval(()=>{},1000);`);return new PhotoEngine({binary:process.execPath,root,args:[file]});}
test('Native fixture abort stops the exact resistant worker and browser before releasing its root',{timeout:10000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-owner-cancel-')),controller=new AbortController(),engine=await worker(root),before=PhotoEngine.prototype.start;let timer,pid;
 try{
  await assert.rejects(withNativeOwner({root,signal:controller.signal},async owner=>{
   await engine.request('ready');pid=engine.child.pid;
   const browser=await owner.browser(await chromium.launchPersistentContext(path.join(root,'browser'),{headless:true,executablePath:process.env.CANVAS_CHROMIUM})),page=await browser.newPage();
   const evaluation=assert.rejects(page.evaluate(()=>new Promise(()=>{})),/closed|Target/);
   const pending=assert.rejects(engine.request('hang'),{name:'AbortError'});
   timer=setTimeout(()=>controller.abort(),50);await pending;await evaluation;owner.check();
  }),{name:'AbortError'});
  assert.equal(PhotoEngine.prototype.start,before);assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');
 }finally{clearTimeout(timer);if(engine.child)await engine.abort(Error('Owned cancellation control cleanup.'));assert.equal(PhotoEngine.prototype.start,before);}
});
test('A failed native dispose still closes an independent owner, restores the hook and holds evidence',{timeout:10000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-owner-fault-')),a=await worker(root),otherRoot=path.join(root,'other');await fs.mkdir(otherRoot);const b=await worker(otherRoot),dispose=a.dispose.bind(a),before=PhotoEngine.prototype.start;let aPid,bPid;
 try{
  await assert.rejects(withNativeOwner({root},async()=>{await a.request('ready');await b.request('ready');aPid=a.child.pid;bPid=b.child.pid;a.dispose=async()=>{throw Error('Synthetic owned dispose failure.');};}),error=>{assert(error instanceof AggregateError);assert(error.errors.some(value=>value.message==='Synthetic owned dispose failure.'));return true;});
  assert.equal(PhotoEngine.prototype.start,before);assert.doesNotThrow(()=>process.kill(aPid,0));assert.throws(()=>process.kill(bPid,0),e=>e.code==='ESRCH');assert((await fs.stat(root)).isDirectory());
 }finally{a.dispose=dispose;await a.abort(Error('Exact failed owner recovery.'));await b.dispose();assert.equal(PhotoEngine.prototype.start,before);await fs.rm(root,{recursive:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});
test('Native fixture signal cancels an actual owned Design job without replaying it',{timeout:10000},async()=>{
 const binary=process.env.CANVAS_NATIVE_ENGINE;assert(binary,'Choose the exact qualified worker for the native Design cancellation control.');
 const {DesignRaster}=require('../../src/native/design-raster.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{randomUUID}=require('node:crypto');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-owner-design-')),controller=new AbortController(),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),service=new DesignRaster({binary,root:path.join(root,'jobs'),renderer,store}),before=PhotoEngine.prototype.start;
 let release,entered,seen=false,calls=0;const waiting=new Promise(resolve=>entered=resolve),paused=new Promise(resolve=>release=resolve),timer=setTimeout(()=>{controller.abort();entered();release();},5000);
 try{
  await assert.rejects(withNativeOwner({root,signal:controller.signal},async owner=>{
   owner.service(service);const id=randomUUID(),pending=service.render(id,{width:32,height:24,background:null,fonts:[],objects:[{kind:'rect',width:12,height:10,matrix:[1,0,0,1,16,12],fill:'#204060'}]}),rejected=assert.rejects(pending,{name:'AbortError'}),entry=service.active.get(id),request=entry.engine.request.bind(entry.engine);
   entry.engine.request=async(...args)=>{const out=await request(...args);if(args[0]==='canvas.designLinearText'){calls++;seen=true;entered();await paused;}return out;};
   await Promise.race([waiting,rejected.then(()=>{throw Error('Design job ended before the native cancellation checkpoint.');})]);assert(seen,'Reach the actual native Design worker before cancellation.');controller.abort();release();await rejected;owner.check();
  }),{name:'AbortError'});
  assert.equal(calls,1);assert.equal(service.busy,false);assert.equal(PhotoEngine.prototype.start,before);await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');
 }finally{clearTimeout(timer);release();if(engine.child)await engine.abort(Error('Owned Design control cleanup.'));assert.equal(PhotoEngine.prototype.start,before);}
});
