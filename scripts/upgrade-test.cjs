const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),http=require('node:http'),net=require('node:net'),{createReadStream}=require('node:fs'),{execFileSync}=require('node:child_process'),{_electron}=require('playwright'),{decode,encode}=require('fast-png');
const {hash,target,git}=require('./release-integrity.cjs'),{capture,captureTree,verifyStopped}=require('@matiq-solutions/sdk/fixture-lifecycle.cjs'),{completeSetup}=require('../test/fixtures/setup.cjs');
const run=(command,args)=>execFileSync(command,args,{encoding:'utf8',timeout:120000});
async function wait(check,label,ms=30000){const end=Date.now()+ms;while(Date.now()<end){const value=await check();if(value)return value;await new Promise(r=>setTimeout(r,100));}throw Error('Timed out waiting for '+label+'. Preserve qualification diagnostics.');}
async function tree(root){const values={};async function file(name){const stat=await fs.lstat(name);assert(stat.isFile()&&!stat.isSymbolicLink());values[path.relative(root,name)]=await hash(name);}await file(path.join(root,'setup.json'));for(const kind of ['designs','assets','state','photos','graphs','imports','history']){const folder=path.join(root,kind);let entries;try{entries=await fs.readdir(folder,{withFileTypes:true});}catch(error){if(error.code==='ENOENT')continue;throw error;}for(const entry of entries){const name=path.join(folder,entry.name);if(entry.isDirectory())continue;await file(name);if(entry.name.endsWith('.json')){const record=JSON.parse(await fs.readFile(name,'utf8'));for(const field of ['checkpoint','original'])if(typeof record[field]==='string'&&path.isAbsolute(record[field])){const target=path.resolve(record[field]);assert(target.startsWith(root+path.sep));await file(target);}}}}return values;}

let ownedApps,ownedShipIt,ownedImages=[];
function ownedProcesses(profile){if(process.platform==='win32'){const script="$p='"+ownedApps.replaceAll("'","''")+"'; @(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($p) -and $_.Name -match '^Canvas' } | Select-Object ProcessId,CommandLine) | ConvertTo-Json -Compress";const raw=run('pwsh',['-NoProfile','-Command',script]).trim();return raw?[].concat(JSON.parse(raw)).map(r=>({pid:r.ProcessId,args:r.CommandLine})):[];}return run('/bin/ps',['-axww','-o','pid=,uid=,args=']).split('\n').flatMap(line=>{const m=/^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line);return m&&(m[3].includes(ownedApps+path.sep)||(ownedShipIt&&m[3].includes(ownedShipIt+path.sep))||(process.platform==='linux'&&(()=>{try{return require('node:fs').readFileSync('/proc/'+m[1]+'/environ').toString().split('\0').some(variable=>ownedImages.some(image=>'APPIMAGE='+image===variable));}catch(error){if(['ENOENT','EACCES','EPERM','ESRCH'].includes(error.code))return false;throw error;}})()))&&/Canvas|canvas/.test(m[3])?(assert.equal(Number(m[2]),process.getuid()),[{pid:Number(m[1]),args:m[3]}]):[];});}
async function main(){
 const root=path.resolve(__dirname,'..'),selected=target(process.env.CANVAS_RELEASE_TARGET),[platform,arch]=selected.split('-'),base=require('../package.json').version,next=base.split('.').map((n,i)=>Number(n)+(i===2?1:0)).join('.'),suffix={darwin:'zip',win32:'exe',linux:'AppImage'}[platform];
 assert.equal(platform,process.platform);assert.equal(arch,process.arch,'Actual upgrade acceptance must run the target architecture Electron/Node runtime.');
 assert(process.env.GITHUB_ACTIONS==='true'&&process.env.RUNNER_ENVIRONMENT==='github-hosted','Run artifact-only upgrade qualification in a disposable standard hosted runner, never the owner session.');
 const directory=await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()),'canvas-upgrade-')),profile=path.join(platform==='darwin'?path.join(os.homedir(),'Library/Application Support'):platform==='win32'?process.env.APPDATA:(process.env.XDG_CONFIG_HOME||path.join(os.homedir(),'.config')),'Canvas'),apps=path.join(directory,'apps'),marker=await fs.realpath(directory);ownedApps=apps;
 let app,server,port,originalTree,successful=false,profileOwned=false,shipItOwned=false,expired=false;const errors=[];const started=Date.now();const watchdog=setTimeout(()=>{expired=true;for(const row of ownedProcesses(profile)){for(const owned of captureTree(capture({pid:row.pid}))){try{process.kill(owned.pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')errors.push(error);}}}server?.closeAllConnections();},330000);watchdog.unref();
 try{
 for(const existing of [profile,...(platform==='darwin'?[path.join(os.homedir(),'Library/Caches/com.matiq.canvas.ShipIt')]:[])]){try{await fs.lstat(existing);throw Error('Preserve existing Canvas data/updater namespace; use an authorized empty qualification profile: '+existing);}catch(error){if(error.code!=='ENOENT'){throw error;}}}
 await fs.mkdir(path.dirname(profile),{recursive:true});await fs.mkdir(profile);profileOwned=true;await fs.mkdir(apps);await fs.writeFile(path.join(profile,'.upgrade-owner'),marker,{flag:'wx'});
 if(platform==='darwin'){ownedShipIt=path.join(os.homedir(),'Library/Caches/com.matiq.canvas.ShipIt');await fs.mkdir(ownedShipIt);shipItOwned=true;await fs.writeFile(path.join(ownedShipIt,'.upgrade-owner'),marker,{flag:'wx'});}
 const name=version=>'Canvas-'+version+'-'+selected+'.'+suffix,baseFile=path.join(root,'dist',name(base)),targetFile=path.join(root,'upgrade-target',name(next)),feed=JSON.parse(await fs.readFile(path.join(root,'upgrade-target',({darwin:'latest-mac.yml',win32:'latest.yml',linux:'latest-linux.yml'}[platform])),'utf8'));
 assert(require('../src/updates.cjs').releaseFile(feed,{platform,arch,current:base,manifest:require('../matiq-tool.json')}));assert.equal(await hash(targetFile,'sha512','base64'),feed.files.find(file=>file.url===name(next)).sha512);
 for(const [folder,version,file]of [['dist',base,baseFile],['upgrade-target',next,targetFile]]){const proof=JSON.parse(await fs.readFile(path.join(root,folder,selected+'-signature.json'),'utf8'));assert.equal(proof.target,selected);assert.equal(proof.version,version);assert.equal(proof.commit,git(root,['rev-parse','HEAD']));assert.equal(proof.assets[path.basename(file)],await hash(file));if(platform!=='linux')assert.equal(proof.signed,true);if(platform==='darwin'){assert.equal(proof.notarized,true);assert.equal(proof.stapled,true);}}

 let executable;
 if(platform==='darwin'){run('/usr/bin/ditto',['-x','-k',baseFile,apps]);executable=path.join(apps,'Canvas.app','Contents','MacOS','Canvas');}
 else if(platform==='win32'){run(baseFile,['/S','/D='+apps]);executable=path.join(apps,'Canvas.exe');}
 else{executable=path.join(apps,name(base));ownedImages=[executable,path.join(apps,name(next))];await fs.copyFile(baseFile,executable);await fs.chmod(executable,0o755);}
 const allowed=new Map([[{darwin:'latest-mac.yml',win32:'latest.yml',linux:'latest-linux.yml'}[platform],{metadata:feed}],[name(next),{file:targetFile}]]);for(const filename of await fs.readdir(path.join(root,'upgrade-target')))if(filename===name(next)+'.blockmap')allowed.set(filename,{file:path.join(root,'upgrade-target',filename)});
  server=http.createServer(async(req,res)=>{try{const entry=allowed.get(decodeURIComponent(new URL(req.url,'http://localhost').pathname).slice(1));if(!entry){res.writeHead(404);return res.end();}if(entry.metadata){res.writeHead(200,{'Content-Type':'text/yaml'});return res.end(JSON.stringify(entry.metadata));}const stat=await fs.stat(entry.file);let start=0,end=stat.size-1,status=200;if(req.headers.range){const m=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range);if(!m||Number(m[1])>=stat.size){res.writeHead(416);return res.end();}start=Number(m[1]);end=m[2]?Math.min(Number(m[2]),end):end;status=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+stat.size);}res.writeHead(status,{'Content-Length':end-start+1,'Accept-Ranges':'bytes'});createReadStream(entry.file,{start,end}).on('error',error=>res.destroy(error)).pipe(res);}catch(error){res.destroy(error);}});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));port=server.address().port;
  app=await _electron.launch({executablePath:executable,args:[],timeout:30000,env:{...process.env,...(platform==='linux'?{APPIMAGE:executable}:{})}});
  assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile,'Never run qualification against an existing user profile.');
  const page=await app.firstWindow();await app.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows().forEach(window=>window.hide()));await completeSetup(page);await page.waitForFunction(()=>window.canvasDesign);
  await page.evaluate(async()=>{await window.canvasDesign.create('Signed upgrade retained design',64,48);await window.canvasDesign.save();});
  const png=Buffer.from(encode({width:16,height:12,channels:4,data:new Uint8Array(16*12*4).fill(255)})),source='data:image/png;base64,'+png.toString('base64');
  const graph=await page.evaluate(source=>window.tool.request('photo',{action:'render-graph',id:'upgrade-retained-native',graph:{source,strokes:[{id:'retained-pencil',tool:'pencil',points:[{x:8,y:6}],size:4,color:'#ff0000'}]}}),source);assert(graph.nativeProject);
  await page.evaluate(async({source,project})=>{const blob=new Blob([Uint8Array.from(atob(source.split(',')[1]),byte=>byte.charCodeAt(0))],{type:'image/png'});await window.canvasDesign.engine().insert.imageFiles([new File([blob],'Retained native source.png',{type:'image/png'})]);await window.canvasDesign.save();const document=structuredClone(window.canvasDesign.getDocument()),image=document.pages.flatMap(page=>page.objects).find(object=>object.type==='image');if(!image)throw Error('Insert the actual retained Photo source into the saved upgrade project.');const original=structuredClone(image);image.canvasPhoto={session:crypto.randomUUID(),original,graph:{source,nativeProject:project,strokes:[{id:'retained-pencil',tool:'pencil',points:[{x:8,y:6}],size:4,color:'#ff0000'}]}};await window.canvasDesign.createFromDocument('Retained Photo source project',document);await window.canvasDesign.save();},{source,project:graph.nativeProject});

  const cache=path.join(profile,'update-cache'),trace=path.join(directory,'updater.log');
  const updaterCache=await app.evaluate(async({app},{url,cache,trace})=>{
   const updater=process.mainModule.require('electron-updater').autoUpdater;
   const {appendFileSync}=process.mainModule.require('node:fs');
   let observations=0;
   const note=(tag,args)=>{if(observations++<80)appendFileSync(trace,JSON.stringify({tag,args:args.map(value=>String(value).slice(0,350))})+'\n');};
   updater.logger=Object.fromEntries(['info','warn','error','debug'].map(level=>[level,(...args)=>note(level,args)]));
   for (const event of ['before-quit','will-quit','quit']) app.on(event,()=>note(event,[]));
   if(updater.downloadedUpdateHelper)throw Error('Canvas updater cache was initialized before the isolated qualification fixture.');
   // The pinned updater resolves its downloads through its own platform adapter.
   Object.defineProperty(updater.app,'baseCachePath',{value:cache});
   updater.setFeedURL({provider:'generic',url});
   updater.disableDifferentialDownload=true;
   return (await updater.getOrCreateDownloadHelper()).cacheDir;
  },{url:'http://127.0.0.1:'+port+'/',cache,trace});
  assert.equal(path.dirname(updaterCache),cache,'The pinned updater must download into the disposable profile.');
  const storedDesign=await page.evaluate(()=>window.canvasDesign.getDocument()),retainedImage=storedDesign.pages.flatMap(page=>page.objects).find(object=>object.canvasPhoto);assert(retainedImage);const data=path.join(profile,'canvas'),before=await tree(data);assert(Object.keys(before).some(p=>p.startsWith('designs/')));assert(Object.keys(before).some(p=>p.endsWith('.pcraft')));
  console.log('Prepared owned upgrade data and download cache.');
  const check=await app.evaluate(()=>process.mainModule.exports.updates.check());assert.equal(check.status,'available');const download=await app.evaluate(()=>process.mainModule.exports.updates.download());assert.equal(download.status,'downloaded');
  console.log('Verified exact signed update download.');
  originalTree=await captureTree(capture(app.process()));
  const originalPids=new Set(originalTree.map(row=>row.pid));
  const restart=await app.evaluate(()=>process.mainModule.exports.updates.restart()).catch(error=>{if(!/closed|Target page|context/i.test(error.message))throw error;return {connectionClosed:true};});
  console.log('Restart request result:',restart);
  const replacement=platform==='linux'?ownedImages[1]:executable;
  const relaunched=await wait(()=>ownedProcesses(profile).find(row=>{
   if(originalPids.has(row.pid)||/--type=|crashpad_handler/.test(row.args))return false;
   if(platform==='linux')return row.args===replacement;
   return row.args.includes(replacement);
  }),'automatic installed-version restart',120000);
  assert(relaunched);
  console.log('Observed the automatically relaunched Canvas main process.');
  if(platform==='darwin')assert.equal(run('/usr/bin/plutil',['-extract','CFBundleShortVersionString','raw','-o','-',path.join(apps,'Canvas.app','Contents','Info.plist')]).trim(),next);
  else if(platform==='win32'){const temp=await fs.mkdtemp(path.join(directory,'installed-version-'));require('@electron/asar').extractAll(path.join(apps,'resources','app.asar'),temp);assert.equal(JSON.parse(await fs.readFile(path.join(temp,'package.json'),'utf8')).version,next);}
  else{
   await assert.rejects(fs.stat(executable),error=>error.code==='ENOENT','The versioned old AppImage should be replaced.');
   assert.equal(await hash(replacement),await hash(targetFile),'AppImage replacement must match the exact verified newer artifact.');
  }
  const relaunchedTree=captureTree(capture({pid:relaunched.pid}));
  console.log('Owned app listener captures:',originalTree,relaunchedTree);
  assert.deepEqual(await tree(data),before,'Projects, setup/settings and native source/checkpoint bytes must survive actual replacement.');
  // The automatic new PID/version is proved first; reopen the installed updated bundle to inspect actual persisted document/native pixels.
  for(const row of ownedProcesses(profile))process.kill(row.pid,'SIGTERM');await wait(()=>ownedProcesses(profile).length===0,'automatic-relaunch process closure',15000);
  for(const owned of [...originalTree,...relaunchedTree])await verifyStopped(owned);
  app=await _electron.launch({executablePath:replacement,args:[],timeout:30000,env:{...process.env,...(platform==='linux'?{APPIMAGE:replacement}:{})}});assert.equal(await app.evaluate(({app})=>app.getVersion()),next);assert.equal(await app.evaluate(({app})=>app.getPath('userData')),profile);const reopenedPage=await app.firstWindow();await reopenedPage.waitForFunction(()=>window.canvasDesign);await reopenedPage.evaluate(async id=>{const projects=await window.canvasDesign.listProjects(),project=projects.find(row=>row.title==='Retained Photo source project');if(!project)throw Error('The signed replacement did not retain the saved native Photo project.');await window.canvasDesign.open(project.id);},storedDesign.id);await reopenedPage.waitForFunction(()=>window.canvasDesign.getDocument()?.pages.flatMap(page=>page.objects).some(object=>object.canvasPhoto));const reopened=await reopenedPage.evaluate(()=>window.canvasDesign.getDocument()),nextImage=reopened.pages.flatMap(page=>page.objects).find(object=>object.canvasPhoto);assert.deepEqual(nextImage.canvasPhoto,retainedImage.canvasPhoto);const nativeAgain=await reopenedPage.evaluate(graph=>window.tool.request('photo',{action:'preview-graph',id:'upgrade-retained-native',graph}),nextImage.canvasPhoto.graph);assert.deepEqual(decode(Buffer.from(nativeAgain.base64,'base64')).data,decode(Buffer.from(graph.base64,'base64')).data);assert.equal(expired,false);
  const proof={schema:1,target:selected,executionHost:process.platform+'-'+process.arch,runnerArchitecture:process.env.RUNNER_ARCH,commit:git(root,['rev-parse','HEAD']),baseVersion:base,targetVersion:next,basePackageSha256:await hash(baseFile),targetPackageSha256:await hash(targetFile),signedDownloadRestart:true,automaticRelaunch:true,retained:{projects:true,settings:true,nativeSources:true},elapsedMs:Date.now()-started,cleanupVerified:false};
  await fs.writeFile(path.join(root,'dist',selected+'-upgrade-proof.json'),JSON.stringify(proof,null,2)+'\n',{flag:'wx'});successful=true;
 }catch(error){
  console.error('Upgrade qualification:',error);
  console.log('Owned replacement state:',await fs.readdir(apps).catch(()=>[]),ownedProcesses(profile));
  console.log('Pinned updater trace:',await fs.readFile(path.join(directory,'updater.log'),'utf8').catch(()=>'(empty)'));
  errors.push(error);throw error;
 }finally{
  clearTimeout(watchdog);
  if(server){server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}if(port)await new Promise((resolve,reject)=>{const socket=net.connect({host:'127.0.0.1',port});socket.on('connect',()=>{socket.destroy();reject(Error('Owned update fixture port remains open.'));});socket.on('error',error=>error.code==='ECONNREFUSED'?resolve():reject(error));});
  if(app){try{await Promise.race([app.close(),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('Owned packaged Canvas close exceeded five seconds.')),5000);timer.unref();})]);}catch(error){if(!/closed|Target page/i.test(error.message))errors.push(error);}}
  for(const row of ownedProcesses(profile)){try{process.kill(row.pid,'SIGTERM');}catch(error){if(error.code!=='ESRCH')errors.push(error);}}
  await wait(()=>ownedProcesses(profile).length===0,'owned updater/app process release',15000);if(originalTree)for(const owned of originalTree)await verifyStopped(owned);
  if(profileOwned){assert.equal(await fs.readFile(path.join(profile,'.upgrade-owner'),'utf8'),marker);await fs.rm(profile,{recursive:true});}if(shipItOwned){assert.equal(await fs.readFile(path.join(ownedShipIt,'.upgrade-owner'),'utf8'),marker);await fs.rm(ownedShipIt,{recursive:true});}await fs.rm(directory,{recursive:true});await assert.rejects(fs.stat(directory),error=>error.code==='ENOENT');
  if(successful&&!errors.length){const file=path.join(root,'dist',selected+'-upgrade-proof.json'),proof=JSON.parse(await fs.readFile(file,'utf8'));proof.cleanupVerified=true;await fs.writeFile(file,JSON.stringify(proof,null,2)+'\n');}
  else if(!errors.length)throw Error('The actual upgrade did not complete.');if(errors.length>1)throw new AggregateError(errors,'Signed update qualification or owned cleanup failed.');
 }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
