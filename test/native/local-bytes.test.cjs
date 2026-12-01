const {test}=require('node:test'),assert=require('node:assert/strict'),{embeddedDataBlob}=require('../../src/local-bytes.mjs');
test('Embedded imports retain exact bytes and MIME without a network fetch',async()=>{
 const bytes=Uint8Array.from([0,127,128,255]),url='data:font/woff2;base64,'+Buffer.from(bytes).toString('base64'),blob=embeddedDataBlob(url,4,'font');
 assert.equal(blob.type,'font/woff2');assert.deepEqual(new Uint8Array(await blob.arrayBuffer()),bytes);
});
test('Malformed and non-embedded data produce actionable recovery errors',()=>{
 for(const value of ['https://invalid.example/font','data:font/woff2,plain','data:font/woff2;base64,%%%'])assert.throws(()=>embeddedDataBlob(value,8,'font'),/Reimport|Restore/);
});
test('Embedded byte limits reject oversized payloads before native export',()=>{
 assert.throws(()=>embeddedDataBlob('data:font/woff2;base64,AQIDBA==',3,'font'),/size limit/);
 assert.throws(()=>embeddedDataBlob('data:font/woff2;base64,'+'A'.repeat(2000),3,'font'),/size limit/);
});
