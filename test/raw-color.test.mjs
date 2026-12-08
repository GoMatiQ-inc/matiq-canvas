import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rawColorArray,rawGrade} from '../src/photo-raw-color.mjs';
test('RAW color admission preserves independent bands and rejects malformed controls',()=>{
 const band=[50,0,-20,0,0,0,0,30];assert.deepEqual(rawColorArray(band,8),band);assert.notEqual(rawColorArray(band,8),band);assert.deepEqual(rawColorArray(undefined,3),[0,0,0]);
 for(const bad of [null,[],[1,2,3],Array(8),[101,0,0,0,0,0,0,0],[NaN,0,0,0,0,0,0,0]])assert.throws(()=>rawColorArray(bad,8));
 const wheel={hue:360,sat:45,lum:-20};assert.deepEqual(rawGrade(wheel),{hue:0,sat:45,lum:-20});assert.equal(wheel.hue,360);assert.deepEqual(rawGrade(),{hue:0,sat:0,lum:0});
 for(const bad of [null,[],{hue:null},{hue:361},{sat:101},{lum:-101},{hue:Infinity},{hue:0,mode:'unknown'}])assert.throws(()=>rawGrade(bad));
});
