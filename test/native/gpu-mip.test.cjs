const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify the actual GPU mip worker.');
const linear=value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4;
const display=value=>Math.round(255*(value<=.0031308?12.92*value:1.055*value**(1/2.4)-.055));
function reference(data,width,height,w,h){
 const output=new Uint8Array(w*h*4),sx=width/w,sy=height/h;
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const sum=[0,0,0,0],left=x*sx,right=(x+1)*sx,top=y*sy,bottom=(y+1)*sy;
  for(let yy=Math.floor(top);yy<Math.ceil(bottom);yy++)for(let xx=Math.floor(left);xx<Math.ceil(right);xx++){
   const weight=(Math.min(right,xx+1)-Math.max(left,xx))*(Math.min(bottom,yy+1)-Math.max(top,yy)),at=(yy*width+xx)*4,alpha=data[at+3]/255;
   for(let c=0;c<3;c++)sum[c]+=linear(data[at+c]/255)*alpha*weight;
   sum[3]+=alpha*weight;
  }
  const at=(y*w+x)*4;for(let c=0;c<3;c++)output[at+c]=sum[3]?display(sum[c]/sum[3]):0;output[at+3]=Math.round(sum[3]*255/(sx*sy));
 }
 return output;
}
test('Actual native IPC GPU mips preserve fractional alpha and neighbor seams, reuse warm LODs and release closed sources',{timeout:45000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-gpu-mip-')),engine=new PhotoEngine({binary,root}),width=515,height=259,data=new Uint8Array(width*height*4);
 const file=path.join(root,'source.png');
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=(y*width+x)*4;data.set([(x*19)%256,(y*31)%256,(x+y)%2?240:15,((x+3*y)%7)*40],at);}
 const bytes=Buffer.from(encode({width,height,data,channels:4,depth:8}));await fs.writeFile(file,bytes);
 try{
  await engine.request('doc.open',{path:file});await engine.request('canvas.convertRgbProfile',{profile:'srgb',depth:32,intent:'relative',bpc:true});
  const first=await engine.request('canvas.render',{mode:'auto',maxSide:63}),image=decode(Buffer.from(first.base64,'base64')),info=first.rendering;
  assert.equal(info.backend,'gpu','A CPU fallback does not prove GPU mip generation: '+JSON.stringify(info));
  assert(info.mipLevelsGenerated>0);assert(info.gpuLodSamples>0);assert.equal(info.proxyScale,1);assert.equal(info.mipSnapshotCount,1);
  const expected=reference(data,width,height,image.width,image.height);
  for(let at=0;at<expected.length;at++)assert(Math.abs(image.data[at]-expected[at])<=2,'Match the independent linear premultiplied area reference at channel '+at);
  const warm=await engine.request('canvas.render',{mode:'auto',maxSide:63});assert.equal(warm.rendering.mipLevelsGenerated,0);assert(warm.rendering.mipCacheHits>0);assert.equal(warm.base64,first.base64);
  await engine.request('doc.close');assert.equal((await engine.request('session.list')).documents.length,0);
  await engine.request('doc.open',{path:file});await engine.request('canvas.convertRgbProfile',{profile:'srgb',depth:32,intent:'relative',bpc:true});const reopened=await engine.request('canvas.render',{mode:'auto',maxSide:63});
  assert(reopened.rendering.mipLevelsGenerated>0);assert.equal(reopened.rendering.mipSnapshotCount,1);assert.equal(reopened.base64,first.base64);
  const cpu=await engine.request('canvas.render',{mode:'cpu',maxSide:63});assert.equal(cpu.rendering.backend,'cpu');
  assert.deepEqual(await fs.readFile(file),bytes);console.log('Actual IPC GPU mip evidence: '+JSON.stringify(info));
 }finally{
  const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');
 }
});
