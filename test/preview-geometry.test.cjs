const {test}=require('node:test'),assert=require('node:assert/strict'),{sourceFrame,previewGeometry}=require('../src/native/preview-geometry.cjs');
const valid=()=>({version:1,canvasSize:[4096,3072],sourceBounds:[0,0,4096,3072],previewSize:[2048,1536],scale:[.5,.5]});
test('Bounded preview geometry retains original coordinates and exact independent axis scales',()=>{
 const input=valid(),out=previewGeometry(input,4096,3072);assert.deepEqual(out,input);out.previewSize[0]=1;assert.equal(input.previewSize[0],2048);
 const odd={version:1,canvasSize:[4095,3071],sourceBounds:[0,0,4095,3071],previewSize:[2048,1536],scale:[2048/4095,1536/3071]};assert.deepEqual(previewGeometry(odd,4095,3071),odd);
});
test('Wrong source frames, forged scales, dimensions and extra authority refuse visibly',()=>{
 for(const patch of [{sourceBounds:[-1,0,4095,3072]},{sourceBounds:[0,0,8192,3072]},{canvasSize:[2048,1536]},{previewSize:[4096,3072]},{scale:[1,1]},{scale:[NaN,.5]},{path:'/unowned'}])assert.throws(()=>previewGeometry({...valid(),...patch},4096,3072),/geometry|frame|preview|scale/);
 assert.throws(()=>sourceFrame(4096,3072,[0,0,4096,3073]),/retained original/);
});
test('Display geometry binds actual PNG dimensions and profile instead of trusting matching metadata',()=>{
 const {encode}=require('fast-png'),bytes=Buffer.from(encode({width:4,height:2,channels:4,data:new Uint8Array(32).fill(255)})),geometry={version:1,canvasSize:[8,4],sourceBounds:[0,0,8,4],previewSize:[4,2],scale:[.5,.5]},preview={width:4,height:2,mime:'image/png',profile:'sRGB',base64:bytes.toString('base64')};
 assert.deepEqual(previewGeometry(geometry,8,4,preview),geometry);
 for(const patch of [{width:8},{profile:'other'},{mime:'image/jpeg'},{base64:'not PNG'}])assert.throws(()=>previewGeometry(geometry,8,4,{...preview,...patch}),/preview|PNG/);
 const wrong=Buffer.from(bytes);wrong.writeUInt32BE(5,16);assert.throws(()=>previewGeometry(geometry,8,4,{...preview,base64:wrong.toString('base64')}),/dimensions/);
});
