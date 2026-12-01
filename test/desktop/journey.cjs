const {execFileSync}=require('node:child_process');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {_electron}=require('playwright');
const {expect}=require('playwright/test');
const {pack}=require('@matiq-solutions/sdk');
const {capture,captureTree,verifyStopped}=require('@matiq-solutions/sdk/fixture-lifecycle.cjs');
const source=path.resolve(__dirname,'../..'),suite=process.env.CANVAS_SUITE_ROOT;
if(!process.env.CANVAS_PDF_PROOF_PYTHON)throw Error('Set CANVAS_PDF_PROOF_PYTHON for independent desktop export proof.');
if(!suite)throw Error('Set CANVAS_SUITE_ROOT to the pinned Solutions source used for native shell testing.');
async function complete(page){const next=()=>page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Verify local prerequisites',exact:true}).click();await next();for(const [label,value]of [['Rendering mode','cpu'],['Print profile','fogra39']]){await page.getByRole('combobox',{name:label}).selectOption(value);await next();}await page.getByRole('checkbox',{name:'Review bundled fonts, artwork and font embedding rights.'}).check();await next();for(const [label,value]of [['Local model preference','skip'],['Canvas alignment','free'],['Package and model acquisition','offline']]){await page.getByRole('combobox',{name:label}).selectOption(value);await next();}await page.getByRole('button',{name:'Finish setup',exact:true}).click();}
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-desktop-')),keys=crypto.generateKeyPairSync('ed25519'),manifest=JSON.parse(await fs.readFile(path.join(source,'matiq-tool.json'),'utf8')),packageURL='https://fixture.invalid/canvas.mqt',packageFile=path.join(root,'canvas.mqt');let app,owned=[],expired=false;
 async function stop(){if(!app)return;const closing=app;owned=captureTree(capture(closing.process()));let timer;try{await Promise.race([closing.close(),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Fixture app refused normal shutdown.')),8000);})]);}catch(error){console.error('Stopping the owned disposable fixture after failure:',error.message);closing.process().kill('SIGTERM');}finally{clearTimeout(timer);app=null;for(const process of owned)await verifyStopped(process);owned=[];}}
 const watchdog=setTimeout(()=>{expired=true;app?.process().kill('SIGTERM');},240000);
 try{
  const npmArgs=['ls','--omit=dev','--parseable','--all'],listing=process.env.npm_execpath?execFileSync(process.execPath,[process.env.npm_execpath,...npmArgs],{cwd:source,encoding:'utf8'}):execFileSync('npm',npmArgs,{cwd:source,encoding:'utf8'}),modules=listing.trim().split(/\r?\n/).filter(file=>file.startsWith(path.join(source,'node_modules')+path.sep));
  const runtimeModules=modules.filter(file=>!modules.some(parent=>parent!==file&&file.startsWith(parent+path.sep))).map(file=>path.relative(source,file).split(path.sep).join('/'));
  const meta=await pack({root:source,manifest,publisher:'fixture',privateKey:keys.privateKey,include:['src',...runtimeModules,'native/bin','models','licenses','LICENSE','NOTICE','package.json'],output:packageFile});
  console.log('Packaged native development fixture:',meta.bytes,'bytes.');if(expired)throw Error('Fixture preparation exceeded its finite deadline.');
  const catalog={schema:1,sequence:1,tools:[{...manifest,packages:{[process.platform+'-'+process.arch]:{url:packageURL,...meta}}}]};
  for(const mode of ['standalone','hosted']){
   const directory=path.join(root,mode);await fs.mkdir(path.join(directory,'exports'),{recursive:true});await fs.mkdir(path.join(directory,'appData'));
   const config={mode,source,suite,appData:path.join(directory,'appData'),profile:path.join(directory,'profile'),exports:path.join(directory,'exports'),packageFile,packageURL,catalog,publishers:{fixture:keys.publicKey.export({type:'spki',format:'pem'})}},configFile=path.join(directory,'fixture.json');await fs.writeFile(configFile,JSON.stringify(config));
   const launch=async()=>{app=await _electron.launch({executablePath:require('electron'),args:[path.join(__dirname,'entry.cjs')],env:{...process.env,CANVAS_DESKTOP_FIXTURE:configFile,NODE_PATH:path.join(source,'node_modules')},timeout:30000});owned=captureTree(capture(app.process()));const shell=await app.firstWindow();shell.setDefaultTimeout(15000);return shell;};
   console.log(mode+': opening the actual SDK shell.');let shell=await launch();
   if(mode==='hosted'){await shell.getByRole('button',{name:'Browse marketplace',exact:true}).click();await shell.getByRole('button',{name:'Canvas',exact:true}).click();await shell.getByRole('button',{name:'Install',exact:true}).click();await shell.getByRole('dialog').getByRole('button',{name:'Install',exact:true}).click();await shell.getByText('Canvas installed. Choose Open.',{exact:true}).waitFor();await shell.getByRole('button',{name:'Open',exact:true}).click();}
   const workspace=async()=>{for(let attempt=0;attempt<100;attempt++){const page=app.context().pages().find(p=>/\/src\/index\.html/.test(p.url()));if(page)return page;await new Promise(resolve=>setTimeout(resolve,50));}const diagnostic={pages:app.context().pages().map(p=>p.url()),native:await app.evaluate(({webContents})=>({errors:globalThis.canvasFixtureErrors,events:globalThis.canvasFixtureEvents,contents:webContents.getAllWebContents().map(c=>({id:c.id,type:c.getType(),url:c.getURL(),loading:c.isLoadingMainFrame()})),opening:[...globalThis.canvasFixtureHost.host.opening.keys()]})),shell:await shell.locator('body').innerText()};throw Error('The native tool workspace did not open. '+JSON.stringify(diagnostic));};
   let page=mode==='standalone'?shell:await workspace();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',error=>errors.push(error.message));
   await expect(page.getByRole('dialog',{name:'Canvas setup',exact:true})).toBeVisible();assert.match(await page.evaluate(async()=>{try{await window.tool.request('load');return 'BYPASS';}catch(error){return error.message;}}),/Complete setup/);assert.equal(await page.evaluate(async()=>(await window.tool.request('context')).simulated),false);
   await complete(page);console.log(mode+': real setup complete.');await page.waitForFunction(()=>window.canvasDesign?.engine()?.activeView());
   await page.evaluate(()=>window.canvasDesign.create('Native round trip',800,600));await page.waitForFunction(()=>window.canvasDesign?.getDocument()?.width===800&&window.canvasDesign?.engine()?.activeView());
   await page.evaluate(async()=>{const c=document.createElement('canvas');c.width=120;c.height=80;const x=c.getContext('2d');x.fillStyle='#408060';x.fillRect(0,0,120,80);const blob=await new Promise(resolve=>c.toBlob(resolve,'image/png'));await window.canvasDesign.insertFiles([new File([blob],'Native photo.png',{type:'image/png'})]);await window.canvasDesign.save();});
   const original=await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects.find(n=>n.type==='image'));
   await shell.getByRole('button',{name:'Editor',exact:true}).click();await page.locator('#root').getByRole('button',{name:'Edit in Photo',exact:true}).click();await expect(page.locator('#page-photo')).toBeVisible();
   await page.locator('[data-panel=layers]').click();await page.getByRole('button',{name:'+ Adjustment',exact:true}).click();await page.getByRole('button',{name:'Exposure',exact:true}).click();await page.getByRole('spinbutton',{name:'Adjustment amount',exact:true}).fill('100');await page.getByRole('spinbutton',{name:'Adjustment amount',exact:true}).press('Tab');
   await page.getByRole('button',{name:'Apply preview to design',exact:true}).click();await expect(page.locator('#page-editor')).toBeVisible();
   const applied=await page.evaluate(id=>window.canvasDesign.getDocument().pages[0].objects.find(n=>n.id===id),original.id);assert.equal(applied.canvasPhoto.original.src,original.src);assert.equal(applied.canvasPhoto.graph.nativeProject.depth,32);assert.notEqual(applied.src,original.src);
   console.log(mode+': native Photo applied.');await page.evaluate(()=>window.canvasDesign.export('png'));const exports=await fs.readdir(config.exports);assert(exports.some(name=>name.endsWith('.png')));assert.match(await app.evaluate(()=>globalThis.canvasSaveTitle),new RegExp(mode==='standalone'?'Canvas':'MatiQ Solutions'));
   await page.evaluate(async()=>{window.canvasDesign.engine().undo();await window.canvasDesign.save();});assert.equal(await page.evaluate(id=>window.canvasDesign.getDocument().pages[0].objects.find(n=>n.id===id).src,original.id),original.src);await page.evaluate(async()=>{window.canvasDesign.engine().redo();await window.canvasDesign.save();});
   await page.evaluate(async()=>{
    const engine=window.canvasDesign.engine(),document=structuredClone(window.canvasDesign.getDocument());
    document.pages[0].objects.push({id:crypto.randomUUID(),type:'textbox',left:20,top:20,width:600,height:50,scaleX:1,scaleY:1,fontFamily:'Anton',fontWeight:400,fontSize:32,fill:'#101010',text:'Canvas native print café'},{id:crypto.randomUUID(),type:'rect',left:20,top:150,width:60,height:40,fill:'#00ff00',scaleX:1,scaleY:1});
    await engine.applyDocument(document,{label:'Native print proof'});await window.canvasDesign.save();
   });
   const proof=file=>JSON.parse(execFileSync(process.env.CANVAS_PDF_PROOF_PYTHON,[path.join(source,'test/qualification/pdf-proof.py'),file],{encoding:'utf8',timeout:30000}));
   for(const format of ['pdf','pdfx4']){
    const before=await page.evaluate(()=>JSON.stringify(window.canvasDesign.getDocument()));
    let files;
    if(format==='pdf'){
     await page.evaluate(()=>window.canvasDesign.engine().openDialog('download',{format:'pdf'}));
     const dialog=page.getByRole('dialog',{name:'Download',exact:true});await expect(dialog).toBeVisible();await dialog.getByRole('button',{name:'Download',exact:true}).click();try{await expect(dialog).toHaveCount(0);}catch(error){throw Error('Native Download did not finish: '+await dialog.innerText(),{cause:error});}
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
   assert.deepEqual(errors,[]);assert.deepEqual(await app.evaluate(()=>globalThis.canvasFixtureErrors),[]);await stop();
   shell=await launch();if(mode==='hosted'){await shell.getByRole('button',{name:'Open app launcher',exact:true}).click();await shell.getByRole('dialog',{name:'Installed apps'}).getByRole('button',{name:'Canvas',exact:true}).click();}page=mode==='standalone'?shell:await workspace();await page.waitForFunction(()=>window.canvasDesign?.getDocument()?.pages?.[0]?.objects.some(n=>n.canvasPhoto?.graph?.nativeProject?.depth===32));await expect(page.getByRole('dialog',{name:'Canvas setup',exact:true})).toHaveCount(0);
   await stop();console.log(mode+': real SDK setup, native Photo, export, undo/redo and reopen passed.');
  }
  assert.equal(expired,false);
 }catch(error){console.error('Desktop journey failed:',error);throw error;}finally{clearTimeout(watchdog);await stop();await fs.rm(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});
