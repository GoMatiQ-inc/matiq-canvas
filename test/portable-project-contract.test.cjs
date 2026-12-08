const {test}=require('node:test'),assert=require('node:assert/strict'),{matchesProject}=require('./fixtures/portable-project.cjs');
test('Portable backup matching distinguishes documents without IDs and preserves unrelated backups',()=>{
 const before={pages:[{id:'page',objects:[{id:'image',canvasPhoto:{graph:{nativeSource:{id:'source',sourceHash:'a'.repeat(64)}}}}]}],optional:undefined},document=JSON.parse(JSON.stringify(before)),current={title:'Current project',document},otherTitle={title:'Other project',document:structuredClone(document)},oldRevision=structuredClone(current);oldRevision.document.pages[0].objects[0].canvasPhoto.graph.nativeSource.id='other-source';
 const candidates=[otherTitle,oldRevision,current],snapshot=structuredClone(candidates);assert.equal(before.id,undefined);
 assert.deepEqual(candidates.filter(item=>matchesProject(item,before,'Current project')),[current]);assert.deepEqual(candidates,snapshot);
 assert.equal(matchesProject(otherTitle,before,'Current project'),false);assert.equal(matchesProject(oldRevision,before,'Current project'),false);assert.equal(matchesProject(current,before,'Current project'),true);
});
