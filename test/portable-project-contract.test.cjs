const {test}=require('node:test'),assert=require('node:assert/strict'),{matchesProject}=require('./fixtures/portable-project.cjs');
test('Portable backup matching distinguishes documents without IDs and preserves unrelated backups',()=>{
 const before={pages:[{id:'page',objects:[{id:'image',canvasPhoto:{graph:{nativeSource:{id:'source',sourceHash:'a'.repeat(64)}}}}]}],optional:undefined},document=JSON.parse(JSON.stringify(before)),current={title:'Current project',document},otherTitle={title:'Other project',document:structuredClone(document)},oldRevision=structuredClone(current);oldRevision.document.pages[0].objects[0].canvasPhoto.graph.nativeSource.id='other-source';
 const candidates=[otherTitle,oldRevision,current],snapshot=structuredClone(candidates);assert.equal(before.id,undefined);
 assert.deepEqual(candidates.filter(item=>matchesProject(item,before,'Current project')),[current]);assert.deepEqual(candidates,snapshot);
 assert.equal(matchesProject(otherTitle,before,'Current project'),false);assert.equal(matchesProject(oldRevision,before,'Current project'),false);assert.equal(matchesProject(current,before,'Current project'),true);
});

test('Both filter portable imports choose the complete current document among unrelated backups',async()=>{
 const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{zipSync,strToU8}=require('fflate'),{readFileSync}=require('node:fs'),fixture=readFileSync(process.env.CANVAS_FILTER_BACKUP_FIXTURE_SOURCE||require.resolve('./fixtures/filter-targets.cjs'),'utf8'),root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-filter-backup-contract-'));
 const doc={pages:[{id:'page',objects:[{id:'image',canvasPhoto:{graph:{source:'current-source',operations:[{settings:{fit:'tile',edges:'wrap'}}]}}}]}]},title='Current filter project',current={title,document:doc},wrong=structuredClone(current);wrong.document.pages[0].objects[0].canvasPhoto.graph.source='different-native-pixels';
 const bytes=zipSync({'project.json':strToU8(JSON.stringify(current))});
 try{
  await fs.writeFile(path.join(root,'a-current.mqcanvas'),bytes);await fs.writeFile(path.join(root,'z-unrelated.mqcanvas'),zipSync({'project.json':strToU8(JSON.stringify(wrong))}));
  const page={evaluate:async fn=>require('node:vm').runInNewContext('('+fn.toString()+')()',{window:{canvasDesign:{getDocument:()=>structuredClone(doc),getTitle:()=>title,backup:async()=>{}}}})};
  let start=0,count=0;
  while((start=fixture.indexOf('const doc=await page.evaluate(()=>window.canvasDesign.getDocument());',start))>=0){
   const end=fixture.indexOf('await page.evaluate(async bytes=>',start);assert(end>start);const code=fixture.slice(start,end),archive=await Function('page','folder','fs','path','assert','require','matchesProject','return (async()=>{'+code+'return archive;})()')(page,root,fs,path,assert,require,matchesProject);
   assert.deepEqual(archive,Buffer.from(bytes),'Select the exact current backup even when another project sorts last and both document IDs are undefined.');count++;start=end;
  }
  assert.equal(count,2,'Exercise both shared filter archive selectors.');
 }finally{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
});
