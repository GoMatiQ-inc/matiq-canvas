const {test}=require('node:test'),assert=require('node:assert/strict');
const {nativeStroke,nativeMaskStroke,nativeAlphaStroke}=require('../src/native/paint.cjs');
const {brushPresetDefaults,brushPresetOverrides}=require('../src/photo-brush-presets.mjs');
const hash='a'.repeat(64),preset='asset:'+hash,name='Canvas Brush '+hash,brushAssets=new Map([[hash,name]]);
const stroke=()=>({tool:'brush',target:'pixels',color:'#336699',size:12,opacity:60,points:[{x:4,y:5,pressure:.4}],settings:{pressure:true},brush:brushPresetDefaults(preset)});
test('Retained PNG brush presets resolve through the registered native asset and preserve native tip defaults',()=>{
 const value=stroke(),out=nativeStroke(value,{brushAssets});assert.equal(out.params.preset,name);assert.equal(out.params.brush.tip,undefined);assert.equal(out.params.brush.hardness,undefined);assert.equal(out.params.brush.spacing,undefined);assert.equal(out.params.brush.opacity,.6);assert.equal(out.params.points[0][2],.4);assert.deepEqual(brushPresetOverrides(value.brush),{preset});
 value.settings.tip='texture';assert.equal(nativeStroke(value,{brushAssets}).params.preset,name);
 value.brush['Shape dynamics']=true;value.brush['Size jitter']=25;const changed=nativeStroke(value,{brushAssets});assert.equal(changed.params.brush.shapeDynamics.enabled,true);assert.equal(changed.params.brush.shapeDynamics.size.jitter,.25);
});
test('Unregistered or mismatched brush assets fail before producing a fallback round stroke',()=>{
 for(const map of [undefined,new Map(),new Map([[hash,'']]),new Map([[hash,'Other brush']])])assert.throws(()=>nativeStroke(stroke(),{brushAssets:map}),/exact retained PNG/);
 const value=stroke();value.brush.preset='Soft round';assert.throws(()=>nativeStroke(value,{brushAssets}),/exact retained PNG/);
 value.brush={...brushPresetDefaults('Soft round'),asset:[]};assert.throws(()=>nativeStroke(value,{brushAssets}),/exact retained PNG/);
 const tool=stroke();tool.tool='clone';assert.throws(()=>nativeStroke(tool,{brushAssets}),error=>error.message==='This imported PNG tip uses its retained native preset with supported brush tools. Choose a basic brush for this tool.');
});
test('Component, layer-mask and alpha painting retain their registered PNG tip and separate targets',()=>{
 const component={...stroke(),component:'red'},rgb=nativeStroke(component,{brushAssets});assert.equal(rgb.params.preset,name);assert.equal(rgb.params.target.color,0);
 const mask=nativeMaskStroke({...stroke(),target:'mask'},{brushAssets});assert.equal(mask.params.preset,name);assert.equal(mask.params.target,'mask');
 const alpha=nativeAlphaStroke(stroke(),{depth:16,channel:2,brushAssets});assert.equal(alpha.params.preset,name);assert.deepEqual(alpha.params.target,{channel:2});
 const legacy=nativeStroke({...stroke(),brush:brushPresetDefaults('Soft round')});assert.equal(legacy.params.preset,undefined);assert.equal(legacy.params.brush.tip,'round');
});

test('Asset palette binding copies original PNG data once per image without changing earlier sources',()=>{
 const {bindBrushAsset}=require('../src/photo-brush-assets.mjs'),{encode}=require('fast-png'),{createHash}=require('node:crypto'),bytes=Buffer.from(encode({width:1,height:1,channels:4,data:new Uint8Array([0,0,0,255])})),key=createHash('sha256').update(bytes).digest('hex'),asset={hash:key,name:'Original tip',source:'data:image/png;base64,'+bytes.toString('base64'),width:1,height:1},image={},brush={asset:key};
 bindBrushAsset(image,[asset],brush);const catalog=image.brushAssets;bindBrushAsset(image,[asset],brush);assert.equal(image.brushAssets,catalog);assert.deepEqual(image.brushAssets,[asset]);assert.notEqual(image.brushAssets[0],asset);
 const before=JSON.stringify(image);assert.throws(()=>bindBrushAsset(image,[],brush),/original retained PNG/);assert.equal(JSON.stringify(image),before);
 const other={};bindBrushAsset(other,[asset],brush);assert.notEqual(other.brushAssets,image.brushAssets);assert.deepEqual(other.brushAssets,image.brushAssets);
});
test('Unused brush resources neither start nor dispose a native worker',async()=>{
 const {NativeBrushAssets}=require('../src/native/brush-assets.cjs'),manager=new NativeBrushAssets({root:'/unused',engine:{request(){throw Error('No native worker should start.');}}});
 assert.equal((await manager.prepare([],[])).size,0);await manager.dispose();
});
