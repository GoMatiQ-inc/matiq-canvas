const {test}=require('node:test'),assert=require('node:assert/strict'),{localLookup,lookupParams}=require('../src/photo-lookup.mjs');
test('Local LUT payloads retain data and reject paths, invalid formats, controls and excess UTF-8 bytes',()=>{
 const table={fileName:'Studio.cube',lutFormat:'cube',data:'LUT_3D_SIZE 2\n'};assert.deepEqual(localLookup(table),table);
 for(const patch of [{fileName:'../Studio.cube'},{fileName:'x\n.cube'},{lutFormat:'js'},{data:''},{data:'é'.repeat(4*1024*1024+1)}])assert.throws(()=>localLookup({...table,...patch}),/Choose a local/);
 assert.throws(()=>lookupParams({file:'/outside.cube'}),/Import local LUT/);assert.throws(()=>lookupParams({lut:'custom local file'}),/Choose a local/);
 assert.deepEqual(lookupParams({lut:'custom local file',...table,interpolation:'tetrahedral',dither:true}),{...table,interpolation:'tetrahedral',dither:true});
 for(const settings of [{lut:'missing'},{interpolation:'nearest'},{dither:'yes'}])assert.throws(()=>lookupParams(settings));
});
test('Built-in look choices retain their mappings and optional custom payload without activating it',()=>{
 assert.deepEqual(lookupParams({lut:'warm film',data:'kept but unused'}),{lut:'warm',interpolation:'trilinear',dither:false});
 assert.equal(require('../src/native/adjustments.cjs').nativeAdjustment({kind:'Color lookup',opacity:80,settings:{lut:'cool film',intensity:25}}).params.opacity,.2);
});
