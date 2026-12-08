const {test}=require('node:test'),assert=require('node:assert/strict');
const {pdfImportOptions,pdfImportMetadata}=require('../src/photo-pdf-import.mjs');
test('PDF choices preserve explicit pages and resolution with bounded work and strict metadata',()=>{
 assert.deepEqual(pdfImportOptions(),{dpi:300,pages:[1,1]});assert.deepEqual(pdfImportOptions({dpi:72.5,pages:[2,4]}),{dpi:72.5,pages:[2,4]});
 for(const value of [null,[],{dpi:0,pages:[1,1]},{dpi:601,pages:[1,1]},{dpi:72,pages:[0,1]},{dpi:72,pages:[3,2]},{dpi:72,pages:[1,17]},{dpi:72,pages:[1.5,2]},{dpi:72,pages:[1,1],editable:true},{dpi:NaN,pages:[1,1]}])assert.throws(()=>pdfImportOptions(value));
 const metadata={dpi:72,pages:[2,2],actualDpi:36};assert.deepEqual(pdfImportMetadata(metadata),metadata);
 for(const patch of [{actualDpi:0},{actualDpi:73},{actualDpi:NaN},{editable:true},{pages:[2,1]}])assert.throws(()=>pdfImportMetadata({...metadata,...patch}));
});
