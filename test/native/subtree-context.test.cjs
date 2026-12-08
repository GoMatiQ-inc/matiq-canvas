const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {subtreeContext,checkpointHash}=require('../../src/native/subtree-context.cjs');
const {createStore}=require('../../src/native/store.cjs');
test('Copy context binds raw referenced prefix, portable resource identity and original bytes',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-subtree-context-'));
 try{
  const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',hash='a'.repeat(64);
  await fs.mkdir(path.join(root,'history'));const checkpoint=path.join(root,'history',a+'.pcraft'),portable=path.join(root,'history',b+'.pcraft');await fs.writeFile(checkpoint,'owned checkpoint');await fs.copyFile(checkpoint,portable);
  const record={kind:'history',sourceHash:hash,checkpoint},store=createStore(path.join(root,'records'));await store.write('history',a,{...record,id:a});await store.write('history',b,{...record,id:b,checkpoint:portable});
  const graph={replay:{version:1,sourceHash:hash,initialTarget:null,initial:{pixelLayers:[{id:'p',nativeLayerSource:{id:a,layer:'result'},settings:{source:'snapshot:'+a}}]},events:[{id:'e1',kind:'props',target:{kind:'pixel',id:'p'},payload:'p1'}],payloads:{p1:{opacity:.5}}}};
  const options={root,store,graph,sourceHash:hash,target:'native:1'},first=await subtreeContext(options);
  graph.replay.initial.pixelLayers[0].nativeLayerSource.id=b;graph.replay.initial.pixelLayers[0].settings.source='snapshot:'+b;graph.replay.initial.pixelLayers[0].nativeLayerSource.preview='data:image/png;base64,aA==';
  graph.localTypeFaces=[{hash:'b'.repeat(64),base64:'ignored',name:'later font'}];graph.brushAssets=[{hash:'c'.repeat(64),source:'later brush'}];
  assert.equal(await subtreeContext(options),first);
  graph.replay.events.push({id:'e2',kind:'sourceRevision',target:{kind:'vector',id:'v'},payload:'p2'});graph.replay.payloads.p2={origin:'initial',patch:{text:'later'}};
  assert.equal(await subtreeContext({...options,eventCount:1}),first);assert.notEqual(await subtreeContext(options),first);
  await fs.writeFile(portable,'changed checkpoint');assert.notEqual(await subtreeContext({...options,eventCount:1}),first);
  await assert.rejects(checkpointHash(root,portable,createHash('sha256').update('owned checkpoint').digest('hex')),/changed/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
test('Copy context refuses missing resources, external checkpoints and unbound referenced font bytes',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-subtree-context-'));
 try{
  await fs.mkdir(path.join(root,'history'));const checkpoint=path.join(root,'outside');await fs.writeFile(checkpoint,'outside');
  await assert.rejects(checkpointHash(root,checkpoint),/owned/);
  const hash='a'.repeat(64),graph={replay:{sourceHash:hash,initialTarget:null,initial:{vectorLayers:[{font:'local:'+hash}]},events:[],payloads:{}}};
  await assert.rejects(subtreeContext({root,store:{},graph,sourceHash:hash,target:'native:1'}),/Restore each font/);
  graph.localTypeFaces=[{hash,base64:Buffer.from('changed').toString('base64')}];
  await assert.rejects(subtreeContext({root,store:{},graph,sourceHash:hash,target:'native:1'}),/matching original font/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});

test('Owned checkpoint hashing streams above the original-file limit and refuses leaf or history-directory substitution',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-subtree-checkpoint-bound-')),history=path.join(root,'history'),checkpoint=path.join(history,'large.pcraft'),size=128*1024*1024+65536;
 try{
  await fs.mkdir(history);const handle=await fs.open(checkpoint,'wx');await handle.truncate(size);await handle.close();const bytes=Buffer.alloc(65536),expected=createHash('sha256');for(let offset=0;offset<size;offset+=bytes.length)expected.update(bytes);
  const before=await fs.stat(checkpoint,{bigint:true});assert.equal(await checkpointHash(root,checkpoint),expected.digest('hex'));
  const link=path.join(history,'linked.pcraft');await fs.symlink(checkpoint,link);await assert.rejects(checkpointHash(root,link),/regular checkpoint|named.*checkpoint/);await fs.unlink(link);
  const after=await fs.stat(checkpoint,{bigint:true});for(const key of ['dev','ino','size','mtimeNs','ctimeNs','nlink'])assert.equal(after[key],before[key]);
  const moved=path.join(root,'actual-history');await fs.rename(history,moved);await fs.symlink(moved,history);await assert.rejects(checkpointHash(root,path.join(history,'large.pcraft')),/history|directory|nonsymlink/);
 }finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');}
});
