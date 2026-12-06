import test from 'node:test';
import assert from 'node:assert/strict';
import {sharedGlyphFields} from '../src/design-shared-fields.mjs';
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
