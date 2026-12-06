const {test}=require('node:test'),assert=require('node:assert/strict'),{patternFillPatch,patternFillChanges,editPatternFill}=require('../src/photo-pattern-fill.mjs');
test('Pattern Fill changes keep no-op inspection clean and cannot replace asset identity or masks',()=>{
 const info={fill:{pattern:'Tile',id:'stable',scale:100,angle:0,link:true,phase:[0,0]}};assert.deepEqual(patternFillChanges(info,structuredClone(info.fill)),{});assert.deepEqual(patternFillChanges(info,{...info.fill,angle:30}),{angle:30});
 for(const patch of [{id:'other'},{pattern:'other'},{mask:null},{scale:0},{angle:181},{phase:[Infinity,0]},{link:'true'}])assert.throws(()=>patternFillPatch(patch));
});
test('Pattern Fill admission supports old imported inventory and checks current ancestor locks',()=>{
 const image={importedLayers:[{id:1,name:'Parent',kind:'Group'},{id:2,name:'Fill',kind:'Fill',parent:1}]};assert.equal(editPatternFill(image,2,{}),false);editPatternFill(image,2,{phase:[3,4]});assert.deepEqual(image.nativeEdits[0],{kind:'patternFill',layer:2,patch:{phase:[3,4]}});image.nativeEdits.push({kind:'props',layer:1,patch:{locked:true}});const before=structuredClone(image);assert.throws(()=>editPatternFill(image,2,{angle:30}),/Unlock/);assert.deepEqual(image,before);
});
