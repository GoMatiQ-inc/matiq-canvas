const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify nonlinear bevel gloss with the actual worker.');
test('Nonlinear bevel gloss preserves altitude threshold on flat faces, editable PSD and actual GPU parity',{timeout:45000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-gloss-neutral-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});
 const source='data:image/png;base64,'+Buffer.from(encode({width:64,height:64,channels:4,data:new Uint8Array(64*64*4).fill(255)})).toString('base64'),shape={id:'gloss',name:'Measured gloss target',type:'shape',shape:'rect',x:8,y:8,w:48,h:48,fill:'#5a78aa'};
 const cases=[['Linear',null,[90,120,170]],['Ramp peak',{name:'Measured ramp peak',points:[[0,0],[128/255,1],[1,0]],corners:[false,false,false]},[214,221,234]],['Double ring',{name:'Measured double ring',points:[[0,0],[64/255,1],[128/255,40/255],[192/255,1],[1,0]],corners:[false,false,false,false,false]},[44,58,83]]];
 try{
  for(const [name,curve,expected] of cases){
   const settings={effect:'bevel and emboss',size:6,depth:100,angle:120,altitude:30,opacity:75,glossContour:curve?'Custom':'Linear',...(curve?{glossContourCurve:curve}:{})},result=await renderer.render({id:'gloss-'+name,graph:{source,vectorLayers:[shape],operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:'8-bit'}},{label:'Layer styles',target:{kind:'vector',id:shape.id},settings}]}}),png=decode(Buffer.from(result.base64,'base64')),at=(32*64+32)*4;
   // Genuine pinned Photoshop controls give these flat-face values. In particular the
   // contour at sin(30deg) is not subtracted from itself: the neutral remains 0.5.
   for(let c=0;c<3;c++)assert(Math.abs(png.data[at+c]-expected[c])<=2,name+' flat-face channel '+c+': '+png.data[at+c]);
   const record=await store.read('graphs',result.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});
   const file=path.join(root,name.replaceAll(' ','-')+'.psd');assert.deepEqual((await engine.request('doc.save',{path:file,format:'psd'})).warnings||[],[]);await engine.request('doc.close');await engine.request('doc.open',{path:file});assert.equal((await engine.request('canvas.render',{mode:'cpu',maxSide:4096})).base64,result.base64,'Retain editable '+name+' gloss through PSD.');
   await engine.request('canvas.convertRgbProfile',{profile:'srgb',depth:32,intent:'relative',bpc:true});
   const cpu=await engine.request('canvas.render',{mode:'cpu',maxSide:4096}),gpu=await engine.request('canvas.render',{mode:'auto',maxSide:4096});assert.equal(gpu.rendering.backend,'gpu','Prove the GPU shader rather than CPU fallback.');
   const a=decode(Buffer.from(cpu.base64,'base64')),b=decode(Buffer.from(gpu.base64,'base64'));assert.equal(a.data.length,b.data.length);for(let i=0;i<a.data.length;i++)assert(Math.abs(a.data[i]-b.data[i])<=3,name+' CPU/GPU channel '+i);
   await engine.request('doc.close');
  }
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});
