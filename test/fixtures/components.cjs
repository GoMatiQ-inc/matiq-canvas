const assert=require('node:assert/strict'),{expect}=require('playwright/test'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs');
async function verifyComposite(file,expected){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-component-export-')),binary=path.resolve(__dirname,'../../native/bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),engine=new PhotoEngine({binary,root,timeout:15000});
 try{const copy=path.join(root,'output.psd');await fs.copyFile(file,copy);const opened=await engine.request('doc.open',{path:copy});assert.deepEqual(opened.warnings||[],[]);const frame=await engine.request('canvas.render',{maxSide:4096});assert.equal(Buffer.compare(Buffer.from(decode(Buffer.from(frame.base64,'base64')).data),Buffer.from(decode(Buffer.from(expected.split(',')[1],'base64')).data)),0,'A component view must not replace the saved RGB composite.');await engine.request('doc.close',{index:opened.index});}
 finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}
}
async function componentJourney(page,control,{folder,navigation=page}={}){
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.create('Component channel review',800,600);});await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Component channel review'&&window.canvasDesign?.getDocument()?.width===800&&window.canvasDesign.engine()?.activeView());
 await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=120;c.height=80;const x=c.getContext('2d');x.fillStyle='#408060';x.fillRect(0,0,120,80);const blob=await new Promise(resolve=>c.toBlob(resolve));await window.canvasDesign.insertFiles([new File([blob],'Channel source.png',{type:'image/png'})]);await window.canvasDesign.save();});await navigation.getByRole('button',{name:'Editor',exact:true}).click();await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();
 const ready=()=>page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.preparingComponent&&!p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());});
 const choose=async name=>{await page.locator('.photo-depth-menu').getByRole('button',{name:'All tools',exact:true}).click();await page.locator('#dialog-content').getByRole('button',{name,exact:true}).click();};
 const channel=async name=>{await page.locator('.photo-depth-menu').getByRole('button',{name:'Channels',exact:true}).click();await page.locator('#dialog-content').getByRole('button',{name,exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();};
 const pixel=(x,y)=>page.evaluate(async({x,y})=>{const i=new Image();i.src=window.canvasDesktop.photo.state.nativePreview.source;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const ctx=c.getContext('2d');ctx.drawImage(i,0,0);return [...ctx.getImageData(x,y,1,1).data];},{x,y});
 const color=value=>page.getByLabel('Tool color',{exact:true}).evaluate((n,value)=>{n.value=value;n.dispatchEvent(new Event('change',{bubbles:true}));},value);
 const paint=async(x,y)=>{const box=await page.locator('#artboard').boundingBox(),size=await page.evaluate(()=>{const n=window.canvasDesktop.photo.editor.activeImage();return {w:n.nativeWidth,h:n.nativeHeight};});await page.mouse.click(box.x+x*box.width/size.w,box.y+y*box.height/size.h);await ready();};
 const size=async()=>{const input=page.locator('#tool-options').getByRole('spinbutton',{name:'Brush size',exact:true});await input.fill('8');await input.press('Tab');};
 await ready();await page.locator('[data-panel=layers]').click();await page.locator('#layer-list .layer-row').filter({hasText:'Original image'}).locator('.layer-main').click();await ready();
 const original=await pixel(16,16);
 await channel('Red');await choose('Pencil');await size();await color('#ffffff');await paint(16,16);assert.deepEqual(await pixel(16,16),[255,original[1],original[2],original[3]]);
 assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().strokes.at(-1).component),'red');
 const viewPixel=async label=>page.locator('[data-component-view='+label+']').evaluate(async svg=>{const clone=svg.cloneNode(true),n=window.canvasDesktop.photo.editor.activeImage();clone.setAttribute('width',n.nativeWidth);clone.setAttribute('height',n.nativeHeight);const image=new Image();image.src='data:image/svg+xml;base64,'+btoa(new XMLSerializer().serializeToString(clone));await image.decode();const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const x=c.getContext('2d');x.drawImage(image,0,0);return [...x.getImageData(16,16,1,1).data];});assert.deepEqual(await viewPixel('Red'),[255,255,255,255],'Red view must actually render grayscale rather than just change its label.');

 await page.evaluate(()=>document.activeElement.blur());await page.keyboard.press('Shift+ArrowRight');await page.waitForFunction(()=>window.canvasDesktop.photo.editor.activeImage().nativeEdits?.some(a=>a.kind==='moveComponent'));await ready();assert.equal((await pixel(26,16))[0],255);assert.equal((await pixel(16,16))[0],original[0]);assert.deepEqual((await pixel(16,16)).slice(1),original.slice(1));assert.equal((await pixel(2,16))[0],0);
 await page.locator('#undo').click();await ready();assert.equal((await pixel(16,16))[0],255);await page.locator('#redo').click();await ready();assert.equal((await pixel(26,16))[0],255);await page.locator('#undo').click();await ready();

 if(control){
  await page.locator('#add-pixel-layer').click();await ready();await page.locator('#layer-list .layer-row').filter({hasText:'Original image'}).locator('.layer-main').click();await ready();const unchanged=await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),history=await page.evaluate(()=>window.canvasDesktop.photo.state.undo.length);
  for(const cancel of ['escape','target']){
   await page.evaluate(()=>document.activeElement.blur());assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.channel),'Red');control.arm();
   try{await page.keyboard.press('Shift+ArrowRight');let timer;try{await Promise.race([control.wait(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The owned component nudge preflight did not start.')),10000);})]);}finally{clearTimeout(timer);}if(cancel==='escape')await page.keyboard.press('Escape');else await page.locator('#layer-list .layer-row').filter({hasText:'Retouch 1'}).locator('.layer-main').click();}
   catch(error){throw Error(error.message+' UI: '+JSON.stringify(await page.evaluate(()=>({status:document.querySelector('#status').textContent,channel:window.canvasDesktop.photo.state.channel,pixel:window.canvasDesktop.photo.state.selectedPixel,scope:window.canvasDesktop.photo.state.scopeImage}))));}finally{control.release();}
   await expect(page.locator('#status')).toContainText('canceled');await page.waitForFunction(()=>!window.canvasDesktop.photo.state.channelMoveAbort);await ready();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),unchanged);assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.undo.length),history);
   await page.locator('#layer-list .layer-row').filter({hasText:'Original image'}).locator('.layer-main').click();await ready();
  }
  await page.locator('#undo').click();await ready();
 }
 const red=await pixel(16,16);await page.locator('#undo').click();await ready();assert.deepEqual(await pixel(16,16),original);await page.locator('#redo').click();await ready();assert.deepEqual(await pixel(16,16),red);
 const beforeMove=await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage()));await choose('Move');const blockedMove=await page.locator('#artboard').boundingBox();await page.mouse.click(blockedMove.x+blockedMove.width/2,blockedMove.y+blockedMove.height/2);assert.match(await page.locator('#status').innerText(),/RGB composite/);assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),beforeMove);
 await channel('Green');assert.deepEqual(await viewPixel('Green'),[original[1],original[1],original[1],original[3]]);await choose('Brush');await size();await color('#000000');const beforeGreen=await pixel(36,16);await paint(36,16);assert.deepEqual(await pixel(36,16),[beforeGreen[0],0,beforeGreen[2],beforeGreen[3]]);
 await channel('Blue');assert.deepEqual(await viewPixel('Blue'),[original[2],original[2],original[2],original[3]]);await choose('Eraser / mask');await size();const beforeBlue=await pixel(26,16);await paint(26,16);assert.deepEqual(await pixel(26,16),[beforeBlue[0],beforeBlue[1],255,beforeBlue[3]]);
 const framePixels=()=>page.evaluate(async()=>{const i=new Image();i.src=window.canvasDesktop.photo.state.nativePreview.source;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const x=c.getContext('2d');x.drawImage(i,0,0);return [...x.getImageData(0,0,c.width,c.height).data];});
 for(const label of ['Blur','Sharpen','Smudge','Dodge','Burn','Sponge']){
  const before=await framePixels(),graph=await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage()));await choose(label);await size();await paint(16,16);
  assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().strokes.at(-1).variant),label.toLowerCase());assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().strokes.at(-1).component),'blue');
  const after=await framePixels();for(let i=0;i<after.length;i++)if(i%4!==2)assert.equal(after[i],before[i],label+' must preserve every unselected component and alpha.');
  await page.locator('#undo').click();await ready();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),graph);assert.deepEqual(await framePixels(),before);
 }
 if(control){
  const wait=async()=>{let timer;try{await Promise.race([control.wait(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('The owned component preview delay did not start.')),10000);})]);}finally{clearTimeout(timer);}};
  for(const stale of [false,true]){
   await channel('Red');await choose('Pencil');await size();const before=await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage()));await control.arm();
   const box=await page.locator('#artboard').boundingBox(),dimensions=await page.evaluate(()=>{const n=window.canvasDesktop.photo.editor.activeImage();return {w:n.nativeWidth,h:n.nativeHeight};});await page.mouse.click(box.x+46*box.width/dimensions.w,box.y+16*box.height/dimensions.h);await wait();
   try{if(stale)await channel('Green');else await page.getByRole('button',{name:'Cancel component stroke',exact:true}).click();}finally{await control.release();}
   await ready();assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesktop.photo.editor.activeImage())),before,'Canceled and stale component strokes must leave all native data unchanged.');
   if(stale)assert.match(await page.locator('#status').innerText(),/channel or selection changed/);
  }
  await channel('Blue');
 }
 const current=await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source);await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesktop.photo.load();});await ready();assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.channel),'Blue');assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source),current);
 if(folder){
  await page.getByRole('button',{name:'Export options',exact:true}).click();await page.getByRole('button',{name:'Export photo',exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();await verifyComposite(path.join(folder,'Photo.psd'),current);
  await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();
  const objectId=await page.evaluate(()=>window.canvasDesktop.photo.state.doc.link.objectId),before=new Set((await fs.readdir(folder)).filter(name=>name.endsWith('.mqcanvas')));await page.evaluate(()=>window.canvasDesign.backup());const names=(await fs.readdir(folder)).filter(name=>name.endsWith('.mqcanvas')&&!before.has(name));assert.equal(names.length,1);const bytes=await fs.readFile(path.join(folder,names[0]));
  await page.evaluate(async encoded=>{const bytes=Uint8Array.from(atob(encoded),c=>c.charCodeAt(0));await window.canvasDesign.importProject(new File([bytes],'components.mqcanvas'));},bytes.toString('base64'));
  await page.waitForFunction(id=>window.canvasDesign.getDocument()?.pages.flatMap(p=>p.objects).some(n=>n.id===id&&n.canvasPhoto?.graph?.nativeProject===undefined&&n.canvasPhoto.graph.strokes?.some(s=>s.component==='red')),objectId);
  await page.evaluate(id=>window.canvasDesign.engine().arrange.selectLayer(id),objectId);await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();await ready();assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source),current,'Restoring the actual project archive must replay component edits exactly.');assert.deepEqual(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().strokes.map(s=>s.component)),['red','green','blue']);await page.evaluate(()=>window.canvasDesktop.photo.save());
 }
 await channel('RGB composite');assert.equal(await page.locator('[data-component-view]').count(),0);assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source),current,'Changing the view must not change composite pixels.');
 if(folder){await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();await navigation.getByRole('button',{name:'Photo',exact:true}).click();await ready();await channel('Blue');await page.evaluate(()=>window.canvasDesktop.photo.save());}

}
module.exports={componentJourney};
