import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {nativeSvgImage,nativeSvgImageNeedsField,nativeSvgImageField,nativeSvgPatternSource,nativeSvgPatternField} from '../src/design-svg-images.mjs';
const {encode}=createRequire(import.meta.url)('fast-png'),source='data:image/png;base64,'+Buffer.from(encode({width:4,height:4,data:new Uint8Array(64).fill(128),channels:4,depth:8})).toString('base64');
const image=()=>({kind:'image',objectId:'original',graph:{source},matrix:[1,0,0,1,4,4],opacity:.6});
test('Linear SVG retains original PNG bytes, opacity and integral crop geometry',()=>{
 const n=image(),before=structuredClone(n),budget={},r=nativeSvgImage(n,budget);assert.equal(r.source,source);assert(r.markup.includes('href="'+source+'"'));assert(r.markup.includes('opacity="0.6"'));assert.equal(budget.imagePixels,16);assert.deepEqual(n,before);
 n.graph.crop={x:1,y:1,w:2,h:2};assert(nativeSvgImage(n,budget).markup.includes('viewBox="1 1 2 2"'));assert.equal(budget.imagePixels,32);
});
test('Unknown image color, graph, resampling and resource ownership fail before admission',()=>{
 const variants=[n=>n.graph.adjustments=[],n=>n.matrix[0]=2,n=>n.matrix[4]+=.5,n=>n.graph.crop={x:3,y:0,w:2,h:4},n=>n.styles=[{}],n=>n.imageFilters=[{type:'blur',value:.1}],n=>n.graph.source=n.graph.source.replace('image/png','image/jpeg'),n=>n.objectId=''];
 for(const edit of variants){const n=image(),budget={};edit(n);assert.throws(()=>nativeSvgImage(n,budget),/unchanged static 8-bit/);assert.deepEqual(budget,{});}
 const n=image(),bytes=Buffer.from(source.split(',')[1],'base64');bytes[24]=16;n.graph.source='data:image/png;base64,'+bytes.toString('base64');assert.throws(()=>nativeSvgImage(n,{}),/unchanged static 8-bit/);
 const budget={imagePixels:64000000,imageBytes:0};assert.throws(()=>nativeSvgImage(image(),budget),/cumulatively/);assert.deepEqual(budget,{imagePixels:64000000,imageBytes:0});
});

test('ICC, HDR, animation and orientation metadata require separate color ownership',()=>{
 const original=Buffer.from(source.split(',')[1],'base64');assert.equal(original.toString('ascii',37,41),'IDAT');
 for(const kind of ['iCCP','gAMA','cHRM','cICP','acTL','eXIf']){const bytes=Buffer.from(original);bytes.write(kind,37,'ascii');const n=image(),budget={};n.graph.source='data:image/png;base64,'+bytes.toString('base64');assert.throws(()=>nativeSvgImage(n,budget),/ICC, HDR/);assert.deepEqual(budget,{});}
});

const field=()=>({source:2,x:0,y:0,width:4,height:4,sourceScale:[1,1],mime:'image/png',profile:'sRGB',normalized:true,normalizedRange:{min:[0,0,0,0],max:[1,1,1,1]},base64:source.split(',')[1]});
test('Edited sources require native range/identity proof and preserve retained graph records',()=>{
 const n=image();n.graph.operations=[];const before=structuredClone(n);assert(nativeSvgImageNeedsField(n));const result=nativeSvgImageField(n,field(),2,{});assert(result.markup.includes(source));assert.deepEqual(n,before);
 const scaled={...n,matrix:[.5,0,0,.5,4,4]},f=field();f.sourceScale=[2,2];assert(nativeSvgImageField(scaled,f,2,{}).markup.includes('matrix(1 0 0 1 4 4)'));
 for(const edit of [f=>f.source=3,f=>f.x=1,f=>f.width=3,f=>f.profile='Adobe RGB',f=>f.normalized='true',f=>f.normalizedRange.min[0]=-.01,f=>f.normalizedRange.max[0]=1.01,f=>f.normalizedRange.min[0]=NaN,f=>f.normalizedRange.min[0]=2,f=>f.sourceScale=[.5,1],f=>f.base64='<bad>']){const f=field(),budget={};edit(f);assert.throws(()=>nativeSvgImageField(n,f,2,budget));assert.deepEqual(budget,{});}
 assert(!nativeSvgImageNeedsField(image()));const imported=structuredClone(n);imported.graph.nativeSource={id:'retained'};assert.throws(()=>nativeSvgImageNeedsField(imported),/Import and review/);
});

test('Placed fields require exact native page space and preserve original editable source identity',()=>{
 const n=image();n.matrix=[1.4,0,0,1.2,4,4];const before=structuredClone(n),f={...field(),space:'page'};
 assert(nativeSvgImageNeedsField(n));assert.throws(()=>nativeSvgImage(n,{}),/pixel-aligned/);
 const result=nativeSvgImageField(n,f,2,{}, {width:4,height:4});assert(result.markup.includes('matrix(1 0 0 1 2 2)'));assert.deepEqual(n,before);
 for(const edit of [f=>f.space='source',f=>f.sourceScale=[2,1],f=>f.normalizedRange.max[0]=1.001,f=>f.source=3]){const bad={...field(),space:'page'};edit(bad);assert.throws(()=>nativeSvgImageField(n,bad,2,{}, {width:4,height:4}));}
 assert.throws(()=>nativeSvgImageField(n,f,2,{}, {width:5,height:4}));assert.throws(()=>nativeSvgImageField(n,f,2,{}));
 const budget={imagePixels:64000000,imageBytes:0};assert.throws(()=>nativeSvgImageField(n,f,2,budget,{width:4,height:4}),/cumulatively/);assert.deepEqual(budget,{imagePixels:64000000,imageBytes:0});
});

test('Retained native images require exact managed native witness and never use display bytes as source',()=>{
 const n=image();n.graph={nativeSource:{id:'retained-managed',sourceHash:'a'.repeat(64)},source:'untrusted display preview'};
 const before=structuredClone(n),f={...field(),space:'page',sourceColor:{kind:'native-source',sourceHash:'a'.repeat(64),originalProfile:'display-p3',originalDepth:16,profile:'display-p3',depth:16,conversion:'native-graph-and-freeze-linear-srgb-v1'}};
 assert(nativeSvgImageNeedsField(n));assert.throws(()=>nativeSvgImage(n,{}),/unchanged static/);
 assert(nativeSvgImageField(n,f,2,{}, {width:4,height:4}).markup.includes(source));assert.deepEqual(n,before);
 for(const edit of [f=>delete f.sourceColor,f=>f.sourceColor.sourceHash='b'.repeat(64),f=>f.sourceColor.profile='custom ICC',f=>f.sourceColor.depth=12,f=>f.sourceColor.conversion='metadata-only',f=>delete f.space]){const bad=structuredClone(f);edit(bad);assert.throws(()=>nativeSvgImageField(n,bad,2,{}, {width:4,height:4}));}
});

test('Pattern fields bind exact source paint and page coordinates before shared normalized resource admission',()=>{
 const fill={kind:'pattern',graph:{source},matrix:[1,.2,0,1,2.5,3.25],repeat:'repeat-x',vectorTile:'paint-a'},f={...field(),source:'paint-a',role:'pattern',space:'page',matrix:[...fill.matrix],repeat:fill.repeat},before=structuredClone(fill),budget={};
 assert.deepEqual(nativeSvgPatternSource(fill),{width:4,height:4});const output=nativeSvgPatternField(fill,f,budget,{width:4,height:4});assert(output.markup.includes(source));assert.deepEqual(fill,before);
 for(const patch of [{source:'paint-b'},{role:'image'},{space:undefined},{matrix:[1,0,0,1,0,0]},{repeat:'repeat'},{sourceScale:[2,1]},{normalizedRange:{min:[-.01,0,0,0],max:[1,1,1,1]}},{sourceColor:{profile:'sRGB'}}]){const unchanged={};assert.throws(()=>nativeSvgPatternField(fill,{...f,...patch},unchanged,{width:4,height:4}));assert.deepEqual(unchanged,{});}
 for(const patch of [{graph:{source,operations:[]}},{graph:{nativeSource:{id:'unknown'}}},{matrix:[0,0,0,0,0,0]},{repeat:'unknown'}])assert.throws(()=>nativeSvgPatternSource({...fill,...patch}));
});

test('Pattern windows retain canonical native pixels and an independently exact negative page origin',()=>{
 const fill={kind:'pattern',graph:{source},matrix:[1,0,0,1,-2.25,1.5],repeat:'repeat',vectorTile:'negative-field'},window={x:-2,y:-3,width:4,height:4},f={...field(),source:fill.vectorTile,role:'pattern',space:'page',matrix:[...fill.matrix],repeat:fill.repeat,pageFrame:window},before=structuredClone(f);
 assert(nativeSvgPatternField(fill,f,{},window).markup.includes('matrix(1 0 0 1 0 -1)'));assert.deepEqual(f,before);
 for(const patch of [{x:-2},{y:-3},{pageFrame:undefined},{pageFrame:{...window,x:-1}},{pageFrame:{...window,width:5}},{pageFrame:{...window,extra:true}}])assert.throws(()=>nativeSvgPatternField(fill,{...f,...patch},{},window));
 assert.throws(()=>nativeSvgPatternField(fill,f,{}, {...window,x:.5}));assert.throws(()=>nativeSvgPatternField(fill,f,{}, {...window,y:-1000001}));
});
