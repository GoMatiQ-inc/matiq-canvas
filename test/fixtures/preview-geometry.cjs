const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{expect}=require('playwright/test'),{encode,decode}=require('fast-png');
const pixel=(image,x,y)=>Array.from(image.data.subarray((y*image.width+x)*4,(y*image.width+x)*4+4));
async function previewGeometryJourney(page,{folder,chooseFile}){
 await page.setViewportSize({width:1280,height:960});
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.create('Large preview geometry',640,480);});
 await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Large preview geometry'&&window.canvasDesign.engine()?.activeView());
 await page.getByRole('button',{name:'Photo',exact:true}).click();
 const width=4096,height=3072,data=new Uint8Array(width*height*4);for(let at=0;at<data.length;at+=4)data.set([64,128,96,255],at);
 const source=path.join(folder,'Large preview source.png');await fs.writeFile(source,encode({width,height,data,channels:4,depth:8}));chooseFile(source);
 await page.evaluate(()=>{window.__geometryImportOriginal=window.canvasNativeRequest;window.__geometryImport={started:0,settled:false};window.canvasNativeRequest=async function(name,value){if(name!=='photo'||value?.action!=='import-file')return window.__geometryImportOriginal(name,value);window.__geometryImport.started++;try{const result=await window.__geometryImportOriginal(name,value);window.__geometryImport.result={width:result.width,height:result.height,previewWidth:result.preview?.width,previewHeight:result.preview?.height};return result;}catch(error){window.__geometryImport.error=String(error?.message||error);throw error;}finally{window.__geometryImport.settled=true;}};});
 try{
  await page.locator('.photo-depth-menu').getByRole('button',{name:'Import',exact:true}).click();
  await page.waitForFunction(()=>window.__geometryImport?.started===1,null,{timeout:10000});
  await page.waitForFunction(()=>window.__geometryImport?.settled,null,{timeout:120000});
  const trace=await page.evaluate(()=>structuredClone(window.__geometryImport));assert.equal(trace.error,undefined,'Actual large import RPC must finish successfully: '+JSON.stringify(trace));assert.deepEqual(trace.result,{width:4096,height:3072,previewWidth:2048,previewHeight:1536});console.log('Large native import phase: '+JSON.stringify(trace));
  await expect(page.getByRole('heading',{name:'Native import review',exact:true})).toBeVisible();
 }finally{await page.evaluate(()=>{window.canvasNativeRequest=window.__geometryImportOriginal;delete window.__geometryImportOriginal;delete window.__geometryImport;});}
 const warning=page.getByRole('checkbox',{name:'Accept the listed native import warnings'});if(await warning.count())await warning.check();
 await page.getByRole('button',{name:'Open in design',exact:true}).click();
 const ready=()=>page.waitForFunction(()=>{const p=window.canvasDesktop.photo,n=p?.editor.activeImage();return n?.nativeSource&&n.nativeWidth===4096&&n.nativeHeight===3072&&!p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(n);},null,{timeout:90000});
 await ready();assert.deepEqual(await page.evaluate(()=>{const p=window.canvasDesktop.photo;return[p.state.nativePreview.width,p.state.nativePreview.height];}),[2048,1536]);
 await page.locator('.photo-depth-menu').getByRole('button',{name:'All tools',exact:true}).click();await page.locator('#dialog-content').getByRole('button',{name:'Brush',exact:true}).click();
 const size=page.locator('#tool-options').getByRole('spinbutton',{name:'Brush size',exact:true});await size.fill('24');await size.press('Tab');
 await page.getByLabel('Tool color',{exact:true}).evaluate(input=>{input.value='#ff0000';input.dispatchEvent(new Event('change',{bubbles:true}));});
 await page.locator('#zoom').selectOption('fit');await ready();await page.locator('#artboard').scrollIntoViewIfNeeded();
 const before=await page.evaluate(()=>{const n=window.canvasDesktop.photo.editor.activeImage();return(n.strokes?.length||0)+(n.pixelLayers||[]).reduce((sum,l)=>sum+(l.strokes?.length||0),0);}),box=await page.locator('#artboard').boundingBox(),target={x:box.x+box.width*3500/4096,y:box.y+box.height*2500/3072};
 assert(await page.evaluate(p=>!!document.elementFromPoint(p.x,p.y)?.closest('#viewport'),target),'Place the real far-source pointer inside the visible Photo viewport.');
 await page.mouse.move(target.x,target.y);await page.mouse.down();try{await page.mouse.move(target.x+.5,target.y,{steps:2});}finally{await page.mouse.up();}
 await page.waitForFunction(count=>{const n=window.canvasDesktop.photo.editor.activeImage();return(n.strokes?.length||0)+(n.pixelLayers||[]).reduce((sum,l)=>sum+(l.strokes?.length||0),0)>count;},before);await ready();
 const stroke=await page.evaluate(()=>{const n=window.canvasDesktop.photo.editor.activeImage();return[...(n.strokes||[]),...(n.pixelLayers||[]).flatMap(l=>l.strokes||[])].at(-1);});
 assert(Math.abs(stroke.points[0].x-3500)<4&&Math.abs(stroke.points[0].y-2500)<4,'Real pointer coordinates remain original-source units: '+JSON.stringify(stroke.points));
 const painted=await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source);assert.deepEqual(pixel(decode(Buffer.from(painted.split(',')[1],'base64')),1750,1250),[255,0,0,255]);
 await page.evaluate(()=>window.canvasDesktop.photo.save());await page.getByRole('button',{name:'Export options',exact:true}).click();await page.getByRole('combobox',{name:'Native format',exact:true}).selectOption('png');await page.getByRole('button',{name:'Export photo',exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();await ready();
 const full=decode(await fs.readFile(path.join(folder,'Photo.png')));assert.equal(full.width,4096);assert.equal(full.height,3072);assert.deepEqual(pixel(full,3500,2500),[255,0,0,255]);assert.deepEqual(pixel(full,1750,1250),[64,128,96,255]);
 await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();
 const id=await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects.find(o=>o.canvasPhoto?.graph?.nativeSource)?.id);assert(id);
 await page.goto(page.url());await page.getByRole('button',{name:'Editor',exact:true}).click();
 await page.waitForFunction(id=>window.canvasDesign?.getTitle()==='Large preview geometry'&&window.canvasDesign.engine()?.activeView()?.getById(id)?.type==='image',id);
 await page.evaluate(id=>window.canvasDesign.engine().arrange.selectLayer(id),id);
 await page.waitForFunction(id=>window.canvasDesign.engine().selectedObjects().length===1&&window.canvasDesign.engine().selectedObjects()[0].id===id,id);
 console.log('Reopened geometry Design selection: '+JSON.stringify(await page.evaluate(id=>({title:window.canvasDesign.getTitle(),object:window.canvasDesign.engine().activeView().getById(id).id,selected:window.canvasDesign.engine().selectedObjects().map(o=>o.id)}),id)));
 await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();await ready();
 assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source),painted,'Save/Apply/reopen must regenerate the same native frame from the full source.');
 console.log('Actual UI bounded-display geometry: '+JSON.stringify({source:[4096,3072],display:[2048,1536],pointer:[3500,2500],fullPNG:true,reopened:true}));
}
module.exports={previewGeometryJourney};
