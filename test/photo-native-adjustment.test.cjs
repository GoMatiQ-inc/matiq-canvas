const {test}=require('node:test'),assert=require('node:assert/strict');
const {nativeAdjustmentPatch,editImportedAdjustment,validateNativeAdjustmentTargets}=require('../src/photo-native-adjustment.mjs');
const {beginPhotoReplay,recordPhotoReplay,compilePhotoReplay,appendPhotoReplay}=require('../src/photo-replay.mjs');
test('Retained Adjustment parameters reject hidden authority, inherited kinds and malformed nested values',()=>{
 for(const [kind,patch]of [['constructor',{exposure:1}],['exposure',{document:1}],['exposure',{layer:1}],['exposure',{offset:Infinity}],['exposure',{eyedropper:{at:[1,2]}}],['colorLookup',{file:'/outside'}],['curves',{points:[[0,0],[0,255]]}],['levels',{inBlack:100,inWhite:50}],['levels',{red:{}}],['hueSaturation',{reds:{hue:0,range:[0,1,2]}}],['gradientMap',{source:{file:'/outside'}}]])assert.throws(()=>nativeAdjustmentPatch(kind,patch));
 for(const [kind,patch]of [['exposure',{exposure:.5}],['levels',{red:{inBlack:15,inWhite:240,gamma:1.2}}],['curves',{points:[[0,0],[50,70],[255,255]]}],['colorLookup',{interpolation:'trilinear',dither:true}],['gradientMap',{stops:[[0,'#000000'],[1,'#ffffff']]}]])assert.deepEqual(nativeAdjustmentPatch(kind,patch),patch);
});
test('Retained Adjustment edits keep the exact native identity and raw chronological patch',()=>{
 const graph={nativeSource:{id:'11111111-1111-4111-8111-111111111111',sourceHash:'a'.repeat(64)},importedLayers:[{id:2,kind:'Adjustment',name:'Exposure',parent:null,depth:0}],nativeTarget:2};beginPhotoReplay(graph,graph.nativeSource.sourceHash);const before=structuredClone(graph);editImportedAdjustment(graph,2,'exposure',{exposure:.5});recordPhotoReplay(before,graph);const program=compilePhotoReplay(graph,{styles:true,filters:true,depthSources:true});validateNativeAdjustmentTargets(program,graph.importedLayers,graph);assert.equal(program.originalEvents[0].value.action.layer,2);assert.equal(program.originalEvents[0].value.action.adjustmentKind,'exposure');
 const malformed=structuredClone(graph);malformed.replay.payloads[malformed.replay.events[0].payload].action.patch.document=3;assert.throws(()=>compilePhotoReplay(malformed,{styles:true,filters:true,depthSources:true}));
 const target=structuredClone(graph);target.importedLayers[0].kind='Shape';assert.throws(()=>validateNativeAdjustmentTargets(program,target.importedLayers,target),/live native Adjustment/);
});
test('Deleted or converted native Adjustment targets are refused at their actual event, while locked ancestry is preserved',()=>{
 const rows=[{id:1,kind:'Group',name:'Parent',parent:null,depth:0,locked:true},{id:2,kind:'Adjustment',name:'Exposure',parent:1,depth:1}];assert.throws(()=>editImportedAdjustment({importedLayers:rows},2,'exposure',{exposure:1}),/Unlock Parent/);
 for(const kind of ['delete','convertSmart'])assert.throws(()=>validateNativeAdjustmentTargets(null,rows,{nativeEdits:[{kind,layer:1,masks:[]},{kind:'adjustment',layer:2,adjustmentKind:'exposure',patch:{exposure:1}}]}),/live native Adjustment/);
});

test('Timed native lock properties and original baseline locks apply before Adjustment edits',()=>{
 const action={kind:'adjustment',layer:2,adjustmentKind:'exposure',patch:{exposure:.5}},layers=[{id:2,parent:null,kind:'Adjustment',name:'Exposure'}];
 assert.throws(()=>validateNativeAdjustmentTargets(null,layers,{nativeEdits:[action],nativeBaselineChanges:[{id:2,locked:true}]}),/Unlock Exposure/);
 const program={originalInitial:{},originalEvents:[{event:{kind:'nativeProps',target:{kind:'native',id:2}},value:{locked:true}},{event:{kind:'native'},value:{action}}]};assert.throws(()=>validateNativeAdjustmentTargets(program,layers,{}),/Unlock Exposure/);
});

test('Native Adjustment boundary admission follows legacy contrast, Colorize and threshold semantics without silent native clamping',()=>{
 assert.deepEqual(nativeAdjustmentPatch('brightnessContrast',{contrast:-75,legacy:true}),{contrast:-75,legacy:true});assert.throws(()=>nativeAdjustmentPatch('brightnessContrast',{contrast:-75,legacy:false}),/legacy contrast/);
 assert.deepEqual(nativeAdjustmentPatch('hueSaturation',{hue:300,colorize:true}),{hue:300,colorize:true});assert.throws(()=>nativeAdjustmentPatch('hueSaturation',{hue:300,colorize:false}),/Colorize range/);assert.throws(()=>nativeAdjustmentPatch('hueSaturation',{saturation:-5},{colorize:true}),/Colorize saturation/);
 assert.throws(()=>nativeAdjustmentPatch('threshold',{level:0}));assert.throws(()=>nativeAdjustmentPatch('posterize',{levels:2.5}));assert.throws(()=>nativeAdjustmentPatch('levels',{inBlack:50},{inWhite:51}),/two units/);
});

test('Historical contextual parameter admission projects only earlier declared patches without changing immutable metadata',()=>{
 const action=(kind,patch)=>({event:{kind:'native'},value:{action:{kind:'adjustment',layer:2,adjustmentKind:kind,patch}}}),layers=[{id:2,kind:'Adjustment',parent:null,name:'HSL',adjustment:{kind:'hueSaturation',params:{colorize:false,hue:0,saturation:0,lightness:0}}}],original=structuredClone(layers);
 const program={originalInitial:{},originalEvents:[action('hueSaturation',{colorize:true}),action('hueSaturation',{saturation:-20})]};assert.throws(()=>validateNativeAdjustmentTargets(program,layers,{}),/Colorize saturation/);assert.deepEqual(layers,original);
 const levels=[{id:2,kind:'Adjustment',parent:null,name:'Levels',adjustment:{kind:'levels',params:{red:{inBlack:0,inWhite:255,gamma:1}}}}],before=structuredClone(levels),nested={originalInitial:{},originalEvents:[action('levels',{red:{inWhite:50}}),action('levels',{red:{inBlack:49}})]};assert.throws(()=>validateNativeAdjustmentTargets(nested,levels,{}),/two units/);assert.deepEqual(levels,before);
});
