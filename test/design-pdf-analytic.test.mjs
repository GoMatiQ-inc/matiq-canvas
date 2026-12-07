import {test} from 'node:test';
import assert from 'node:assert/strict';
import {analyticPdfSource} from '../src/design-pdf-analytic.mjs';
const rect=()=>({kind:'rect',width:140,height:60,matrix:[1,0,0,1,100,50],fill:'#40a0c0ff',opacity:.35,blend:'normal',styles:[],clips:[]});
const scene=(overlap=false)=>({width:200,height:100,background:'#a060c0ff',objects:[...(overlap?[rect()]:[]),{kind:'text',blend:'normal',opacity:1}],groups:[]});
test('Analytic source keeps the exact opaque page and optional prior rectangle unchanged',()=>{
 for(const overlap of [false,true]){const input=scene(overlap),before=structuredClone(input),result=analyticPdfSource(input);assert.equal(result.node,input.objects.at(-1));assert.equal(result.index,overlap?1:0);assert.equal(result.overlap,overlap);assert.deepEqual(input,before);}
});
test('Only the outer owned blend can address the real page backdrop',()=>{
 const input=scene();input.groups=[{start:0,end:1,opacity:.7,blend:'multiply'}];assert(analyticPdfSource(input));input.objects[0].blend='screen';assert.equal(analyticPdfSource(input),undefined);input.objects[0].blend='normal';input.groups.push({start:0,end:1,opacity:1,blend:'normal'});assert.equal(analyticPdfSource(input),undefined);input.groups[0].blend='normal';input.groups[1].blend='screen';assert(analyticPdfSource(input));input.groups=[];input.objects[0].blend='multiply';assert(analyticPdfSource(input));
});
test('Unowned prior geometry, shared isolation and transparent backdrops remain guarded',()=>{
 for(const mutate of [s=>s.background='#a060c080',s=>s.objects[0].matrix[4]+=.5,s=>s.objects[0].stroke={width:1},s=>s.objects[0].styles=[{kind:'dropShadow'}],s=>s.objects[0].clips=[{}],s=>s.groups=[{start:0,end:2,opacity:1,blend:'normal'}],s=>s.groups=[{start:0,end:1,opacity:.5,blend:'normal'}]]){const input=scene(true);mutate(input);const before=structuredClone(input);assert.equal(analyticPdfSource(input),undefined);assert.deepEqual(input,before);}
 const input=scene(true);input.groups=[{start:0,end:1,opacity:1,blend:'normal'}];assert(analyticPdfSource(input));
});
test('Several earlier source rectangles retain ordered ownership without mutating original scenes',()=>{
 for(const count of [2,3]){const input=scene();input.objects.unshift(...Array.from({length:count},(_,i)=>({...rect(),matrix:[1,0,0,1,80+i*20,50],opacity:.25+i*.1})));input.groups=[{start:count,end:count+1,opacity:.7,blend:'multiply'}];const before=structuredClone(input),result=analyticPdfSource(input);assert.equal(result.index,count);assert.equal(result.overlap,true);assert.equal(result.priorAlpha,.25);assert.deepEqual(input,before);input.groups.push({start:0,end:count+1,opacity:1,blend:'normal'});assert.equal(analyticPdfSource(input),undefined);}
 const input=scene();input.objects.unshift(...Array.from({length:4},rect));assert.equal(analyticPdfSource(input),undefined);
});
