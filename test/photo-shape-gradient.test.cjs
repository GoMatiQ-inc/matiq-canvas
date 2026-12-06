const {test}=require('node:test'),assert=require('node:assert/strict');
const {shapeGradient,shapeGradientDraft,shapeGradientPaint}=require('../src/photo-shape-gradient.mjs'),{shapeAppearanceDraft,shapeAppearancePatch,shapeEditPatch}=require('../src/photo-shape.mjs'),{nativeShapeEdit}=require('../src/native/shape.cjs');
const gradient={stops:[[0,'#4080bf80'],[.4,'#00ff00'],[1,'#bf8040']],opacityStops:[[0,.25],[1,.9]],midpoints:[.3,.7],style:'reflected',angle:-35,scale:125,offset:[12,-4],reverse:true,dither:true,align:false};
test('Shape gradient drafts preserve stop alpha, opacity ramps, midpoints and placement until explicit replacement',()=>{
 const info={fill:{gradient},stroke:{fill:{gradient},width:4,opacity:100,align:'center',cap:'butt',join:'miter',miterLimit:10,dashes:[],dashOffset:0}},draft=shapeAppearanceDraft(info),before=structuredClone(info);assert.deepEqual(shapeAppearancePatch(info,draft),{});draft.fillMode='gradient';draft.strokeMode='gradient';const patch=shapeAppearancePatch(info,draft);
 assert.deepEqual(patch.fill.gradient,{...gradient,opacityStops:[[0,25],[1,90]]});assert.deepEqual(patch.stroke.paint,patch.fill);assert.deepEqual(info,before);
 const seen=[],params=nativeShapeEdit(patch,{colors:color=>{seen.push(color);return [.1,.2,.3,color.length===9?.5:1];}});assert.equal(seen.length,6);assert.deepEqual(params.fill.gradient.opacityStops,gradient.opacityStops);assert.deepEqual(params.fill.gradient.stops[0],[0,[.1,.2,.3,.5]]);assert.deepEqual(params.stroke.color,params.fill);assert.equal(params.fill.gradient.scale,125);
});
test('Shape gradient validation refuses malformed, unordered, oversized or unsupported paint without native coercion',()=>{
 const good=shapeGradientPaint(shapeGradientDraft({gradient})).gradient;
 for(const change of [{stops:[[1,'#ffffff'],[0,'#000000']]},{stops:[[0,'red'],[1,'#ffffff']]},{opacityStops:[[0,50]]},{opacityStops:[[0,0],[1,101]]},{midpoints:[.2]},{midpoints:[0,1]},{scale:0},{offset:[Infinity,0]},{style:'unknown'},{align:'true'},{path:[]},{stops:Array.from({length:1025},()=>[0,'#000000'])}])assert.throws(()=>shapeGradient({...good,...change}));
 assert.throws(()=>shapeEditPatch({fill:{gradient:good,color:'#000000'}}),/supported/);
 const draft=shapeGradientDraft({gradient});draft.stops[0][2]=NaN;assert.throws(()=>shapeGradientPaint(draft),/opacity/);
});
