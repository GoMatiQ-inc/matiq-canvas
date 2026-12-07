const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm'),fs=require('node:fs'),ts=require('typescript');
const root=path.resolve(__dirname,'..'),base=path.join(root,'vendor/doory/frontend/src'),cache=new Map(),context=vm.createContext({location:{search:'?mode=standalone'},URLSearchParams,Blob,crypto:require('node:crypto').webcrypto,Date,console,TextEncoder,TextDecoder,Uint8Array,ArrayBuffer,DOMException,setTimeout,clearTimeout});
function load(file){
 if(cache.has(file))return cache.get(file).exports;
 const result={exports:{}};cache.set(file,result);
 const source=ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 const scopedRequire=name=>{if(!name.startsWith('.')&&!name.startsWith('@/'))return require(name);const target=name.startsWith('@/')?path.join(base,name.slice(2)):path.resolve(path.dirname(file),name);return load(fs.existsSync(target+'.ts')?target+'.ts':target);};
 vm.runInContext('(function(require,module,exports){'+source+'\n})',context,{filename:file})(scopedRequire,result,result.exports);return result.exports;
}
const moduleResult={exports:{...load(path.join(base,'lib/local/projectArchive.ts')),...load(path.join(base,'lib/local/repository.ts')),...load(path.join(base,'lib/local/store.ts')),...load(path.join(base,'lib/document.ts'))}};
const {LocalRepository,createMemoryStore,createBlankDocument,collectLocalAssetIds,restoreLocalProjectManifest,exportLocalProject,importLocalProject}=moduleResult.exports;
const id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function fixture(){const store=createMemoryStore(),repository=new LocalRepository(async()=>({store,mode:'indexeddb'})),document=createBlankDocument(100,80);document.pages[0].objects=[{type:'image',id:'photo',src:'idb://'+id}];return {store,repository,manifest:{format:'doory-project',version:1,title:'Portable',document,assets:[{id,path:'assets/'+id,name:'test.png',mime:'image/png',width:1,height:1}]}};}
test('On-demand file-backed entries share document migration, fresh asset IDs and the portable browser format',async()=>{
 const {repository,manifest}=fixture(),reads=[];
 const restored=await restoreLocalProjectManifest(manifest,async name=>{reads.push(name);return Uint8Array.from([1,2,3]);},repository);
 assert.deepEqual(reads,['assets/'+id]);assert.notEqual(collectLocalAssetIds(restored.document)[0],id);assert.equal((await repository.listDesigns()).length,1);
 const archive=await exportLocalProject(restored.id,repository),target=fixture().repository,again=await importLocalProject(archive.blob,target);
 assert.equal(again.title,'Portable');assert.deepEqual(Array.from(new Uint8Array(await (await target.getAsset(collectLocalAssetIds(again.document)[0])).blob.arrayBuffer())),[1,2,3]);
});
test('Unknown design publication removes and verifies its record before native/asset cleanup',async()=>{
 const {store,repository,manifest}=fixture(),write=store.putDesign,events=[];
 store.putDesign=async record=>{await write(record);throw Error('Synthetic post-commit directory sync fault');};
 const remove=store.deleteDesign;store.deleteDesign=async id=>{events.push('delete-design');return remove(id);};
 const hooks={async restore(document){return {document,async finish(keep){assert.equal(keep,false);assert.equal((await repository.listDesigns()).length,0);events.push('native-cleanup');}};}};
 await assert.rejects(restoreLocalProjectManifest(manifest,async()=>new Uint8Array([1]),repository,hooks),/could not restore/);
 assert.deepEqual(events,['delete-design','native-cleanup']);assert.equal((await repository.listDesigns()).length,0);assert.equal((await repository.listAssets()).length,0);
});
test('Uncertain design rollback preserves native sources and assets; committed cleanup failure preserves the new project',async()=>{
 for(const fail of ['delete','finish']){
  const {store,repository,manifest}=fixture();let cleanup=0;
  if(fail==='delete'){const write=store.putDesign;store.putDesign=async record=>{await write(record);throw Error('Synthetic publication fault');};store.deleteDesign=async()=>{throw Error('Synthetic removal fault');};}
  const hooks={async restore(document){return {document,async finish(keep){cleanup++;assert.equal(keep,true);throw Error('Synthetic staging cleanup fault');}};}};
  await assert.rejects(restoreLocalProjectManifest(manifest,async()=>new Uint8Array([1]),repository,hooks),fail==='delete'?/publication needs recovery/:/restored project is saved/);
  assert.equal(cleanup,fail==='delete'?0:1);assert.equal((await repository.listDesigns()).length,1);assert.equal((await repository.listAssets()).length,1);
 }
});
