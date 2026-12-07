const assert=require('node:assert/strict'),{expect}=require('playwright/test');
async function colorSampleActions(page){
 const choose=async name=>{await page.locator('.photo-depth-menu').getByRole('button',{name:'All tools',exact:true}).click();await page.locator('#dialog-content').getByRole('button',{name,exact:true}).click();};
 const before=await page.evaluate(()=>{const p=window.canvasDesktop.photo;return {graph:JSON.stringify(p.editor.activeImage()),color:p.state.paintColor,undo:p.state.undo.length};});
 for(const tool of ['Color sampler','Eyedropper']){
  await choose(tool);await page.getByRole('combobox',{name:'Sample size',exact:true}).selectOption('3 × 3');await page.getByRole('combobox',{name:'Sample',exact:true}).selectOption('all layers');
  await page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&!p.state.preparingGraphEdit;});const undoBefore=await page.evaluate(()=>window.canvasDesktop.photo.state.undo.length);
  const size=await page.evaluate(()=>{const n=window.canvasDesktop.photo.editor.activeImage();return {x:(n.crop?.x||0)+(n.crop?.w||n.nativeWidth)/2,y:(n.crop?.y||0)+(n.crop?.h||n.nativeHeight)/2};});
  const expected=await page.evaluate(async point=>window.canvasDesktop.photo.editor.samplePhotoColor(point,{sampleSize:'3 × 3',sample:'all layers'}),size),box=await page.locator('#artboard').boundingBox();await page.mouse.click(box.x+box.width/2,box.y+box.height/2);if(tool==='Eyedropper')await page.waitForFunction(hex=>window.canvasDesktop.photo.state.paintColor===hex,expected.hex);await expect(page.locator('#status')).toContainText('Sampled '+expected.hex);
  const after=await page.evaluate(()=>{const p=window.canvasDesktop.photo;return {graph:JSON.stringify(p.editor.activeImage()),color:p.state.paintColor,undo:p.state.undo.length};});assert.equal(after.graph,before.graph);assert.equal(after.undo,undoBefore);assert.equal(after.color,tool==='Color sampler'?before.color:expected.hex);
 }
 await page.evaluate(async()=>{const p=window.canvasDesktop.photo;const pending=p.editor.samplePhotoColor({x:1,y:1},{sampleSize:'point',sample:'all layers'});p.editor.setTool('move');await pending.then(()=>{throw Error('A stale sampling tool must reject its result.');},error=>{if(!/photo or sampling layer changed/.test(error.message))throw error;});});
}
module.exports={colorSampleActions};
