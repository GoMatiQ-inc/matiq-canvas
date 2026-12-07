import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedGlyphFields,linearSvgLayers} from '../src/design-shared-fields.mjs';
const parts=['<path d="M0 0L1 0L1 1Z" fill="#f00"/>','<path d="M1 0L2 0L2 1Z" fill="#00f"/>'],reference=['M0 0 L2 0 L2 1 Z'],frame={width:100,height:100};
test('SVG field work is cumulative and admission failure preserves a smaller valid retry',()=>{
 const budget={work:63_900_000};sharedGlyphFields(parts,reference,frame,budget,'caret');assert.equal(budget.work,63_980_000);
 assert.throws(()=>sharedGlyphFields(parts,reference,frame,budget,'caret'),/cumulative pixel passes/);assert.equal(budget.work,63_980_000);
 sharedGlyphFields(parts,reference,{width:10,height:10},budget,'caret');assert.equal(budget.work,63_980_800);
});
test('Missing or invalid SVG field references fail before consuming work',()=>{
 for(const [paths,page]of [[[],frame],[['M0 0"><script>'],frame],[reference,{width:4097,height:10}]]){
  const budget={work:0};assert.throws(()=>sharedGlyphFields(parts,paths,page,budget,'caret'));assert.equal(budget.work,0);
 }
});


test('SVG field mode is explicit and invalid modes do not consume work',()=>{
 const budget={work:0};assert.throws(()=>sharedGlyphFields(parts,reference,frame,budget,'guess'));assert.equal(budget.work,0);assert(sharedGlyphFields(parts,reference,frame,budget,'layers'));
});

test('Ordered SVG appearances preserve vector paints, negative bleed origin and cumulative admission',()=>{
 const paints=['<path d="M0 0L20 0L20 20Z" fill="red"/>','<path d="M0 0L20 0L20 20Z" fill="blue" opacity=".5"/>'],budget={work:0};
 const svg=linearSvgLayers(paints,{x:-2,y:-3,width:24,height:26},budget);assert.equal(budget.work,3744);assert(svg.includes('translate(2 3)'));assert(svg.includes('<rect x="-2" y="-3" width="24" height="26" fill="none" stroke="none"/>'));assert(svg.includes('color-interpolation-filters="linearRGB"'));assert(svg.indexOf('in="paint0"')<svg.indexOf('in="paint1"'));assert(!svg.includes('data:image'));
 for(const [parts,frame]of [[[],{width:2,height:2}],[paints,{width:4097,height:2}],[paints,{x:0.5,width:2,height:2}]]){const before=budget.work;assert.throws(()=>linearSvgLayers(parts,frame,budget));assert.equal(budget.work,before);}
 const full={work:63999999};assert.throws(()=>linearSvgLayers(paints,{width:2,height:2},full),/cumulative/);assert.equal(full.work,63999999);
});

test('Ordered SVG blends preserve original source order and bound cumulative serialized bytes',()=>{
 const parts=['<rect width="20" height="20" fill="red"/>','<rect width="20" height="20" fill="blue"/>'],budget={work:0};
 const svg=linearSvgLayers(parts,{width:20,height:20},budget,['source-over','multiply']);assert(svg.includes('<feBlend in="paint1" in2="paint0" mode="multiply" result="blend1"/>'));assert.equal(budget.work,2800);assert(budget.bytes>0);
 for(const modes of [['multiply'],['source-over','guess']]){const before={...budget};assert.throws(()=>linearSvgLayers(parts,{width:20,height:20},budget,modes),/proven SVG/);assert.deepEqual(budget,before);}
 const bytes={work:0,bytes:64*1024*1024-1};assert.throws(()=>linearSvgLayers(parts,{width:20,height:20},bytes),/markup/);assert.deepEqual(bytes,{work:0,bytes:64*1024*1024-1});
});
