const {test}=require('node:test'),assert=require('node:assert/strict'),{deleteImportedLayer}=require('../src/photo-delete.mjs'),{retainedImportedLayers,retainedPixelParent}=require('../src/photo-imported-layers.mjs'),{photoPlacementStack}=require('../src/photo-placement.mjs');
const seed=()=>({importedLayers:[{id:1,name:'Group',kind:'Group',parent:null,depth:0},{id:2,name:'Top',kind:'Pixel',parent:1,depth:1},{id:3,name:'Bottom',kind:'Pixel',parent:1,depth:1}],pixelLayers:[{id:'moved',name:'Moved',nativePlacement:{above:{kind:'native',id:2},parent:1}},{id:'existing',name:'Existing',nativePlacement:{above:{kind:'native',id:3},parent:1}}],layerOrder:['pixel:moved','pixel:existing'],operations:[{target:{kind:'native',id:2}},{target:{kind:'pixel',id:'moved'}}],nativeTarget:2});
test('Deleting native anchor preserves physical order when its slot merges with another refinement',()=>{
 const image=seed(),before=photoPlacementStack(image).filter(row=>row.key.startsWith('pixel:')).map(row=>row.key);deleteImportedLayer(image,2);
 assert.deepEqual(before,['pixel:moved','pixel:existing']);assert.deepEqual(photoPlacementStack(image).filter(row=>row.key.startsWith('pixel:')).map(row=>row.key),before);assert.deepEqual(image.layerOrder,['pixel:existing','pixel:moved']);assert.equal(image.operations.length,1);assert(!retainedImportedLayers(image).some(l=>l.id===2));
});
test('Native deletion uses below, into-group and root slots without losing parent identity',()=>{
 for(const scenario of ['below','into','root']){const image=seed();image.pixelLayers=[image.pixelLayers[0]];image.layerOrder=['pixel:moved'];if(scenario==='below'){image.pixelLayers[0].nativePlacement.above.id=3;deleteImportedLayer(image,3);}else{image.importedLayers=image.importedLayers.filter(l=>l.id!==3);if(scenario==='root'){image.importedLayers=image.importedLayers.filter(l=>l.id!==1);image.importedLayers[0].parent=null;}deleteImportedLayer(image,2);}
 const placement=image.pixelLayers[0].nativePlacement;assert.equal(scenario==='root'?placement.above.kind:placement.position,scenario==='root'?'root':scenario);assert.equal(retainedPixelParent(image,image.pixelLayers[0]),scenario==='root'?null:1);}
});
test('Deleting group removes contained refinements and effects, retains external results, and honors locks atomically',()=>{
 const image=seed();image.pixelLayers.push({id:'outside',nativePlacement:{above:{kind:'native',id:1},parent:null}});image.layerOrder.push('pixel:outside');image.operations.push({target:{kind:'pixel',id:'outside'}});image.pixelLayers[0].locked=true;const before=structuredClone(image);assert.throws(()=>deleteImportedLayer(image,1),/Unlock/);assert.deepEqual(image,before);image.pixelLayers[0].locked=false;deleteImportedLayer(image,1);assert.deepEqual(image.pixelLayers.map(l=>l.id),['outside']);assert.equal(image.pixelLayers[0].nativePlacement.above.kind,'root');assert.equal(image.operations.length,1);assert.equal(image.nativeTarget,null);
});

test('Full native edit history rejects deletion before retargeting any surviving copy',()=>{
 const image=seed();image.nativeEdits=Array.from({length:4096},()=>({kind:'props',layer:1,patch:{visible:true}}));const before=structuredClone(image);assert.throws(()=>deleteImportedLayer(image,2),/4096/);assert.deepEqual(image,before);
});
