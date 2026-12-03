const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{NativeProjectArchive}=require('../../src/native/project-archive.cjs');
const {encode,decode}=require('fast-png'),{createHash}=require('node:crypto');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to test portable native project backups.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-portable-')),instances=[];
 const open=async name=>{const folder=path.join(root,name),engine=new PhotoEngine({binary,root:folder}),store=createStore(path.join(folder,'records')),files=new NativeFiles({engine,root:folder,store}),renderer=new GraphRenderer({engine,root:folder,store}),archive=new NativeProjectArchive({engine,root:folder,store});const instance={folder,engine,store,files,renderer,archive};instances.push(instance);return instance;};
 try{await run({root,open});}finally{for(const {engine,archive}of instances){for(const token of [...archive.pending.keys()])await archive.finish(token,false);const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}await fs.rm(root,{recursive:true,force:true});}}
async function source(a){const bytes=Buffer.from(encode({width:32,height:24,data:new Uint8Array(32*24*4).fill(255),channels:4})),file=path.join(a.folder,'input.png');await fs.mkdir(a.folder,{recursive:true});await fs.writeFile(file,bytes);const imported=await a.files.import(file);if(imported.warnings.length)await a.files.accept(imported.nativeSource.id);return {bytes,graph:{source:'data:image/png;base64,'+imported.preview.base64,nativeSource:imported.nativeSource}};}
const doc=graph=>({pages:[{objects:[{canvasPhoto:{graph}}]}]});
test('Fresh-device native project restore retains original, masks, history and retouch sources',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('source'),b=await open('destination'),{bytes,graph}=await source(a);
 graph.pixelLayers=[{id:'paint',name:'Editable red',strokes:[{tool:'pencil',target:'pixels',points:[{x:8,y:8}],size:10,color:'#ff0000',settings:{hardness:100}}],maskEnabled:true,mask:[{tool:'brush',target:'mask',points:[{x:8,y:8}],size:2,color:'#000000',settings:{hardness:100}}]}];
 const snapshot=await a.renderer.capture({id:'source',graph,name:'Retained pixels'});graph.historySnapshots=[snapshot];
 const sampled=await a.renderer.captureSampling({id:'source',graph,target:{kind:'pixel',id:'paint'},sample:'all layers'});
 graph.pixelLayers[0].strokes.push({tool:'brush',variant:'clone',points:[{x:20,y:8}],source:{x:8,y:8},size:6,color:'#ff0000',settings:{sample:'all layers',hardness:100},sampleSource:{id:sampled.id}});
 graph.pixelLayers[0].strokes.push({tool:'brush',variant:'historyBrush',points:[{x:8,y:8}],size:2,settings:{source:'snapshot:'+snapshot.id},historySource:{kind:'snapshot',id:snapshot.id,layer:'pixel:paint'}});
 const expected=await a.renderer.render({id:'source',graph}),document=doc({...graph,nativeProject:expected.nativeProject}),bundle=await a.archive.export(document);
 assert.equal(bundle.records.length,3);assert(!JSON.stringify(bundle).includes(a.folder),'Public archive metadata must omit host paths.');
 await assert.rejects(b.renderer.render({id:'missing',graph}),/retained native import/);
 const result=await b.archive.restore(document,bundle),restored=result.document.pages[0].objects[0].canvasPhoto.graph;
 assert.notEqual(restored.nativeSource.id,graph.nativeSource.id);assert.notEqual(restored.historySnapshots[0].id,snapshot.id);assert.equal(restored.nativeProject,undefined);
 assert.equal(restored.pixelLayers[0].strokes.at(-1).settings.source,'snapshot:'+restored.historySnapshots[0].id);
 const actual=await b.renderer.render({id:'restored',graph:restored});assert.deepEqual(decode(Buffer.from(actual.base64,'base64')).data,decode(Buffer.from(expected.base64,'base64')).data);
 assert.deepEqual(await fs.readFile((await b.store.read('imports',restored.nativeSource.id)).original),bytes);
 await b.archive.finish(result.token,true);assert.equal(b.archive.pending.size,0);
 const second=await b.archive.restore(document,bundle);assert.notEqual(second.document.pages[0].objects[0].canvasPhoto.graph.nativeSource.id,restored.nativeSource.id);await b.archive.finish(second.token,false);assert(await b.store.read('imports',restored.nativeSource.id));
 // The restored project remains independent after all source-device files disappear.
 await fs.rm(a.folder,{recursive:true,force:true});await b.renderer.render({id:'restored-again',graph:restored});
}));
test('Native backup validates missing files, hashes, paths, layer identities and rolls back partial restores',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('source'),b=await open('destination'),{graph}=await source(a),document=doc(graph),bundle=await a.archive.export(document);
 for(const mutate of [x=>delete x.entries[Object.keys(x.entries)[0]],x=>x.records[0].files.checkpoint.path='../outside.pcraft',x=>x.records[0].record.layers[0].id=999999,x=>x.records[0].record.sourceHash='0'.repeat(64),x=>x.entries['native/unowned']='AA==',x=>{const f=x.records[0].files.checkpoint,bytes=Buffer.from('not a native checkpoint');x.entries[f.path]=bytes.toString('base64');f.sha256=createHash('sha256').update(bytes).digest('hex');}]){
  const bad=structuredClone(bundle);mutate(bad);await assert.rejects(b.archive.restore(document,bad));assert.deepEqual(await b.store.list('imports'),[]);assert.deepEqual(await fs.readdir(path.join(b.folder,'archive-staging')).catch(error=>{if(error.code==='ENOENT')return [];throw error;}),[]);
 }
 const restored=await b.archive.restore(document,bundle);assert.equal((await b.store.list('imports')).length,1);await b.archive.finish(restored.token,false);assert.deepEqual(await b.store.list('imports'),[]);assert.deepEqual(await fs.readdir(path.join(b.folder,'imports')),[]);
 const original=(await a.store.list('imports'))[0];await fs.rm(original.checkpoint);await assert.rejects(a.archive.export(document),/ENOENT/);
}));
test('Projects without native refs and nested component snapshots restore without stale cache identities',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('source'),b=await open('destination'),{graph}=await source(a),document={pages:[{objects:[{canvasComponent:{base:{objects:[{canvasPhoto:{graph}}]}}}]}]},bundle=await a.archive.export(document),result=await b.archive.restore(document,bundle);
 assert.notEqual(result.document.pages[0].objects[0].canvasComponent.base.objects[0].canvasPhoto.graph.nativeSource.id,graph.nativeSource.id);await b.archive.finish(result.token,true);
 const empty={pages:[{objects:[]}]},exported=await a.archive.export(empty),restored=await b.archive.restore(empty,exported);assert.deepEqual(restored.document,empty);await b.archive.finish(restored.token,true);
}));

test('Partial native record write failure removes only owned restore files and preserves existing projects',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('source'),b=await open('destination'),{graph}=await source(a);
 graph.historySnapshots=[await a.renderer.capture({id:'source',graph,name:'Before failure'})];
 const document=doc(graph),bundle=await a.archive.export(document),existing=await b.archive.restore(document,bundle);await b.archive.finish(existing.token,true);
 const retained=await b.store.list('imports'),history=await b.store.list('history'),write=b.store.write;let writes=0;
 b.store.write=(...args)=>{if(++writes===2)throw Error('Synthetic destination write failure');return write(...args);};
 await assert.rejects(b.archive.restore(document,bundle),/Synthetic destination write failure/);b.store.write=write;
 assert.deepEqual(await b.store.list('imports'),retained);assert.deepEqual(await b.store.list('history'),history);assert.equal(b.archive.pending.size,0);
 assert.deepEqual((await fs.readdir(path.join(b.folder,'imports'))).sort(),retained.map(r=>r.id).sort());
 assert.deepEqual((await fs.readdir(path.join(b.folder,'history'))).sort(),history.map(r=>r.id+'.pcraft').sort());
}));

test('Filtered all-layer retouch sources remain portable when filters wrap their old target IDs',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('source'),b=await open('destination'),{graph}=await source(a);
 graph.pixelLayers=[{id:'paint',name:'Retouch target',strokes:[{tool:'pencil',points:[{x:8,y:8}],size:10,color:'#ff0000',settings:{hardness:100}}]}];
 graph.operations=[{label:'Gaussian blur',settings:{radius:1}}];
 const sampled=await a.renderer.captureSampling({id:'filtered-retouch',graph,target:{kind:'pixel',id:'paint'},sample:'all layers'});
 graph.pixelLayers[0].strokes.push({tool:'brush',variant:'clone',points:[{x:20,y:8}],source:{x:8,y:8},size:6,color:'#ff0000',settings:{sample:'all layers',hardness:100},sampleSource:{id:sampled.id}});
 const expected=await a.renderer.render({id:'filtered-before',graph}),document=doc(graph),bundle=await a.archive.export(document),restored=await b.archive.restore(document,bundle);
 const actual=await b.renderer.render({id:'filtered-after',graph:restored.document.pages[0].objects[0].canvasPhoto.graph});assert.deepEqual(decode(Buffer.from(actual.base64,'base64')).data,decode(Buffer.from(expected.base64,'base64')).data);await b.archive.finish(restored.token,true);
 const invalidHistory=structuredClone(bundle);invalidHistory.records.find(r=>r.kind==='history').record.kind='history';await assert.rejects(b.archive.restore(document,invalidHistory),/missing a retained layer identity/);
 const current=await a.renderer.captureSampling({id:'filtered-current',graph,target:{kind:'pixel',id:'paint'},sample:'current and below'}),currentGraph=structuredClone(graph);currentGraph.pixelLayers[0].strokes.at(-1).sampleSource={id:current.id};currentGraph.pixelLayers[0].strokes.at(-1).settings.sample='current and below';const currentDoc=doc(currentGraph),invalidCurrent=await a.archive.export(currentDoc);invalidCurrent.records.find(r=>r.kind==='history').record.layers['pixel:paint']=999999;await assert.rejects(b.archive.restore(currentDoc,invalidCurrent),/missing a retained layer identity/);
}));

test('Removal originals retain their independent native/history sources through fresh-device backups',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('source'),b=await open('destination'),{graph}=await source(a),original=structuredClone(graph);original.nativeProject={id:'old-cache',revision:'old'};original.historySnapshots=[await a.renderer.capture({id:'before-removal',graph:original,name:'Before removal'})];
 const replacement=await source(a);replacement.graph.modelOriginalGraph=original;const document=doc(replacement.graph),bundle=await a.archive.export(document),restored=await b.archive.restore(document,bundle),next=restored.document.pages[0].objects[0].canvasPhoto.graph;
 assert.notEqual(next.nativeSource.id,replacement.graph.nativeSource.id);assert.notEqual(next.modelOriginalGraph.nativeSource.id,original.nativeSource.id);assert.notEqual(next.modelOriginalGraph.historySnapshots[0].id,original.historySnapshots[0].id);assert.equal(next.modelOriginalGraph.nativeProject,undefined);
 await b.archive.finish(restored.token,true);await fs.rm(a.folder,{recursive:true,force:true});await b.renderer.render({id:'restored-before-removal',graph:next.modelOriginalGraph});assert.equal((await b.store.list('imports')).length,2);
}));
