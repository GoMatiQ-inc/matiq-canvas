// Reuse the standalone update policy from MatiQ Companion: explicit check, download and restart.
// Canvas waits for SDK standalone's real status/dispose barrier before handing off installation.
const fs=require('node:fs'),fsp=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {verify,canonical}=require('@matiq-solutions/sdk');
const publishers={'matiq-solutions-release-v1':'-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA2dns5hhEFvQdKNTdnTfUV7zav316nw1Frzr+Y/HtkPU=\n-----END PUBLIC KEY-----\n'};
const origin={provider:'github',owner:'GoMatiQ-inc',repo:'matiq-canvas',releaseType:'release'};
function releaseFile(info,{platform=process.platform,arch=process.arch,current,manifest,publisherKeys=publishers}={}){
 if(!/^\d+\.\d+\.\d+$/.test(info?.version||''))throw Error('Use a stable three-part Canvas release version.');
 const compare=(a,b)=>{const x=a.split('.').map(Number),y=b.split('.').map(Number);for(let i=0;i<3;i++)if(x[i]!==y[i])return Math.sign(x[i]-y[i]);return 0;};
 if(current&&compare(info.version,current)<=0)return null;
 const ext={darwin:'zip',win32:'exe',linux:'AppImage'}[platform];if(!ext)throw Error('This platform has no Canvas standalone update package.');
 const expected=`Canvas-${info.version}-${platform}-${arch}.${ext}`,files=(info.files||[]).filter(file=>{
  const url=String(file.url||'');if(url===expected)return true;
  if(url.startsWith('https://'))return url===`https://github.com/GoMatiQ-inc/matiq-canvas/releases/download/v${info.version}/${expected}`;
  return false;
 });
 if(files.length!==1)throw Error('The published Canvas update does not contain exactly one package for this platform and architecture.');
 const file=files[0],hash=Buffer.from(file.sha512||'','base64');
 if(hash.length!==64||hash.toString('base64')!==file.sha512||!Number.isSafeInteger(file.size)||file.size<=0)throw Error('The Canvas update needs an exact SHA-512 hash and package size.');
 const proof=info.matiqReleases?.[platform+'-'+arch],signed=proof?.signed,key=publisherKeys[proof?.publisher];
 if(!key||!verify(signed,proof.signature,key))throw Error('The Canvas update needs the trusted publisher signature; keep the installed version.');
 if(signed.schema!==1||signed.id!=='com.matiq.canvas'||signed.version!==info.version||signed.target!==platform+'-'+arch||!/^[a-f0-9]{40}$/.test(signed.commit||'')||canonical(signed.package)!==canonical({filename:expected,bytes:file.size,sha512:file.sha512}))throw Error('The signed Canvas release identity or exact package bytes do not match this update.');
 if(!manifest||signed.sdk!==manifest.sdk||signed.dataVersion!==manifest.dataVersion||signed.runtime!==manifest.runtime||canonical(signed.capabilities)!==canonical(manifest.capabilities))throw Error('This Canvas update changes permissions, runtime or data compatibility. Use a reviewed installer; automatic replacement is refused.');
 return {...file,version:info.version};
}
// AppUpdater6.8.9 caches this same info object before download. Narrow its private copy only
// after the publisher proof validates the exact target; NSIS otherwise picks the first EXE.
function selectDownload(updater,info,expected){
 const cached=updater.updateInfoAndProvider;
 if(!cached||cached.info!==info||!cached.provider)throw Error('Recheck the Canvas release: the verified download provider changed.');
 if(info.packages&&Object.keys(info.packages).length)throw Error('Use a complete signed Canvas installer; separate web-installer packages are not supported.');
 const file=info.files.find(file=>file.url===expected.url&&file.sha512===expected.sha512&&file.size===expected.size);
 if(!file)throw Error('Recheck the exact signed Canvas package before downloading.');
 updater.updateInfoAndProvider={...cached,info:{...info,files:[{...file}],path:file.url,sha512:file.sha512}};
}
async function verifyDownload(file,expected){
 const before=await fsp.lstat(file,{bigint:true});if(!before.isFile()||before.isSymbolicLink()||before.size!==BigInt(expected.size))throw Error('The downloaded Canvas update does not match its declared regular file and size.');
 const hash=crypto.createHash('sha512');for await(const bytes of fs.createReadStream(file,{flags:fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0)}))hash.update(bytes);
 const after=await fsp.lstat(file,{bigint:true});
 if(before.dev!==after.dev||before.ino!==after.ino||before.size!==after.size||before.mtimeNs!==after.mtimeNs||hash.digest('base64')!==expected.sha512)throw Error('The Canvas update bytes changed or failed their published SHA-512 check. Download the update again.');
}
function configureUpdates({app,window,instance,platform=process.platform,arch=process.arch,onChange=()=>{},handoffTimeout=15000,manifest,publisherKeys=publishers},provided){
 const state={status:app.isPackaged?'idle':'development',version:app.getVersion(),message:app.isPackaged?'Check for a published Canvas update.':'Updates are available in installed Canvas releases.'};
 const updater=app.isPackaged?(provided||require('electron-updater').autoUpdater):null;
 let active=false,expected,downloaded,pending=false,handedOff=false,timer;
 const change=value=>{Object.assign(state,value);onChange({...state});},originalStatus=instance.status.bind(instance),originalDispose=instance.dispose.bind(instance);
 async function cancelRestart(error){if(!pending)return;pending=false;clearTimeout(timer);change({status:'downloaded',message:error.message});}
 instance.status=async()=>{try{const result=await originalStatus();if(pending&&result.busy)await cancelRestart(Error(result.reason||'Finish or save active work before restarting Canvas.'));return active?{busy:true,reason:'Wait for the Canvas update check or download to finish.'}:result;}catch(error){await cancelRestart(error);throw error;}};
 instance.dispose=async()=>{try{return await originalDispose();}catch(error){await cancelRestart(error);throw error;}};
 if(updater){updater.autoDownload=false;updater.autoInstallOnAppQuit=false;updater.allowPrerelease=false;updater.allowDowngrade=false;updater.autoRunAppAfterInstall=true;updater.disableWebInstaller=true;updater.setFeedURL(origin);updater.on('download-progress',p=>change({percent:Math.max(0,Math.min(100,Math.round(p.percent||0)))}));updater.on('error',error=>{if(!active){change({status:'error',message:error.message});if(handedOff)onChange({...state},error);}});}
 app.on('will-quit',event=>{if(!pending||handedOff)return;pending=false;handedOff=true;clearTimeout(timer);event.preventDefault();try{updater.quitAndInstall(false,true);}catch(error){change({status:'error',message:'Canvas could not install the update. The installed version is unchanged; close and reopen Canvas. '+error.message});onChange({...state},error);}});
 async function operation(body){if(!updater)throw Error(state.message);if(active||pending||handedOff)throw Error('Wait for the current Canvas update operation to finish.');active=true;try{return await body();}catch(error){change({status:'error',message:error.message});throw error;}finally{active=false;}}
 return {state,
  check:()=>operation(async()=>{change({status:'checking',message:'Checking published Canvas releases…'});const result=await updater.checkForUpdates();expected=releaseFile(result?.updateInfo,{platform,arch,current:state.version,manifest,publisherKeys});if(expected)selectDownload(updater,result.updateInfo,expected);downloaded=null;change(expected?{status:'available',availableVersion:expected.version,message:'Canvas '+expected.version+' is ready to download.'}:{status:'current',message:'You have the current published Canvas version.'});return {...state};}),
  download:()=>operation(async()=>{if(state.status!=='available'||!expected)throw Error('Check for an available Canvas update before downloading.');change({status:'downloading',percent:0,message:'Downloading the Canvas update…'});const files=await updater.downloadUpdate();if(!Array.isArray(files)||files.length!==1)throw Error('The Canvas updater did not return its exact downloaded package.');await verifyDownload(files[0],expected);downloaded=files[0];change({status:'downloaded',message:'Downloaded and verified. Restart Canvas when your work is saved.'});return {...state};}),
  async restart(){if(active||pending||handedOff||state.status!=='downloaded'||!downloaded)throw Error('Finish downloading and verifying the Canvas update before restarting.');await verifyDownload(downloaded,expected);const first=await originalStatus();if(first.busy)throw Error(first.reason||'Finish or save active work before restarting Canvas.');pending=true;
   try{const final=await originalStatus();if(final.busy)throw Error(final.reason||'Finish or save active work before restarting Canvas.');timer=setTimeout(()=>cancelRestart(Error('Canvas could not finish closing safely. Resolve active work or cleanup, then retry Restart to update.')).catch(error=>onChange({...state},error)),handoffTimeout);timer.unref?.();app.quit();return {requested:true};}catch(error){await cancelRestart(error);throw error;}},
 };
}
function installUpdateMenu({app,Menu,MenuItem,dialog,window,updates}){
 const show=async operation=>{try{const state=await operation();if(state?.requested)return;await dialog.showMessageBox(window,{type:'info',title:'Canvas updates',message:state.message||updates.state.message,buttons:['OK']});}catch(error){await dialog.showMessageBox(window,{type:'error',title:'Canvas update could not finish',message:error.message,buttons:['OK']});}};
 const submenu=[{label:'Check for updates…',click:()=>show(()=>updates.check())},{label:'Download update',click:()=>show(()=>updates.download())},{label:'Restart to update',click:()=>show(()=>updates.restart())}];
 let menu=Menu.getApplicationMenu();if(!menu){menu=Menu.buildFromTemplate(process.platform==='darwin'?[{role:'appMenu'},{role:'editMenu'},{role:'viewMenu'},{role:'windowMenu'}]:[{role:'fileMenu'},{role:'editMenu'},{role:'viewMenu'},{role:'windowMenu'}]);Menu.setApplicationMenu(menu);}menu.append(new MenuItem({label:'Canvas updates',submenu}));Menu.setApplicationMenu(menu);
}
module.exports={configureUpdates,installUpdateMenu,releaseFile,verifyDownload};
