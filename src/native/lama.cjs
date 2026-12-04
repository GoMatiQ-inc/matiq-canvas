const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),manifest=require('../../models/lama-fp32.json');
function context(rgba,width,height,coverage){
 if(!(rgba instanceof Float32Array)||rgba.length!==width*height*4||!(coverage instanceof Uint8Array)||coverage.length!==width*height||!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>4096||height>4096||width*height>16_000_000)throw Error('Provide matching bounded native float pixels and selection coverage before removal.');
 let x0=width,y0=height,x1=-1,y1=-1;for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(coverage[y*width+x]){x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}
 if(x1<0)throw Error('Select a nonempty object or area before local LaMa removal.');
 const side=Math.max(512,x1-x0+1+128,y1-y0+1+128),x=Math.max(0,Math.min(Math.floor((x0+x1+1-side)/2),Math.max(0,width-side))),y=Math.max(0,Math.min(Math.floor((y0+y1+1-side)/2),Math.max(0,height-side))),roi={x,y,side},image=new Float32Array(3*512*512),mask=new Float32Array(512*512),reflect=(v,size)=>{if(size===1)return 0;const period=2*(size-1),q=((v%period)+period)%period;return q<size?q:period-q;};
 const at=(px,py,c)=>{const v=rgba[(reflect(py,height)*width+reflect(px,width))*4+c];if(!Number.isFinite(v)||v < -4*2**-23||v>1+4*2**-23)throw Error('LaMa needs SDR sRGB context. Keep the HDR or out-of-sRGB-gamut original and choose a manual retouch tool.');return Math.max(0,Math.min(1,v));};
 for(let v=0;v<512;v++)for(let u=0;u<512;u++){const i=v*512+u,sx=x+(u+.5)*side/512-.5,sy=y+(v+.5)*side/512-.5,ix=Math.floor(sx),iy=Math.floor(sy),fx=sx-ix,fy=sy-iy;for(let c=0;c<3;c++)image[c*512*512+i]=(at(ix,iy,c)*(1-fx)+at(ix+1,iy,c)*fx)*(1-fy)+(at(ix,iy+1,c)*(1-fx)+at(ix+1,iy+1,c)*fx)*fy;
  // Conservative mask downsampling must not lose small selected pixels.
  for(let py=Math.max(0,Math.floor(y+v*side/512));py<Math.min(height,Math.ceil(y+(v+1)*side/512))&&!mask[i];py++)for(let px=Math.max(0,Math.floor(x+u*side/512));px<Math.min(width,Math.ceil(x+(u+1)*side/512));px++)if(coverage[py*width+px]){mask[i]=1;break;}
 }
 return {image,mask,roi};
}
class Lama{
 constructor(root){this.root=root;this.session=null;}
 async open(){if(this.session)return;const entry=manifest.files[0],bytes=await fs.readFile(path.join(this.root,entry.path));if(bytes.length!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('Restore the exact pinned LaMa model before removal.');const ort=require('onnxruntime-web');ort.env.wasm.numThreads=1;this.session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});}
 async remove(image,mask){
  if(!(image instanceof Float32Array)||image.length!==3*512*512||image.some(v=>!Number.isFinite(v)||v<0||v>1)||!(mask instanceof Float32Array)||mask.length!==512*512||mask.some(v=>v!==0&&v!==1)||!mask.some(v=>v===1))throw Error('Provide finite 512-pixel SDR RGB context and a nonempty binary removal mask.');
  await this.open();const ort=require('onnxruntime-web'),result=await this.session.run({image:new ort.Tensor('float32',image,[1,3,512,512]),mask:new ort.Tensor('float32',mask,[1,1,512,512])}),output=result.output;
  if(!output||output.type!=='float32'||JSON.stringify(output.dims)!=='[1,3,512,512]'||output.data.length!==image.length||output.data.some(v=>!Number.isFinite(v)||v<0||v>255))throw Error('LaMa returned unsupported or invalid pixels. Keep your original and retry with the pinned package.');
  return {rgb:Float32Array.from(output.data,v=>v/255),model:manifest.id,revision:manifest.revision};
 }
 async close(){const session=this.session;this.session=null;if(session)await session.release();}
}
module.exports={Lama,context};
