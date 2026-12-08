const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{execFileSync}=require('node:child_process'),crypto=require('node:crypto'),{_electron}=require('playwright');
const {waitForUpdaterMain}=require('../fixtures/updater-main.cjs');
const lifecycle=require('@matiq-solutions/sdk/fixture-lifecycle.cjs'),{completeSetup}=require('../fixtures/setup.cjs');
(async()=>{
 const source=path.resolve(__dirname,'../..'),root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-updater-smoke-')),profile=path.join(root,'profile'),appData=path.join(root,'appData'),proof=path.join(root,'disposed.json');
 const hash=async f=>crypto.createHash('sha256').update(await fs.readFile(f)).digest('hex'),sources={};for(const f of ['src/main.cjs','src/updates.cjs','package.json','package-lock.json','test/updates.test.cjs'])sources[f]=await hash(path.join(source,f));const binary=path.join(source,'native/bin',process.platform+'-'+process.arch,'canvas-engine'+(process.platform==='win32'?'.exe':'')),binarySha=await hash(binary);
 let app,owned=[],failure,completed=false,fatal;const unhandled=error=>{fatal=error;console.error('Owned Electron launch rejected:',error.stack||error);};process.on('unhandledRejection',unhandled);const errors=[];await fs.mkdir(profile);await fs.mkdir(appData);
 const entry=path.join(root,'entry.cjs');await fs.writeFile(entry,`const fs=require('node:fs'),{app,dialog}=require('electron');app.setPath('appData',${JSON.stringify(appData)});app.setPath('userData',${JSON.stringify(profile)});globalThis.canvasUpdaterErrors=[];dialog.showErrorBox=(title,message)=>globalThis.canvasUpdaterErrors.push({title,message});const adapter=require(${JSON.stringify(path.join(source,'src/native/adapter.cjs'))}),activate=adapter.activate;adapter.activate=async host=>{const value=await activate(host),dispose=value.dispose.bind(value);value.dispose=async()=>{await dispose();fs.writeFileSync(${JSON.stringify(proof)},JSON.stringify({disposed:true,pid:process.pid,at:Date.now()}));};return value;};const filename=require.resolve(${JSON.stringify(path.join(source,'src/main.cjs'))}),actualMain=require(filename);globalThis.canvasUpdaterMain={filename,module:require.cache[filename],exports:actualMain};module.exports=actualMain;`);
 const watchdog=setTimeout(()=>{console.error('Owned updater smoke watchdog expired.');app?.process().kill('SIGTERM');},60000);
 try{
  console.log(JSON.stringify({phase:'before-launch',root,entry,executable:require('electron'),inherited:{ELECTRON_RUN_AS_NODE:process.env.ELECTRON_RUN_AS_NODE??null,NODE_OPTIONS:process.env.NODE_OPTIONS??null},binarySha}));app=await _electron.launch({chromiumSandbox:true,executablePath:require('electron'),args:[entry],env:{...process.env,NODE_PATH:path.join(source,'node_modules')},timeout:15000});owned=lifecycle.captureTree(lifecycle.capture(app.process()));const page=await app.firstWindow();page.on('pageerror',error=>errors.push(error.message));page.setDefaultTimeout(15000);
  await page.getByRole('dialog',{name:'Canvas setup',exact:true}).waitFor();
  await completeSetup(page);
  await page.waitForFunction(()=>window.canvasDesign?.save);
  await page.evaluate(()=>window.canvasDesign.save());
  const readiness=await app.evaluate(waitForUpdaterMain,{modulePath:path.join(source,'src/main.cjs')});console.log(JSON.stringify({phase:'actual-updater-main-ready',...readiness}));
  const state=await app.evaluate(({app,Menu})=>({profile:app.getPath('userData'),appData:app.getPath('appData'),electron:process.versions.electron,updates:globalThis.canvasUpdaterMain.exports.updates.state,menu:Menu.getApplicationMenu().items.find(i=>i.label==='Canvas updates')?.submenu.items.map(i=>i.label),errors:globalThis.canvasUpdaterErrors}));
  assert.equal(state.profile,profile);assert.equal(state.appData,appData);assert.equal(state.electron,'45.2.3');assert.equal(state.updates.status,'development');assert.deepEqual(state.menu,['Check for updates…','Download update','Restart to update']);assert.deepEqual(state.errors,[]);
  const refused=await app.evaluate(async()=>{const u=globalThis.canvasUpdaterMain.exports.updates,out=[];for(const key of ['download','restart'])try{await u[key]();out.push({key,accepted:true});}catch(e){out.push({key,message:e.message});}return out;});assert.match(refused[0].message,/installed Canvas releases/);assert.match(refused[1].message,/Finish downloading/);
  owned=lifecycle.captureTree(lifecycle.capture(app.process()));const native=owned.filter(o=>{try{return execFileSync('/bin/ps',['-p',String(o.pid),'-o','args='],{encoding:'utf8'}).includes(path.join(source,'native/bin'));}catch{return false;}});assert(native.length>0,'Prerequisite verification must start an actual owned native worker.');assert.deepEqual(errors,[]);
  await app.close();app=null;for(const o of owned)await lifecycle.verifyStopped(o);assert.equal(JSON.parse(await fs.readFile(proof,'utf8')).disposed,true);
  for(const [f,sha]of Object.entries(sources))assert.equal(await hash(path.join(source,f)),sha,f+' changed during smoke');assert.equal(await hash(binary),binarySha);
  if(fatal)throw fatal;completed=true;console.log(JSON.stringify({status:'PASS',root,binarySha,sources,state,refused,native,owned,dispose:JSON.parse(await fs.readFile(proof,'utf8'))}));
 }catch(error){failure=error;console.error(error.stack);}
 finally{
  const cleanupErrors=[];try{if(app){await app.close();app=null;}}catch(e){cleanupErrors.push(e);}
  for(const o of owned)try{await lifecycle.verifyStopped(o);}catch(e){cleanupErrors.push(e);}
  if(!cleanupErrors.length){await fs.rm(root,{recursive:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
  clearTimeout(watchdog);process.off('unhandledRejection',unhandled);
  console.log(JSON.stringify({cleanup:{root,removed:!cleanupErrors.length,owned,errors:cleanupErrors.map(e=>e.message)}}));
  if(cleanupErrors.length)throw new AggregateError([...(failure?[failure]:[]),...cleanupErrors],'Owned updater smoke cleanup did not finish.');if(failure)throw failure;if(!completed)throw Error('Updater smoke did not reach its assertions.');
 }
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
