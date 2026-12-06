const {createHash}=require('node:crypto');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{nativeStyle}=require('../../src/native/styles.cjs');
const old=process.env.CANVAS_GRADIENT_REFERENCE,binary=process.env.CANVAS_NATIVE_ENGINE;if(!old||!binary)throw Error('Provide the preserved native gradient reference and current candidate; do not substitute the candidate for both.');
test('Prepared fill/effect gradient geometry preserves independent native PNG and floating RGBA samples',{timeout:90000},async()=>{
 assert.notEqual(createHash('sha256').update(await fs.readFile(old)).digest('hex'),createHash('sha256').update(await fs.readFile(binary)).digest('hex'),'Use distinct preserved and candidate native workers.');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-gradient-geometry-')),engines=[new PhotoEngine({binary:old,root:path.join(root,'before')}),new PhotoEngine({binary,root:path.join(root,'after')})];let cases=0;
 try{
  for(const depth of [8,16,32])for(const profile of ['srgb','display-p3','adobe-rgb-compat','prophoto-compat'])for(const style of ['linear','radial','angle','reflected','diamond'])for(const kind of ['fill','effect','stroke']){
   const results=[];
   for(const engine of engines){
    const execute=(command,params={})=>engine.request('engine.execute',{command,params});
    await engine.request('doc.new',{width:64,height:48,mode:'rgb',depth,background:'transparent'});try{
     await engine.request('canvas.convertRgbProfile',{profile,depth,intent:'relative',bpc:true});
     if(kind==='fill'){
      const {layer}=await execute('gradient.fill.create',{from:[4,8],to:[58,35],style,stops:[[0,'#204060'],[0.4,'#80a0c0'],[1,'#ffffff']],transparency:[[0,25],[1,90]],dither:depth!==32});
      await execute('gradient.fill.set',{layer,angle:37.3,scale:137,offset:[13,-21],reverse:true,midpoints:[0.27,0.82]});
      await execute('layer.vectorMask.add',{layer,path:{subpaths:[{closed:true,knots:[[3,5],[59,7],[56,42],[5,39]]}]}});
     }else{
      const {layer}=await execute('shape.create',{kind:'ellipse',rect:[5,7,49,31],fill:'#b07030'});
      const op=nativeStyle({settings:{effect:kind==='stroke'?'stroke':'gradient overlay',strokeFill:'gradient',position:'outside',size:6,gradientMode:'custom stops',stops:[[0,'#2244aa'],[0.38,'#ee3a22'],[1,'#10ddbb']],opacityStops:[[0,10],[0.45,90],[1,45]],gradientStyle:style,angle:37.3,scale:137,reverse:true,opacity:85}},{depth});
      await execute(op.command,{layer,...op.params});
     }
     const png=await engine.request('canvas.render',{maxSide:4096}),samples=[];for(const [x,y]of [[1.5,1.5],[7.5,9.5],[19.5,17.5],[32.5,24.5],[49.5,35.5],[62.5,46.5]])samples.push(await execute('document.sampleColor',{x,y,size:'point',sampleLayer:'all'}));
     results.push({png:png.base64,float:samples});
    }finally{await engine.request('doc.close');}
   }
   assert.equal(results[1].png,results[0].png,kind+' '+style+' '+profile+' '+depth+' PNG');assert.deepEqual(results[1].float,results[0].float,kind+' '+style+' '+profile+' '+depth+' float RGBA');cases++;
  }
  console.log('Independent preserved-worker gradient cases:',cases);assert.equal(cases,180);
 }finally{for(const engine of engines){const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});
