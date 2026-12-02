const assert=require('node:assert/strict'),{createHash}=require('node:crypto'),{expect}=require('playwright/test');
const hash=value=>createHash('sha256').update(value).digest('hex');
async function filterTargetsJourney(page,{navigation=page}={}){
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.save();await window.canvasDesign.create('Layer filter integration',120,80);});
 await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Layer filter integration'&&window.canvasDesign.engine()?.activeView());
 await navigation.getByRole('button',{name:'Editor',exact:true}).click();
 await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=120;c.height=80;const x=c.getContext('2d');x.fillStyle='#408060';x.fillRect(0,0,120,80);const blob=await new Promise(resolve=>c.toBlob(resolve));await window.canvasDesign.insertFiles([new File([blob],'Layer filter.png',{type:'image/png'})]);await window.canvasDesign.save();});
 await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();await expect(page.locator('#page-photo')).toBeVisible();
 await page.waitForFunction(()=>window.canvasDesktop.photo.editor.activeImage()?.nativeWidth===120);
 await page.evaluate(()=>{const p=window.canvasDesktop.photo,n=p.editor.activeImage();n.pixelLayers=[{id:'filter-paint',name:'Filter paint',strokes:[{tool:'pencil',points:[{x:24,y:40}],size:24,color:'#ff0000',opacity:100,settings:{hardness:100}}]}];n.vectorLayers=[{id:'unaffected-shape',type:'shape',shape:'rect',name:'Unaffected shape',x:70,y:16,w:32,h:48,fill:'#00ff00'}];n.layerOrder=['pixel:filter-paint','vector:unaffected-shape'];n.operations=[];p.state.selectedPixel='filter-paint';p.state.selectedVector=null;p.state.selectedAdjustment=null;p.state.dirty=true;p.editor.render();});
 await page.getByRole('button',{name:'Preview native result',exact:true}).click();
 const ready=()=>page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());}),frame=()=>page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source),pixel=(x,y)=>page.evaluate(async({x,y})=>{const i=new Image();i.src=window.canvasDesktop.photo.state.nativePreview.source;await i.decode();const c=document.createElement('canvas');c.width=i.width;c.height=i.height;const ctx=c.getContext('2d');ctx.drawImage(i,0,0);return [...ctx.getImageData(x,y,1,1).data];},{x,y});
 await ready();const before=hash(await frame()),edge=await pixel(70,40),paintEdge=await pixel(12,40);
 await page.locator('.photo-depth-menu').getByRole('button',{name:'Filter',exact:true}).click();await page.getByRole('button',{name:'Gaussian blur',exact:true}).click();await expect(page.getByRole('combobox',{name:'Filter target',exact:true})).toHaveValue('pixel:filter-paint');await page.getByRole('spinbutton',{name:'Radius',exact:true}).fill('4');await page.getByRole('button',{name:'Add editable operation',exact:true}).click();await ready();
 assert.deepEqual(await pixel(70,40),edge,'A layer filter must preserve unrelated vector edges.');assert.notDeepEqual(await pixel(12,40),paintEdge,'The chosen pixel edge must actually be filtered.');const filtered=hash(await frame());
 assert.deepEqual(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().operations.at(-1).target),{kind:'pixel',id:'filter-paint'});
 await page.locator('#undo').click();await ready();assert.equal(hash(await frame()),before);await page.locator('#redo').click();await ready();assert.equal(hash(await frame()),filtered);
 await page.locator('[data-panel=layers]').click();await page.locator('#layer-list [data-layer-id="unaffected-shape"] .layer-main').click();
 await page.locator('#layer-list .photo-operation-row').getByRole('button',{name:'Gaussian blur',exact:true}).click();await expect(page.getByRole('combobox',{name:'Filter target',exact:true})).toHaveValue('pixel:filter-paint');await page.getByRole('button',{name:'Update operation',exact:true}).click();await ready();assert.equal(hash(await frame()),filtered,'Selecting another layer must not retarget an existing filter.');
 await page.evaluate(()=>window.canvasDesktop.photo.save());await page.evaluate(()=>window.canvasDesktop.photo.load());await ready();assert.equal(hash(await frame()),filtered);
 await page.locator('#layer-list .photo-operation-row').getByRole('button',{name:'Gaussian blur',exact:true}).click();await page.getByRole('combobox',{name:'Filter target',exact:true}).selectOption('all');await page.getByRole('button',{name:'Update operation',exact:true}).click();await ready();assert.notDeepEqual(await pixel(70,40),edge,'All layers explicitly filters the whole stack.');await page.locator('#undo').click();await ready();assert.equal(hash(await frame()),filtered);
 await page.evaluate(()=>window.canvasDesktop.photo.save());await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await page.waitForFunction(()=>!window.canvasDesktop.photo.state.applying);await expect(page.locator('#page-editor')).toBeVisible();await page.evaluate(()=>window.canvasDesign.save());
 console.log('Layer filters: selected target, preserved sibling, edit after selection change, undo/reload, explicit whole-stack choice and native Apply passed.');
 return filtered;
}
async function verifyFilterTargetsReopened(page,expected,{navigation=page}={}){
 await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Layer filter integration'&&window.canvasDesign.engine()?.activeView());
 await navigation.getByRole('button',{name:'Photo',exact:true}).click();
 await page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());});
 assert.deepEqual(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().operations.at(-1).target),{kind:'pixel',id:'filter-paint'});
 assert.equal(hash(await page.evaluate(()=>window.canvasDesktop.photo.state.nativePreview.source)),expected,'Reopening must retain the same layer-filter pixels and target.');
}
module.exports={filterTargetsJourney,verifyFilterTargetsReopened};
