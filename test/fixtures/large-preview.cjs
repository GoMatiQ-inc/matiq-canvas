const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),{encode,decode}=require('fast-png'),{expect}=require('playwright/test');
async function largePreviewJourney(page,{folder,chooseFile}){
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.create('Large encoded native preview',2048,2048);});
 await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Large encoded native preview'&&window.canvasDesign.engine()?.activeView());await page.getByRole('button',{name:'Photo',exact:true}).click();
 const width=2048,height=2048,data=new Uint8Array(width*height*4);let state=0x12345678;
 for(let at=0;at<data.length;at+=4){for(let c=0;c<3;c++){state^=state<<13;state^=state>>>17;state^=state<<5;data[at+c]=state&255;}data[at+3]=255;}
 const source=path.join(folder,'Large encoded preview source.png'),png=Buffer.from(encode({width,height,data,channels:4,depth:8}));await fs.writeFile(source,png);const sourceHash=createHash('sha256').update(png).digest('hex');chooseFile(source);
 await page.evaluate(()=>{
  window.__largePreviewOriginal=window.canvasNativeRequest;window.__largePreviewTrace={started:0,settled:false};
  window.canvasNativeRequest=async function(name,value){
   if(name!=='photo'||value?.action!=='import-file')return window.__largePreviewOriginal(name,value);
   window.__largePreviewTrace.started++;
   try{const result=await window.__largePreviewOriginal(name,value);window.__largePreviewTrace.result={width:result.width,height:result.height,depth:result.depth,previewWidth:result.preview?.width,previewHeight:result.preview?.height,previewCharacters:result.preview?.base64?.length,geometry:result.preview?.previewGeometry};return result;}
   catch(error){window.__largePreviewTrace.error=String(error?.message||error);throw error;}finally{window.__largePreviewTrace.settled=true;}
  };
 });
 let trace;
 try{
  await page.locator('.photo-depth-menu').getByRole('button',{name:'Import',exact:true}).click();await page.waitForFunction(()=>window.__largePreviewTrace?.settled,null,{timeout:120000});trace=await page.evaluate(()=>structuredClone(window.__largePreviewTrace));
  assert.equal(trace.error,undefined,'The actual high-entropy import must cross the renderer bridge successfully: '+JSON.stringify(trace));assert.equal(trace.started,1);assert.equal(trace.result.width,width);assert.equal(trace.result.height,height);assert.equal(trace.result.depth,8);assert.equal(trace.result.previewWidth,width);assert.equal(trace.result.previewHeight,height);assert(trace.result.previewCharacters>8*1024*1024,'Keep this real preview above the unchanged native response ceiling.');
  assert.deepEqual(trace.result.geometry,{version:1,canvasSize:[width,height],sourceBounds:[0,0,width,height],previewSize:[width,height],scale:[1,1]});
  await expect(page.getByRole('heading',{name:'Native import review',exact:true})).toBeVisible();
 }finally{await page.evaluate(()=>{window.canvasNativeRequest=window.__largePreviewOriginal;delete window.__largePreviewOriginal;delete window.__largePreviewTrace;});}
 const warning=page.getByRole('checkbox',{name:'Accept the listed native import warnings'});if(await warning.count())await warning.check();await page.getByRole('button',{name:'Open in design',exact:true}).click();
 const ready=()=>page.waitForFunction(()=>{const p=window.canvasDesktop.photo,n=p?.editor.activeImage();return n?.nativeSource&&n.nativeWidth===2048&&n.nativeHeight===2048&&!p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(n);},null,{timeout:120000});
 const pixels=async()=>{
  await ready();const frame=await page.evaluate(()=>{const p=window.canvasDesktop.photo;return{source:p.state.nativePreview.source,width:p.state.nativePreview.width,height:p.state.nativePreview.height};});assert.equal(frame.width,width);assert.equal(frame.height,height);
  const image=decode(Buffer.from(frame.source.split(',')[1],'base64'));assert.equal(image.width,width);assert.equal(image.height,height);assert.equal(image.depth,8);let worst=0;
  for(let at=0;at<data.length;at++){if(at%4===3)assert.equal(image.data[at],255);else worst=Math.max(worst,Math.abs(image.data[at]-data[at]));}assert(worst<=1,'Every displayed RGB sample preserves the original within one8-bit quantization unit.');return worst;
 };
 const firstError=await pixels();await page.evaluate(()=>window.canvasDesktop.photo.save());await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible({timeout:120000});
 const revision=await page.evaluate(async()=>{const api=window.canvasDesign,e=api.engine(),d=structuredClone(e.getDocument()),node=d.pages.flatMap(p=>p.objects).find(n=>n.canvasPhoto?.graph?.nativeSource),revision=api.nativePreview()?.revision||0;if(!node)throw Error('Restore the imported source-backed image before arranging full-page export.');Object.assign(node,{originX:'left',originY:'top',left:0,top:0,width:2048,height:2048,scaleX:1,scaleY:1,angle:0});await e.applyDocument(d,{label:'Place original noisy image at full page size'});await api.save();return revision;});
 await page.waitForFunction(revision=>{const s=window.canvasDesign.nativePreview();return s?.phase==='ready'&&s.revision>revision;},revision,{timeout:120000});
 const exports=await page.evaluate(()=>window.canvasDesign.export('png'));assert.equal(exports.length,1);assert(exports[0].size>8*1024*1024);const delivered=decode(await fs.readFile(path.join(folder,exports[0].filename)));assert.equal(delivered.width,width);assert.equal(delivered.height,height);let exportMaximumError=0;for(let at=0;at<data.length;at++)exportMaximumError=Math.max(exportMaximumError,Math.abs(delivered.data[at]-data[at]));assert(exportMaximumError<=1,'Keep every delivered full-size noisy PNG sample within one quantization unit.');
 const before=await page.evaluate(()=>{const doc=window.canvasDesign.getDocument(),node=doc.pages.flatMap(p=>p.objects).find(n=>n.canvasPhoto?.graph?.nativeSource);return{nodeId:node?.id,source:node?.canvasPhoto.graph.source,nativeId:node?.canvasPhoto.graph.nativeSource.id,sourceHash:node?.canvasPhoto.graph.nativeSource.sourceHash,metadataCharacters:JSON.stringify(doc).length};});
 assert(before.nodeId&&before.nativeId);assert.equal(before.source,undefined,'Applied designs retain native source references and separate image assets.');assert(before.metadataCharacters<1024*1024,'Keep this source-backed project metadata independent from its large preview bytes.');assert.equal(before.sourceHash,sourceHash);
 await page.evaluate(()=>window.canvasDesign.backup());const names=(await fs.readdir(folder)).filter(name=>name.endsWith('.mqcanvas'));assert.equal(names.length,1);const archive=path.join(folder,names[0]);assert((await fs.stat(archive)).size>8*1024*1024);
 chooseFile(archive);assert.equal(await page.evaluate(()=>window.canvasDesign.importProjectFromDevice()),true);
 await page.waitForFunction(({nodeId,nativeId})=>window.canvasDesign.getDocument()?.pages.flatMap(p=>p.objects).some(n=>n.id===nodeId&&n.canvasPhoto?.graph?.nativeSource?.id!==nativeId),before);
 await page.goto(page.url());await page.getByRole('button',{name:'Editor',exact:true}).click();await page.waitForFunction(id=>window.canvasDesign.engine()?.activeView()?.getById(id)?.type==='image',before.nodeId);
 await page.evaluate(id=>window.canvasDesign.engine().arrange.selectLayer(id),before.nodeId);await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();const restoredError=await pixels();
 const after=await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().nativeSource);assert.notEqual(after.id,before.nativeId);assert.equal(after.sourceHash,sourceHash);assert.equal(createHash('sha256').update(await fs.readFile(source)).digest('hex'),sourceHash);
 console.log('Large encoded preview renderer/native/archive result: '+JSON.stringify({source:[width,height],preview:[trace.result.previewWidth,trace.result.previewHeight],previewCharacters:trace.result.previewCharacters,firstMaximumError:firstError,restoredMaximumError:restoredError,metadataCharacters:before.metadataCharacters,exportMaximumError,exportBytes:exports[0].size,archiveBytes:(await fs.stat(archive)).size}));
}
module.exports={largePreviewJourney};
