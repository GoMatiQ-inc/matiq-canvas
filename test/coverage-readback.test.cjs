const {test}=require('node:test'),assert=require('node:assert/strict'),{encode,decode}=require('fast-png'),{canonicalCoverage}=require('./fixtures/coverage-readback.cjs');
test('Coverage fixture canonicalization compares alpha values across different irrelevant RGB bytes',()=>{
 const make=(rgb,alpha)=>Buffer.from(encode({width:2,height:1,channels:4,data:Uint8Array.from([...rgb,alpha,...rgb,255])})),a=canonicalCoverage(make([1,2,3],128)),b=canonicalCoverage(make([240,230,220],128));
 assert.equal(a,b);assert.notEqual(a,canonicalCoverage(make([1,2,3],127)));assert.deepEqual([...decode(Buffer.from(a.split(',')[1],'base64')).data],[255,255,255,128,255,255,255,255]);assert.equal(canonicalCoverage(undefined),undefined);
});
