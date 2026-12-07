import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {nativeSvgImage} from '../src/design-svg-images.mjs';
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
