const {test}=require('node:test'),assert=require('node:assert/strict'),{convertPixelSmart,pixelIsSmart,pixelSmartAction}=require('../src/photo-pixel-smart.mjs');
const seed=()=>({pixelLayers:[{id:'paint',name:'Paint',strokes:[{}],mask:[{}],maskPresent:true,maskEnabled:false}]});
test('Pixel smart conversion retains source edits, records source mask state and refuses invalid targets without mutation',()=>{
 const image=seed(),pixel=image.pixelLayers[0],before=structuredClone(pixel);convertPixelSmart(image,'paint');assert(pixelIsSmart(pixel));assert.deepEqual(pixel.strokes,before.strokes);assert.deepEqual(pixel.mask,before.mask);assert.deepEqual(pixel.moves,[{kind:'convertSmart',after:1,afterMask:1,maskPresent:true,maskEnabled:false}]);assert.equal(pixel.maskPresent,false);assert.equal(pixel.maskEnabled,true);const saved=structuredClone(image);assert.throws(()=>convertPixelSmart(image,'paint'),/unconverted/);assert.deepEqual(image,saved);
 for(const patch of [{locked:true}]){const image=seed();Object.assign(image.pixelLayers[0],patch);const before=structuredClone(image);assert.throws(()=>convertPixelSmart(image,'paint'),/Unlock|refinements/);assert.deepEqual(image,before);}
});
test('Pixel smart actions retain stable target and mask timing while locked edits and component moves refuse',()=>{
 const image=seed();convertPixelSmart(image,'paint');const pixel=image.pixelLayers[0],reference={id:'replacement',sourceHash:'a'.repeat(64)};pixel.mask.push({});pixelSmartAction(image,{kind:'pixel',id:'paint'},{kind:'replaceContents',nativeSource:reference,linked:true});reference.id='changed';assert.equal(pixel.moves.at(-1).nativeSource.id,'replacement');assert.equal(pixel.moves.at(-1).afterMask,2);const {addPixelComponentMove}=require('../src/photo-channels.mjs');assert.throws(()=>addPixelComponentMove(image,'paint','red',1,0),/contents/);pixel.locked=true;const before=structuredClone(image);assert.throws(()=>pixelSmartAction(image,{kind:'pixel',id:'paint'},{kind:'resetSmart'}),/Unlock/);assert.deepEqual(image,before);
});
test('Pixel smart graph validation rejects painting after conversion and malformed action order',()=>{
 const {validateGraph}=require('../src/native/graph.cjs'),source='data:image/png;base64,'+Buffer.from(require('fast-png').encode({width:1,height:1,channels:4,data:new Uint8Array([0,0,0,255])})).toString('base64'),pixel={id:'paint',strokes:[],moves:[]},image={source,pixelLayers:[pixel]};convertPixelSmart(image,'paint');assert.doesNotThrow(()=>validateGraph(image));for(const moves of [[{kind:'resetSmart',after:0,afterMask:0}],[...pixel.moves,{kind:'convertSmart',after:0,afterMask:0,maskPresent:false,maskEnabled:true}],[...pixel.moves,{kind:'replaceContents',after:0,afterMask:0,nativeSource:{id:'bad',sourceHash:'bad'}}]])assert.throws(()=>validateGraph({...image,pixelLayers:[{...pixel,moves}]}));
 assert.throws(()=>validateGraph({...image,pixelLayers:[{...pixel,strokes:[{tool:'pencil',points:[{x:0,y:0}],size:1,color:'#ffffff'}]}]}),/conversion position/);
});

test('Independent pixel smart copies retain source history, masks and operations without sharing mutable records',()=>{
 const {duplicatePixelSmart}=require('../src/photo-duplicate.mjs'),image=seed();convertPixelSmart(image,'paint');image.operations=[{id:'filter',target:{kind:'pixel',id:'paint'},label:'Gaussian blur',settings:{radius:2}}];
 const source=structuredClone(image.pixelLayers[0]),copy=duplicatePixelSmart(image,'paint','independent');assert.deepEqual(image.pixelLayers[0],source);assert.deepEqual(copy.moves,source.moves);assert.deepEqual(copy.mask,source.mask);assert.deepEqual(image.operations.at(-1).target,{kind:'pixel',id:'independent'});copy.mask[0].changed=true;copy.moves.push({kind:'embedSmart',after:1,afterMask:1});image.operations.at(-1).settings.radius=5;assert.deepEqual(image.pixelLayers[0],source);assert.equal(image.operations[0].settings.radius,2);
 for(const patch of [{locked:true},{moves:[]}]){
  const invalid=seed();convertPixelSmart(invalid,'paint');Object.assign(invalid.pixelLayers[0],patch);const before=structuredClone(invalid);assert.throws(()=>duplicatePixelSmart(invalid,'paint','copy'),/Unlock|placement|converted/);assert.deepEqual(invalid,before);
 }
 const full=seed();convertPixelSmart(full,'paint');full.pixelLayers.push(...Array.from({length:127},(_,i)=>({id:'layer'+i})));const before=structuredClone(full);assert.throws(()=>duplicatePixelSmart(full,'paint','copy'),/128/);assert.deepEqual(full,before);
});

test('Refined smart conversion and independent copy retain placement and masks without sharing history',()=>{
 const image=seed(),pixel=image.pixelLayers[0];image.importedLayers=[{id:2,kind:'Group',parent:null},{id:3,kind:'Pixel',parent:2}];pixel.nativeLayerSource={id:'retained',layer:'native:3'};pixel.nativePlacement={above:{kind:'native',id:3},parent:2};
 convertPixelSmart(image,'paint');assert.deepEqual(pixel.nativePlacement,{above:{kind:'native',id:3},parent:2});
 const original=structuredClone(pixel),copy=require('../src/photo-duplicate.mjs').duplicatePixelSmart(image,'paint','copy');
 assert.deepEqual(copy.nativePlacement,{above:{kind:'pixel',id:'paint'},parent:2});assert.deepEqual(copy.moves,pixel.moves);assert.deepEqual(copy.mask,pixel.mask);
 copy.moves[0].maskEnabled=true;assert.deepEqual(pixel,original);
});
