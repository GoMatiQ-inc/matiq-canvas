const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{randomUUID,createHash}=require('node:crypto');
const {PhotoGraphJobs}=require('../../src/native/photo-graph-jobs.cjs'),{ScratchPhotoEngine}=require('../../src/native/owned-scratch-photo.cjs'),{NativeFiles,fileDocumentOwner,confirmFileDocument,closeFileDocument}=require('../../src/native/files.cjs'),{NativeProjectArchive}=require('../../src/native/project-archive.cjs'),{NativeProjectImport}=require('../../src/native/project-import.cjs'),{exportProjectFile}=require('../../src/native/project-file.cjs'),{createStore}=require('../../src/native/store.cjs'),{readSourceFile,readOriginalSourceFile,readRetainedCheckpoint}=require('../../src/native/source-file.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for actual checkpoint-original role tests.');
const fontRoot=path.resolve(__dirname,'../../vendor/designcraft/assets/fonts');
async function sparse(file,bytes){const handle=await fs.open(file,'wx');try{await handle.truncate(bytes);}finally{await handle.close();}}
test('Internal checkpoint originals retain typed streamed roles; external originals and renamed PSD cannot acquire native authority',{timeout:90000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-checkpoint-role-')),store=createStore(path.join(root,'records'));let jobs,freshJobs,importer;
 jobs=new PhotoGraphJobs({createEngine:()=>new ScratchPhotoEngine({jobs,binary,root,timeout:30000})});
 const files=new NativeFiles({engine:jobs.engine,root,store,jobs,fontRoot}),archive=new NativeProjectArchive({engine:jobs.engine,root,store,jobs,fontRoot});
 try{
  const small=path.join(root,'small.pcraft'),psd=path.join(root,'wrong-role.psd'),disguised=path.join(root,'wrong-role.pcraft');
  await jobs.within(async()=>{
   const previous=await jobs.engine.request('session.list'),owner=fileDocumentOwner(jobs.engine,previous),opened=await jobs.engine.request('doc.new',{width:8,height:6,depth:8,background:'white'});await confirmFileDocument(jobs.engine,owner,{...opened,index:opened.index??opened.document});
   try{await files.saveCheckpoint(small);await jobs.engine.request('doc.save',{path:psd,format:'psd'});}finally{await closeFileDocument(jobs.engine,owner);}
  });
  await fs.copyFile(psd,disguised);
  const external=await files.import(small),internal=await files.import(small,{ownedCheckpoint:true}),externalRecord=await store.read('imports',external.nativeSource.id),record=await store.read('imports',internal.nativeSource.id);
  assert.equal(externalRecord.originalRole,undefined);assert.equal(record.originalRole,'checkpoint');assert.deepEqual([record.width,record.height],[8,6]);
  await jobs.within(async()=>{
   const before=await jobs.engine.request('session.list'),sourceHash=createHash('sha256').update(await fs.readFile(disguised)).digest('hex');
   await assert.rejects(files.verifyOriginalCheckpoint({...record,original:disguised,sourceHash}),/ZIP|zip|native|manifest|project|format|header/);
   await assert.rejects(files.verifyOriginalCheckpoint({...record,width:9}),/frame|dimensions|match|metadata/);
   assert.deepEqual(await jobs.engine.request('session.list'),before);
  });
  const legacy=path.join(root,'legacy-too-large.bin'),externalLarge=path.join(root,'external-too-large.bin'),checkpointLarge=path.join(root,'checkpoint-too-large.pcraft');
  await sparse(legacy,128*1024*1024+1);await sparse(externalLarge,1024*1024*1024+1);await sparse(checkpointLarge,0x100000000);
  let requests=0;const request=jobs.engine.request;jobs.engine.request=(...args)=>{requests++;return request(...args);};
  try{
   await assert.rejects(readSourceFile(legacy),/128 MiB/);await assert.rejects(readOriginalSourceFile(externalLarge),/one GiB/);await assert.rejects(readRetainedCheckpoint(checkpointLarge,{root}),/ZIP32/);assert.equal(requests,0);
  }finally{jobs.engine.request=request;await Promise.all([legacy,externalLarge,checkpointLarge].map(file=>fs.unlink(file)));}
  const graph={nativeSource:internal.nativeSource,nativeWidth:8,nativeHeight:6},document={pages:[{objects:[{canvasPhoto:{graph}}]}]},id=randomUUID(),portable=path.join(root,'checkpoint.mqcanvas');
  await store.write('designs',id,{id,title:'Checkpoint original role',document});await exportProjectFile({archive,store,id,assetIds:[],root,target:portable});
  const freshRoot=path.join(root,'fresh-device');await fs.mkdir(freshRoot);const freshStore=createStore(path.join(freshRoot,'records'));
  freshJobs=new PhotoGraphJobs({createEngine:()=>new ScratchPhotoEngine({jobs:freshJobs,binary,root:freshRoot,timeout:30000})});
  const freshArchive=new NativeProjectArchive({engine:freshJobs.engine,root:freshRoot,store:freshStore,jobs:freshJobs,fontRoot}),restoreEntries=freshArchive.restoreEntries.bind(freshArchive);let originalAllowance;
  freshArchive.restoreEntries=(document,bundle,source)=>restoreEntries(document,bundle,{...source,copy:(file,target,remaining)=>{if(bundle.records.some(item=>item.files.original?.path===file.path))originalAllowance=remaining;return source.copy(file,target,remaining);}});
  importer=new NativeProjectImport({root:freshRoot,archive:freshArchive});const staged=await importer.stage(portable),restored=await importer.restore(staged.token,staged.manifest.document),ref=restored.document.pages[0].objects[0].canvasPhoto.graph.nativeSource,next=await freshStore.read('imports',ref.id);
  assert.notEqual(ref.id,record.id);assert.equal(next.originalRole,'checkpoint');assert.equal(next.sourceHash,record.sourceHash);assert.deepEqual([next.width,next.height,next.depth],[record.width,record.height,record.depth]);
  assert(originalAllowance>1024*1024*1024,'The real staged original transfer receives the explicit checkpoint role allowance.');
  assert.equal((await readRetainedCheckpoint(next.original,{root:freshRoot})).sourceHash,record.sourceHash);await importer.finish(staged.token,true);
  const before=(await freshStore.list('imports')).length,bad=await importer.stage(portable);importer.entry(bad.token).manifest.sidecar.records.find(item=>item.kind==='imports').files.original.sha256='0'.repeat(64);
  await assert.rejects(importer.restore(bad.token,bad.manifest.document),/verified native files|retained source hash|source bytes/);assert.equal((await freshStore.list('imports')).length,before);assert.equal(importer.pending.size,0);assert.equal(freshArchive.pending.size,0);
  assert.deepEqual((await jobs.engine.request('session.list')).documents,[]);assert.deepEqual((await freshJobs.engine.request('session.list')).documents,[]);
 }finally{
  if(importer)for(const token of [...importer.pending.keys()])await importer.finish(token,false);
  for(const controller of [freshJobs,jobs].filter(Boolean)){if(controller.recovery)await controller.recover();const pid=controller.native?.child?.pid;await controller.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');}
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');
 }
});
