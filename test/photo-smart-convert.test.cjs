const {test}=require('node:test'),assert=require('node:assert/strict'),{convertImportedSmart}=require('../src/photo-smart-convert.mjs'),{retainedImportedLayers,duplicateImportedLayer}=require('../src/photo-imported-layers.mjs');
const seed=()=>({importedLayers:[{id:1,name:'Group',kind:'Group',parent:null,depth:0,blend:'normal',opacity:.8},{id:2,name:'Ink',kind:'Pixel',parent:1,depth:1,hasMask:true,maskEnabled:true,opacity:.7,blend:'normal'},{id:3,name:'Shape',kind:'Shape',parent:1,depth:1}],nativeProject:{id:'old'}});
test('Conversion retains outer identity/properties and snapshots masks inside the embedded source',()=>{
 const graph=seed();graph.nativeLayerChanges=[{id:2,maskPresent:true,maskEnabled:false}];const original=structuredClone(graph.importedLayers),action=convertImportedSmart(graph,2),layer=retainedImportedLayers(graph).find(l=>l.id===2);assert.deepEqual(action,{kind:'convertSmart',layer:2,masks:[{layer:2,enabled:false}]});assert.equal(layer.kind,'Smart Object');assert.equal(layer.parent,1);assert.equal(layer.opacity,.7);assert.equal(layer.hasMask,false);assert.equal(layer.maskPresent,false);assert.equal(layer.maskEnabled,true);assert.deepEqual(graph.importedLayers,original);assert.equal(graph.nativeProject,undefined);
});
test('Converted groups hide embedded children while preserving outside refinement anchors and copied identities',()=>{
 const graph=seed();graph.pixelLayers=[{id:'outside',nativePlacement:{above:{kind:'native',id:1},position:'below'}}];convertImportedSmart(graph,1);const rows=retainedImportedLayers(graph);assert.equal(rows.length,1);assert.equal(rows[0].kind,'Smart Object');assert.equal(rows[0].opacity,.8);const copy=duplicateImportedLayer(graph,1);assert.equal(copy.members.length,1);assert.equal(retainedImportedLayers(graph)[0].kind,'Smart Object');assert.equal(graph.pixelLayers[0].nativePlacement.above.id,1);
});
test('Conversion rejects locks, hidden child operations and internal refinement placement without mutation',()=>{
 for(const mutate of [g=>g.importedLayers[0].locked=true,g=>g.importedLayers[1].locked=true,g=>g.operations=[{enabled:false,target:{kind:'native',id:2}}],g=>g.pixelLayers=[{id:'inside',nativePlacement:{above:{kind:'native',id:1},position:'into'}}],g=>g.pixelLayers=[{id:'child',nativePlacement:{above:{kind:'native',id:3}}}]]){
  const graph=seed();mutate(graph);const before=structuredClone(graph);assert.throws(()=>convertImportedSmart(graph,1),/Unlock|operations targeting|refinements outside/);assert.deepEqual(graph,before);
 }
 const graph=seed();convertImportedSmart(graph,2);const before=structuredClone(graph);assert.throws(()=>convertImportedSmart(graph,2),/Choose a retained/);assert.deepEqual(graph,before);
});
test('Reset and independent copy keep separate journal intent without changing the original',()=>{
 const {resetImportedSmart}=require('../src/photo-smart-convert.mjs'),graph=seed();convertImportedSmart(graph,2);resetImportedSmart(graph,2);assert.equal(graph.nativeEdits.at(-1).kind,'resetSmart');const copy=duplicateImportedLayer(graph,2,{independent:true});assert.equal(copy.independentContents,true);assert.equal(copy.members.length,1);assert.equal(retainedImportedLayers(graph).find(l=>l.id===2).name,'Ink');
 const invalid=seed(),before=structuredClone(invalid);assert.throws(()=>resetImportedSmart(invalid,2),/Choose a retained smart object/);assert.throws(()=>duplicateImportedLayer(invalid,2,{independent:true}),/retained smart object/);assert.deepEqual(invalid,before);
});

test('Embedding journals source ownership without changing hierarchy and refuses locks before mutation',()=>{
 const {embedImportedSmart}=require('../src/photo-smart-convert.mjs'),graph=seed();convertImportedSmart(graph,2);const before=retainedImportedLayers(graph);embedImportedSmart(graph,2);assert.deepEqual(graph.nativeEdits.at(-1),{kind:'embedSmart',layer:2});assert.deepEqual(retainedImportedLayers(graph),before);
 graph.nativeEdits.push({kind:'props',layer:1,patch:{locked:true}});const locked=structuredClone(graph);assert.throws(()=>embedImportedSmart(graph,2),/Unlock/);assert.deepEqual(graph,locked);assert.throws(()=>embedImportedSmart(seed(),3),/retained smart object/);
});

test('Original smart conversion retains source history, captures internal masks and keeps a stable base target',()=>{
 const {convertBaseSmart,baseIsSmart,resetImportedSmart}=require('../src/photo-smart-convert.mjs'),{replaceImportedContents}=require('../src/photo-imported-layers.mjs'),image={source:'retained',strokes:[{id:'paint'}],mask:[{id:'mask'}],maskPresent:true,maskEnabled:false},before=structuredClone(image);convertBaseSmart(image);assert(baseIsSmart(image));assert.deepEqual(image.nativeEdits[0],{kind:'convertSmart',layer:'base',masks:[{layer:'base',enabled:false}]});assert.deepEqual(image.strokes,before.strokes);assert.deepEqual(image.mask,before.mask);assert.equal(image.maskPresent,false);assert.equal(image.nativeTarget,undefined);assert.deepEqual(retainedImportedLayers(image),[]);
 resetImportedSmart(image,'base');replaceImportedContents(image,'base',{id:'replacement',sourceHash:'a'.repeat(64)});assert.equal(image.nativeTarget,undefined);assert.equal(image.nativeEdits.at(-1).layer,'base');const captured=structuredClone(image);assert.throws(()=>convertBaseSmart(image),/unconverted/);assert.deepEqual(image,captured);image.locked=true;assert.throws(()=>replaceImportedContents(image,'base',{id:'replacement',sourceHash:'a'.repeat(64)}),/Unlock/);
});
