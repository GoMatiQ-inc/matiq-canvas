const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const manifest=require('../../models/realesrgan-general-x4v3.json');
class RealEsrgan{
 constructor(root){this.root=root;this.session=null;}
 async open(){if(this.session)return;const entry=manifest.files[0],bytes=await fs.readFile(path.join(this.root,entry.path));if(bytes.length!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('Restore the exact pinned Real-ESRGAN package before inference.');const ort=require('onnxruntime-web');ort.env.wasm.numThreads=1;this.session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});}
 async upscale(rgb,width,height,{tile=64}={}){
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>1024||height>1024||width*height>1_000_000||!(rgb instanceof Float32Array)||rgb.length!==3*width*height||rgb.some(v=>!Number.isFinite(v)||v<0||v>1))throw Error('Use finite sRGB model samples in [0,1], up to one megapixel and 1024 pixels per side. Keep HDR originals and choose ordinary resampling for them.');
  if(!Number.isInteger(tile)||tile<1||tile>256)throw Error('Choose an inference tile size from 1 to 256 source pixels.');
  await this.open();const ort=require('onnxruntime-web'),outWidth=width*4,outHeight=height*4,output=new Float32Array(3*outWidth*outHeight),pad=34;
  // 34 padded 3x3 convolutions: retain the complete receptive field at every tile seam.
  for(let y=0;y<height;y+=tile)for(let x=0;x<width;x+=tile){
   const x0=Math.max(0,x-pad),y0=Math.max(0,y-pad),x1=Math.min(width,x+tile+pad),y1=Math.min(height,y+tile+pad),w=x1-x0,h=y1-y0,input=new Float32Array(3*w*h);
   for(let c=0;c<3;c++)for(let row=0;row<h;row++)input.set(rgb.subarray(c*width*height+(y0+row)*width+x0,c*width*height+(y0+row)*width+x1),c*w*h+row*w);
   const result=(await this.session.run({input:new ort.Tensor('float32',input,[1,3,h,w])})).output;
   if(result?.type!=='float32'||result.dims.join(',')!==[1,3,h*4,w*4].join(',')||result.data.some(v=>!Number.isFinite(v)))throw Error('Real-ESRGAN returned invalid dimensions or samples. Keep the source image and reinstall the verified model.');
   const copyWidth=Math.min(tile,width-x)*4,copyHeight=Math.min(tile,height-y)*4;
   for(let c=0;c<3;c++)for(let row=0;row<copyHeight;row++){const from=c*w*h*16+((y-y0)*4+row)*w*4+(x-x0)*4,to=c*outWidth*outHeight+(y*4+row)*outWidth+x*4;for(let col=0;col<copyWidth;col++)output[to+col]=Math.max(0,Math.min(1,result.data[from+col]));}
  }
  return {rgb:output,width:outWidth,height:outHeight,model:manifest.id,revision:manifest.revision};
 }
 async close(){const session=this.session;this.session=null;if(session)await session.release();}
}
module.exports={RealEsrgan};
