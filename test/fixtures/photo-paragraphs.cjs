const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{expect}=require('playwright/test');
async function photoParagraphsJourney(page,{folder,binary,navigation=page}){
 const photoPage = page.locator('#page-photo');
 const ready = () => page.waitForFunction(() => {
  const {state,editor} = window.canvasDesktop.photo;
  const image = editor.activeImage();
  return image && !state.previewing && !state.preparingHistory &&
   state.nativePreview?.id === image.id && state.nativePreview.graph === JSON.stringify(image);
 }, undefined, {timeout:30000});
 const openLinkedPhoto = async () => {
  await expect(page.locator('#page-editor')).toBeVisible();
  await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();
  await expect(photoPage).toBeVisible();
  await ready();
 };
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.create('Photo paragraph proof',120,80);const c=document.createElement('canvas');c.width=120;c.height=80;const x=c.getContext('2d');x.fillStyle='#408060';x.fillRect(0,0,120,80);const blob=await new Promise(resolve=>c.toBlob(resolve));await window.canvasDesign.insertFiles([new File([blob],'Photo.png',{type:'image/png'})]);await window.canvasDesign.save();});
 await navigation.getByRole('button',{name:'Editor',exact:true}).click();
 await openLinkedPhoto();
 await photoPage.locator('.photo-depth-menu').getByRole('button',{name:'All tools',exact:true}).click();
 await page.locator('#dialog-content').getByRole('button',{name:'Text',exact:true}).click();
 await expect(page.locator('#action-dialog')).toBeHidden();
 await expect(photoPage.locator('#tool-label')).toHaveText('Text · T');
 await photoPage.locator('#artboard').click();
 await page.waitForFunction(() => {
  const {state,editor} = window.canvasDesktop.photo;
  return editor.activeImage()?.vectorLayers?.some(layer => layer.id === state.selectedVector && layer.type === 'text');
 });
 await ready();
 await photoPage.locator('[data-panel=properties]').click();
 const field=async(name,value,type='spinbutton')=>{const control=page.getByRole(type,{name,exact:true});if(type==='combobox')await control.selectOption(value);else{await control.fill(value);await control.press('Tab');}await ready();},current=()=>page.evaluate(()=>{const p=window.canvasDesktop.photo;return structuredClone(p.editor.activeImage().vectorLayers.find(v=>v.id===p.state.selectedVector));}),frame=()=>page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source);
 await field('Vector layer name','Paragraph proof','textbox');await field('Vector font size','12');await field('Vector width','104');await field('Vector height','68');await field('Vector X','8');await field('Vector Y','4');await field('Vector text','Canvas type\nLocal lines','textbox');await field('Vector font','Inter','combobox');const point=await frame();
 await field('Vector text layout','paragraph','combobox');await field('Vector alignment','justifyAll','combobox');await field('Vector reading direction','rtl','combobox');await field('Vector line height','1.4');await field('Vector tracking (1/1000 em)','150');assert.notEqual(await frame(),point,'Render actual paragraph geometry rather than retaining the old point preview.');
 const before=await current(),history=await page.evaluate(()=>[window.canvasDesktop.photo.state.undo.length,window.canvasDesktop.photo.state.redo.length]);
 await page.getByRole('combobox',{name:'Vector text layout',exact:true}).selectOption('point');await expect(page.locator('#status')).toContainText('paragraph layout');assert.deepEqual(await current(),before);await expect(page.getByRole('combobox',{name:'Vector text layout',exact:true})).toHaveValue('paragraph');assert.deepEqual(await page.evaluate(()=>[window.canvasDesktop.photo.state.undo.length,window.canvasDesktop.photo.state.redo.length]),history);
 await page.getByRole('spinbutton',{name:'Vector line height',exact:true}).fill('0');await page.getByRole('spinbutton',{name:'Vector line height',exact:true}).press('Tab');await expect(page.locator('#status')).toContainText('line height');assert.deepEqual(await current(),before);await expect(page.getByRole('spinbutton',{name:'Vector line height',exact:true})).toHaveValue('1.4');
 await field('Vector tracking (1/1000 em)','200');const spaced=await current();await page.locator('#undo').click();await ready();assert.deepEqual(await current(),before);await page.locator('#redo').click();await ready();assert.deepEqual(await current(),spaced);
 await page.getByRole('button',{name:'Transform selected layer',exact:true}).click();await page.getByRole('combobox',{name:'Transform',exact:true}).selectOption('warp');await page.getByRole('combobox',{name:'Warp style',exact:true}).selectOption('arc');for(const [name,value]of [['Warp bend','35'],['Horizontal warp distortion','10'],['Vertical warp distortion','-5']]){const control=page.getByRole('spinbutton',{name,exact:true});await control.fill(value);await control.press('Tab');}await page.getByRole('button',{name:'Preview transform',exact:true}).click();await expect(page.getByAltText('Transform preview',{exact:true})).toBeVisible();assert.deepEqual(await current(),spaced,'Preview must keep the live paragraph unchanged.');await page.getByRole('button',{name:'Add editable operation',exact:true}).click();await ready();const warped=await current();assert.equal(warped.transforms.at(-1).settings.bend,35);
 await page.locator('.photo-depth-menu').getByRole('button',{name:'Layer',exact:true}).click();await page.getByRole('button',{name:'Layer styles',exact:true}).click();await page.getByRole('combobox',{name:'Effect',exact:true}).selectOption('stroke');await page.getByRole('spinbutton',{name:'Effect size',exact:true}).fill('1');await page.getByRole('spinbutton',{name:'Effect size',exact:true}).press('Tab');await page.getByRole('button',{name:'Add editable operation',exact:true}).click();await ready();
 await page.evaluate(()=>window.canvasDesktop.photo.save());await page.evaluate(()=>window.canvasDesktop.photo.load());await ready();assert.deepEqual(await page.evaluate(id=>window.canvasDesktop.photo.editor.activeImage().vectorLayers.find(v=>v.id===id),warped.id),warped);
 await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();assert.deepEqual(await page.evaluate(id=>window.canvasDesign.getDocument().pages[0].objects.flatMap(o=>o.canvasPhoto?.graph?.vectorLayers||[]).find(v=>v.id===id),warped.id),warped);
 await openLinkedPhoto();assert.deepEqual(await page.evaluate(id=>window.canvasDesktop.photo.editor.activeImage().vectorLayers.find(v=>v.id===id),warped.id),warped);
 // The full-size streaming PNG uses the CPU compositor. Compare it to a
 // fresh CPU preview while retaining the active renderer for the editing proof.
 const rendering = await page.evaluate(async () => (await window.tool.request('rendering-state')).mode);
 const chooseRenderer = value => page.evaluate(async mode => {
  await window.tool.request('setup',{command:'review',id:'rendering',value:mode});
  await window.tool.request('setup',{command:'complete'});
 }, value);
 if (rendering !== 'cpu') await chooseRenderer('cpu');
 try {
  await photoPage.getByRole('button',{name:'Preview native result',exact:true}).click();
  await ready();
  const cpuFrame = await frame();
  assert.equal(await page.evaluate(async () => (await window.tool.request('rendering-state')).photo.backend), 'cpu');
  for(const format of ['png','psd']){await page.getByRole('button',{name:'Export options',exact:true}).click();await page.getByRole('combobox',{name:'Native format',exact:true}).selectOption(format);await page.getByRole('button',{name:'Export photo',exact:true}).click();await page.locator('#action-dialog').waitFor({state:'hidden'});if(format==='png')assert.deepEqual(decode(await fs.readFile(path.join(folder,'Photo.png'))).data,decode(Buffer.from(cpuFrame.split(',')[1],'base64')).data);}
 } finally {
  if (rendering !== 'cpu') await chooseRenderer(rendering);
 }
 const inspectorRoot=path.join(folder,'paragraph-inspector');await fs.mkdir(inspectorRoot,{recursive:true});const inspectorFile=path.join(inspectorRoot,'paragraph.psd');await fs.copyFile(path.join(folder,'Photo.psd'),inspectorFile);const inspector=new PhotoEngine({binary,root:inspectorRoot});try{await inspector.request('doc.open',{path:inspectorFile});const visit=layers=>layers.flatMap(l=>[l,...visit(l.children||[])]),layer=visit((await inspector.request('doc.inspect')).layers).find(l=>l.kind==='Type'&&l.name==='Paragraph proof');assert(layer,'Keep the exported paragraph as editable native type.');const info=await inspector.request('engine.execute',{command:'type.info',params:{layer:layer.id}});assert.equal(info.shape.Box.width,104);assert.equal(info.shape.Box.height,68);assert.equal(info.paragraphs[0].style.align,'JustifyAll');assert.equal(info.paragraphs[0].style.direction,'Rtl');assert.equal(info.runs[0].style.tracking,200);assert(Math.abs(info.runs[0].style.leading_pt-16.8)<.001);assert.equal(info.warp.style,'warpArc');assert.equal(info.warp.value,35);}finally{const pid=inspector.child?.pid;await inspector.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(path.join(folder,'paragraph-inspector'),{recursive:true,force:true});}
 console.log('Photo paragraphs UI: actual Text tool, point/paragraph layout, justification, reading direction and spacing controls, atomic invalid settings, history, native warp preview/Apply, styles, saved reopening, Photo/design handoff, PNG parity and editable PSD reopening passed.');
}
module.exports={photoParagraphsJourney};
