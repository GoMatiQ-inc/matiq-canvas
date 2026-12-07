const test=require('node:test'),assert=require('node:assert/strict');
const {subtreeMetadata,subtreeReference,subtreeMemberKey,subtreeCopyMapping}=require('../src/photo-subtree-copy.mjs');
const member=(key,parent,kind,depth)=>({key,parent,kind,depth,name:key,visible:true,opacity:.5,locked:false,blend:'normal',hasMask:true,hasVectorMask:false,maskEnabled:true,maskLinked:false,bounds:[0,0,20,10]});
function action(){return {kind:'duplicate',layer:1,name:'copy',nativeCopySource:{id:'11111111-1111-4111-8111-111111111111',layer:'native:1',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),contextHash:'c'.repeat(64)},members:[{source:1,id:-1},{source:2,id:-2}],generatedMembers:[{source:'vector:title',id:-3}],copyMetadata:{version:1,root:'native:1',members:[member('native:1',null,'Group',0),member('native:2','native:1','Smart Object',1),member('vector:title','native:1','Type',1)]}};}
test('Copied subtree declares one unique stable editable identity for every source member',()=>{
 const a=action(),before=JSON.stringify(a);assert.equal(subtreeCopyMapping(a).get('vector:title'),-3);assert.equal(JSON.stringify(a),before);
 for(const mutate of [a=>a.generatedMembers.pop(),a=>a.generatedMembers[0].id=-2,a=>a.members[1].source=1,a=>a.members[0].path='/outside',a=>a.copyMetadata.members[2].parent='native:404',a=>a.copyMetadata.members[2].kind='constructor',a=>a.nativeCopySource.checkpointHash=[],a=>a.copyMetadata.root='native:2']){
  const malformed=action();mutate(malformed);assert.throws(()=>subtreeCopyMapping(malformed));assert.equal(JSON.stringify(a),before);
 }
});
test('Subtree source identities reject ambiguous keys and external authority',()=>{
 for(const key of ['native:-0','native:1.0','vector:x:part:-1','constructor:x','vector:x:part:'+Array(66).fill('0').join(':'),'pixel:x\0'])assert.throws(()=>subtreeMemberKey(key));
 const a=action();assert.deepEqual(subtreeMemberKey('vector:x:part:0:2'),{kind:'vector',id:'x',path:[0,2]});assert.throws(()=>subtreeReference({...a.nativeCopySource,path:'/outside'}));
 assert.throws(()=>subtreeMetadata({...a.copyMetadata,members:[...a.copyMetadata.members,a.copyMetadata.members[1]]}));
});
