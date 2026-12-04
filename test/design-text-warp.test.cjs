const {test}=require('node:test'),assert=require('node:assert/strict'),{textWarpStyles,normalizeTextWarp,nativeTextWarpParams,hasTextWarp}=require('../src/design-text-warp.mjs');
test('Text warp reuses bounded preset validation and exact native orientation/distortion fields',()=>{
 assert.equal(textWarpStyles.length,16);assert(!textWarpStyles.includes('custom'));assert.deepEqual(nativeTextWarpParams({warpStyle:'arc lower',bend:-35,hDistort:12,vDistort:-8,vertical:true}),{style:'arcLower',bend:-35,horizontalDistortion:12,verticalDistortion:-8,orientation:'vertical'});
 for(const input of [null,[],{warpStyle:'custom'},{warpStyle:'cylinder'},{warpStyle:'unknown'},{warpStyle:'__proto__'},{warpStyle:'constructor'},{bend:101},{hDistort:NaN},{vertical:'true'}])assert.throws(()=>normalizeTextWarp(input),/warp|Warp/);
});
test('Warp export detection includes nested clipped text and permits undeformed source',()=>{
 const text={canvasTextWarp:{warpStyle:'wave',bend:25}};assert(hasTextWarp([{objects:[{clipPath:text}]}]));assert(!hasTextWarp([{canvasTextWarp:{warpStyle:'none',bend:50}}]));assert(!hasTextWarp([{canvasTextWarp:{warpStyle:'arc',bend:0}}]));assert(hasTextWarp([{canvasTextWarp:{warpStyle:'arc',bend:0,hDistort:12}}]));
});

test('Conflicting saved warp/curve metadata fails visibly without clearing source',()=>{const objects=[{canvasTextWarp:{warpStyle:'arc',bend:20}},{canvasTextWarp:{warpStyle:'wave',bend:20},curveAmount:100}],before=structuredClone(objects);assert.throws(()=>hasTextWarp(objects),/Choose a preset warp or a curve/);assert.deepEqual(objects,before);});

test('Warp detection retains combined group and clip depth while bounding malformed trees',()=>{let value={canvasTextWarp:{warpStyle:'arc',bend:25}};for(let i=0;i<48;i++)value={objects:[value]};assert(hasTextWarp([value]));for(let i=0;i<18;i++)value={clipPath:value};assert.throws(()=>hasTextWarp([value]),/sixty-four/);});
