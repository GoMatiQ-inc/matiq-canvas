const {textWarpJourney}=require('../fixtures/text-warp.cjs');
const {imageClipsJourney}=require('../fixtures/image-clips.cjs');
const {textClipsJourney}=require('../fixtures/text-clips.cjs');
const {typeMaskJourney}=require('../fixtures/type-mask.cjs');
const {photoParagraphsJourney}=require('../fixtures/photo-paragraphs.cjs');
const {clipGeometryJourney,circleArcsJourney}=require('../fixtures/clip-geometry.cjs');
const {importedDuplicatesJourney}=require('../fixtures/imported-duplicates.cjs');
const {layerBlendsJourney}=require('../fixtures/layer-blends.cjs');
const {imageOpacityJourney}=require('../fixtures/image-opacity.cjs');
const {workingProfilesJourney}=require('../fixtures/working-profiles.cjs');
const {quickMaskJourney}=require('../fixtures/quick-mask.cjs');
const {outputProfilesJourney}=require('../fixtures/output-profiles.cjs');
const {bmpImagesJourney}=require('../fixtures/bmp-images.cjs');
const {outlineEffectsJourney}=require('../fixtures/outline-effects.cjs');
const {startTextEntryDesign,textEntryJourney}=require('../fixtures/text-entry.cjs');
const {warpClipsJourney}=require('../fixtures/warp-clips.cjs');
const {warpVectorJourney}=require('../fixtures/warp-vector.cjs');
const {fontStylesJourney}=require('../fixtures/font-styles.cjs');
const {designBlendsJourney}=require('../fixtures/design-blends.cjs');
const {objectBackgroundsJourney}=require('../fixtures/object-backgrounds.cjs');
const {imageBordersJourney}=require('../fixtures/image-borders.cjs');
const {designImageFiltersJourney}=require('../fixtures/design-image-filters.cjs');
const {roundedCornersJourney}=require('../fixtures/rounded-corners.cjs');
const {pathFlowJourney}=require('../fixtures/path-flow.cjs');
const {shapeStrokeJourney}=require('../fixtures/shape-strokes.cjs');
const {designPathFillsJourney}=require('../fixtures/design-path-fills.cjs');
const {patternControlsJourney}=require('../fixtures/pattern-controls.cjs');
const {textStrokeJourney,verifyTextStrokeReopened}=require('../fixtures/text-stroke.cjs');
const {textPathJourney,verifyTextPathReopened}=require('../fixtures/text-path.cjs');
const {backgroundsJourney,verifyBackgroundsReopened}=require('../fixtures/backgrounds.cjs');
const {typographyJourney,verifyTypographyReopened}=require('../fixtures/typography.cjs');
const {nativeViewportJourney,verifyNativeViewportReopened}=require('../fixtures/native-viewport.cjs');
const {lamaJourney}=require('../fixtures/lama.cjs');
const {depthJourney}=require('../fixtures/depth.cjs');
const {realesrganJourney}=require('../fixtures/realesrgan.cjs');
const {resampleJourney}=require('../fixtures/resample.cjs');
const {spotChannelsJourney}=require('../fixtures/spot-channels.cjs');
const {modelPointsJourney}=require('../fixtures/model-points.cjs');
const {rawDecodeJourney}=require('../fixtures/raw-decode.cjs');
const {puppetJourney}=require('../fixtures/puppet.cjs');
const {importedPathsJourney,verifyImportedPathsReopened}=require('../fixtures/imported-paths.cjs');
const {verifyTransformedPathReopened}=require('../fixtures/transformed-paths.cjs');
const {pathOperationsJourney,verifyPathOperationsReopened}=require('../fixtures/path-operations.cjs');
const {vectorMasksJourney,verifyVectorMasksReopened}=require('../fixtures/vector-masks.cjs');
const {pathSelectionJourney,verifyPathSelectionReopened}=require('../fixtures/path-selection.cjs');
const {filterTargetsJourney,verifyFilterTargetsReopened}=require('../fixtures/filter-targets.cjs');
const {completeSetup:complete}=require('../fixtures/setup.cjs');
const {gpuJourney,verifyGPUReopened}=require('../fixtures/gpu.cjs');
const {localFontsJourney,verifyLocalFontsReopened}=require('../fixtures/local-fonts.cjs');
const {designRasterJourney,verifyDesignRasterReopened}=require('../fixtures/design-raster.cjs');
const {importedChannelsJourney,verifyImportedChannelsReopened}=require('../fixtures/imported-channels.cjs');
const {paintOptionsJourney}=require('../fixtures/paint-options.cjs');
const {alphaPaintJourney}=require('../fixtures/alpha-paint.cjs');
const {componentJourney}=require('../fixtures/components.cjs');
const {refinementJourney}=require('../fixtures/refinement.cjs');
const {portableProjectJourney}=require('../fixtures/portable-project.cjs');
const {vectorJourney,importedMaskJourney,verifyMaskExport}=require('../fixtures/vector-journey.cjs');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {_electron}=require('playwright');
const {dng}=require('../fixtures/native-files.cjs');
const {expect}=require('playwright/test');
const {preparePackage,loadPackage}=require('./package-fixture.cjs');
const {capture,captureTree,verifyStopped}=require('@matiq-solutions/sdk/fixture-lifecycle.cjs');
const source=path.resolve(__dirname,'../..'),suite=process.env.CANVAS_SUITE_ROOT;
const section = process.env.CANVAS_DESKTOP_SECTION;
if (section !== undefined && !['core', 'filters', 'models', 'design-vector', 'design-effects', 'design-text', 'design-variants', 'design'].includes(section)) {
 throw Error('Choose a recognized desktop qualification section.');
}
const modes=process.env.CANVAS_DESKTOP_MODE?[process.env.CANVAS_DESKTOP_MODE]:['standalone','hosted'];if(modes.some(mode=>!['standalone','hosted'].includes(mode)))throw Error('Set CANVAS_DESKTOP_MODE to standalone or hosted, or omit it to test both.');
if(!process.env.CANVAS_PDF_PROOF_PYTHON)throw Error('Set CANVAS_PDF_PROOF_PYTHON for independent desktop export proof.');
if(!process.env.CANVAS_SAM2_ROOT)throw Error('Set CANVAS_SAM2_ROOT to the explicitly acquired pinned model for actual desktop installation tests.');
if(!suite)throw Error('Set CANVAS_SUITE_ROOT to the pinned Solutions source used for native shell testing.');

(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-desktop-'));let app,owned=[],expired=false,cleanupUnsafe=false;
 async function stop({recovering=false}={}){
  if(!app)return;
  const closing=app,child=closing.process();
  await closing.evaluate(()=>globalThis.canvasCompletedModelReplies?.releaseAll()).catch(error=>console.error('Owned model reply release failed:',error.message));
  owned=captureTree(capture(child));
  let timer,shutdownFailure;
  try{
   const page=closing.context().pages().find(page=>/\/src\/index\.html/.test(page.url()));
   if(page)await page.waitForFunction(()=>{
    const state=window.canvasDesktop?.photo?.state;
    return !state?.preparingPath&&!state?.preparingSelection&&!state?.previewing&&!state?.preparingFill&&!state?.preparingRetouch&&!state?.preparingHistory&&!state?.preparingRefinement&&!state?.preparingComponent;
   },undefined,{timeout:30000});
   await expect.poll(()=>closing.evaluate(async()=>{
    const h=globalThis.canvasFixtureHost,instance=h?.instance||h?.host?.running.get('com.matiq.canvas')?.instance;
    const pending=globalThis.canvasFixturePendingRequests;
    if(pending()>0)return 'A Canvas IPC request is finishing.';
    if(!instance)return 'idle';
    const state=await instance.status();
    if(pending()>0)return 'A Canvas IPC request is finishing.';
    return state.busy?state.reason:'idle';
   }),{timeout:10000,message:'Wait for confirmed native writes and project restores before closing the owned desktop fixture.'}).toBe('idle');
   await Promise.race([closing.close(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Fixture app refused normal shutdown.')),8000);})]);
  }catch(error){
   shutdownFailure=error;
   console.error('Stopping the owned disposable fixture after failure:',error.message);
   await closing.evaluate(({app})=>{setImmediate(()=>app.exit(1));}).catch(failure=>console.error('Disposable fixture exit request failed:',failure.message));
   await new Promise(resolve=>setTimeout(resolve,500));
   if(child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');
  }finally{
   clearTimeout(timer);app=null;
   const failures=[];
   for(const record of owned){try{await verifyStopped(record);}catch(error){failures.push(error);}}
   owned=[];
   if(failures.length){
    cleanupUnsafe=true;
    throw new AggregateError([...(shutdownFailure?[shutdownFailure]:[]),...failures],'Owned desktop fixture could not verify shutdown.');
   }
  }
  if(shutdownFailure&&!recovering)throw shutdownFailure;
 }
 let journeyFailure;
 const watchdog=setTimeout(()=>{expired=true;console.error('The owned desktop fixture watchdog expired; stop its processes and retain the failure evidence.');app?.process().kill('SIGTERM');},process.env.CANVAS_DESKTOP_GPU_PREFLIGHT_ONLY==='1'?90000:600000);
 try{
  const {packageFile,packageURL,catalog,publishers} = process.env.CANVAS_DESKTOP_FIXTURE_PACKAGE
   ? await loadPackage(process.env.CANVAS_DESKTOP_FIXTURE_PACKAGE)
   : await preparePackage(root);
  if(expired)throw Error('Fixture preparation exceeded its finite deadline.');
  if(process.env.CANVAS_INSTALL_PREFLIGHT_ONLY==='1'){const [manifest]=catalog.tools;const {ToolStore}=require('@matiq-solutions/runtime'),store=new ToolStore({root:path.join(root,'preflight-store'),publishers}),started=Date.now();await store.install(await fs.readFile(packageFile),{approveCapabilities:true,expectedId:manifest.id,expectedVersion:manifest.version,expectedCapabilities:manifest.capabilities||[]});assert.equal(store.busy,false);const state=await store.state();assert(state.tools[manifest.id]);console.log('Actual signed package verification/install preflight passed:',Date.now()-started,'ms.');const verifiedAt=Date.now();await store.loadRecord(manifest.id);console.log('Actual installed-byte verification before Open passed:',Date.now()-verifiedAt,'ms.');return;}
  for(const mode of modes){
   const directory=path.join(root,mode);await fs.mkdir(path.join(directory,'exports'),{recursive:true});await fs.mkdir(path.join(directory,'appData'));
   const appearance=process.env.CANVAS_DESKTOP_APPEARANCE;
   const config={mode,source,suite,appData:path.join(directory,'appData'),profile:path.join(directory,'profile'),exports:path.join(directory,'exports'),packageFile,packageURL,catalog,publishers,appearance},configFile=path.join(directory,'fixture.json');
   if(appearance!==undefined){
    assert(['light','dark'].includes(appearance));
    if(mode==='hosted'){
     await fs.mkdir(config.profile);
     await fs.writeFile(path.join(config.profile,'settings.json'),JSON.stringify({appearance}),{flag:'wx'});
    }
   }
   await fs.writeFile(configFile,JSON.stringify(config));
   const launch=async()=>{app=await _electron.launch({chromiumSandbox:true,executablePath:require('electron'),args:[path.join(__dirname,'entry.cjs')],env:{...process.env,CANVAS_DESKTOP_FIXTURE:configFile,NODE_PATH:path.join(source,'node_modules')},timeout:30000});owned=captureTree(capture(app.process()));const shell=await app.firstWindow();shell.setDefaultTimeout(15000);return shell;};
   const nativeTransport={evaluate:(fn,argument)=>app.evaluate((_electron,input)=>globalThis.canvasFixtureNativeTransport.evaluate(input.source,input.argument),{source:fn.toString(),argument})};
   const modelReplyControl=kind=>({
    arm:()=>app.evaluate((_electron,kind)=>globalThis.canvasCompletedModelReplies.arm(kind),kind),
    wait:async()=>{for(let attempt=0;attempt<2000;attempt++){const status=await app.evaluate((_electron,kind)=>globalThis.canvasCompletedModelReplies.status(kind),kind);if(!status)throw Error('The owned '+kind+' reply gate expired or was released before its completed response.');if(status.completed){if(kind==='upscale'){const trace=await app.evaluate(()=>globalThis.canvasCompletedModelReplies.trace());const completed=trace.filter(row=>row.kind==='upscale'&&row.event==='completed').at(-1);assert.deepEqual([completed.width,completed.height],[96,80],'Hold the completed actual Real-ESRGAN resample frame.');}return;}await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned '+kind+' actual model reply did not complete within 100 seconds.');},
    release:()=>app.evaluate((_electron,kind)=>globalThis.canvasCompletedModelReplies.releaseChecked(kind),kind)
   });
   console.log(mode+': opening the actual SDK shell.');let shell=await launch();
   if(mode==='hosted'){await shell.getByRole('button',{name:'Browse marketplace',exact:true}).click();await shell.getByRole('button',{name:'Canvas',exact:true}).click();await shell.getByRole('button',{name:'Install',exact:true}).click();await shell.getByRole('dialog').getByRole('button',{name:'Install',exact:true}).click();try{await shell.getByText('Canvas installed. Choose Open.',{exact:true}).waitFor({timeout:60000});}catch(error){throw Error('Suite installation did not complete: '+JSON.stringify({body:await shell.locator('body').innerText(),state:await app.evaluate(async()=>({busy:globalThis.canvasFixtureHost.store.busy,tools:Object.keys((await globalThis.canvasFixtureHost.store.state()).tools)}))}),{cause:error});}await shell.getByRole('button',{name:'Open',exact:true}).click();}
   const workspace=async()=>{const started=Date.now();for(let attempt=0;attempt<600;attempt++){const page=app.context().pages().find(p=>/\/src\/index\.html/.test(p.url()));if(page){console.log(mode+': installed verification/workspace ready:',Date.now()-started,'ms.');return page;}await new Promise(resolve=>setTimeout(resolve,50));}const diagnostic={pages:app.context().pages().map(p=>p.url()),native:await app.evaluate(({webContents})=>({errors:globalThis.canvasFixtureErrors,events:globalThis.canvasFixtureEvents,contents:webContents.getAllWebContents().map(c=>({id:c.id,type:c.getType(),url:c.getURL(),loading:c.isLoadingMainFrame()})),opening:[...globalThis.canvasFixtureHost.host.opening.keys()]})),shell:await shell.locator('body').innerText()};throw Error('The native tool workspace did not open. '+JSON.stringify(diagnostic));};
   let page=mode==='standalone'?shell:await workspace();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
   if(appearance&&section==='core'){
    const html=page.locator('html');
    await expect(html).toHaveAttribute('data-theme',appearance);
    await expect(html).toHaveAttribute('data-platform',process.platform);
    const palette=await page.evaluate(()=>{
     const chrome=getComputedStyle(document.documentElement),editor=getComputedStyle(document.getElementById('root'));
     return {background:chrome.getPropertyValue('--mq-bg-0').trim(),font:editor.fontFamily};
    });
    assert.equal(palette.background,appearance==='dark'?'#131a2a':'#ffffff');
    assert.match(palette.font,/MatiQSans/);
    const navigation=page.locator('.canvas-topbar');
    if(mode==='hosted'){
     await expect(page.locator('.canvas-topbar')).toBeHidden();
     await expect(shell.getByRole('button',{name:'Editor',exact:true})).toBeVisible();
    }else{
     await expect(navigation).toBeVisible();
     await expect(navigation.getByRole('button',{name:'Create',exact:true})).toBeVisible();
     assert.equal(await page.locator('.workspace').evaluate(node=>Math.round(node.getBoundingClientRect().left)),0);
    }
   }
   await expect(page.getByRole('dialog',{name:'Canvas setup',exact:true})).toBeVisible();assert.match(await page.evaluate(async()=>{try{await window.tool.request('load');return 'BYPASS';}catch(error){return error.message;}}),/Complete setup/);assert.equal(await page.evaluate(async()=>(await window.tool.request('context')).simulated),false);
   // Use the reference compositor for the independent design and exact output
   // checks. Core still selects and verifies the required graphics API.
   const rendering = ['filters', 'models'].includes(section) ? 'auto' : 'cpu';
   await complete(page,{rendering});console.log(mode+': real setup complete.');await page.waitForFunction(()=>window.canvasDesign?.engine()?.activeView());
   if(process.env.CANVAS_DESKTOP_GPU_PREFLIGHT_ONLY==='1'){
    await gpuJourney(page,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
    shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyGPUReopened(page,{folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();console.log(mode+': isolated actual-shell GPU preflight and app restart passed.');continue;
   }
   if (!section || section === 'core') {
   await page.evaluate(()=>window.canvasDesign.create('Native round trip',800,600));await page.waitForFunction(()=>window.canvasDesign?.getDocument()?.width===800&&window.canvasDesign?.engine()?.activeView());
   await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=120;c.height=80;const x=c.getContext('2d');x.fillStyle='#408060';x.fillRect(0,0,120,80);const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));await window.canvasDesign.insertFiles([new File([blob],'Native photo.png',{type:'image/png'})]);await window.canvasDesign.save();});
   const original=await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects.find(n=>n.type==='image'));
   await shell.getByRole('button',{name:'Editor',exact:true}).click();await page.locator('#root').getByRole('button',{name:'Save component',exact:true}).click();
   let dialog=page.locator('#action-dialog');await expect(dialog.getByRole('heading',{name:'Save reusable component',exact:true})).toBeVisible();await dialog.getByRole('textbox',{name:'Component name',exact:true}).fill('Native reusable image');await dialog.getByRole('button',{name:'Save component',exact:true}).click();await expect(dialog).not.toBeVisible();
   await shell.getByRole('button',{name:'Projects',exact:true}).click();await expect(page.getByText('Earlier prototype work',{exact:true})).toHaveCount(0);await page.locator('#new-folder').click();dialog=page.locator('#action-dialog');await dialog.getByRole('textbox',{name:'Folder name',exact:true}).fill('Native projects');await dialog.getByRole('button',{name:'Create folder',exact:true}).click();await expect(dialog).not.toBeVisible();await page.locator('#project-folder').selectOption('all');
   await page.locator('.project-row').filter({hasText:'Native round trip'}).getByRole('button',{name:'Move',exact:true}).click();dialog=page.locator('#action-dialog');await dialog.getByRole('combobox',{name:'Destination folder',exact:true}).selectOption('Native projects');await dialog.getByRole('button',{name:'Move project',exact:true}).click();await expect(dialog).not.toBeVisible();
   await shell.getByRole('button',{name:'Brands',exact:true}).click();await page.locator('#new-brand').click();dialog=page.locator('#action-dialog');await dialog.getByRole('textbox',{name:'Brand name',exact:true}).fill('Native identity');await dialog.getByRole('button',{name:'Create brand',exact:true}).click();await expect(dialog).not.toBeVisible();
   await page.getByRole('button',{name:'Colors',exact:true}).click();await page.getByRole('button',{name:'+ Add color',exact:true}).click();dialog=page.locator('#action-dialog');await dialog.getByRole('textbox',{name:'Color name',exact:true}).fill('Proof primary');await dialog.getByRole('textbox',{name:'Hex value',exact:true}).fill('#123456');await dialog.getByRole('button',{name:'Save color',exact:true}).click();await expect(dialog).not.toBeVisible();
   await page.getByRole('button',{name:'Logos',exact:true}).click();await page.getByRole('button',{name:'+ Add logo',exact:true}).click();dialog=page.locator('#action-dialog');await dialog.getByRole('textbox',{name:'Logo name',exact:true}).fill('Native wordmark');await dialog.getByRole('textbox',{name:'Wordmark text',exact:true}).fill('NATIVE');await dialog.getByRole('button',{name:'Save wordmark',exact:true}).click();await expect(dialog).not.toBeVisible();
   await page.getByRole('button',{name:'Guidelines',exact:true}).click();await page.getByRole('textbox',{name:'Brand usage guidelines',exact:true}).fill('Keep original artwork and local editable layers.');await page.getByRole('button',{name:'Save guidelines',exact:true}).click();await expect(page.getByText('Brand guidelines saved locally.',{exact:true})).toBeVisible();
   await page.getByRole('button',{name:'Templates',exact:true}).click();await page.evaluate(()=>{const design=window.canvasDesign,save=design.save;design.save=async(...args)=>{design.save=save;await new Promise(resolve=>window.canvasTemplateSaveRelease=resolve);return save(...args);};});
   try{await page.getByRole('button',{name:'Save current design as brand template',exact:true}).click();await page.waitForFunction(()=>typeof window.canvasTemplateSaveRelease==='function');await shell.getByRole('button',{name:'Create',exact:true}).click();await expect(page.locator('#saved-templates button')).toHaveCount(0);await page.evaluate(()=>window.canvasTemplateSaveRelease());await expect(page.locator('#saved-templates button')).toHaveCount(1);}finally{await page.evaluate(()=>{window.canvasTemplateSaveRelease?.();delete window.canvasTemplateSaveRelease;});}

   await shell.getByRole('button',{name:'Editor',exact:true}).click();await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();await expect(page.locator('#page-photo')).toBeVisible();
   await page.locator('[data-panel=layers]').click();await page.getByRole('button',{name:'+ Adjustment',exact:true}).click();await page.getByRole('button',{name:'Exposure',exact:true}).click();await page.getByRole('spinbutton',{name:'Adjustment amount',exact:true}).fill('100');await page.getByRole('spinbutton',{name:'Adjustment amount',exact:true}).press('Tab');
   await page.locator('[data-panel=layers]').click();await page.getByRole('button',{name:'+ Adjustment',exact:true}).click();await page.getByRole('button',{name:'Levels',exact:true}).click();await page.getByRole('button',{name:'Edit levels',exact:true}).click();
   for(const [name,value]of [['Black point','16'],['White point','230'],['Midtone gamma','0.8']]){await page.getByRole('spinbutton',{name,exact:true}).fill(value);await page.getByRole('spinbutton',{name,exact:true}).press('Tab');}
   await page.getByRole('button',{name:'Done',exact:true}).click();
   await page.locator('[data-panel=layers]').click();await page.getByRole('button',{name:'+ Adjustment',exact:true}).click();await page.getByRole('button',{name:'Curves',exact:true}).click();await page.getByRole('button',{name:'Edit tone curve',exact:true}).click();await page.getByRole('combobox',{name:'Curve channel',exact:true}).selectOption('red');
   const point=await page.getByRole('img',{name:'Tone curve editor',exact:true}).locator('[data-curve-point="1"]').boundingBox();assert(point);await page.mouse.move(point.x+point.width/2,point.y+point.height/2);await page.mouse.down();await page.mouse.move(point.x+point.width/2,point.y+point.height/2+35,{steps:8});await page.mouse.up();await page.getByRole('button',{name:'Done',exact:true}).click();
   await page.locator('[data-panel=layers]').click();await page.getByRole('button',{name:'+ Pixel layer',exact:true}).click();
   await page.getByRole('spinbutton',{name:'Brush size',exact:true}).fill('12');await page.getByRole('spinbutton',{name:'Brush size',exact:true}).press('Tab');
   const art=await page.locator('#artboard').boundingBox();assert(art);await page.mouse.move(art.x+40,art.y+40);await page.mouse.down();await page.mouse.move(art.x+80,art.y+40,{steps:6});await page.mouse.up();await page.waitForFunction(()=>window.canvasDesktop.photo.editor.activeImage().pixelLayers?.[0]?.strokes.length===1);
   await page.getByRole('button',{name:'Eraser / mask (E)',exact:true}).click();await page.getByRole('spinbutton',{name:'Brush size',exact:true}).fill('4');await page.getByRole('spinbutton',{name:'Brush size',exact:true}).press('Tab');await page.mouse.click(art.x+60,art.y+40);await page.waitForFunction(()=>window.canvasDesktop.photo.editor.activeImage().pixelLayers?.[0]?.strokes.length===2);
   const transformedPath=await vectorJourney(page,{channelSave:{arm:()=>app.evaluate(()=>{globalThis.canvasDelayChannelSave=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasChannelSaveRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned channel save delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasDelayChannelSave=false;globalThis.canvasChannelSaveRelease?.();globalThis.canvasChannelSaveRelease=null;})},verifyMaskExport:expected=>verifyMaskExport(path.join(config.exports,'Photo.psd'),path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),expected),export:{arm:()=>app.evaluate(()=>{globalThis.canvasDelayExport=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasExportRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned IPC export delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasDelayExport=false;globalThis.canvasExportRelease?.();globalThis.canvasExportRelease=null;})},arm:()=>app.evaluate(()=>{globalThis.canvasDelayPreview=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasPreviewRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned IPC preview delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasPreviewRelease?.();globalThis.canvasPreviewRelease=null;}),fill:{arm:()=>app.evaluate(()=>{globalThis.canvasDelayFill=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasFillRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned IPC fill delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasDelayFill=false;globalThis.canvasFillRelease?.();globalThis.canvasFillRelease=null;})},retouch:{arm:()=>app.evaluate(()=>{globalThis.canvasDelayRetouch=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasRetouchRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned IPC retouch delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasDelayRetouch=false;globalThis.canvasRetouchRelease?.();globalThis.canvasRetouchRelease=null;})},selection:{arm:()=>app.evaluate(()=>{globalThis.canvasDelaySelection=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasSelectionRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned IPC selection delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasDelaySelection=false;globalThis.canvasSelectionRelease?.();globalThis.canvasSelectionRelease=null;})},history:{arm:()=>app.evaluate(()=>{globalThis.canvasDelayHistory=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasHistoryRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned IPC history delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasDelayHistory=false;globalThis.canvasHistoryRelease?.();globalThis.canvasHistoryRelease=null;})}});await page.getByRole('button',{name:'Filter',exact:true}).click();await page.getByRole('button',{name:'Gaussian blur',exact:true}).click();await page.getByRole('spinbutton',{name:'Radius',exact:true}).fill('1');await page.getByRole('button',{name:'Add editable operation',exact:true}).click();
   await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();
   const applied=await page.evaluate(id=>window.canvasDesign.getDocument().pages[0].objects.find(n=>n.id===id),original.id);assert.equal(applied.canvasPhoto.original.src,original.src);assert.equal(applied.canvasPhoto.graph.nativeProject.depth,32);assert.equal(applied.canvasPhoto.graph.adjustments.length,3);assert.equal(applied.canvasPhoto.graph.pixelLayers[0].strokes.length,2);assert.deepEqual(applied.canvasPhoto.graph.pixelLayers[0].moves.map(m=>[m.dx,m.dy]),[[8,4],[1,0]]);assert.equal(applied.canvasPhoto.graph.vectorLayers.length,3);assert.equal(applied.canvasPhoto.graph.vectorLayers[2].type,'path');assert.equal(applied.canvasPhoto.graph.paths[0].points.length,3);assert.equal(applied.canvasPhoto.graph.vectorLayers[1].text,'Canvas café');assert.deepEqual(applied.canvasPhoto.graph.operations.map(o=>o.label),['Gradient','Layer styles','Gaussian blur']);assert.equal(applied.canvasPhoto.graph.adjustments[2].settings.red.length,3);assert.notEqual(applied.src,original.src);
   await shell.getByRole('button',{name:'Photo',exact:true}).click();await page.getByRole('button',{name:'Export options',exact:true}).click();await page.getByRole('button',{name:'Export photo',exact:true}).click();await expect(page.locator('#action-dialog')).not.toBeVisible();assert.equal((await fs.readFile(path.join(config.exports,'Photo.psd'))).subarray(0,4).toString(),'8BPS');await shell.getByRole('button',{name:'Editor',exact:true}).click();
   console.log(mode+': native Photo applied.');await page.evaluate(()=>window.canvasDesign.export('png'));const exports=await fs.readdir(config.exports);assert(exports.some(name=>name.endsWith('.png')));assert.match(await app.evaluate(()=>globalThis.canvasSaveTitle),new RegExp(mode==='standalone'?'Canvas':'MatiQ Solutions'));
   await page.evaluate(async()=>{window.canvasDesign.engine().undo();await window.canvasDesign.save();});assert.equal(await page.evaluate(id=>window.canvasDesign.getDocument().pages[0].objects.find(n=>n.id===id).src,original.id),original.src);await page.evaluate(async()=>{window.canvasDesign.engine().redo();await window.canvasDesign.save();});
   await page.evaluate(async()=>{
    const engine=window.canvasDesign.engine(),document=structuredClone(window.canvasDesign.getDocument());
    document.pages[0].objects.push({id:crypto.randomUUID(),type:'textbox',left:20,top:20,width:600,height:50,scaleX:1,scaleY:1,fontFamily:'Anton',fontWeight:400,fontSize:32,fill:'#101010',text:'Canvas native print café'},{id:crypto.randomUUID(),type:'rect',left:20,top:150,width:60,height:40,fill:'#00ff00',scaleX:1,scaleY:1});
    await engine.applyDocument(document,{label:'Native print proof'});await window.canvasDesign.save();
   });
   await shell.getByRole('button',{name:'Assets',exact:true}).click();await page.locator('.component-card').filter({hasText:'Native reusable image'}).getByRole('button',{name:'Insert linked instance',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();await page.waitForFunction(()=>window.canvasDesign.getDocument().pages[0].objects.some(object=>object.canvasComponent?.linked));
   await shell.getByRole('button',{name:'Brands',exact:true}).click();await page.getByRole('button',{name:'Apply to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();await page.evaluate(()=>window.canvasDesign.save());
   const proof=file=>JSON.parse(execFileSync(process.env.CANVAS_PDF_PROOF_PYTHON,[path.join(source,'test/qualification/pdf-proof.py'),file],{encoding:'utf8',timeout:30000}));
   for(const format of ['pdf','pdfx4']){
    const before=await page.evaluate(()=>JSON.stringify(window.canvasDesign.getDocument()));
    let files;
    if(format==='pdf'){
     await page.evaluate(()=>window.canvasDesign.engine().openDialog('download',{format:'pdf'}));
     const dialog=page.getByRole('dialog',{name:'Download',exact:true});await expect(dialog).toBeVisible();await expect(dialog.getByText('Made locally in Canvas: text stays selectable and graphics stay vector.',{exact:true})).toBeVisible();await expect(dialog.getByText(/Made in your browser:/)).toHaveCount(0);await dialog.getByRole('button',{name:'Download',exact:true}).click();try{await expect(dialog).toHaveCount(0);}catch(error){throw Error('Native Download did not finish: '+await dialog.innerText(),{cause:error});}
     files=(await fs.readdir(config.exports)).filter(name=>name.endsWith('.pdf')).map(filename=>({filename}));assert.equal(files.length,1);
    }else files=await page.evaluate(format=>window.canvasDesign.export(format,{bleedMm:3,cropMarks:true}),format);
    const report=proof(path.join(config.exports,files[0].filename));assert.match(report.pages[0].text,/Canvas native print café/);assert(report.pages[0].images>=1);assert(Math.abs(report.pages[0].trim[2]-report.pages[0].trim[0]-600)<0.0001);assert.equal(report.outputIntents,format==='pdfx4'?1:0);assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesign.getDocument())),before);
   }
   await page.evaluate(async()=>{
    const engine=window.canvasDesign.engine(),document=structuredClone(window.canvasDesign.getDocument()),base=document.pages[0];
    document.pages=Array.from({length:4},(_,index)=>({...structuredClone(base),id:crypto.randomUUID(),objects:base.objects.map(object=>({...structuredClone(object),id:crypto.randomUUID(),...(object.type==='textbox'?{text:'Fold page '+(index+1)}:{})}))}));
    await engine.applyDocument(document,{label:'Folded print proof'});await window.canvasDesign.save();
   });
   const folded=await page.evaluate(()=>window.canvasDesign.export('pdf',{imposition:{layout:'booklet',signaturePages:4,binding:'left',sides:'both'}}));
   const sheets=proof(path.join(config.exports,folded[0].filename));assert.equal(sheets.pages.length,2);assert.equal(sheets.pages[0].width,1200);assert.match(sheets.pages[0].text,/Fold page 4[\s\S]*Fold page 1/);assert.match(sheets.pages[1].text,/Fold page 2[\s\S]*Fold page 3/);
   console.log(mode+': native PDF/PDF-X text, vector/image content, trim and booklet ordering passed.');
   const raw=path.join(directory,'owned-camera.dng');await fs.writeFile(raw,dng());await app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},raw);await shell.getByRole('button',{name:'Photo',exact:true}).click();await page.locator('.photo-depth-menu').getByRole('button',{name:'Import',exact:true}).click();await expect(page.getByRole('heading',{name:'Native import review',exact:true})).toBeVisible();const warning=page.getByRole('checkbox',{name:'Accept the listed native import warnings',exact:true});if(await warning.count())await warning.check();await page.getByRole('button',{name:'Open in design',exact:true}).click();await page.waitForFunction(()=>!!window.canvasDesktop.photo.editor.activeImage().nativeSource);await importedMaskJourney(page);await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();assert(await page.evaluate(()=>window.canvasDesign.getDocument().pages.some(p=>p.objects.some(n=>n.canvasPhoto?.graph?.nativeSource))));assert.match(await app.evaluate(()=>globalThis.canvasOpenTitle),new RegExp(mode==='standalone'?'Canvas':'MatiQ Solutions'));
   await shell.getByRole('button',{name:'Photo',exact:true}).click();await page.getByRole('button',{name:'Local models',exact:true}).click();await page.getByRole('checkbox',{name:'Review the model source and license information',exact:true}).check();await app.evaluate((_electron,folder)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[folder]};},process.env.CANVAS_SAM2_ROOT);await page.getByRole('button',{name:'Import verified model folder',exact:true}).click();await expect(page.getByText('Installed and verified',{exact:true})).toBeVisible();assert.equal((await page.evaluate(()=>window.tool.request('model-state'))).installed,true);await page.getByRole('button',{name:'Close',exact:true}).click();
   await modelPointsJourney(page,{installed:true,control:modelReplyControl('sam')});await page.waitForFunction(()=>!!window.canvasDesktop.photo.editor.activeImage().modelSelection,{},{timeout:90000});await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();assert(await page.evaluate(()=>window.canvasDesign.getDocument().pages.some(p=>p.objects.some(n=>n.canvasPhoto?.graph?.modelSelection?.model==='sam2.1-hiera-tiny-onnx-fp32'))));
   const combinedPrint=await page.evaluate(()=>window.canvasDesign.export('pdf'));assert.match(proof(path.join(config.exports,combinedPrint[0].filename)).pages[0].text,/Fold page 1/);
   await portableProjectJourney(page,config.exports);console.log(mode+': native project archive restoration passed.');
   console.log(mode+': paint/erase, smart filter, layered PSD export, real RAW decode and explicit SAM installation/inference passed.');
   const retainedDesign=()=>{const doc=window.canvasDesign.getDocument();return {title:window.canvasDesign.getTitle(),photos:doc.pages.flatMap(page=>page.objects).filter(node=>node.canvasPhoto).map(node=>({id:node.id,photo:node.canvasPhoto}))};},expectedRetainedDesign=await page.evaluate(retainedDesign);assert(expectedRetainedDesign.photos.length>0);assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   // The first core shell owns the SAM inference. Wait for its verified exit
   // before letting the separate models profile acquire its resources.
   if(section==='core'&&process.env.CANVAS_DESKTOP_CORE_SAM_SETTLED){
    await fs.writeFile(process.env.CANVAS_DESKTOP_CORE_SAM_SETTLED,'settled\n',{flag:'wx'});
   }
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();await page.waitForFunction(title=>window.canvasDesign?.getDocument?.()?.pages?.length>0&&window.canvasDesign.getTitle()===title,expectedRetainedDesign.title);assert.deepEqual(await page.evaluate(retainedDesign),expectedRetainedDesign,'Actual app restart must retain every editable Photo graph after portable cache invalidation.');await expect(page.getByRole('dialog',{name:'Canvas setup',exact:true})).toHaveCount(0);
   const retained=await page.evaluate(()=>window.tool.request('load'));assert(retained.library.folders.includes('Native projects'));assert(Object.values(retained.library.projectFolders).includes('Native projects'));assert(retained.library.components.some(component=>component.name==='Native reusable image'));const identity=retained.library.brands.find(brand=>brand.name==='Native identity');assert(retained.library.templates.some(template=>template.brandId===identity.id&&template.name==='Native round trip'));assert.equal(identity.guidelines,'Keep original artwork and local editable layers.');assert.equal(identity.logos[0].text,'NATIVE');assert.equal(identity.colors[0].value,'#123456');assert(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects.some(object=>object.canvasComponent?.linked)));assert.equal((await page.evaluate(()=>window.tool.request('model-state'))).installed,true);assert(await page.evaluate(()=>window.canvasDesign.getDocument().pages.some(p=>p.objects.some(n=>n.canvasPhoto?.graph?.nativeSource&&n.canvasPhoto?.graph?.modelSelection))));
   await shell.getByRole('button',{name:'Photo',exact:true}).click();await page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());},undefined,{timeout:30000});
   await verifyTransformedPathReopened(page,transformedPath,{navigation:shell,nativeDepth:32});console.log(mode+': transformed path graph and actual native geometry survive app restart through Photo asset resolution.');
   await shell.getByRole('button',{name:'Photo',exact:true}).click();await refinementJourney(page,null,config.exports,shell);assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': Select and Mask preview/cancel, all six outputs, native Apply, save/reload and new designs passed.');
   await paintOptionsJourney(page,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': native Blur/Sharpen strength and Remove enclosed-area controls, undo/reload and Apply passed.');
   const importedChannels=await importedChannelsJourney(page,{folder:config.exports,navigation:shell,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': imported alpha rename, replacement, painting, deletion, legacy reopening and native Apply passed.');
   await componentJourney(page,null,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': native component painting, views, undo/reload, composite PSD and portable project restoration passed.');await alphaPaintJourney(page,null,{folder:config.exports,navigation:shell});const paintedAlpha=await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().channels.at(-1).id);assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': saved alpha painting, views, edited selection loading, undo/reload, PSD and native Apply passed.');await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await page.waitForFunction(()=>window.canvasDesign?.getDocument()?.pages?.[0]?.objects.some(n=>n.canvasPhoto?.graph?.strokes?.some(s=>s.component==='red')&&n.canvasPhoto.graph.nativeProject?.depth===32));await shell.getByRole('button',{name:'Photo',exact:true}).click();await page.waitForFunction(()=>{const p=window.canvasDesktop.photo;return !p.state.previewing&&p.state.nativePreview?.graph===JSON.stringify(p.editor.activeImage());});assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.state.channel),'alpha:'+paintedAlpha);assert.equal(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().channels.at(-1).strokes.length),3);assert.deepEqual(await page.evaluate(()=>window.canvasDesktop.photo.editor.activeImage().strokes.map(s=>s.component)),['red','green','blue']);await expect(page.locator('[data-alpha-view='+paintedAlpha+'] image')).toBeVisible();assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await verifyImportedChannelsReopened(page,importedChannels);assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': retained imported alpha coverage survives actual app restart.');
   await designRasterJourney(page,{folder:config.exports,navigation:shell,nativeTransport,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': float design PNG, exact WOFF2 text, transparent/scaled output, explicit precision fallback and renderer reopen passed.');await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyDesignRasterReopened(page,config.exports);assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': native design PNG retains float Photo data after actual app restart.');
   await localFontsJourney(page,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyLocalFontsReopened(page,{folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': explicitly imported local font, native PNG and selectable PDF survive actual app restart.');
   await gpuJourney(page,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyGPUReopened(page,{folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': explicit Auto preference, native painting, backend details and PNG survive actual app restart.');
   if (section === 'core') {
    await stop();
    console.log(mode+': core desktop qualification passed.');
    continue;
   }


   }

   if (!section || section === 'filters') {
   await filterTargetsJourney(page,{navigation:shell,deblurOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,perspectiveOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,patternStrokeOnly:true,folder:config.exports,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,rawControlsOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,lensDepthOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,customPaintingOnly:true,folder:config.exports,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,bevelContoursOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,bevelTexturesOnly:true,folder:config.exports,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,customPatternsOnly:true,folder:config.exports,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,customContoursOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,styleGradientsOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,stylesOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,displaceOnly:true,folder:config.exports,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,liquifyOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,opticsOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,lensOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await filterTargetsJourney(page,{navigation:shell,halftoneOnly:true,folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   const filteredFrame=await filterTargetsJourney(page,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyFilterTargetsReopened(page,filteredFrame,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': selected-layer filters retain exact pixels and target after actual app restart.');
   const pathSelection=await pathSelectionJourney(page,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyPathSelectionReopened(page,pathSelection,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': curved-path coverage, paint and saved geometry survive actual app restart.');
   const vectorMasks=await vectorMasksJourney(page,{navigation:shell,folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine')});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyVectorMasksReopened(page,vectorMasks,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': editable vector mask geometry, flags and pixels survive actual app restart.');
   const workPaths=await pathOperationsJourney(page,{navigation:shell,folder:config.exports,saveControl:{arm:()=>app.evaluate(()=>{globalThis.canvasDelayChannelSave=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasChannelSaveRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned path persistence delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasDelayChannelSave=false;globalThis.canvasChannelSaveRelease?.();globalThis.canvasChannelSaveRelease=null;})},control:{arm:()=>app.evaluate(()=>{globalThis.canvasDelayWorkPath=true;}),wait:async()=>{for(let i=0;i<150;i++){if(await app.evaluate(()=>typeof globalThis.canvasWorkPathRelease==='function'))return;await new Promise(resolve=>setTimeout(resolve,50));}throw Error('The owned path-operation delay did not start.');},release:()=>app.evaluate(()=>{globalThis.canvasDelayWorkPath=false;globalThis.canvasWorkPathRelease?.();globalThis.canvasWorkPathRelease=null;})},binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine')});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyPathOperationsReopened(page,workPaths,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': compound work paths, edits and native masks survive actual app restart.');
   const importedPathOptions={navigation:shell,folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)};await importedPathsJourney(page,importedPathOptions);const importedPaths=await importedPathsJourney(page,{...importedPathOptions,sourceFormat:'tiff'});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyImportedPathsReopened(page,importedPaths,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': imported saved paths, clipping identity and native pixels survive actual app restart.');
   await puppetJourney(page,{folder:config.exports});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await rawDecodeJourney(page,{navigation:shell,folder:config.exports,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await spotChannelsJourney(page,{folder:config.exports,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await resampleJourney(page,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   if (section === 'filters' && process.env.CANVAS_DESKTOP_FILTERS_SETTLED) {
    await fs.writeFile(process.env.CANVAS_DESKTOP_FILTERS_SETTLED, 'settled\n', {flag:'wx'});
   }
   }

   if (!section || section === 'models') {
   await lamaJourney(page,{folder:config.exports,navigation:shell,model:process.env.CANVAS_LAMA_ROOT,control:modelReplyControl('lama'),chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await depthJourney(page,{folder:config.exports,navigation:shell,model:process.env.CANVAS_DEPTH_ROOT,control:modelReplyControl('depth'),stateControl:modelReplyControl('depth-state'),chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await realesrganJourney(page,{folder:config.exports,navigation:shell,model:process.env.CANVAS_REALESRGAN_ROOT,control:modelReplyControl('upscale'),chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   if (section === 'models') {
    await stop();
    console.log(mode+': optional models desktop qualification passed.');
    continue;
   }
   }

   const finishDesignSection = async () => {
    await page.evaluate(async () => {
     await window.canvasDesktop.photo.save();
     await window.canvasDesign.save();
    });
    assert.deepEqual(errors, []);
    assert.deepEqual(await app.evaluate(() => globalThis.canvasFixtureErrors), []);
    await stop();
    console.log(mode + ': ' + section + ' desktop qualification passed.');
   };
   const textSections = {'design-vector': 'geometry', 'design-effects': 'linked-and-print', 'design-text': 'editing'};
   const provePathText=async()=>{
    await textPathJourney(page,{folder:config.exports,navigation:shell});
    assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
    await stop();
    shell=await launch();
    if(mode==='hosted'){
     await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();
     await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();
    }
    page=mode==='standalone'?shell:await workspace();
    page.on('pageerror',error=>errors.push(error.message));
    await verifyTextPathReopened(page,{navigation:shell});
    assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
    console.log(mode+': path text anchors and baseline placement survive actual app restart.');
   };
   if (!section || textSections[section]) {
    const part = textSections[section];
    await textEntryJourney(page,{folder:config.exports,navigation:shell,nativeTransport,part,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});
    if(section==='design-text'&&mode==='hosted')await provePathText();
    if (section) {
     await finishDesignSection();
     continue;
    }
   }

   if (!section || section === 'design-variants') {
    await startTextEntryDesign(page, shell);
    await warpClipsJourney(page,{folder:config.exports,navigation:shell,maskWarpOnly:true});
    await warpClipsJourney(page,{folder:config.exports,navigation:shell,decorationsOnly:true});
    await warpClipsJourney(page,{folder:config.exports,navigation:shell,imageOnly:true});
    await warpVectorJourney(page,{folder:config.exports,nativeTransport,syntheticOnly:true});
    await warpVectorJourney(page,{folder:config.exports,nativeTransport,decoratedOnly:true});
    await warpVectorJourney(page,{folder:config.exports,nativeTransport,navigation:shell,characterOnly:true});
    await warpVectorJourney(page,{folder:config.exports,nativeTransport,navigation:shell,rangeOnly:true});
    await warpVectorJourney(page,{folder:config.exports,nativeTransport,navigation:shell,partitionOnly:true});
    await warpVectorJourney(page,{folder:config.exports,nativeTransport,navigation:shell,rangedDecoratedOnly:true});
    await warpVectorJourney(page,{folder:config.exports,nativeTransport,navigation:shell,strokePaintOnly:true});
    await warpVectorJourney(page,{folder:config.exports,nativeTransport,navigation:shell,dividedStrokeOnly:true});
    if (section) {
     await finishDesignSection();
     continue;
    }
   }
   if (!section || section === 'design') {
   await fontStylesJourney(page,{folder:config.exports,navigation:shell});
   await designBlendsJourney(page,{folder:config.exports,navigation:shell});
   await objectBackgroundsJourney(page,{folder:config.exports,navigation:shell});
   await imageBordersJourney(page,{folder:config.exports,navigation:shell});
   await designImageFiltersJourney(page,{folder:config.exports,navigation:shell});
   await roundedCornersJourney(page,{folder:config.exports,navigation:shell});
   await clipGeometryJourney(page,{folder:config.exports,navigation:shell});
   await circleArcsJourney(page,{folder:config.exports,navigation:shell});
   await textWarpJourney(page,{folder:config.exports,navigation:shell});
   await textClipsJourney(page,{folder:config.exports,navigation:shell});
   await imageClipsJourney(page,{folder:config.exports,navigation:shell});
   await photoParagraphsJourney(page,{folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),navigation:shell});
   await typeMaskJourney(page,{navigation:shell,folder:config.exports,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});
   await pathFlowJourney(page,{folder:config.exports,navigation:shell});
   await shapeStrokeJourney(page,{folder:config.exports,navigation:shell});
   await designPathFillsJourney(page,{folder:config.exports,navigation:shell});
   await patternControlsJourney(page,{folder:config.exports,navigation:shell});
   await backgroundsJourney(page,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyBackgroundsReopened(page,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': native backgrounds and pattern edits survive actual app restart.');
   await bmpImagesJourney(page,{folder:config.exports,navigation:shell});
   await outputProfilesJourney(page,{folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),navigation:shell,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});
   await workingProfilesJourney(page,{folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),navigation:shell,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});
   await importedDuplicatesJourney(page,{folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),navigation:shell,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});
   await layerBlendsJourney(page,{folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),navigation:shell,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});
   await imageOpacityJourney(page,{folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),navigation:shell});
   await quickMaskJourney(page,{folder:config.exports,binary:path.join(source,'native','bin',process.platform+'-'+process.arch,process.platform==='win32'?'canvas-engine.exe':'canvas-engine'),navigation:shell,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});
   await outlineEffectsJourney(page,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);
   await textStrokeJourney(page,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyTextStrokeReopened(page,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': native glyph stroke settings survive actual app restart.');
   if(!section||mode==='standalone')await provePathText();
    if (section) {
     await finishDesignSection();
     continue;
    }
   }

   if (!section || section === 'filters') {
   await typographyJourney(page,{folder:config.exports,navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyTypographyReopened(page,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': native curved/RTL/justified text and nested clipped children survive actual app restart.');
   await nativeViewportJourney(page,{folder:config.exports,navigation:shell,chooseFile:file=>app.evaluate((_electron,file)=>{globalThis.canvasFixtureOpen={canceled:false,filePaths:[file]};},file)});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();page.on('pageerror',error=>errors.push(error.message));await verifyNativeViewportReopened(page,{navigation:shell});assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);console.log(mode+': retained native viewport, HDR pixels, export parity, pointer editing, fallback recovery and actual app restart passed.');
    if (section) {
     await finishDesignSection();
     continue;
    }
   }
   await stop();
   console.log(mode+': real SDK setup, folders/components/brand persistence, native Photo, print, undo/redo and reopen passed.');
  }
  assert.equal(expired,false);
 }catch(error){
  journeyFailure=error;
  console.error('Desktop journey failed:',error);
 }finally{
  clearTimeout(watchdog);
  try{await stop({recovering:!!journeyFailure});if(!cleanupUnsafe)await fs.rm(root,{recursive:true,force:true});}
  catch(error){if(journeyFailure)throw new AggregateError([journeyFailure,error],'Desktop journey and cleanup failed.');throw error;}
 }
 if(journeyFailure)throw journeyFailure;
})().catch(error=>{console.error(error);process.exitCode=1;});
