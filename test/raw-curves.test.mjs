import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rawCurve,rawSplits} from '../src/photo-raw-curve.mjs';
test('RAW curve admission preserves valid data and refuses malformed or lossy ordering',()=>{
 const value=[[0,0],[64.5,110],[180,210],[255,255]],before=structuredClone(value);assert.deepEqual(rawCurve(value),value);assert.deepEqual(value,before);assert.notEqual(rawCurve(value),value);assert.deepEqual(rawCurve(),[]);
 for(const bad of [null,{},[[0,0]],Array.from({length:17},(_,i)=>[i,i]),[[0,NaN],[255,255]],[[0,0],[0,2]],[[0,0],[.5,2]],[[255,255],[0,0]],[[0,0],[255,256]],[[0,,],[255,255]]])assert.throws(()=>rawCurve(bad));
 assert.deepEqual(rawSplits(),[25,50,75]);assert.deepEqual(rawSplits([0,49.5,100]),[0,49.5,100]);
 for(const bad of [null,[],[50,25,75],[25,25,75],[25,50,Infinity],[0,,100]])assert.throws(()=>rawSplits(bad));
});
