const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),{expect}=require('playwright/test'),{previewDng}=require('./native-files.cjs');
async function nativeImportCancelJourney(page,{folder,chooseFile,control}){
 await page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());});
 const signature=async()=>{const value=await page.evaluate(()=>({photo:window.canvasDesktop.photo.state.doc,design:window.canvasDesign.getDocument(),undo:window.canvasDesktop.photo.state.undo.length}));return createHash('sha256').update(JSON.stringify(value)).digest('hex');},before=await signature();
 const jpeg=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=32;c.height=24;const x=c.getContext('2d');x.fillStyle='#ef3070';x.fillRect(0,0,32,24);return c.toDataURL('image/jpeg').split(',')[1];}),file=path.join(folder,'Canceled warning review.dng');await fs.writeFile(file,previewDng(Buffer.from(jpeg,'base64')));
 const open=async()=>{await chooseFile(file);await page.locator('.photo-depth-menu').getByRole('button',{name:'Import',exact:true}).click();await expect(page.getByRole('heading',{name:'Native import review',exact:true})).toBeVisible();};
 for(const newer of [false,true]){
  await open();await page.getByRole('checkbox',{name:'Accept the listed native import warnings'}).check();
  const button=page.getByRole('button',{name:'Open in design',exact:true});await button.evaluate(n=>{const click=n.onclick;n.onclick=function(event){return window.canvasFixtureImportAcceptance=click.call(this,event);};});control.arm();
  try{
   await button.click();let timer;try{await Promise.race([control.wait(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The owned warning-acceptance delay did not start.')),10000);})]);}finally{clearTimeout(timer);}
   await page.locator('#action-dialog').getByRole('button',{name:'Cancel',exact:true}).click();if(newer)await open();
  }finally{control.release();}
  await page.evaluate(()=>window.canvasFixtureImportAcceptance);await page.evaluate(()=>delete window.canvasFixtureImportAcceptance);
  assert.equal(await signature(),before,'A canceled native warning review must not change Photo, Design or undo history after acceptance returns.');
  if(newer){await expect(page.locator('#action-dialog')).toBeVisible();await expect(page.getByRole('checkbox',{name:'Accept the listed native import warnings'})).not.toBeChecked();await expect(page.getByRole('button',{name:'Open in design',exact:true})).toBeEnabled();}else await expect(page.locator('#action-dialog')).not.toBeVisible();
 }
 await page.getByRole('checkbox',{name:'Accept the listed native import warnings'}).check();await page.getByRole('button',{name:'Open in design',exact:true}).click();await page.waitForFunction(()=>{const p=window.canvasDesktop.photo,n=p.editor.activeImage();return n.sourceName==='Canceled warning review.dng'&&!p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(n);});
 assert.notEqual(await signature(),before);assert.deepEqual(await fs.readFile(file),previewDng(Buffer.from(jpeg,'base64')));
 console.log('Native warning review: delayed acceptance after Cancel leaves Photo, Design and undo history unchanged, preserves a newer review and allows explicit retry.');
}
module.exports={nativeImportCancelJourney};
