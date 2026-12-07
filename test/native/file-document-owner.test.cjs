const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set the exact native instance-identity candidate for file owner regression tests.');
for(const mode of ['foreign-replacement','same-file-reopen','moved-owner-foreign-focus','active-owner-extra-document'])test('Actual native export cleanup '+mode+' preserves exact main and foreign instances',{timeout:30000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-file-owner-native-')),engine=new PhotoEngine({root,binary}),store=createStore(path.join(root,'records')),files=new NativeFiles({root,engine,store}),request=engine.request.bind(engine),execute=(command,params={})=>request('engine.execute',{command,params}),closed=[],activated=[];let owned,foreign,injected=false;
 try{
  console.log('Native instance worker:',require('node:crypto').createHash('sha256').update(await fs.readFile(binary)).digest('hex'));
  const source=await request('doc.new',{name:'Export source',width:4,height:4,depth:32,mode:'rgb',background:'transparent'});await execute('edit.fill',{contents:'white',opacity:100,mode:'normal',target:'pixels'});const checkpoint=path.join(root,'source.pcraft');await request('doc.save',{path:checkpoint,format:'pcraft'});await request('canvas.closeOwnedDocument',{index:source.document,identity:source.identity});const original=await fs.readFile(checkpoint);
  const extra=await request('doc.new',{name:'Earlier synthetic extra',width:3,height:3,depth:32}),main=await request('doc.new',{name:'Keep original main',width:8,height:8,depth:16});await store.write('graphs','saved',{status:'saved',revision:'r',checkpoint,graph:{}});
  files.engine={get child(){return engine.child;},get cleanupPending(){return engine.cleanupPending;},request:async(method,params={})=>{
   if(method==='canvas.closeOwnedDocument')closed.push(params.identity);if(method==='canvas.activateOwnedDocument')activated.push(params.identity);
   const result=await request(method,params);if(method==='doc.open'&&!owned)owned=result;
   if(method==='canvas.saveDisplayPng'&&!injected){injected=true;
    if(mode==='foreign-replacement'||mode==='same-file-reopen'){
     await request('canvas.closeOwnedDocument',{index:owned.index,identity:owned.identity});
     foreign=mode==='same-file-reopen'?await request('doc.open',{path:checkpoint}):await request('doc.new',{name:'Keep replacement',width:9,height:7,depth:32});
     assert.equal(foreign.index??foreign.document,owned.index);assert.notEqual(foreign.identity,owned.identity);
    }else{
     foreign=await request('doc.new',{name:'Keep later foreign document',width:9,height:7,depth:32});
     if(mode==='moved-owner-foreign-focus')await request('canvas.closeOwnedDocument',{index:extra.document,identity:extra.identity});
     else await request('canvas.activateOwnedDocument',{index:owned.index,identity:owned.identity,expectedActiveIdentity:foreign.identity});
    }
   }return result;
  }};
  const exported=await files.export({id:'saved',revision:'r'},'png');const png=decode(exported.bytes);assert.equal(png.width,4);assert.equal(png.height,4);assert(png.data.every(value=>value===255),'Retain complete white source pixels in the actual native export.');
  const after=await request('session.list'),ids=after.documents.map(row=>row.identity);assert(ids.includes(main.identity));assert(ids.includes(foreign.identity));assert(!ids.includes(owned.identity));assert.equal(files.recovering,false);assert.deepEqual(await fs.readFile(checkpoint),original);assert.equal((await fs.readdir(path.join(root,'exports'))).length,0);
  if(mode==='active-owner-extra-document'){assert.deepEqual(closed,[owned.identity]);assert.equal(after.documents[after.active].identity,main.identity);assert.deepEqual(activated,[main.identity]);}
  else{assert.equal(after.documents[after.active].identity,foreign.identity);assert.deepEqual(activated,[]);assert.deepEqual(closed,mode==='moved-owner-foreign-focus'?[owned.identity]:[]);}
  if(mode!=='moved-owner-foreign-focus')assert(ids.includes(extra.identity));
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
});
