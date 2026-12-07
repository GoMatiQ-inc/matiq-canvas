const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {subtreeContext,checkpointHash}=require('../../src/native/subtree-context.cjs');
test('Copy context binds raw referenced prefix, portable resource identity and original bytes',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-subtree-context-'));
 try{
  await fs.mkdir(path.join(root,'history'));const checkpoint=path.join(root,'history','a.pcraft');await fs.writeFile(checkpoint,'owned checkpoint');
  const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',hash='a'.repeat(64);
  const record={kind:'history',sourceHash:hash,checkpoint},store={read:async(kind,id)=>[a,b].includes(id)?record:null};
  const graph={replay:{version:1,sourceHash:hash,initialTarget:null,initial:{pixelLayers:[{id:'p',nativeLayerSource:{id:a,layer:'result'},settings:{source:'snapshot:'+a}}]},events:[{id:'e1',kind:'props',target:{kind:'pixel',id:'p'},payload:'p1'}],payloads:{p1:{opacity:.5}}}};
  const options={root,store,graph,sourceHash:hash,target:'native:1'},first=await subtreeContext(options);
  graph.replay.initial.pixelLayers[0].nativeLayerSource.id=b;graph.replay.initial.pixelLayers[0].settings.source='snapshot:'+b;graph.replay.initial.pixelLayers[0].nativeLayerSource.preview='data:image/png;base64,aA==';
  graph.localTypeFaces=[{hash:'b'.repeat(64),base64:'ignored',name:'later font'}];graph.brushAssets=[{hash:'c'.repeat(64),source:'later brush'}];
  assert.equal(await subtreeContext(options),first);
  graph.replay.events.push({id:'e2',kind:'sourceRevision',target:{kind:'vector',id:'v'},payload:'p2'});graph.replay.payloads.p2={origin:'initial',patch:{text:'later'}};
  assert.equal(await subtreeContext({...options,eventCount:1}),first);assert.notEqual(await subtreeContext(options),first);
  await fs.writeFile(checkpoint,'changed checkpoint');assert.notEqual(await subtreeContext({...options,eventCount:1}),first);
  await assert.rejects(checkpointHash(root,checkpoint,createHash('sha256').update('owned checkpoint').digest('hex')),/changed/);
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
