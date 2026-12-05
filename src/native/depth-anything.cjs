const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),manifest=require('../../models/depth-anything-v2-small.json');
function normalize(rgba,width,height){
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<14||height<14||width>518||height>518||width%14||height%14||!(rgba instanceof Uint8Array)||rgba.length!==width*height*4)throw Error('Provide an aspect-preserving depth preview up to 518 pixels, with both dimensions multiples of 14.');
 const area=width*height,pixels=new Float32Array(area*3),mean=[.485,.456,.406],std=[.229,.224,.225];
 for(let i=0;i<area;i++)for(let c=0;c<3;c++)pixels[c*area+i]=(rgba[i*4+c]/255-mean[c])/std[c];return pixels;
}
class DepthAnything{
 constructor(root){this.root=root;this.session=null;}
 async open(){
  if(this.session)return;const entry=manifest.files.find(f=>f.path==='model.onnx'),bytes=await fs.readFile(path.join(this.root,entry.path));if(bytes.length!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('Restore the exact pinned Depth Anything V2 model before estimating depth.');
  const ort=require('onnxruntime-web');ort.env.wasm.numThreads=1;this.session=await ort.InferenceSession.create(bytes,{executionProviders:['wasm']});
 }
 async estimate(rgba,width,height){
  const pixels=normalize(rgba,width,height);await this.open();const ort=require('onnxruntime-web'),output=await this.session.run({pixel_values:new ort.Tensor('float32',pixels,[1,3,height,width])}),depth=output.predicted_depth;
  if(!depth||depth.type!=='float32'||depth.dims.length!==3||depth.dims[0]!==1||depth.dims[1]!==height||depth.dims[2]!==width||depth.data.length!==width*height)throw Error('Depth Anything returned an unsupported output layout. Keep your image and reinstall the pinned model.');
  let min=Infinity,max=-Infinity;for(const v of depth.data){if(!Number.isFinite(v))throw Error('Depth Anything returned invalid depth samples. Keep the original image.');min=Math.min(min,v);max=Math.max(max,v);}
  const span=max-min,samples=Float32Array.from(depth.data,v=>span>1e-8?(v-min)/span:0);return {width,height,samples,min,max,constant:span<=1e-8,model:manifest.id,revision:manifest.revision};
 }
 async close(){const session=this.session;this.session=null;if(session)await session.release();}
}
module.exports={DepthAnything,normalize};
