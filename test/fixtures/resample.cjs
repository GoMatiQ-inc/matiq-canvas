const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{decode}=require('fast-png'),{expect}=require('playwright/test');
async function resampleJourney(page,{folder,navigation=page}){
 const ready=()=>page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());});
 await ready();const before=await page.evaluate(()=>{const p=window.canvasDesktop.photo,n=p.editor.activeImage();return {graph:JSON.stringify(n),width:n.nativeWidth,height:n.nativeHeight,frame:p.state.nativePreview.source};});
 const width=before.width*2,height=before.height*3,open=async()=>{await page.locator('.photo-depth-menu').getByRole('button',{name:'Image',exact:true}).click();await page.locator('#dialog-content').getByRole('button',{name:'Image size and resampling',exact:true}).click();};
 await open();await page.getByRole('spinbutton',{name:'Output pixel width',exact:true}).fill(String(width));await page.getByRole('spinbutton',{name:'Output pixel height',exact:true}).fill(String(height));await page.getByRole('combobox',{name:'Resampling',exact:true}).selectOption('nearest');await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),before.graph);
 await open();
 const outputWidth = page.getByRole('spinbutton', {name:'Output pixel width', exact:true});
 const alert = page.locator('#dialog-content').getByRole('alert');
 const apply = page.getByRole('button', {name:'Add editable operation', exact:true});
 const graph = () => page.evaluate(() => JSON.stringify(window.canvasDesktop.photo.editor.activeImage()));

 await outputWidth.fill('0');
 await outputWidth.press('Tab');
 await expect(alert).toHaveText('Set Output pixel width between 1 and 120000.');
 await apply.click();
 await expect(alert).toHaveText('Set Output pixel width between 1 and 120000.');
 assert.equal(await graph(), before.graph);

 await outputWidth.fill('4097');
 await apply.click();
 await expect(alert).toHaveText('Choose integer output dimensions up to 4096 pixels per side and 16 megapixels.');
 assert.equal(await graph(), before.graph);
 await page.getByRole('spinbutton',{name:'Output pixel width',exact:true}).fill(String(width));await page.getByRole('spinbutton',{name:'Output pixel height',exact:true}).fill(String(height));await page.getByRole('combobox',{name:'Resampling',exact:true}).selectOption('nearest');await page.getByRole('button',{name:'Add editable operation',exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();await ready();assert.deepEqual(await page.evaluate(()=>[window.canvasDesktop.photo.state.nativePreview.width,window.canvasDesktop.photo.state.nativePreview.height]),[width,height]);
 await page.locator('#undo').click();await ready();assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source),before.frame);await page.locator('#redo').click();await ready();
 await page.locator('[data-panel=layers]').click();await page.locator('.photo-operation-row').getByRole('button',{name:'Image size and resampling',exact:true}).click();await expect(page.getByRole('spinbutton',{name:'Output pixel width',exact:true})).toHaveValue(String(width));await page.getByRole('combobox',{name:'Resampling',exact:true}).selectOption('Lanczos');await page.getByRole('button',{name:'Update operation',exact:true}).click();await ready();await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesktop.photo.load();});await ready();assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().operations.find(o=>o.label==='Image size and resampling').settings.method),'Lanczos');
 await page.getByRole('button',{name:'Export options',exact:true}).click();await page.getByRole('combobox',{name:'Native format',exact:true}).selectOption('png');await page.getByRole('button',{name:'Export photo',exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();const out=decode(await fs.readFile(path.join(folder,'Photo.png')));assert.deepEqual([out.width,out.height],[width,height]);
 const frame=()=>page.evaluate(()=>{const d=window.canvasDesign.getDocument(),n=d.pages.flatMap(p=>p.objects).find(n=>n.type==='image');return {id:n.id,w:n.width*n.scaleX,h:n.height*n.scaleY,x:n.left,y:n.top};}),placement=await frame();await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();assert.deepEqual(await frame(),placement);await navigation.getByRole('button',{name:'Photo',exact:true}).click();await ready();assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().nativeWidth),before.width);
 console.log('Output resampling: real dimensions, cancel/validation, editable method, undo/reopen, PNG export and fixed design placement on Apply passed.');
}
module.exports={resampleJourney};
