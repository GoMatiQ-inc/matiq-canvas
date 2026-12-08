const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{copyAtomicFile}=require('../../src/native/atomic-file.cjs'),{encode,decode}=require('fast-png');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for native file-backed export.');
test('Native export destinations receive owned files and retain sessions/checkpoints through save, cancel and failure',{timeout:30000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-file-backed-export-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),files=new NativeFiles({engine,root,store}),renderer=new GraphRenderer({engine,root,store});
 try{
  const data=Uint8Array.from({length:32*24*4},(_,i)=>[48,96,160,255][i%4]),source='data:image/png;base64,'+Buffer.from(encode({width:32,height:24,channels:4,data})).toString('base64'),rendered=await renderer.render({id:'file-backed',graph:{source}}),record=await store.read('graphs',rendered.nativeProject.id),checkpoint=await fs.readFile(record.checkpoint);
  await engine.request('doc.new',{width:7,height:5});const before=await engine.request('session.list');let temporary;
  for(const format of ['png','psd']){
   const destination=path.join(root,'chosen.'+format),read=fs.readFile;fs.readFile=async(file,...args)=>{if(String(file).startsWith(path.join(root,'exports')+path.sep))throw Error('Do not buffer the native output in Node.');return read(file,...args);};
   try{const saved=await files.export(rendered.nativeProject,format,undefined,async file=>{temporary=file.path;assert.equal(file.name,'Photo.'+format);assert((await fs.stat(file.path)).size>0);assert(!Object.hasOwn(file,'bytes'));await copyAtomicFile(file.path,destination);return {saved:true};});assert.deepEqual(saved,{saved:true});}finally{fs.readFile=read;}
   const bytes=await fs.readFile(destination);if(format==='png'){const actual=decode(bytes),expected=decode(Buffer.from(rendered.base64,'base64'));assert.equal(actual.width,32);assert.equal(actual.height,24);assert.deepEqual(actual.data,expected.data);}else assert.equal(bytes.subarray(0,4).toString(),'8BPS');
   await assert.rejects(fs.stat(temporary),{code:'ENOENT'});assert.deepEqual(await engine.request('session.list'),before);
  }
  assert.deepEqual(await files.export(rendered.nativeProject,'png',undefined,async file=>{temporary=file.path;return {canceled:true};}),{canceled:true});await assert.rejects(fs.stat(temporary),{code:'ENOENT'});
  await assert.rejects(files.export(rendered.nativeProject,'png',undefined,async file=>{temporary=file.path;throw Error('Synthetic chooser/save failure.');}),/Synthetic chooser/);await assert.rejects(fs.stat(temporary),{code:'ENOENT'});
  assert.deepEqual(await engine.request('session.list'),before);assert.deepEqual(await fs.readFile(record.checkpoint),checkpoint);assert.deepEqual(await fs.readdir(path.join(root,'exports')),[]);
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
});
