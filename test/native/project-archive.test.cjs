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

test('Desktop file-backed export restores through the existing portable format without reading native payloads into base64',{timeout:30000},()=>fixture(async({root,open})=>{
 const {exportProjectFile}=require('../../src/native/project-file.cjs'),{unzipSync}=require('fflate');
 const a=await open('stream-source'),b=await open('stream-destination'),{graph,bytes}=await source(a),document=doc(graph);
 const id=require('node:crypto').randomUUID(),assetId=require('node:crypto').randomUUID(),target=path.join(root,'saved.mqcanvas');
 document.pages[0].objects.push({type:'image',src:'idb://'+assetId});
 await a.store.write('designs',id,{id,title:'Portable streaming',document});
 await a.store.write('assets',assetId,{id:assetId,name:'Reference.png',mime:'image/png',width:32,height:24,blob:{encoding:'base64',data:bytes.toString('base64'),size:bytes.length}});
 const read=fs.readFile,native=await a.store.read('imports',graph.nativeSource.id);
 fs.readFile=async(file,...args)=>{assert(![native.original,native.checkpoint].includes(file),'Stream native payloads instead of reading the complete file.');return read(file,...args);};
 try{assert.deepEqual(await exportProjectFile({archive:a.archive,store:a.store,id,assetIds:[assetId],root:a.folder,target}),{saved:true});}finally{fs.readFile=read;}
 const entries=unzipSync(await fs.readFile(target)),manifest=JSON.parse(Buffer.from(entries['project.json']).toString());
 assert.equal(manifest.version,2);assert.equal(manifest.title,'Portable streaming');assert.deepEqual(Buffer.from(entries['assets/'+assetId]),bytes);assert(!JSON.stringify(manifest).includes(a.folder));
 const bundle={...manifest.sidecar,entries:Object.fromEntries(Object.entries(entries).filter(([name])=>name.startsWith('native/')).map(([name,data])=>[name,Buffer.from(data).toString('base64')]))};
 const restored=await b.archive.restore(manifest.document,bundle);await b.archive.finish(restored.token,true);
 const output=await b.renderer.render({id:'stream-restored',graph:restored.document.pages[0].objects[0].canvasPhoto.graph});assert.deepEqual(decode(Buffer.from(output.base64,'base64')).data,decode(bytes).data);
 assert.deepEqual(await fs.readdir(path.join(a.folder,'archive-exports')),[]);
 await fs.writeFile(native.original,Buffer.from('changed original'));await assert.rejects(exportProjectFile({archive:a.archive,store:a.store,id,assetIds:[assetId],root:a.folder,target}),{message:'The local source or retained original has changed. Preserve its snapshot and retry after saving the source.'});
 assert.deepEqual(unzipSync(await fs.readFile(target))['project.json'],entries['project.json'],'A failed backup preserves the complete destination.');
 assert.deepEqual(await fs.readdir(path.join(a.folder,'archive-exports')),[]);
}));

test('File-backed backup retains exact owned descriptors and staging until failed cleanup can retry',{timeout:20000},()=>fixture(async({root,open})=>{
 const {exportProjectFile}=require('../../src/native/project-file.cjs');
 for(const kind of ['close','remove']){
  const a=await open('export-recovery-'+kind),id=require('node:crypto').randomUUID(),target=path.join(root,kind+'.mqcanvas'),recovery=new Map();
  await a.store.write('designs',id,{id,title:'Recovery',document:{pages:[{objects:[]}]}});
  const openFile=fs.open,remove=fs.rm;let blocked=true,held;
  fs.open=async(file,...args)=>{const handle=await openFile(file,...args);if(String(file).includes('/archive-exports/')&&args[0]==='wx'){held=handle;const close=handle.close.bind(handle);handle.close=async()=>{if(kind==='close'&&blocked)throw Error('Synthetic owned archive descriptor close fault');return close();};}return handle;};
  fs.rm=async(file,...args)=>{if(kind==='remove'&&blocked&&String(file).startsWith(path.join(a.folder,'archive-exports')+path.sep))throw Error('Synthetic owned archive staging removal fault');return remove(file,...args);};
  try{
   await assert.rejects(exportProjectFile({archive:a.archive,store:a.store,id,assetIds:[],root:a.folder,target,recovery}),/cleanup|staging removal/);assert.equal(recovery.size,1);assert.equal((await fs.readdir(path.join(a.folder,'archive-exports'))).length,1);
   if(kind==='close'){assert.notEqual(held.fd,-1);await assert.rejects(fs.stat(target),{code:'ENOENT'});}else{assert.equal(held.fd,-1);assert((await fs.stat(target)).size>0);}
   blocked=false;assert.deepEqual(await exportProjectFile({archive:a.archive,store:a.store,id,assetIds:[],root:a.folder,target,recovery}),{saved:true});assert.equal(recovery.size,0);assert.equal(held.fd,-1);assert.deepEqual(await fs.readdir(path.join(a.folder,'archive-exports')),[]);
  }finally{blocked=false;fs.open=openFile;fs.rm=remove;for(const cleanup of recovery.values())await cleanup();}
 }
}));

test('Import checkpoint witnesses survive portable restore and refuse altered saved bytes',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('witness-source'),b=await open('witness-destination'),{graph}=await source(a),document=doc(graph),record=await a.store.read('imports',graph.nativeSource.id);
 const bytes=await fs.readFile(record.checkpoint),checkpointHash=createHash('sha256').update(bytes).digest('hex');
 await a.store.write('imports',record.id,{...record,checkpointHash});
 const bundle=await a.archive.export(document);
 assert.equal(bundle.records[0].record.checkpointHash,checkpointHash);
 const restored=await b.archive.restore(document,bundle),next=await b.store.read('imports',restored.document.pages[0].objects[0].canvasPhoto.graph.nativeSource.id);
 assert.equal(next.checkpointHash,checkpointHash);
 assert.equal(createHash('sha256').update(await fs.readFile(next.checkpoint)).digest('hex'),checkpointHash);
 await b.archive.finish(restored.token,false);
 for(const mutate of [bad=>bad.records[0].record.checkpointHash='invalid',bad=>bad.records[0].record.checkpointHash='0'.repeat(64)]){
  const bad=structuredClone(bundle);mutate(bad);await assert.rejects(b.archive.restore(document,bad),/checkpoint.*hash|hash.*checkpoint/i);
  assert.deepEqual(await b.store.list('imports'),[]);assert.equal(b.archive.pending.size,0);
 }
 await fs.writeFile(record.checkpoint,Buffer.concat([bytes,Buffer.from('changed checkpoint')]));
 await assert.rejects(a.archive.export(document),{message:'The local source or retained original has changed. Preserve its snapshot and retry after saving the source.'});
 assert.deepEqual(await fs.readFile(record.checkpoint),Buffer.concat([bytes,Buffer.from('changed checkpoint')]),'A refused backup preserves altered source bytes for recovery.');
 await fs.writeFile(record.checkpoint,bytes);
}));
test('Legacy import restore preserves an absent checkpoint witness instead of adopting bytes',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('legacy-source'),b=await open('legacy-destination'),{graph}=await source(a),record=await a.store.read('imports',graph.nativeSource.id);
 delete record.checkpointHash;await a.store.write('imports',record.id,record);
 const document=doc(graph),bundle=await a.archive.export(document),restored=await b.archive.restore(document,bundle),next=await b.store.read('imports',restored.document.pages[0].objects[0].canvasPhoto.graph.nativeSource.id);
 assert.equal(Object.hasOwn(next,'checkpointHash'),false);
 await b.archive.finish(restored.token,true);
}));

test('Clipping repair derives a new checkpoint witness only after archived bytes verify',{timeout:30000},()=>fixture(async({open})=>{
 const a=await open('clipping-source'),b=await open('clipping-destination');
 await a.engine.request('doc.new',{width:64,height:48,background:'white'});
 const curve={subpaths:[{closed:true,op:'combine',knots:[{anchor:[8,8],in:[8,8],out:[8,8],smooth:false},{anchor:[40,8],in:[40,8],out:[40,8],smooth:false},{anchor:[24,40],in:[24,40],out:[24,40],smooth:false}]}],fillRule:'nonzero',inverted:false};
 await a.engine.request('canvas.syncSavedPaths',{expectedNames:[],paths:[{name:'Clipping',path:curve}]});
 await a.engine.request('engine.execute',{command:'path.clippingPath.set',params:{name:'Clipping',flatness:2.5}});
 await a.engine.request('canvas.clippingMetadata',{action:'prepare-psd'});
 const original=path.join(a.folder,'clipping.psd');await a.engine.request('doc.save',{path:original,format:'psd'});await a.engine.request('doc.close');
 const imported=await a.files.import(original);if(imported.warnings.length)await a.files.accept(imported.nativeSource.id);
 const record=await a.store.read('imports',imported.nativeSource.id),opened=await a.engine.request('doc.open',{path:record.checkpoint});
 await a.engine.request('engine.execute',{command:'path.clippingPath.set',params:{name:'Clipping',flatness:7.25}});
 await a.engine.request('doc.save',{path:record.checkpoint,format:'pcraft'});await a.engine.request('doc.close',{index:opened.index});
 const archivedHash=createHash('sha256').update(await fs.readFile(record.checkpoint)).digest('hex'),document=doc({nativeSource:imported.nativeSource});
 for(const witnessed of [true,false]){
  const stored={...record};if(witnessed)stored.checkpointHash=archivedHash;else delete stored.checkpointHash;await a.store.write('imports',record.id,stored);
  const bundle=await a.archive.export(document),restored=await b.archive.restore(document,bundle),next=await b.store.read('imports',restored.document.pages[0].objects[0].canvasPhoto.graph.nativeSource.id);
  const repairedHash=createHash('sha256').update(await fs.readFile(next.checkpoint)).digest('hex');
  assert.notEqual(repairedHash,archivedHash,'The fixture exercises an actual native clipping repair and checkpoint save.');
  if(witnessed)assert.equal(next.checkpointHash,repairedHash);else assert.equal(Object.hasOwn(next,'checkpointHash'),false);
  const check=await b.engine.request('doc.open',{path:next.checkpoint});try{assert.equal((await b.engine.request('canvas.savedPaths',{includeGeometry:false})).clippingPath.flatness,2.5);}finally{await b.engine.request('doc.close',{index:check.index});}
  await b.archive.finish(restored.token,false);
 }
 assert.equal(createHash('sha256').update(await fs.readFile(record.checkpoint)).digest('hex'),archivedHash,'Restore never repairs the source device checkpoint.');
}));

test('Portable managed images preserve native-verified working profiles without trusting forged metadata',{timeout:30000},()=>fixture(async({open})=>{
 const {DesignRaster}=require('../../src/native/design-raster.cjs'),a=await open('profile-source'),b=await open('profile-destination');
 await fs.mkdir(a.folder,{recursive:true});const input=path.join(a.folder,'profile.png'),data=new Uint8Array(12*10*4);for(let at=0;at<data.length;at+=4)data.set([100,110,135,128],at);await fs.writeFile(input,encode({width:12,height:10,channels:4,data}));
 const opened=await a.engine.request('doc.open',{path:input});
 await a.engine.request('canvas.convertRgbProfile',{profile:'display-p3',depth:16,intent:'relative',bpc:true});
 const file=path.join(a.folder,'source-p3.pcraft');await a.engine.request('doc.save',{path:file,format:'pcraft'});await a.engine.request('doc.close',{index:opened.index});
 const imported=await a.files.import(file);if(imported.warnings.length)await a.files.accept(imported.nativeSource.id);
 const managed={nativeSource:imported.nativeSource,operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'Display P3',depth:'16-bit',intent:'relative colorimetric'}}]},document=doc(managed),bundle=await a.archive.export(document);
 assert.equal(bundle.records[0].record.workingProfile,'display-p3');
 for(const value of ['unproved','srgb']){const bad=structuredClone(bundle);bad.records[0].record.workingProfile=value;await assert.rejects(b.archive.restore(document,bad),/working profile/i);assert.deepEqual(await b.store.list('imports'),[]);}
 const restored=await b.archive.restore(document,bundle),nextGraph=restored.document.pages[0].objects[0].canvasPhoto.graph,next=await b.store.read('imports',nextGraph.nativeSource.id);assert.equal(next.workingProfile,'display-p3');
 const before=new DesignRaster({binary,root:path.join(a.folder,'jobs'),renderer:a.renderer,store:a.store}),after=new DesignRaster({binary,root:path.join(b.folder,'jobs'),renderer:b.renderer,store:b.store});
 try{
  const scene=source=>({width:40,height:32,background:'#a060c0',fonts:[],objects:[{kind:'image',graph:source,matrix:[1,0,0,1,4,4],opacity:.65,blend:'multiply'}]});
  const expected=await before.render(require('node:crypto').randomUUID(),scene(managed),{imageSources:[0],imagePlacementSources:[0]}),actual=await after.render(require('node:crypto').randomUUID(),scene(nextGraph),{imageSources:[0],imagePlacementSources:[0]});
  assert.equal(actual.imageFields[0].sourceColor.originalProfile,'display-p3');assert.equal(actual.imageFields[0].sourceColor.originalDepth,16);assert.deepEqual(actual.imageFields[0].sourceColor,expected.imageFields[0].sourceColor);assert.equal(actual.base64,expected.base64);assert.equal(actual.imageFields[0].base64,expected.imageFields[0].base64);
 }finally{await before.dispose();await after.dispose();}
 await b.archive.finish(restored.token,true);
 const legacy=structuredClone(bundle);delete legacy.records[0].record.workingProfile;const old=await b.archive.restore(document,legacy),oldRecord=await b.store.read('imports',old.document.pages[0].objects[0].canvasPhoto.graph.nativeSource.id);assert.equal(oldRecord.workingProfile,'display-p3','Observe the actual native checkpoint profile for older backups; do not trust absent metadata.');await b.archive.finish(old.token,false);
}));
