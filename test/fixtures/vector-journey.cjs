const assert=require('node:assert/strict');
async function vectorJourney(page){
 const choose=async name=>{await page.locator('.photo-depth-menu').getByRole('button',{name:'All tools',exact:true}).click();await page.locator('#dialog-content').getByRole('button',{name,exact:true}).click();};
 await choose('Rectangle');const box=await page.locator('#artboard').boundingBox();
 await page.mouse.move(box.x+16,box.y+16);await page.mouse.down();await page.mouse.move(box.x+48,box.y+48,{steps:4});await page.mouse.up();
 await page.waitForFunction(()=>window.canvasDesktop.photo.editor.activeImage().vectorLayers?.length===1);
 const before=await page.evaluate(()=>structuredClone(window.canvasDesktop.photo.editor.activeImage().vectorLayers[0]));
 await choose('Move');await page.mouse.move(box.x+28,box.y+28);await page.mouse.down();await page.mouse.move(box.x+36,box.y+34,{steps:4});await page.mouse.up();
 await page.waitForFunction(x=>window.canvasDesktop.photo.editor.activeImage().vectorLayers[0].x>x,before.x);
 const moved=await page.evaluate(()=>structuredClone(window.canvasDesktop.photo.editor.activeImage().vectorLayers[0]));assert(moved.y>before.y);
 await page.keyboard.press('ArrowRight');await page.waitForFunction(x=>window.canvasDesktop.photo.editor.activeImage().vectorLayers[0].x>x,moved.x);
 await choose('Text');await page.mouse.click(box.x+12,box.y+54);
 await page.waitForFunction(()=>window.canvasDesktop.photo.editor.activeImage().vectorLayers?.length===2);
 await page.getByRole('textbox',{name:'Vector text',exact:true}).fill('Canvas café');await page.getByRole('textbox',{name:'Vector text',exact:true}).press('Tab');
 await page.getByRole('spinbutton',{name:'Vector font size',exact:true}).fill('16');await page.getByRole('spinbutton',{name:'Vector font size',exact:true}).press('Tab');
 await choose('Gradient');await page.mouse.move(box.x+8,box.y+8);await page.mouse.down();await page.mouse.move(box.x+80,box.y+48,{steps:4});await page.mouse.up();await page.waitForFunction(()=>window.canvasDesktop.photo.editor.activeImage().operations?.some(o=>o.tool==='gradient'));
 return before.id;
}
module.exports={vectorJourney};
