const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {NativeFiles}=require('../../src/native/files.cjs');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify actual native model color boundaries.');
const width=8,height=6,source='data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data:Uint8Array.from({length:width*height*4},(_,i)=>[64,128,96,128][i%4])})).toString('base64'),profiles=[['sRGB','srgb'],['Display P3','display-p3'],['Adobe RGB','adobe-rgb-compat'],['ProPhoto RGB','prophoto-compat']];
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-model-profile-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{await run({root,engine,store,renderer});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
async function open({engine,renderer,store},profile,depth){const graph={source,operations:[{label:'Image color and depth',settings:{model:'RGB',profile,depth:depth===32?'32-bit float':depth+'-bit'}}]},result=await renderer.render({id:'model-profile-'+profile+'-'+depth,graph}),record=await store.read('graphs',result.nativeProject.id),before=await fs.readFile(record.checkpoint),opened=await engine.request('doc.open',{path:record.checkpoint});return {record,before,opened};}
function inputColor(bytes){for(let c=0;c<4;c++)assert(Math.abs(bytes.readFloatLE(c*4)-[64/255,128/255,96/255,128/255][c])<=3/255,'Model input must be encoded sRGB with scalar alpha.');}
test('Real-ESRGAN color-boundary mapping preserves working profile, depth, alpha and original data',{timeout:30000},()=>fixture(async f=>{
 for(const [profile,id]of profiles)for(const depth of [8,16,32]){
  const {root,engine}=f,{record,before,opened}=await open(f,profile,depth);
  try{const input=path.join(root,'upscale-input-'+id+'-'+depth+'.f32');await engine.request('canvas.modelInput',{path:input});const bytes=await fs.readFile(input);inputColor(bytes);
   const output=Buffer.alloc(width*4*height*4*16);for(let y=0;y<height*4;y++)for(let x=0;x<width*4;x++)bytes.copy(output,(y*width*4+x)*16,(Math.floor(y/4)*width+Math.floor(x/4))*16,(Math.floor(y/4)*width+Math.floor(x/4)+1)*16);const file=path.join(root,'upscale-output.f32');await fs.writeFile(file,output);
   await engine.request('canvas.modelOutput',{path:file,width:width*4,height:height*4});const info=await engine.request('doc.inspect');assert.equal(info.depth,depth);assert.equal(info.width,width*4);const actual=await engine.request('engine.execute',{command:'edit.profileInfo',params:{}}),expected=await engine.request('engine.execute',{command:'edit.profileInfo',params:{profile:id}});assert.equal(actual.profile.description,expected.profile.description);
   const frame=decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64'));for(let c=0;c<4;c++)assert(Math.abs(frame.data[c]-[64,128,96,128][c])<=3,'Returned model RGB must convert into the working space before display.');assert(info.layers.some(l=>!l.visible&&l.kind==='Smart Object'));
  }finally{await engine.request('doc.close',{index:opened.index});}assert.deepEqual(await fs.readFile(record.checkpoint),before);
 }
}));
test('LaMa color-boundary mapping preserves unselected samples, scalar alpha and source checkpoints',{timeout:30000},()=>fixture(async f=>{
 const {root,engine}=f,mask=Buffer.alloc(width*height);mask[2*width+2]=255;mask[2*width+3]=128;const pixels=Buffer.alloc(3*512*512*4);for(let c=0;c<3;c++)for(let i=0;i<512*512;i++)pixels.writeFloatLE([.8,.2,.1][c],(c*512*512+i)*4);const output=path.join(root,'lama-output.f32'),coverage=path.join(root,'lama-mask.u8');await fs.writeFile(output,pixels);await fs.writeFile(coverage,mask);
 for(const [profile]of profiles)for(const depth of [8,16,32]){
  const {record,before,opened}=await open(f,profile,depth);
  try{const input=path.join(root,'lama-input-'+profile+'-'+depth+'.f32'),capture=await engine.request('canvas.inpaintInput',{path:input}),original=await fs.readFile(input);inputColor(original);await engine.request('canvas.inpaintOutput',{document:capture.document,path:output,mask:coverage,roi:{x:0,y:0,side:512}});
   const afterFile=path.join(root,'lama-after-'+profile+'-'+depth+'.f32');await engine.request('canvas.inpaintInput',{path:afterFile});const after=await fs.readFile(afterFile);for(let i=0;i<width*height;i++){assert.equal(after.readFloatLE(i*16+12),original.readFloatLE(i*16+12));if(!mask[i])assert.deepEqual(after.subarray(i*16,i*16+16),original.subarray(i*16,i*16+16));}for(let c=0;c<3;c++)assert(Math.abs(after.readFloatLE((2*width+2)*16+c*4)-[.8,.2,.1][c])<=3/255,'Selected model pixels must return to the original working space.');
  }finally{await engine.request('doc.close',{index:opened.index});}assert.deepEqual(await fs.readFile(record.checkpoint),before);
 }
}));

test('Native import carries exact bundled working profile and depth through Photo settings',{timeout:30000},()=>fixture(async f=>{
 const {importedColorSettings}=await import('../../src/photo-color.mjs'),files=new NativeFiles(f);
 for(const [profile,id]of profiles)for(const depth of [8,16,32]){
  const {record,before,opened}=await open(f,profile,depth);await f.engine.request('doc.close',{index:opened.index});
  const result=await files.import(record.checkpoint);assert.equal(result.workingProfile,id);assert.equal(result.depth,depth);
  const settings=importedColorSettings(result);if(id==='srgb'&&depth===32)assert.equal(settings,null);else assert.deepEqual(settings,{model:'RGB',profile,depth:depth===32?'32-bit float':depth+'-bit'});
  const rendered=await f.renderer.render({id:'reimport-'+id+'-'+depth,graph:{source:'data:image/png;base64,'+result.preview.base64,nativeSource:result.nativeSource,operations:settings?[{label:'Image color and depth',settings}]:[]}}),saved=await f.store.read('graphs',rendered.nativeProject.id),doc=await f.engine.request('doc.open',{path:saved.checkpoint});
  try{assert.equal(rendered.nativeProject.profile,profile);assert.equal(saved.profile,profile);assert.equal((await f.engine.request('canvas.rgbWorkingProfile')).profile,id);assert.equal((await f.engine.request('doc.inspect')).depth,depth);}finally{await f.engine.request('doc.close',{index:doc.index});}
  assert.deepEqual(await fs.readFile(record.checkpoint),before);
 }
}));

test('Wide-gamut model input refuses colors outside SDR sRGB without editing the source',{timeout:10000},()=>fixture(async({root,engine})=>{
 const {context}=require('../../src/native/lama.cjs');const opened=await engine.request('doc.new',{width:4,height:3,depth:32,background:'transparent'});
 try{await engine.request('canvas.convertRgbProfile',{profile:'display-p3',depth:32});await engine.request('engine.execute',{command:'edit.fill',params:{contents:'color',color:[0,1,0,1],opacity:100,mode:'normal'}});
  const input=path.join(root,'rejected.f32');await assert.rejects(engine.request('canvas.modelInput',{path:input}),/out-of-sRGB-gamut/);await assert.rejects(fs.access(input),{code:'ENOENT'});assert.equal((await engine.request('canvas.rgbWorkingProfile')).profile,'display-p3');
  const captured=path.join(root,'context.f32');await engine.request('canvas.inpaintInput',{path:captured});const data=await fs.readFile(captured),mask=Buffer.alloc(12,255);assert.throws(()=>context(new Float32Array(data.buffer,data.byteOffset,data.byteLength/4),4,3,mask),/HDR|sRGB/);
 }finally{await engine.request('doc.close',{index:opened.document});}
}));
