const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to the isolated full-size PNG candidate.');
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-display-png-')),engine=new PhotoEngine({binary,root,timeout:115000}),store=createStore(path.join(root,'records')),files=new NativeFiles({engine,root,store});
 try{await run({root,engine,store,files});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
}
async function checkpoint({root,engine,store},id){
 const file=path.join(root,id+'.pcraft');await engine.request('doc.save',{path:file,format:'pcraft'});await store.write('graphs',id,{id,status:'saved',revision:1,checkpoint:file,graph:{}});return {id,revision:1};
}
function pngProfile(bytes){for(let at=8;at+12<=bytes.length;){const length=bytes.readUInt32BE(at),type=bytes.toString('ascii',at+4,at+8),data=bytes.subarray(at+8,at+8+length);if(type==='iCCP'){const end=data.indexOf(0);assert(end>=0);assert.equal(data[end+1],0);return require('node:zlib').inflateSync(data.subarray(end+2));}at+=12+length;}assert.fail('Retain the display sRGB ICC profile in exported PNG.');}
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
async function exportsEmpty(root){assert.deepEqual(await fs.readdir(path.join(root,'exports')),[]);}
test('Full-size display PNG retains both 24MP orientations, alpha and exact source-space patch pixels',{timeout:180000},()=>fixture(async context=>{
 const {root,engine,files}=context;
 for(const [width,height]of [[6000,4000],[4000,6000]]){
  await engine.request('doc.new',{width,height,mode:'rgb',depth:32,background:'transparent'});
  for(const [x,y]of [[32,24],[width-32,height-24]])await engine.request('engine.execute',{command:'paint.stroke',params:{points:[[x,y]],size:16,hardness:1,color:'#804020',opacity:.5}});
  const project=await checkpoint(context,'large-'+width),source=await fs.readFile(path.join(root,project.id+'.pcraft'));
  await engine.request('engine.execute',{command:'image.crop',params:{x:0,y:0,width:64,height:48,deleteCroppedPixels:false}});
  const reference=decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64'));await engine.request('doc.close');
  await engine.request('doc.new',{width:3,height:2,name:'Keep active'});
  const before=await engine.request('session.list'),info=await engine.request('doc.inspect'),output=await files.export(project,'png'),png=decode(output.bytes);
  assert.equal(png.width,width);assert.equal(png.height,height);assert.equal(png.depth,8);assert.equal(png.channels,4);
  for(let y=0;y<48;y++)assert.deepEqual(png.data.subarray(y*width*4,y*width*4+64*4),reference.data.subarray(y*64*4,(y+1)*64*4),'original-resolution patch row '+y);
  const a=(24*width+32)*4,b=((height-24)*width+width-32)*4;assert(png.data[a+3]>0&&png.data[a+3]<255);assert.deepEqual(png.data.subarray(a,a+4),png.data.subarray(b,b+4));assert.equal(png.data[3],0);
  assert.deepEqual(await engine.request('session.list'),before);assert.deepEqual(await engine.request('doc.inspect'),info);assert.equal(digest(await fs.readFile(path.join(root,project.id+'.pcraft'))),digest(source));await exportsEmpty(root);await engine.request('doc.close');
 }
}));
test('Display PNG composites before sRGB8 conversion for all working profiles/depths and fractional-alpha blends',{timeout:60000},()=>fixture(async context=>{
 const {root,engine,files}=context,width=64,height=48,source=path.join(root,'alpha.png'),data=Uint8Array.from({length:width*height*4},(_,i)=>[48+Math.floor(i/4)%128,72,176,Math.floor(i/4)%5===0?0:160][i%4]);
 await fs.writeFile(source,encode({width,height,channels:4,data}));
 for(const profile of ['srgb','display-p3','adobe-rgb-compat','prophoto-compat'])for(const depth of [8,16,32]){
  await engine.request('doc.open',{path:source});await engine.request('canvas.convertRgbProfile',{profile,depth,intent:'relative',bpc:true});
  await engine.request('engine.execute',{command:'layer.new.layer',params:{name:'Fractional screen'}});
  await engine.request('engine.execute',{command:'paint.stroke',params:{points:[[30,24]],size:32,hardness:1,color:'#f08040',opacity:.47}});
  await engine.request('engine.execute',{command:'layer.setProps',params:{blend:'screen',opacity:.63}});
  if(depth===32)await engine.request('engine.execute',{command:'image.adjustments.exposure',params:{exposure:1}});
  const referenceBytes=Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64'),reference=decode(referenceBytes),project=await checkpoint(context,profile+'-'+depth),file=path.join(root,project.id+'.pcraft'),hash=digest(await fs.readFile(file));
  const before=await engine.request('session.list'),info=await engine.request('doc.inspect'),outputBytes=(await files.export(project,'png')).bytes,output=decode(outputBytes);assert.deepEqual(pngProfile(outputBytes),pngProfile(referenceBytes));
  assert.equal(output.width,width);assert.equal(output.height,height);assert.equal(output.depth,8);assert.equal(output.channels,4);assert.deepEqual(output.data,reference.data,profile+' '+depth+' composite display pixels and alpha');
  assert.deepEqual(await engine.request('session.list'),before);assert.deepEqual(await engine.request('doc.inspect'),info);assert.equal(digest(await fs.readFile(file)),hash);await exportsEmpty(root);await engine.request('doc.close');
 }
 await assert.rejects(files.export({id:'missing',revision:1},'png',{profile:'srgb'}),/explicit output profile/);
}));
test('Display PNG refuses unauthorized paths/overbudget documents and preserves previous output on atomic failure',{timeout:20000},()=>fixture(async({root,engine})=>{
 await engine.request('doc.new',{width:12001,height:1,background:'transparent'});const file=path.join(root,'unchanged.png');await fs.writeFile(file,'retained');
 await assert.rejects(engine.request('canvas.saveDisplayPng',{path:file}),/24 megapixels/);assert.equal(await fs.readFile(file,'utf8'),'retained');await engine.request('doc.close');
 await engine.request('doc.new',{width:6001,height:4000,background:'transparent'});await assert.rejects(engine.request('canvas.saveDisplayPng',{path:file}),/24 megapixels/);assert.equal(await fs.readFile(file,'utf8'),'retained');await engine.request('doc.close');
 await engine.request('doc.new',{width:8,height:8,background:'transparent'});
 await assert.rejects(engine.request('canvas.saveDisplayPng',{path:path.join(root,'..','outside-png.png')}),/denied|outside|escap|authoriz/i);
 await assert.rejects(engine.request('canvas.saveDisplayPng',{path:path.join(root,'missing','out.png')}));assert.equal(await fs.readFile(file,'utf8'),'retained');
 assert.deepEqual((await fs.readdir(root)).filter(name=>name.includes('.tmp')),[]);
}));
test('Display PNG warning and write failures restore the original session and remove owned output directories',{timeout:20000},()=>fixture(async context=>{
 const {engine,files,root}=context;
 await engine.request('doc.new',{width:16,height:16,background:'transparent'});const project=await checkpoint(context,'failure');await engine.request('doc.close');await engine.request('doc.new',{width:8,height:8,name:'Keep original'});
 const session=await engine.request('session.list'),info=await engine.request('doc.inspect');
 for(const failure of ['warning','write']){
  files.engine={get child(){return engine.child;},get cleanupPending(){return engine.cleanupPending;},request:async(method,params)=>{if(method==='canvas.saveDisplayPng'&&failure==='write')throw Error('Synthetic owned PNG disk failure.');const value=await engine.request(method,params);return method==='canvas.saveDisplayPng'?{...value,warnings:['Synthetic native output warning.']}:value;}};
  await assert.rejects(files.export(project,'png'),failure==='write'?/disk failure/:/requires review.*output warning/);assert.deepEqual(await engine.request('session.list'),session);assert.deepEqual(await engine.request('doc.inspect'),info);await exportsEmpty(root);
 }
}));
test('Display PNG preserves artboard placement from negative-origin input and exact pixels across band seams',{timeout:20000},()=>fixture(async context=>{
 const {engine,files,root}=context;
 await engine.request('doc.new',{width:200,height:520,depth:32,background:'transparent'});
 await engine.request('engine.execute',{command:'layer.new.artboard',params:{rect:[-16,-8,96,520],background:'custom',color:'#804020'}});
 await engine.request('engine.execute',{command:'layer.new.layer',params:{name:'Seam alpha'}});
 await engine.request('engine.execute',{command:'paint.stroke',params:{points:[[48,248],[48,264]],size:64,hardness:.5,color:'#30c080',opacity:.47}});
 const referenceBytes=Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64'),reference=decode(referenceBytes),project=await checkpoint(context,'artboard'),output=decode((await files.export(project,'png')).bytes);
 assert.equal(output.width,reference.width);assert.equal(output.height,reference.height);assert.deepEqual(output.data,reference.data);await exportsEmpty(root);
}));
