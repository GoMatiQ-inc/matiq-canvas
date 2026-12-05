const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const manifest=require('../../models/sam2.1-tiny.json');
// Model-specific tensor contract from the pinned conversion's preprocessor_config.json.
function normalize(rgba){
 if(!(rgba instanceof Uint8Array)||rgba.length!==1024*1024*4)throw Error('Provide a 1024 × 1024 RGBA image to SAM 2.1.');
 const area=1024*1024,result=new Float32Array(area*3),mean=[.485,.456,.406],std=[.229,.224,.225];
 for(let i=0;i<area;i++)for(let c=0;c<3;c++)result[c*area+i]=(rgba[i*4+c]/255-mean[c])/std[c];
 return result;
}
class Sam2{
 constructor(root){this.root=root;this.sessions=[];}
 async open(){
  if(this.sessions.length)return;
  const ort=require('onnxruntime-web');ort.env.wasm.numThreads=1;
  const files=new Map();
  for(const entry of manifest.files){const bytes=await fs.readFile(path.join(this.root,entry.path));if(bytes.length!==entry.bytes||createHash('sha256').update(bytes).digest('hex')!==entry.sha256)throw Error('The local SAM 2.1 files failed integrity verification. Remove and explicitly reinstall this model.');files.set(entry.path,bytes);}
  try{for(const name of ['vision_encoder','prompt_encoder_mask_decoder'])this.sessions.push(await ort.InferenceSession.create(files.get('onnx/'+name+'.onnx'),{executionProviders:['wasm'],externalData:[{path:name+'.onnx_data',data:files.get('onnx/'+name+'.onnx_data')}]}));}catch(error){await this.close();throw error;}
 }
 async select(rgba,points){
  const pixels=normalize(rgba);
  if(!Array.isArray(points)||!points.length||points.length>64||points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)||p.x<0||p.y<0||p.x>=1024||p.y>=1024||![0,1].includes(p.label)))throw Error('Choose 1–64 foreground or background points inside the image.');
  await this.open();const ort=require('onnxruntime-web'),encoded=await this.sessions[0].run({pixel_values:new ort.Tensor('float32',pixels,[1,3,1024,1024])});
  const output=await this.sessions[1].run({...encoded,input_points:new ort.Tensor('float32',Float32Array.from(points.flatMap(p=>[p.x,p.y])),[1,1,points.length,2]),input_labels:new ort.Tensor('int64',BigInt64Array.from(points.map(p=>BigInt(p.label))),[1,1,points.length]),input_boxes:new ort.Tensor('float32',new Float32Array(0),[1,0,4])});
  const scores=Array.from(output.iou_scores.data),index=scores.indexOf(Math.max(...scores)),masks=output.pred_masks;
  if(masks.dims.length!==5||masks.dims[0]!==1||masks.dims[1]!==1||masks.dims[2]!==3||masks.dims[3]!==256||masks.dims[4]!==256||scores.length!==3||scores.some(v=>!Number.isFinite(v)))throw Error('SAM 2.1 returned an unsupported mask layout. Preserve the image and retry with a verified model.');
  const logits=Float32Array.from(masks.data.subarray(index*256*256,(index+1)*256*256));
  if(logits.some(v=>!Number.isFinite(v)))throw Error('SAM 2.1 returned invalid mask samples. Keep the original image.');
  return {logits,width:256,height:256,score:scores[index],model:manifest.id,revision:manifest.revision};
 }
 async close(){const sessions=this.sessions;this.sessions=[];await Promise.all(sessions.map(session=>session.release()));}
}
module.exports={Sam2,normalize};
