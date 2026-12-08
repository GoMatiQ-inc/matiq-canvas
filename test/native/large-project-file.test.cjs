const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{randomUUID,createHash}=require('node:crypto'),{encode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{NativeProjectArchive}=require('../../src/native/project-archive.cjs'),{NativeProjectImport}=require('../../src/native/project-import.cjs'),{exportProjectFile}=require('../../src/native/project-file.cjs');
const {LEGACY_NATIVE_BYTES,FILE_NATIVE_BYTES,PROJECT_BYTES}=require('../../src/native/project-limits.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for the actual large native backup/edit/restore oracle.');
test('File-backed backup streams admitted native originals beyond the legacy bridge budget and restores editable pixels',{timeout:240000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-large-project-')),instances=[],readFile=fs.readFile,started=performance.now();
 const open=name=>{const folder=path.join(root,name),engine=new PhotoEngine({binary,root:folder}),store=createStore(path.join(folder,'records')),files=new NativeFiles({engine,root:folder,store}),renderer=new GraphRenderer({engine,root:folder,store}),archive=new NativeProjectArchive({engine,root:folder,store}),imports=new NativeProjectImport({root:folder,archive}),entry={folder,engine,store,files,renderer,archive,imports};instances.push(entry);return entry;};
 try{
  const a=open('source'),b=open('destination'),width=4096,height=3072;await fs.mkdir(a.folder,{recursive:true});
  const input=path.join(a.folder,'source.png');
  {
   const data=new Uint16Array(width*height*4);let state=0x12345678;
   for(let i=0;i<data.length;i+=4){for(let c=0;c<3;c++){state^=state<<13;state^=state>>>17;state^=state<<5;data[i+c]=state&65535;}data[i+3]=65535;}
   await fs.writeFile(input,encode({width,height,channels:4,depth:16,data}));
  }
  const imported=await a.files.import(input);if(imported.warnings.length)await a.files.accept(imported.nativeSource.id);
  assert.equal(imported.depth,16);const retained=await a.store.read('imports',imported.nativeSource.id),originalBytes=(await fs.stat(retained.original)).size,checkpointBytes=(await fs.stat(retained.checkpoint)).size;
  assert(originalBytes<LEGACY_NATIVE_BYTES,'Keep this fixture within current original import admission.');assert(originalBytes+checkpointBytes>LEGACY_NATIVE_BYTES,'Exercise the real legacy aggregate boundary.');assert(originalBytes+checkpointBytes<FILE_NATIVE_BYTES);
  const graph={nativeSource:imported.nativeSource,operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:'16-bit',intent:'relative colorimetric'}}],pixelLayers:[{id:'paint',name:'Editable foreground',strokes:[{tool:'pencil',points:[{x:128,y:128}],size:48,color:'#ff0000',settings:{hardness:100}}]}]};
  const expected=await a.renderer.render({id:'large-before',graph,preview:true}),document={pages:[{objects:[{canvasPhoto:{graph}}]}]},id=randomUUID(),target=path.join(root,'saved.mqcanvas');await a.store.write('designs',id,{id,title:'Large native transport',document});
  await assert.rejects(a.archive.exportEntries(document,async file=>({sha256:file===retained.original?retained.sourceHash:retained.checkpointHash})),/128 MiB/);
  const protectedFiles=new Set([retained.original,retained.checkpoint]);fs.readFile=async(file,...args)=>{assert(!protectedFiles.has(file),'Stream native backup payloads without collecting or base64-encoding them.');return readFile(file,...args);};
  try{await exportProjectFile({archive:a.archive,store:a.store,id,assetIds:[],root:a.folder,target});}finally{fs.readFile=readFile;}
  const archiveBytes=(await fs.stat(target)).size;assert(archiveBytes>LEGACY_NATIVE_BYTES&&archiveBytes<PROJECT_BYTES);
  const staged=await b.imports.stage(target);assert(!JSON.stringify(staged.manifest).includes(a.folder),'Portable metadata omits device paths.');
  const restored=await b.imports.restore(staged.token,staged.manifest.document),nextGraph=restored.document.pages[0].objects[0].canvasPhoto.graph,next=await b.store.read('imports',nextGraph.nativeSource.id);
  assert.equal((await fs.stat(next.original)).size,originalBytes);assert.equal((await fs.stat(next.checkpoint)).size,checkpointBytes);assert.equal(next.sourceHash,retained.sourceHash);assert.equal(next.checkpointHash,retained.checkpointHash);
  await b.imports.finish(staged.token,true);await a.engine.dispose();await fs.rm(a.folder,{recursive:true,force:true});
  const actual=await b.renderer.render({id:'large-after',graph:nextGraph,preview:true});assert.equal(createHash('sha256').update(actual.base64).digest('hex'),createHash('sha256').update(expected.base64).digest('hex'),'Fresh-device replay preserves edited native pixels after the source device is removed.');
  assert.deepEqual(await fs.readdir(path.join(b.folder,'archive-imports')),[]);assert.deepEqual(await fs.readdir(path.join(b.folder,'archive-staging')),[]);
  console.log(JSON.stringify({width,height,originalBytes,checkpointBytes,archiveBytes,elapsedMs:performance.now()-started,scope:'Actual currently-admitted 12MP16-bit import/edit/file-backed backup/fresh restore, not24MP/1GiB PSD or minimum-hardware qualification.'}));
 }finally{
  fs.readFile=readFile;
  for(const entry of instances){for(const [token,state]of [...entry.imports.pending])await entry.imports.finish(token,state.decision??false);for(const token of [...entry.archive.pending.keys()])await entry.archive.finish(token,false);const pid=entry.engine.child?.pid;await entry.engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}
  if(process.platform==='linux')for(const fd of await fs.readdir('/proc/self/fd')){let named;try{named=await fs.readlink('/proc/self/fd/'+fd);}catch(error){if(error.code==='ENOENT')continue;throw error;}assert(!named.startsWith(root+'/'),'Close each owned source/archive descriptor before removing the fixture.');}
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');
 }
});
