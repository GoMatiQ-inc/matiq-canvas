const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {chromium, expect} = require('playwright/test');
const base = process.env.CANVAS_PREVIEW_URL;
if (!base) throw Error('Set CANVAS_PREVIEW_URL to the SDK-generated suite export on an authorized preview service.');
async function ownedProcesses(profile) {
  const pids=[];
  for(const id of await fs.readdir('/proc')) if(/^\d+$/.test(id)) {
    try {if((await fs.readFile('/proc/'+id+'/cmdline','utf8')).includes(profile))pids.push(Number(id));}catch(error){if(!['ENOENT','EACCES','ESRCH'].includes(error.code))throw error;}
  }
  return pids;
}
async function next(frame){await frame.getByRole('button',{name:'Continue',exact:true}).click();}
async function completeSetup(frame,print='sample') {
  await frame.getByRole('button',{name:'Verify local prerequisites',exact:true}).click(); await next(frame);
  await frame.getByRole('combobox',{name:'Rendering mode'}).selectOption('cpu'); await next(frame);
  await frame.getByRole('combobox',{name:'Print profile'}).selectOption(print); await next(frame);
  await frame.getByRole('checkbox',{name:'Use bundled fonts and the original demo artwork.'}).check(); await next(frame);
  await frame.getByRole('combobox',{name:'Local model preference'}).selectOption('skip'); await next(frame);
  await frame.getByRole('combobox',{name:'Package and model acquisition'}).selectOption('offline'); await next(frame);
  await frame.getByRole('button',{name:'Finish setup',exact:true}).click();
}
for (const mode of ['standalone','hosted']) test(mode+' prototype: setup, editing, recovery, export and safe quit', {timeout:90000}, async()=>{
  const profile=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-prototype-tests-'));
  let context;const errors=[],badResponses=[],outside=[];
  try {
    context=await chromium.launchPersistentContext(profile,{headless:true,viewport:{width:1440,height:1000},args:['--disable-dev-shm-usage']});
    const page=await context.newPage();page.setDefaultTimeout(10000);
    page.on('pageerror',error=>errors.push(error.message));
    page.on('response',r=>{if(r.status()>=400)badResponses.push(r.url()+' '+r.status());});
    page.on('request',r=>{if(!r.url().startsWith(new URL(base).origin)&&!r.url().startsWith('data:'))outside.push(r.url());});
    let frame;
    if(mode==='hosted'){
      await page.goto(base+'/index.html');
      await page.getByRole('button',{name:'Open app launcher',exact:true}).click();
      await page.getByRole('link',{name:'Marketplace',exact:true}).click();
      await page.getByRole('button',{name:'Canvas',exact:true}).click();
      await page.getByRole('button',{name:'Install app',exact:true}).click();
      await page.getByRole('button',{name:'Install',exact:true}).click();
      await page.getByRole('button',{name:'Open app',exact:true}).click();
      await page.locator('iframe.mq-installed-tool').waitFor();
      frame=page.frameLocator('iframe.mq-installed-tool');
    }else{
      await page.goto(base+'/tools/com.matiq.canvas/index.html?mode=standalone'); frame=page;
    }
    await expect(frame.getByRole('dialog',{name:'Canvas setup',exact:true})).toBeVisible();
    const native=mode==='hosted'?page.frames().find(f=>f.url().includes('/com.matiq.canvas/src/')):page;
    assert(native,'The actual Canvas renderer must be loaded.');
    assert.match(await native.evaluate(async()=>{try{await window.tool.request('save',{});return 'BYPASSED';}catch(e){return e.message;}}),/Complete every/);
    assert.match(await native.evaluate(async()=>{try{await window.tool.request('setup',{command:'complete'});return 'BYPASSED';}catch(e){return e.message;}}),/Review every/);
    await frame.getByRole('button',{name:'Finish later',exact:true}).click();
    assert.equal(await native.locator('main').evaluate(el=>el.inert),true);
    await frame.getByRole('button',{name:'Prototype · scenarios',exact:true}).click();
    await frame.getByRole('checkbox',{name:'Simulate folder access denied'}).check();
    await frame.getByRole('button',{name:'Verify local prerequisites',exact:true}).click();
    await expect(frame.getByRole('alert')).toContainText('Folder access denied for '+(mode==='hosted'?'MatiQ Solutions':'Canvas'));
    await expect(frame.getByRole('button',{name:'Continue',exact:true})).toBeDisabled();
    await frame.getByRole('button',{name:'Finish later',exact:true}).click();
    await frame.getByRole('button',{name:'Prototype · scenarios',exact:true}).click();
    await frame.getByRole('checkbox',{name:'Simulate folder access denied'}).uncheck();
    await frame.getByRole('button',{name:'Close',exact:true}).click();
    await frame.getByRole('button',{name:'Resume Canvas setup',exact:true}).click();
    await frame.getByRole('button',{name:'Verify local prerequisites',exact:true}).click();await next(frame);
    await page.reload();
    if(mode==='hosted'){
      // The unchanged suite export resets its demonstration installation on reload.
      await page.getByRole('button',{name:'Open app launcher',exact:true}).click();await page.getByRole('link',{name:'Marketplace',exact:true}).click();await page.getByRole('button',{name:'Canvas',exact:true}).click();await page.getByRole('button',{name:'Install app',exact:true}).click();await page.getByRole('button',{name:'Install',exact:true}).click();await page.getByRole('button',{name:'Open app',exact:true}).click();
    }
    await expect(frame.getByRole('heading',{name:'Rendering',exact:true})).toBeVisible();
    await frame.getByRole('button',{name:'Back',exact:true}).click();await completeSetup(frame);
    await frame.getByRole('button',{name:/Everyday green Social post/}).click();
    await expect(frame.locator('#artboard')).toBeVisible();
    await frame.getByRole('button',{name:'Replace image',exact:true}).click();await frame.getByRole('button',{name:'Ceramic vase',exact:true}).click();
    await expect(frame.locator('#design-image')).toHaveAttribute('src','assets/vase.svg');
    await frame.getByRole('button',{name:'Remove background',exact:true}).click();
    await expect(frame.getByRole('heading',{name:'Optional local selection',exact:true})).toBeVisible();
    await frame.getByRole('button',{name:'Simulate local model import',exact:true}).click();
    await expect(frame.locator('#image-object')).toHaveClass(/cutout/);
    await frame.getByRole('button',{name:'+ Add adjustment',exact:true}).click();
    await frame.locator('#exposure').evaluate(el=>{el.value='30';el.dispatchEvent(new Event('input',{bubbles:true}));});
    await expect(frame.locator('#exposure-value')).toHaveText('0.30');
    await frame.getByRole('button',{name:'Paint mask',exact:true}).click();await frame.locator('#paint-overlay').click({position:{x:100,y:120}});
    await expect(frame.locator('#paint-overlay circle')).toHaveCount(1);
    await frame.locator('[data-select=headline]').click();await frame.getByRole('textbox',{name:'Headline',exact:true}).fill('Keep the original.');
    await expect(frame.locator('#design-headline')).toHaveText('Keep the original.');
    await frame.getByRole('button',{name:'Undo',exact:true}).click();await expect(frame.locator('#design-headline')).not.toHaveText('Keep the original.');await frame.getByRole('button',{name:'Redo',exact:true}).click();await expect(frame.locator('#design-headline')).toHaveText('Keep the original.');
    await frame.getByRole('button',{name:'Resize',exact:true}).click();await frame.getByRole('button',{name:'Create story · 1080 × 1920',exact:true}).click();
    await expect(frame.locator('#page-size')).toHaveText('1080 × 1920 · sRGB');await expect(frame.locator('#page-count')).toHaveText('2');
    await frame.getByRole('button',{name:'Save',exact:true}).click();await expect(frame.locator('#save-state')).toHaveText('Saved demo · local browser');
    await frame.getByRole('button',{name:'Prototype · scenarios',exact:true}).click();await frame.getByRole('button',{name:'Preview Quit',exact:true}).click();await frame.getByRole('button',{name:'Keep editing',exact:true}).click();await expect(frame.locator('#design-headline')).toHaveText('Keep the original.');
    const docFrame=mode==='hosted'?page.frames().find(f=>f.url().includes('/com.matiq.canvas/src/')):page;
    await docFrame.goto(docFrame.url());
    await frame.locator('#page-create').waitFor();
    await page.getByRole('button',{name:'Editor',exact:true}).click();
    await expect(frame.locator('#design-headline')).toHaveText('Keep the original.');
    await expect(frame.locator('#page-count')).toHaveText('2');
    for(const format of ['png','pdf']){
      await frame.getByRole('button',{name:'Export ↗',exact:true}).click();await frame.getByRole('combobox',{name:'Export format'}).selectOption(format);await frame.getByRole('button',{name:'Preview export',exact:true}).click();await expect(frame.getByRole('heading',{name:'Export preview ready',exact:true})).toBeVisible();await frame.getByRole('button',{name:'Done',exact:true}).click();
    }
    const boundary=mode==='hosted'?page.frames().find(f=>f.url().includes('/com.matiq.canvas/src/')):page;
    await boundary.evaluate(async()=>{await window.tool.request('setup',{command:'review',id:'color',value:'later'});await window.tool.request('setup',{command:'complete'});});
    await frame.getByRole('button',{name:'Export ↗',exact:true}).click();await frame.getByRole('combobox',{name:'Export format'}).selectOption('pdf');await frame.getByRole('button',{name:'Preview export',exact:true}).click();await expect(frame.getByRole('alert')).toContainText('Choose a print profile');await frame.getByRole('button',{name:'Cancel',exact:true}).click();
    await boundary.evaluate(async()=>{await window.tool.request('setup',{command:'review',id:'color',value:'sample'});await window.tool.request('setup',{command:'complete'});});
    await frame.getByRole('button',{name:'Prototype · scenarios',exact:true}).click();await frame.getByRole('checkbox',{name:'Simulate a failed save'}).check();await frame.getByRole('button',{name:'Close',exact:true}).click();
    await frame.locator('[data-select=headline]').click();await frame.getByRole('textbox',{name:'Headline',exact:true}).fill('Retryable work');await frame.getByRole('button',{name:'Save',exact:true}).click();await expect(frame.locator('#status')).toContainText('Could not save');
    await frame.getByRole('button',{name:'Prototype · scenarios',exact:true}).click();await frame.getByRole('button',{name:'Preview Quit',exact:true}).click();await frame.getByRole('button',{name:'Save and close',exact:true}).click();await expect(frame.getByRole('alert')).toContainText('Canvas stays open');await frame.getByRole('button',{name:'Keep editing',exact:true}).click();
    const live=mode==='hosted'?page.frames().find(f=>f.url().includes('/com.matiq.canvas/src/')):page;
    assert.equal((await live.evaluate(()=>window.tool.request('load'))).draft.headline,'Retryable work');
    await frame.getByRole('button',{name:'Prototype · scenarios',exact:true}).click();await frame.getByRole('checkbox',{name:'Simulate a failed save'}).uncheck();await frame.getByRole('button',{name:'Close',exact:true}).click();await frame.getByRole('button',{name:'Save',exact:true}).click();
    if(mode==='hosted'){
      await expect(page.getByRole('navigation',{name:'Canvas navigation'})).toBeVisible();await page.getByRole('button',{name:'Canvas settings',exact:true}).click();await expect(frame.getByRole('heading',{name:'Settings',exact:true})).toBeVisible();await expect(frame.locator('#settings-host')).toContainText('MatiQ Solutions');
    }
    assert.deepEqual(errors,[],'Renderer exceptions must be fixed.');assert.deepEqual(badResponses,[],'All preview assets must load.');assert.deepEqual(outside,[],'The demo must not contact third parties.');
    if(process.env.CANVAS_SCREENSHOTS)await page.screenshot({path:path.join(process.env.CANVAS_SCREENSHOTS,mode+'.png')});
  } finally {
    if(context)await context.close();
    for(let i=0;i<20 && (await ownedProcesses(profile)).length;i++)await new Promise(r=>setTimeout(r,100));
    assert.deepEqual(await ownedProcesses(profile),[],'Owned browser processes must stop before cleanup.');
    await fs.rm(profile,{recursive:true,force:false});
  }
});
