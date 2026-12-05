const {parentPort,workerData}=require('node:worker_threads'),fs=require('node:fs/promises'),path=require('node:path'),{RealEsrgan}=require('./realesrgan.cjs'),{writeAtomicFile}=require('./atomic-file.cjs');
(async()=>{
 const {width,height}=workerData;if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>1024||height>1024||width*height>1_000_000)throw Error('Choose a bounded one-megapixel model input.');
 const workspace=await fs.realpath(workerData.workspace),input=await fs.realpath(workerData.input),parent=await fs.realpath(path.dirname(workerData.output));if(!input.startsWith(workspace+path.sep)||!parent.startsWith(workspace+path.sep)||path.basename(workerData.output)!=='output.f32')throw Error('Keep model files inside the owned job workspace.');
 const stat=await fs.stat(input);if(!stat.isFile()||stat.size!==width*height*16)throw Error('Restore the complete captured float model input.');const bytes=await fs.readFile(input),rgb=new Float32Array(width*height*3),alpha=new Float32Array(width*height);
 for(let i=0;i<width*height;i++)for(let c=0;c<4;c++){const v=bytes.readFloatLE(i*16+c*4);if(!Number.isFinite(v)||v<0||v>1)throw Error('Keep SDR float model samples in [0,1].');if(c===3)alpha[i]=v;else rgb[c*width*height+i]=v;}
 const model=new RealEsrgan(workerData.root);try{
  const result=await model.upscale(rgb,width,height),out=Buffer.alloc(result.width*result.height*16),area=result.width*result.height;
  for(let y=0;y<result.height;y++)for(let x=0;x<result.width;x++){const i=y*result.width+x;for(let c=0;c<3;c++)out.writeFloatLE(result.rgb[c*area+i],i*16+c*4);const sx=(x+.5)/4-.5,sy=(y+.5)/4-.5,x0=Math.floor(sx),y0=Math.floor(sy),fx=sx-x0,fy=sy-y0,at=(x,y)=>alpha[Math.max(0,Math.min(height-1,y))*width+Math.max(0,Math.min(width-1,x))],a=(at(x0,y0)*(1-fx)+at(x0+1,y0)*fx)*(1-fy)+(at(x0,y0+1)*(1-fx)+at(x0+1,y0+1)*fx)*fy;out.writeFloatLE(a,i*16+12);}
  await writeAtomicFile(workerData.output,out);parentPort.postMessage({width:result.width,height:result.height,model:result.model,revision:result.revision,bytes:out.length});
 }finally{await model.close();}
})().catch(error=>{parentPort.postMessage({error:error.message});process.exitCode=1;});
