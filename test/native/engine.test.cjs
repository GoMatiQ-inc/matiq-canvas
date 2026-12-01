const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto');
const {encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to the built Canvas worker; native image tests must not be skipped.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-native-image-')),engine=new PhotoEngine({binary,root,timeout:10000});let pid;try{await run(engine,root);pid=engine.child?.pid;}finally{pid||=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
async function raster(root,color=[64,128,96,255]){const data=new Uint8Array(64*48*4);for(let i=0;i<data.length;i+=4)data.set(color,i);const bytes=encode({width:64,height:48,data,channels:4,depth:8}),file=path.join(root,'original.png');await fs.writeFile(file,bytes);return{file,bytes};}
const execute=(engine,command,params={})=>engine.request('engine.execute',{command,params});
const preview=async engine=>{const result=await engine.request('canvas.render',{maxSide:64});assert.equal(result.profile,'sRGB');const bytes=Buffer.from(result.base64,'base64');assert(bytes.includes(Buffer.from('iCCP')),'Display PNG must identify its sRGB profile.');return decode(bytes);};
const pixel=(image,x,y)=>[...image.data.slice((y*image.width+x)*4,(y*image.width+x)*4+4)];
// Independent float64 sRGB transfer, not a call into the production compositor.
function exposed(value,stops){const c=value/255,linear=c<=.04045?c/12.92:((c+.055)/1.055)**2.4,light=linear*2**stops,encoded=light<=.0031308?12.92*light:1.055*light**(1/2.4)-.055;return Math.round(Math.min(1,Math.max(0,encoded))*255);}
function near(actual,expected){assert.equal(actual.length,expected.length);actual.forEach((v,i)=>assert(Math.abs(v-expected[i])<=1,'channel '+i+': '+v+' differs from '+expected[i]));}
test('Float preview encodes after linear processing and retains low-light precision',{timeout:30000},()=>fixture(async(engine,root)=>{
 for(const value of [0,1,2,3,8,16,32,64,128,192,250,255]){const source=await raster(root,[value,value,value,255]);await engine.request('doc.open',{path:source.file});await execute(engine,'image.mode.bits32');near(pixel(await preview(engine),0,0),[value,value,value,255]);await execute(engine,'layer.newAdjustmentLayer.exposure',{exposure:1});near(pixel(await preview(engine),0,0),[exposed(value,1),exposed(value,1),exposed(value,1),255]);await engine.request('doc.close');}
}));
test('A native adjustment mask restores original pixels and survives editable save/reopen',{timeout:30000},()=>fixture(async(engine,root)=>{
 const source=await raster(root),hash=bytes=>createHash('sha256').update(bytes).digest('hex');await engine.request('doc.open',{path:source.file});await execute(engine,'image.mode.bits32');const adjustment=await execute(engine,'layer.newAdjustmentLayer.exposure',{exposure:1,name:'Exposure'});assert(Number.isInteger(adjustment.layer));await execute(engine,'paint.stroke',{points:[[32,24]],size:12,hardness:1,flow:1,opacity:1,color:'#000000',target:'mask'});
 const before=await preview(engine);near(pixel(before,32,24),[64,128,96,255]);near(pixel(before,0,0),[exposed(64,1),exposed(128,1),exposed(96,1),255]);assert.equal(hash(await fs.readFile(source.file)),hash(source.bytes));
 const saved=path.join(root,'editable.pcraft');await engine.request('doc.save',{path:saved,format:'pcraft'});await engine.request('doc.close');await engine.request('doc.open',{path:saved});const document=await engine.request('doc.inspect');assert.equal(document.depth,32);assert(document.layers.some(layer=>layer.name==='Exposure'&&layer.hasMask));const after=await preview(engine);assert.deepEqual(after.data,before.data);
}));
test('Float adjustment stacks retain highlights beyond the display range',{timeout:30000},()=>fixture(async(engine,root)=>{
 const source=await raster(root,[250,192,128,255]);await engine.request('doc.open',{path:source.file});await execute(engine,'image.mode.bits32');await execute(engine,'layer.newAdjustmentLayer.exposure',{exposure:2});await execute(engine,'layer.newAdjustmentLayer.exposure',{exposure:-2});near(pixel(await preview(engine),0,0),[250,192,128,255]);
}));
test('Native workspace roots deny arbitrary files and invalid preview bounds',{timeout:30000},()=>fixture(async(engine,root)=>{
 await assert.rejects(engine.request('doc.open',{path:path.join(root,'..','outside.png')}),/outside|authority|parent|root/i);await engine.request('doc.new',{width:8,height:8});await assert.rejects(engine.request('canvas.render',{maxSide:0}),/1 to 4096/);
}));
