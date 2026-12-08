const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{randomUUID}=require('node:crypto'),{zipSync,strToU8}=require('fflate'),{NativeProjectImport}=require('../../src/native/project-import.cjs');
const {PROJECT_BYTES,FILE_NATIVE_BYTES}=require('../../src/native/project-limits.cjs');
const manifest=extra=>({format:'doory-project',version:1,title:'Retained backup',document:{pages:[]},assets:[],...extra});
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-project-import-')),archive={async finish(){}},imports=new NativeProjectImport({root,archive});
 try{await run({root,imports,archive});}finally{for(const [token,entry]of [...imports.pending])await imports.finish(token,entry.decision??false);await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
}
async function zip(root,metadata=manifest(),extra={},options={level:0}){const file=path.join(root,randomUUID()+'.mqcanvas');await fs.writeFile(file,zipSync({'project.json':strToU8(JSON.stringify(metadata)),...extra},options));return file;}
test('Stored and deflated ZIP imports stream into owned files and return only declared assets on demand',{timeout:10000},()=>fixture(async({root,imports})=>{
 const id=randomUUID(),bytes=Buffer.alloc(4*1024*1024,37),m=manifest({assets:[{id,path:'assets/'+id,name:'Owned',mime:'image/png',width:1,height:1}]});
 for(const level of [0,6]){const file=await zip(root,m,{['assets/'+id]:bytes},{level}),before=await fs.readFile(file),result=await imports.stage(file);assert.deepEqual(result.manifest,m);assert.equal(result.entries.length,2);assert(!JSON.stringify(result).includes('data:'));
 const asset=await imports.asset(result.token,'assets/'+id);assert.equal(asset.size,bytes.length);assert.deepEqual(Buffer.from(asset.data,'base64'),bytes);await assert.rejects(imports.asset(result.token,'project.json'),/declared/);await assert.rejects(imports.asset(result.token,'../outside'),/declared/);
 assert.deepEqual(await imports.restore(result.token,m.document),{document:m.document});await imports.finish(result.token,true);assert.equal(imports.pending.size,0);assert.deepEqual(await fs.readFile(file),before);assert.deepEqual(await fs.readdir(path.join(root,'archive-imports')),[]);}
}));
test('ZIP traversal, duplicate names, CRC corruption and inconsistent geometry fail before publication',{timeout:10000},()=>fixture(async({root,imports})=>{
 const good=await zip(root),valid=await fs.readFile(good),bad=[];
 bad.push(zipSync({'project.json':strToU8(JSON.stringify(manifest())),'../escape':strToU8('Never publish.')},{level:0}));
 const corrupt=Buffer.from(valid);corrupt[30+corrupt.readUInt16LE(26)+corrupt.readUInt16LE(28)]^=1;bad.push(corrupt);
 const count=Buffer.from(valid);count.writeUInt16LE(5003,count.length-12);count.writeUInt16LE(5003,count.length-14);bad.push(count);
 const huge=Buffer.from(valid),central=huge.indexOf(Buffer.from([80,75,1,2]));huge.writeUInt32LE(0x40000001,central+24);bad.push(huge);
 const duplicate=Buffer.from(zipSync({'project.json':strToU8('{}'),'one':strToU8('a'),'two':strToU8('b')},{level:0}));for(let at=0;(at=duplicate.indexOf(Buffer.from('two'),at))>=0;at+=3)duplicate.write('one',at);bad.push(duplicate);
 for(const bytes of bad){const file=path.join(root,randomUUID()+'.zip');await fs.writeFile(file,bytes);await assert.rejects(imports.stage(file));assert.equal(imports.pending.size,0);assert.deepEqual(await fs.readdir(path.join(root,'archive-imports')),[]);}
 await assert.rejects(fs.stat(path.join(root,'escape')),e=>e.code==='ENOENT');
}));
test('File-backed ZIP limits and undeclared files reject forged expansion before allocation',{timeout:10000},()=>fixture(async({root,imports})=>{
 const sparse=path.join(root,'too-large.zip'),handle=await fs.open(sparse,'wx');await handle.truncate(PROJECT_BYTES+1);await handle.close();await assert.rejects(imports.stage(sparse),/ZIP32/);
 await assert.rejects(imports.stage(await zip(root,manifest(),{undeclared:strToU8('x')})),/undeclared/);
 const tooMuch=manifest({padding:'x'.repeat(10*1024*1024)});await assert.rejects(imports.stage(await zip(root,tooMuch,{}, {level:6})),/ten MiB/);assert.equal(imports.pending.size,0);
}));
test('Staged asset tampering is refused and a committed cleanup decision cannot roll back native data',{timeout:10000},()=>fixture(async({root,imports,archive})=>{
 const id=randomUUID(),m=manifest({assets:[{id,path:'assets/'+id}]}),r=await imports.stage(await zip(root,m,{['assets/'+id]:strToU8('retained')}));
 await fs.writeFile(imports.pending.get(r.token).rows.get('assets/'+id).file,'modified');await assert.rejects(imports.asset(r.token,'assets/'+id),/hash|changed/);
 let commits=0;archive.finish=async(token,keep)=>{assert.equal(keep,true);commits++;};imports.pending.get(r.token).nativeToken='owned-native';
 const rm=fs.rm;fs.rm=async(name,...args)=>{if(name===imports.pending.get(r.token)?.root)throw Error('Synthetic staging removal refusal.');return rm(name,...args);};
 try{await assert.rejects(imports.finish(r.token,true),/removal refusal/);assert.equal(commits,1);await assert.rejects(imports.finish(r.token,false),/decision/);}
 finally{fs.rm=rm;}await imports.finish(r.token,true);assert.equal(commits,1);assert.equal(imports.pending.size,0);
}));
test('Unclosed archive input stays owned until an explicit cleanup retry closes the real descriptor',{timeout:10000},()=>fixture(async({root,imports})=>{
 const file=await zip(root),bytes=await fs.readFile(file);bytes[30+bytes.readUInt16LE(26)]^=1;await fs.writeFile(file,bytes);
 const open=fs.open;let held,deny=true;
 fs.open=async(name,...args)=>{const handle=await open(name,...args);if(name===file){held=handle;const close=handle.close.bind(handle);handle.close=async()=>{if(deny)throw Error('Synthetic real descriptor close refusal.');return close();};}return handle;};
 let token;
 try{await assert.rejects(imports.stage(file),/cleanup needs recovery/);token=[...imports.pending.keys()][0];assert(token);assert(held.fd>=0);assert((await fs.stat(imports.pending.get(token).root)).isDirectory());}
 finally{deny=false;fs.open=open;}await imports.finish(token,false);assert.equal(held.fd,-1);assert.equal(imports.pending.size,0);
}));

const {PhotoEngine}=require('../../src/native/photo.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{NativeProjectArchive}=require('../../src/native/project-archive.cjs'),{createStore}=require('../../src/native/store.cjs'),{encode}=require('fast-png');
test('File-backed native restore retains immutable originals and main session; failed publication rollback stays retryable',{timeout:30000},async()=>{
 const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for the actual retained checkpoint restore oracle.');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-project-import-native-')),engines=[],archives=[],imports=[];
 try{
  async function device(name){const folder=path.join(root,name),engine=new PhotoEngine({binary,root:folder}),store=createStore(path.join(folder,'records')),files=new NativeFiles({engine,root:folder,store}),archive=new NativeProjectArchive({engine,root:folder,store}),reader=new NativeProjectImport({root:folder,archive});engines.push(engine);archives.push(archive);imports.push(reader);await fs.mkdir(folder,{recursive:true});return {folder,engine,store,files,archive,reader};}
  const a=await device('source'),b=await device('target'),original=Buffer.from(encode({width:16,height:12,channels:4,data:new Uint8Array(16*12*4).fill(255)})),source=path.join(a.folder,'original.png');await fs.writeFile(source,original);
  const imported=await a.files.import(source);if(imported.warnings.length)await a.files.accept(imported.nativeSource.id);const document={pages:[{objects:[{canvasPhoto:{graph:{nativeSource:imported.nativeSource}}}]}]},bundle=await a.archive.export(document),entries=Object.fromEntries(Object.entries(bundle.entries).map(([name,bytes])=>[name,Buffer.from(bytes,'base64')]));delete bundle.entries;
  const file=await zip(root,manifest({version:2,document,sidecar:bundle}),entries);await b.engine.request('doc.new',{width:7,height:5,name:'Keep target',background:'white'});const main=await b.engine.request('doc.inspect'),sessions=await b.engine.request('session.list'),pixels=(await b.engine.request('canvas.render',{})).base64;
  const staged=await b.reader.stage(file),result=await b.reader.restore(staged.token,document),next=result.document.pages[0].objects[0].canvasPhoto.graph.nativeSource.id;assert.notEqual(next,imported.nativeSource.id);assert.deepEqual(await fs.readFile((await b.store.read('imports',next)).original),original);await b.reader.finish(staged.token,false);assert.deepEqual(await b.store.list('imports'),[]);
  const retry=await b.reader.stage(file),write=b.store.write.bind(b.store),remove=b.store.remove.bind(b.store);b.store.write=async(kind,...args)=>{await write(kind,...args);if(kind==='imports')throw Error('Synthetic imported record publication failure.');};b.store.remove=async()=>{throw Error('Synthetic native rollback storage refusal.');};
  try{await assert.rejects(b.reader.restore(retry.token,document),/retry import finish|retained files/i);assert.equal(b.reader.pending.size,1);assert.equal(b.archive.pending.size,1);assert.equal((await b.store.list('imports')).length,1);await assert.rejects(b.reader.finish(retry.token,true),/Roll back/);}
  finally{b.store.write=write;b.store.remove=remove;}const recovered=await b.reader.stage(file);assert.equal(b.archive.pending.size,0);assert.equal(b.reader.pending.size,1);assert(!b.reader.pending.has(retry.token));await b.reader.finish(recovered.token,false);assert.equal(b.reader.pending.size,0);assert.deepEqual(await b.store.list('imports'),[]);
  assert.deepEqual(await b.engine.request('doc.inspect'),main);assert.deepEqual(await b.engine.request('session.list'),sessions);assert.equal((await b.engine.request('canvas.render',{})).base64,pixels);assert.deepEqual(await fs.readFile(source),original);assert.deepEqual(await fs.readdir(path.join(b.folder,'archive-staging')),[]);assert.deepEqual(await fs.readdir(path.join(b.folder,'archive-imports')),[]);
 }finally{for(const reader of imports)for(const [token,e]of [...reader.pending])await reader.finish(token,e.decision??false);for(const archive of archives)for(const token of [...archive.pending.keys()])await archive.finish(token,false);for(const engine of engines){const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});

test('Exact staged owner blocks early finish during asset reads and native restore',{timeout:10000},()=>fixture(async({root,imports,archive})=>{
 const id=randomUUID(),r=await imports.stage(await zip(root,manifest({assets:[{id,path:'assets/'+id}]}),{['assets/'+id]:strToU8('owned')})),verify=imports.verify.bind(imports);let entered,release;const started=new Promise(resolve=>entered=resolve),hold=new Promise(resolve=>release=resolve);
 imports.verify=async(...args)=>{entered();await hold;return verify(...args);};const reading=imports.asset(r.token,'assets/'+id);
 try{await started;await assert.rejects(imports.finish(r.token,false),/operation to settle/);assert(imports.pending.has(r.token));}finally{release();await reading;imports.verify=verify;}await imports.finish(r.token,false);
 const native=await imports.stage(await zip(root,manifest({version:2,sidecar:{schema:1,records:[]}})));let ready,finish;const called=new Promise(resolve=>ready=resolve),held=new Promise(resolve=>finish=resolve);
 archive.restoreEntries=async document=>{ready();await held;return {document,token:'owned-native'};};const restoring=imports.restore(native.token,{pages:[]});try{await called;await assert.rejects(imports.finish(native.token,false),/operation to settle/);await assert.rejects(imports.restore(native.token,{pages:[]}),/once/);}finally{finish();await restoring;}await imports.finish(native.token,false);
}));
test('Embedded-only staged restore clears stale native project caches without changing the page',{timeout:10000},()=>fixture(async({root,imports})=>{
 const document={pages:[{objects:[{canvasPhoto:{graph:{source:'data:image/png;base64,AA==',nativeProject:{id:randomUUID(),revision:9},operations:[]}}}]}]},before=structuredClone(document),r=await imports.stage(await zip(root,manifest({document}))),out=await imports.restore(r.token,document);
 assert.equal(out.document.pages[0].objects[0].canvasPhoto.graph.nativeProject,undefined);delete before.pages[0].objects[0].canvasPhoto.graph.nativeProject;assert.deepEqual(out.document,before);assert(document.pages[0].objects[0].canvasPhoto.graph.nativeProject);await imports.finish(r.token,false);
}));

test('Native ZIP byte admission refuses its charged native overflow from directory metadata before decompression',{timeout:10000},()=>fixture(async({root,imports})=>{
 const bytes=Buffer.from(zipSync({'project.json':strToU8(JSON.stringify(manifest())),'native/source':strToU8('tiny')},{level:6}));let at=bytes.indexOf(Buffer.from([80,75,1,2]));
 while(bytes.toString('ascii',at+46,at+46+bytes.readUInt16LE(at+28))!=='native/source')at+=46+bytes.readUInt16LE(at+28)+bytes.readUInt16LE(at+30)+bytes.readUInt16LE(at+32);
 bytes.writeUInt32LE(FILE_NATIVE_BYTES+1,at+24);bytes.writeUInt32LE(FILE_NATIVE_BYTES+1,bytes.readUInt32LE(at+42)+22);const file=path.join(root,'native-overflow.zip');await fs.writeFile(file,bytes);await assert.rejects(imports.stage(file),/native.*ZIP32/);assert.equal(imports.pending.size,0);assert.deepEqual(await fs.readdir(path.join(root,'archive-imports')),[]);
}));

test('The next Import retries the pinned native finish choice without discarding an undecided restore',{timeout:10000},()=>fixture(async({root,imports,archive})=>{
 const file=await zip(root),held=await imports.stage(file),done=await imports.stage(file);imports.pending.get(done.token).nativeToken='owned-native';let deny=true,calls=0;
 archive.finish=async(token,keep)=>{assert.equal(token,'owned-native');assert.equal(keep,true);calls++;if(deny)throw Error('Synthetic native finish refusal.');};
 await assert.rejects(imports.finish(done.token,true),/finish refusal/);assert.equal(imports.pending.get(done.token).decision,true);await assert.rejects(imports.finish(done.token,false),/decision/);
 await assert.rejects(imports.stage(file),/finish refusal/);assert(imports.pending.has(held.token));assert(imports.pending.has(done.token));
 deny=false;const next=await imports.stage(file);assert.equal(calls,3);assert(!imports.pending.has(done.token));assert(imports.pending.has(held.token));assert(imports.pending.has(next.token));
}));
