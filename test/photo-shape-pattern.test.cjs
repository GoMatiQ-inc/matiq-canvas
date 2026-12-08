const {test}=require('node:test'),assert=require('node:assert/strict'),{shapePattern}=require('../src/photo-shape-pattern.mjs'),{shapeAppearanceDraft,shapeAppearancePatch,shapeEditPatch}=require('../src/photo-shape.mjs'),{nativeShapeEdit}=require('../src/native/shape.cjs');
const paint={pattern:'Retained tile',id:'stable-asset',scale:125,angle:-35,link:false,phase:[3,-4]};
test('Shape pattern edits preserve retained identity and map placement without color conversion',()=>{
 const info={fill:paint,stroke:null},draft=shapeAppearanceDraft(info);assert.deepEqual(shapeAppearancePatch(info,draft),{});draft.fillMode='pattern';draft.fillPattern.scale=200;draft.fillPattern.phase[1]=8;draft.strokeMode='pattern';const patch=shapeAppearancePatch(info,draft),native=nativeShapeEdit(patch,{colors:()=>{throw Error('Pattern transforms must not rewrite asset colors.');}});assert.deepEqual(native.fill,{...paint,scale:200,phase:[3,8]});assert.deepEqual(native.stroke.color,paint);assert.deepEqual(info.fill,paint);
});
test('Pattern placement refuses invalid identities, coercions and unknown fields while Keep retains imported paint',()=>{
 for(const patch of [{scale:0},{angle:181},{link:'true'},{phase:[0,Infinity]},{phase:[0]},{id:9},{pattern:''},{path:[]}])assert.throws(()=>shapePattern({...paint,...patch}));
 assert.throws(()=>shapeEditPatch({fill:{...paint,gradient:{}}}));
 const info={fill:{...paint,scale:2000},stroke:null};assert.deepEqual(shapeAppearancePatch(info,shapeAppearanceDraft(info)),{});
});
