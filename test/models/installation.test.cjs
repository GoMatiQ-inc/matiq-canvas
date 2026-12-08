const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{decode}=require('fast-png');
const {LocalModels}=require('../../src/native/models.cjs');
const source=process.env.CANVAS_SAM2_ROOT;if(!source)throw Error('Set CANVAS_SAM2_ROOT to the explicitly acquired pinned package. Installation qualification never downloads weights.');
test('Explicit real model installation, local inference, cancel, reopen and removal',{timeout:120000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-model-install-')),models=new LocalModels(root);try{
  await assert.rejects(models.install(source,{consent:false,licenseAccepted:true}),/Explicitly/);assert.equal((await models.state()).installed,false);
  const canceled=models.install(source,{consent:true,licenseAccepted:true});await models.cancel();await assert.rejects(canceled,/canceled/);assert.equal((await models.state()).installed,false);
  await models.install(source,{consent:true,licenseAccepted:true});assert.equal((await new LocalModels(root).state()).installed,true);
  const rgba=new Uint8Array(1024*1024*4);for(let y=0;y<1024;y++)for(let x=0;x<1024;x++)rgba.set(x>256&&x<768&&y>256&&y<768?[204,26,26,255]:[242,242,242,255],(y*1024+x)*4);
  const result=await models.select({rgba:Buffer.from(rgba).toString('base64'),points:[{x:512,y:512,label:1}]}),pixels=decode(Buffer.from(result.base64,'base64'));assert.equal(pixels.data[(128*256+128)*4+3],255);assert.equal(pixels.data[3],0);assert.equal(models.busy,false);
  let intersection=0,union=0;for(let y=0;y<256;y++)for(let x=0;x<256;x++){const actual=pixels.data[(y*256+x)*4+3]>0,expected=x>=64&&x<192&&y>=64&&y<192;if(actual&&expected)intersection++;if(actual||expected)union++;}assert(intersection/union>.95);
  const refined=await models.select({rgba:Buffer.from(rgba).toString('base64'),points:[{x:512,y:512,label:1},{x:64,y:64,label:0}]}),refinedPixels=decode(Buffer.from(refined.base64,'base64'));assert.equal(refinedPixels.data[(128*256+128)*4+3],255);assert.equal(refinedPixels.data[(16*256+16)*4+3],0);assert.equal(models.busy,false);
  const pending=models.select({rgba:Buffer.from(rgba).toString('base64'),points:[{x:512,y:512,label:1}]}),failed=assert.rejects(pending,/canceled/);for(let i=0;i<500&&!models.worker;i++)await new Promise(resolve=>setTimeout(resolve,10));assert(models.worker,'Observe the real owned inference worker before canceling.');const worker=models.worker.worker,pid=worker.pid;await models.cancel();assert.equal(worker.closed,true);assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await failed;assert.equal(models.busy,false);assert.equal(models.worker,null);
  await models.remove();assert.equal((await models.state()).installed,false);await models.verify(source);
 }finally{await models.cancel();assert.equal(models.busy,false);await fs.rm(root,{recursive:true,force:true});}
});
