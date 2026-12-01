const {portableProjectJourney}=require('./portable-project.cjs');
const assert=require('node:assert/strict');
const {expect}=require('playwright/test');
async function refinementJourney(page,control,folder,navigation=page){
 const ready=()=>page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&!p.state.preparingRefinement&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());});
 const select=()=>page.evaluate(async()=>{const p=window.canvasDesktop.photo,n=p.editor.activeImage(),c=document.createElement('canvas');c.width=n.nativeWidth;c.height=n.nativeHeight;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(5,5,c.width-10,c.height-10);await p.editor.changeImageSelection({imageId:n.id,source:c.toDataURL(),width:c.width,height:c.height,shapes:[]});});
 const open=async output=>{await page.locator('.photo-depth-menu').getByRole('button',{name:'Select',exact:true}).click();await page.getByRole('button',{name:'Select and mask',exact:true}).click();await page.getByRole('combobox',{name:'Output',exact:true}).selectOption(output);};
 await ready();await page.locator('[data-panel=layers]').click();await page.getByRole('button',{name:'+ Pixel layer',exact:true}).click();await ready();await select();const original=await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage()));
 if(control){
  const wait=async()=>{let timer;try{await Promise.race([control.wait(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The owned refinement preview delay did not start.')),10000);})]);}finally{clearTimeout(timer);}};
  for(const stale of [false,true]){
   await select();await open('layer mask');await control.arm();await page.getByRole('button',{name:'Preview refined edges',exact:true}).click();await wait();
   try{if(stale)await page.evaluate(()=>window.canvasDesktop.photo.editor.changeImageSelection(null));else await page.getByRole('button',{name:'Cancel',exact:true}).click();}finally{await control.release();}
   if(stale){await expect(page.locator('#dialog-content [role=alert]')).toContainText('selection changed');await page.getByRole('button',{name:'Cancel',exact:true}).click();}
   await ready();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),original,'Canceled and stale refinements must leave the live image unchanged.');
  }
  await select();
 }
 await open('layer mask');await page.getByRole('button',{name:'Preview refined edges',exact:true}).click();await expect(page.getByAltText('Select and Mask preview')).toBeVisible();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),original,'Preview must not mutate the live graph.');await page.getByRole('button',{name:'Cancel',exact:true}).click();await ready();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),original);
 for(const output of ['selection','layer mask','new layer with mask','new layer']){
  await select();await open(output);await page.getByRole('button',{name:'Preview refined edges',exact:true}).click();await expect(page.getByAltText('Select and Mask preview')).toBeVisible();await page.getByRole('button',{name:'Apply refined edges',exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();await ready();
  assert(await page.evaluate(output=>{const p=window.canvasDesktop.photo,n=p.editor.activeImage();if(output==='selection')return p.state.imageSelection?.nativeSelection;const l=n.pixelLayers.find(l=>l.id===p.state.selectedPixel);return output==='layer mask'?l?.mask?.at(-1)?.kind==='native-mask':!!l?.nativeLayerSource&&(output==='new layer'||l.mask?.[0]?.kind==='native-mask');},output));
 }
 const applied=await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage()));await page.locator('#undo').click();await ready();assert.notEqual(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),applied);await page.locator('#redo').click();await ready();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),applied);
 const retained=await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage()));await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesktop.photo.load();});await ready();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),retained);
 await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();assert(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects.some(n=>n.canvasPhoto?.graph?.pixelLayers?.some(l=>l.nativeLayerSource))));
 if(folder)await portableProjectJourney(page,folder);
 await navigation.getByRole('button',{name:'Photo',exact:true}).click();await ready();
 const previous=await page.evaluate(()=>window.canvasDesktop.photo.state.doc.link.projectId);await select();await open('new document with mask');await page.getByRole('button',{name:'Apply refined edges',exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();await ready();assert.notEqual(await page.evaluate(()=>window.canvasDesktop.photo.state.doc.link.projectId),previous);assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.imageSelection),null);assert(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects.some(n=>n.canvasPhoto?.graph?.nativeSource&&n.canvasPhoto.graph.nativeProject)));assert(await page.evaluate(()=>!!window.canvasDesktop.photo.editor.activeImage().nativeSource));
 const masked=await page.evaluate(()=>window.canvasDesktop.photo.state.doc.link.projectId);await select();await open('new document');await page.getByRole('button',{name:'Apply refined edges',exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();await ready();assert.notEqual(await page.evaluate(()=>window.canvasDesktop.photo.state.doc.link.projectId),masked);assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().importedLayers.some(l=>l.hasMask)),false);
}
module.exports={refinementJourney};
