const {test}=require('node:test'),assert=require('node:assert/strict'),{duplicateImportedLayer,retainedImportedLayers}=require('../src/photo-imported-layers.mjs');
const seed=()=>({importedLayers:[{id:1,name:'Group',kind:'Group',parent:null,depth:0},{id:2,name:'Ink',kind:'Pixel',parent:1,depth:1,opacity:1,locked:false},{id:3,name:'Type',kind:'Type',parent:1,depth:1}],operations:[]});
test('Copied hierarchy snapshots properties at duplication and keeps later source changes independent',()=>{
 const graph=seed();graph.nativeLayerChanges=[{id:2,opacity:.5,locked:true,maskPresent:true,maskEnabled:false}];const action=duplicateImportedLayer(graph,1),copyInk=action.members.find(m=>m.source===2).id;graph.nativeEdits.push({kind:'props',layer:2,patch:{opacity:.2}});graph.nativeLayerChanges.find(l=>l.id===2).opacity=.2;
 const layers=retainedImportedLayers(graph);assert.equal(layers.find(l=>l.id===copyInk).opacity,.5);assert.equal(layers.find(l=>l.id===copyInk).parent,action.members[0].id);assert.equal(layers.find(l=>l.id===copyInk).maskEnabled,false);assert.equal(layers.find(l=>l.id===2).opacity,.2);
 graph.nativeEdits.push({kind:'delete',layer:1});assert.equal(retainedImportedLayers(graph).length,3);assert.deepEqual(retainedImportedLayers(null),[]);
});
test('Targeted filter/style operations clone only for copied members with independent settings',()=>{
 const graph=seed();graph.operations=[{id:'filter',target:{kind:'native',id:2},settings:{radius:2}},{id:'other',target:{kind:'pixel',id:'paint'},settings:{radius:4}}];const first=duplicateImportedLayer(graph,1);assert.equal(graph.operations.length,3);assert.equal(graph.operations[2].target.id,first.members.find(m=>m.source===2).id);graph.operations[2].settings.radius=9;assert.equal(graph.operations[0].settings.radius,2);
 const second=duplicateImportedLayer(graph,first.members[0].id);assert.equal(new Set([...first.members,...second.members].map(m=>m.id)).size,6);
});
test('Copy admission fails before editing an oversized tree or an absent source',()=>{
 const graph={importedLayers:Array.from({length:4096},(_,i)=>({id:i+1,name:'Layer',parent:null})),operations:[]},before=structuredClone(graph);assert.throws(()=>duplicateImportedLayer(graph,1),/4096/);assert.deepEqual(graph,before);assert.throws(()=>duplicateImportedLayer(seed(),99),/Select/);
});
test('Imported sibling arrangement moves complete copied subtrees and preserves parent boundaries',()=>{
 const {arrangeImportedLayer}=require('../src/photo-imported-layers.mjs'),graph=seed(),copy=duplicateImportedLayer(graph,1).members[0].id;
 assert.equal(arrangeImportedLayer(graph,copy,-1),true);assert.deepEqual(retainedImportedLayers(graph).map(l=>l.id),[1,2,3,copy,copy-1,copy-2]);
 assert.equal(arrangeImportedLayer(graph,copy,-1),false);assert.equal(arrangeImportedLayer(graph,copy,1),true);
 assert.equal(arrangeImportedLayer(graph,2,1),false);assert.equal(arrangeImportedLayer(graph,2,-1),true);assert.deepEqual(retainedImportedLayers(graph).filter(l=>l.parent===1).map(l=>l.id),[3,2]);
 graph.nativeEdits.push({kind:'props',layer:1,patch:{locked:true}});assert.throws(()=>arrangeImportedLayer(graph,2,1),/Unlock/);
});
test('Imported reparenting retains preorder/depth, rejects cycles and resolves refined ancestry from its live anchor',()=>{
 const {reparentImportedLayer,retainedPixelParent}=require('../src/photo-imported-layers.mjs'),graph=seed(),copy=duplicateImportedLayer(graph,1).members[0].id;
 graph.pixelLayers=[{id:'refined',nativePlacement:{above:{kind:'native',id:2},parent:1}},{id:'second',nativePlacement:{above:{kind:'pixel',id:'refined'},parent:1}}];
 assert.equal(reparentImportedLayer(graph,2,copy),true);let tree=retainedImportedLayers(graph);assert.equal(tree.find(l=>l.id===2).parent,copy);assert.equal(tree.find(l=>l.id===2).depth,1);assert.equal(retainedPixelParent(graph,graph.pixelLayers[1]),copy);
 assert.throws(()=>reparentImportedLayer(graph,copy,2),/group/);assert.throws(()=>reparentImportedLayer(graph,copy,copy),/itself|descendant|cycle/);
 assert.equal(reparentImportedLayer(graph,2,null),true);tree=retainedImportedLayers(graph);assert.equal(tree[0].id,2);assert.equal(tree[0].parent,null);assert.equal(tree[0].depth,0);assert.equal(retainedPixelParent(graph,graph.pixelLayers[0]),null);
 graph.nativeEdits.push({kind:'props',layer:copy,patch:{locked:true}});const before=structuredClone(graph);assert.throws(()=>reparentImportedLayer(graph,2,copy),/Unlock/);assert.deepEqual(graph,before);
 const unchanged=seed();unchanged.nativeEdits=[{kind:'reparent',layer:3,parent:1}];assert.deepEqual(retainedImportedLayers(unchanged).map(l=>l.id),[1,2,3]);
});

test('New imported groups retain subtrees and allocate identities across copying and nesting',()=>{
 const {groupImportedLayer,reparentImportedLayer}=require('../src/photo-imported-layers.mjs'),graph=seed(),first=groupImportedLayer(graph,2,'Retouch');
 let tree=retainedImportedLayers(graph);assert.equal(first.id,-1);assert.equal(graph.nativeTarget,first.id);assert.equal(tree.find(l=>l.id===2).parent,first.id);assert.equal(tree.find(l=>l.id===first.id).parent,1);assert.equal(tree.find(l=>l.id===2).depth,2);assert.equal(tree.find(l=>l.id===3).parent,1);
 const copy=duplicateImportedLayer(graph,first.id),outer=groupImportedLayer(graph,copy.members[0].id,'Nested');assert.equal(new Set([first.id,...copy.members.map(m=>m.id),outer.id]).size,4);
 reparentImportedLayer(graph,outer.id,null);tree=retainedImportedLayers(graph);assert.equal(tree.find(l=>l.id===outer.id).depth,0);assert.equal(tree.find(l=>l.id===copy.members[1].id).depth,2);assert.equal(tree.find(l=>l.id===2).parent,first.id);
 assert.deepEqual(retainedImportedLayers(JSON.parse(JSON.stringify(graph))),tree);
});
test('Grouping refuses invalid names, locked ancestors and exhausted capacity without editing',()=>{
 const {groupImportedLayer}=require('../src/photo-imported-layers.mjs');
 for(const [graph,id,name]of [[seed(),99,'Group'],[seed(),2,' '],[seed(),2,' Group'],[{...seed(),nativeLayerChanges:[{id:1,locked:true}]},2,'Group'],[{importedLayers:Array.from({length:4096},(_,i)=>({id:i+1,parent:null,depth:0}))},1,'Group']]){
  const before=structuredClone(graph);assert.throws(()=>groupImportedLayer(graph,id,name));assert.deepEqual(graph,before);
 }
});

test('Ungrouping promotes children without reordering inside, outside or chained refinements',()=>{
 const {ungroupImportedLayer}=require('../src/photo-ungroup.mjs'),{photoPlacementStack}=require('../src/photo-placement.mjs'),graph=seed();graph.importedLayers[0].blend='passThrough';graph.pixelLayers=[{id:'outside',nativePlacement:{above:{kind:'native',id:1}}},{id:'inside',nativePlacement:{above:{kind:'native',id:1},position:'into'}},{id:'below',nativePlacement:{above:{kind:'native',id:1},position:'below'}},{id:'chain',nativePlacement:{above:{kind:'pixel',id:'inside'}}}];graph.layerOrder=['pixel:outside','pixel:chain','pixel:inside','pixel:below'];
 const before=photoPlacementStack(graph).map(l=>l.key).filter(k=>k!=='native:1');ungroupImportedLayer(graph,1);assert.deepEqual(photoPlacementStack(graph).map(l=>l.key),before);assert.equal(graph.nativeTarget,2);assert(retainedImportedLayers(graph).every(l=>l.parent===null&&l.depth===0));assert.equal(graph.pixelLayers.find(l=>l.id==='inside').nativePlacement.above.id,2);assert.equal(graph.pixelLayers.find(l=>l.id==='below').nativePlacement.above.id,3);
});
test('Ungrouping refuses retained group appearance, empty groups and locks before editing',()=>{
 const {ungroupImportedLayer}=require('../src/photo-ungroup.mjs');
 for(const patch of [{opacity:.5},{visible:false},{blend:'normal'},{hasMask:true},{hasVectorMask:true},{locked:true}]){const graph=seed();Object.assign(graph.importedLayers[0],{blend:'passThrough',...patch});const before=structuredClone(graph);assert.throws(()=>ungroupImportedLayer(graph,1));assert.deepEqual(graph,before);}
 const empty=seed();empty.importedLayers=empty.importedLayers.slice(0,1);empty.importedLayers[0].blend='passThrough';const emptyBefore=structuredClone(empty);assert.throws(()=>ungroupImportedLayer(empty,1),/nonempty/);assert.deepEqual(empty,emptyBefore);
 const graph=seed();graph.importedLayers[0].blend='passThrough';graph.operations=[{enabled:false,target:{kind:'native',id:1},label:'Gaussian blur'}];const before=structuredClone(graph);assert.throws(()=>ungroupImportedLayer(graph,1),/effects/);assert.deepEqual(graph,before);
});

test('Smart-object replacement retains a portable immutable source reference and rejects invalid targets',()=>{
 const {replaceImportedContents}=require('../src/photo-imported-layers.mjs'),{projectNativeRefs,remapProjectNative}=require('../src/project-native-refs.mjs'),graph=seed();graph.nativeSource={id:'original',sourceHash:'a'.repeat(64)};graph.importedLayers.push({id:4,name:'Embedded',kind:'Smart Object',parent:1,depth:1});const ref={id:'replacement',sourceHash:'b'.repeat(64)};replaceImportedContents(graph,4,ref);ref.sourceHash='c'.repeat(64);assert.equal(graph.nativeEdits.at(-1).nativeSource.sourceHash,'b'.repeat(64));const doc={pages:[{objects:[{canvasPhoto:{graph}}]}]};assert.deepEqual(projectNativeRefs(doc).map(r=>r.ref.id),['original','replacement']);const restored=remapProjectNative(doc,new Map([['imports:original','restored-original'],['imports:replacement','restored-replacement']]));assert.equal(restored.pages[0].objects[0].canvasPhoto.graph.nativeEdits.at(-1).nativeSource.id,'restored-replacement');
 for(const [id,reference]of [[2,ref],[4,{id:'../outside',sourceHash:'b'.repeat(64)}],[4,{id:'missing',sourceHash:'bad'}]]){const before=structuredClone(graph);assert.throws(()=>replaceImportedContents(graph,id,reference));assert.deepEqual(graph,before);}
 graph.nativeLayerChanges=[{id:1,locked:true}];const before=structuredClone(graph);assert.throws(()=>replaceImportedContents(graph,4,ref),/Unlock/);assert.deepEqual(graph,before);
});

test('Local-source link intent is explicit, portable and validated before mutation',()=>{
 const {replaceImportedContents}=require('../src/photo-imported-layers.mjs'),image={importedLayers:[{id:1,kind:'Smart Object',name:'Linked',parent:null}]},reference={id:'source-id',sourceHash:'a'.repeat(64)};replaceImportedContents(image,1,reference,{linked:true});assert.equal(image.nativeEdits.at(-1).linked,true);assert.deepEqual(image.nativeEdits.at(-1).nativeSource,reference);const before=structuredClone(image);assert.throws(()=>replaceImportedContents(image,1,reference,{linked:'yes'}),/whether to link/);assert.deepEqual(image,before);
});

test('Portable native references include replacement sources inside generated pixel history',()=>{
 const {projectNativeRefs,remapProjectNative}=require('../src/project-native-refs.mjs'),ref={id:'pixel-replacement',sourceHash:'a'.repeat(64)},document={pages:[{objects:[{canvasPhoto:{graph:{pixelLayers:[{id:'paint',moves:[{kind:'replaceContents',nativeSource:ref}]}]}}}]}]},refs=projectNativeRefs(document);assert.equal(refs.length,1);assert.equal(refs[0].kind,'imports');const next=remapProjectNative(document,new Map([['imports:pixel-replacement','restored-source']]));assert.equal(next.pages[0].objects[0].canvasPhoto.graph.pixelLayers[0].moves[0].nativeSource.id,'restored-source');assert.equal(ref.id,'pixel-replacement');
});

test('Mixed imported-group duplication refuses only contained refinements before changing source or projection',()=>{
 const image=seed();image.pixelLayers=[{id:'inside',nativePlacement:{above:{kind:'native',id:2},parent:1},strokes:[]}];const before=structuredClone(image);assert.throws(()=>duplicateImportedLayer(image,1),/copied refinement identities/);assert.deepEqual(image,before);
 const sibling=structuredClone(image);assert(duplicateImportedLayer(sibling,2).members.length===1,'A refinement sibling is not inside its native pixel source.');
 const unrelated=seed();unrelated.pixelLayers=[{id:'root',strokes:[]}];assert(duplicateImportedLayer(unrelated,1).members.length===3,'Unrelated root paint must not block a native group copy.');
});

test('Mixed-copy inventory includes generated Type and adjustments while unrelated root layers retain ordinary copy admission',()=>{
 const {hasImportedGeneratedDescendants}=require('../src/photo-imported-layers.mjs');for(const [field,layer]of [['pixelLayers',{id:'p',nativePlacement:{above:{kind:'native',id:1},position:'into'}}],['vectorLayers',{id:'v',type:'text',text:'Title',nativePlacement:{above:{kind:'native',id:1},position:'into'}}],['adjustments',{id:'a',kind:'Invert',nativePlacement:{above:{kind:'native',id:1},position:'into'}}]]){const graph=seed();graph[field]=[layer];assert.equal(hasImportedGeneratedDescendants(graph,1),true);const before=structuredClone(graph);assert.throws(()=>duplicateImportedLayer(graph,1),/copied refinement identities/);assert.deepEqual(graph,before);delete graph[field][0].nativePlacement;assert.equal(hasImportedGeneratedDescendants(graph,1),false);assert.doesNotThrow(()=>duplicateImportedLayer(graph,1));}
});

test('Chronological ungroup preserves generated birth placement while promoting the live pixel/vector/Adjustment stack',()=>{
 const {ungroupImportedLayer}=require('../src/photo-ungroup.mjs'),{beginPhotoReplay,recordPhotoReplay,compilePhotoReplay}=require('../src/photo-replay.mjs'),{photoPlacementStack,photoPlacementParent}=require('../src/photo-placement.mjs'),graph=seed();graph.importedLayers[0].blend='passThrough';
 graph.pixelLayers=[{id:'outside',nativePlacement:{above:{kind:'native',id:1}}},{id:'inside',nativePlacement:{above:{kind:'native',id:2},parent:1}}];graph.vectorLayers=[{id:'vector',type:'shape',shape:'rect',x:1,y:1,w:2,h:2,fill:'#ff0000',nativePlacement:{above:{kind:'pixel',id:'inside'},parent:1}}];graph.adjustments=[{id:'hidden',kind:'Invert',enabled:false,nativeIdentity:1,nativePlacement:{above:{kind:'native',id:3},parent:1}}];
 beginPhotoReplay(graph,'a'.repeat(64));const previous=structuredClone(graph),births=JSON.stringify([graph.pixelLayers,graph.vectorLayers,graph.adjustments]),before=photoPlacementStack(graph).map(row=>row.key).filter(key=>key!=='native:1');ungroupImportedLayer(graph,1);recordPhotoReplay(previous,graph,{styleEvents:true,filterLifetimes:true,depthSources:true});compilePhotoReplay(graph,{styles:true,filters:true,depthSources:true});
 assert.equal(JSON.stringify([graph.pixelLayers,graph.vectorLayers,graph.adjustments]),births);assert.deepEqual(photoPlacementStack(graph).map(row=>row.key),before);for(const key of ['pixel:inside','vector:vector','adjustment:hidden'])assert.equal(photoPlacementParent(graph,key),null);assert.equal(graph.replay.events.at(-1).kind,'native');assert.equal(graph.replay.payloads[graph.replay.events.at(-1).payload].action.kind,'ungroup');assert.equal(graph.nativeTarget,2);
});

test('Chronological ungroup admits generated-only surviving children but still refuses a truly empty group',()=>{
 const {ungroupImportedLayer}=require('../src/photo-ungroup.mjs'),{beginPhotoReplay,recordPhotoReplay}=require('../src/photo-replay.mjs'),{photoPlacementStack,photoPlacementParent}=require('../src/photo-placement.mjs'),graph=seed();graph.importedLayers=[{...graph.importedLayers[0],blend:'passThrough'}];graph.vectorLayers=[{id:'only',type:'shape',shape:'rect',x:1,y:1,w:3,h:3,fill:'#204080',nativePlacement:{above:{kind:'native',id:1},position:'into',parent:1}}];beginPhotoReplay(graph,'a'.repeat(64));const before=structuredClone(graph);ungroupImportedLayer(graph,1);recordPhotoReplay(before,graph,{styleEvents:true,filterLifetimes:true});assert.deepEqual(photoPlacementStack(graph).map(row=>row.key),['vector:only']);assert.equal(photoPlacementParent(graph,'vector:only'),null);
 const empty=seed();empty.importedLayers=[{...empty.importedLayers[0],blend:'passThrough'}];beginPhotoReplay(empty,'a'.repeat(64));const untouched=structuredClone(empty);assert.throws(()=>ungroupImportedLayer(empty,1),/nonempty/);assert.deepEqual(empty,untouched);
});

test('Deleting a retained group consumes stable hidden Adjustments while legacy hidden identities refuse without mutation',()=>{
 const {deleteImportedLayer}=require('../src/photo-delete.mjs'),{beginPhotoReplay,compilePhotoReplay}=require('../src/photo-replay.mjs');
 for(const stable of [false,true]){const graph=seed();graph.adjustments=[{id:'hidden',kind:'Invert',enabled:false,...(stable?{nativeIdentity:1}:{}),nativePlacement:{above:{kind:'native',id:2},parent:1}}];beginPhotoReplay(graph,'a'.repeat(64));const before=structuredClone(graph);if(!stable){assert.throws(()=>deleteImportedLayer(graph,1),/Enable or move/);assert.deepEqual(graph,before);continue;}deleteImportedLayer(graph,1);compilePhotoReplay(graph,{styles:true,filters:true});assert.deepEqual(graph.adjustments,[]);const event=graph.replay.events.findLast(event=>event.kind==='native'),value=graph.replay.payloads[event.payload];assert.equal(value.action.kind,'delete');assert.deepEqual(value.consumed,[{kind:'adjustment',id:'hidden'}]);}
});
