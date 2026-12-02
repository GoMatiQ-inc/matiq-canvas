const {createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{expect}=require('playwright/test'),{decode}=require('fast-png'),{completeSetup}=require('./setup.cjs');
function backend(info){assert.equal(info.requested,'auto');assert.equal(info.precision,'f32');if(process.env.CANVAS_GPU_REQUIRED==='1')assert.equal(info.backend,'gpu','This qualification requires an actual graphics API path, not a CPU fallback.');if(info.backend==='cpu')assert(info.fallback,'Report why Auto used the CPU.');else assert.equal(info.backend,'gpu');console.log('Native renderer evidence:',JSON.stringify({backend:info.backend,api:info.api,software:info.software,precision:info.precision,fallback:info.fallback}));}
async function verifyGPUReopened(page,{folder}){
 await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='GPU integration'&&window.canvasDesign.engine()?.activeView());
 const files=await page.evaluate(()=>window.canvasDesign.export('png')),png=decode(await fs.readFile(path.join(folder,files[0].filename)));assert.equal(png.width,64);assert.equal(png.height,48);
 const value=((128/255+.055)/1.055)**2.4*.5,want=Math.round((1.055*value**(1/2.4)-.055)*255),index=(12*png.width+12)*4;assert.deepEqual(Array.from(png.data.subarray(index,index+4)),[want,want,want,255]);
 const state=await page.evaluate(()=>window.tool.request('rendering-state'));assert.equal(state.mode,'auto');backend(state.design);
}
async function gpuJourney(page,{folder,navigation=page}){
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.save();await window.tool.request('setup',{command:'reopen'});});
 await page.goto(page.url());await expect(page.getByRole('dialog',{name:'Canvas setup',exact:true})).toBeVisible();await completeSetup(page,{rendering:'auto'});
 await page.waitForFunction(()=>window.canvasDesign?.engine()?.activeView());
 await page.evaluate(async()=>{await window.canvasDesign.create('GPU integration',64,48);});
 await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='GPU integration'&&window.canvasDesign.engine()?.activeView());
 await navigation.getByRole('button',{name:'Editor',exact:true}).click();
 await page.evaluate(async()=>{const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument());d.pages[0].background={type:'solid',color:'#000000'};d.pages[0].objects=[{id:crypto.randomUUID(),type:'rect',left:8,top:8,originX:'left',originY:'top',width:16,height:16,fill:'#808080',opacity:.5,strokeWidth:0}];await e.applyDocument(d,{label:'GPU linear precision proof'});await window.canvasDesign.save();});
 await verifyGPUReopened(page,{folder});
 await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=16;c.height=16;const x=c.getContext('2d');x.fillStyle='#408060';x.fillRect(0,0,16,16);const blob=await new Promise(resolve=>c.toBlob(resolve));await window.canvasDesign.insertFiles([new File([blob],'GPU photo.png',{type:'image/png'})]);await window.canvasDesign.save();});
 await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();
 await expect(page.locator('#page-photo')).toBeVisible();await page.waitForFunction(()=>{const n=window.canvasDesktop.photo.editor.activeImage();return n?.nativeWidth===16&&n?.nativeHeight===16;});
 const ready=()=>page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());});await ready();
 const before=await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source),count=await page.evaluate(()=>{const n=window.canvasDesktop.photo.editor.activeImage();return (n.strokes?.length||0)+(n.pixelLayers||[]).reduce((sum,l)=>sum+(l.strokes?.length||0),0);});
 await page.locator('.photo-depth-menu').getByRole('button',{name:'All tools',exact:true}).click();await page.locator('#dialog-content').getByRole('button',{name:'Brush',exact:true}).click();
 const size=page.locator('#tool-options').getByRole('spinbutton',{name:'Brush size',exact:true});await size.fill('4');await size.press('Tab');await page.getByLabel('Tool color',{exact:true}).evaluate(n=>{n.value='#ff0000';n.dispatchEvent(new Event('change',{bubbles:true}));});
 await ready();await expect(page.locator('#tool-options').getByRole('spinbutton',{name:'Brush size',exact:true})).toHaveValue('4');
 await page.locator('#artboard').scrollIntoViewIfNeeded();const box=await page.locator('#artboard').boundingBox(),start={x:box.x+box.width/4,y:box.y+box.height/2},end={x:box.x+box.width*3/4,y:start.y};
 const hit=await page.evaluate(point=>{const node=document.elementFromPoint(point.x,point.y);return {viewport:!!node?.closest('#viewport'),tag:node?.tagName,class:node?.getAttribute('class'),point};},start);assert.equal(hit.viewport,true,'Scroll the GPU paint fixture into the actual viewport before sending input: '+JSON.stringify(hit));
 await page.mouse.move(start.x,start.y);await page.mouse.down();await page.mouse.move(end.x,end.y,{steps:4});await page.mouse.up();
 try{await page.waitForFunction(count=>{const n=window.canvasDesktop.photo.editor.activeImage();return (n.strokes?.length||0)+(n.pixelLayers||[]).reduce((sum,l)=>sum+(l.strokes?.length||0),0)>count;},count);}catch(error){const diagnostic=await page.evaluate(()=>{const p=window.canvasDesktop.photo,n=p.editor.activeImage();return {status:document.querySelector('#status')?.textContent,tool:p.state.tool,target:p.state.paintTarget,selectedPixel:p.state.selectedPixel,selectedVector:p.state.selectedVector,selectedAdjustment:p.state.selectedAdjustment,channel:p.state.channel,previewing:p.state.previewing,previewError:p.state.previewError,strokes:n.strokes?.length,pixelStrokes:n.pixelLayers?.map(l=>l.strokes?.length)};});throw Error('The visible GPU painting gesture did not commit: '+JSON.stringify({hit,box,diagnostic}),{cause:error});}await ready();assert.notEqual(hash(await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source)),hash(before),'Paint must change the actual native Auto-rendered frame.');
 let state=await page.evaluate(()=>window.tool.request('rendering-state'));backend(state.photo);
 await page.keyboard.press('Control+z');await page.waitForFunction(count=>{const n=window.canvasDesktop.photo.editor.activeImage();return (n.strokes?.length||0)+(n.pixelLayers||[]).reduce((sum,l)=>sum+(l.strokes?.length||0),0)===count;},count);await ready();assert.equal(hash(await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source)),hash(before),'Undo restores the native frame exactly.');await page.evaluate(()=>window.canvasDesktop.photo.save());await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await page.waitForFunction(()=>!window.canvasDesktop.photo.state.applying);await expect(page.locator('#page-editor')).toBeVisible();
 await page.locator('[data-matiq-settings]').evaluate(button=>button.click());await expect(page.locator('#settings-summary')).toContainText('Last Photo frame:');await expect(page.locator('#settings-summary')).toContainText('Last design export:');
 await navigation.getByRole('button',{name:'Editor',exact:true}).click();
 // Keep the applied Photo beside the independent precision probe for restart.
 await page.evaluate(async()=>{const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument());const image=d.pages[0].objects.find(o=>o.type==='image');if(!image?.canvasPhoto?.graph?.nativeProject)throw Error('Apply the native Photo graph before reopening.');Object.assign(image,{left:40,top:24,originX:'left',originY:'top',scaleX:1,scaleY:1});await e.applyDocument(d,{label:'Retain GPU precision probe'});await window.canvasDesign.save();});
 await page.goto(page.url());await verifyGPUReopened(page,{folder});
}
module.exports={gpuJourney,verifyGPUReopened};
