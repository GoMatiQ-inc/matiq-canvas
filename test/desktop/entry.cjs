const path=require('node:path'),fs=require('node:fs/promises');
const {app,dialog,ipcMain}=require('electron');
const config=JSON.parse(require('node:fs').readFileSync(process.env.CANVAS_DESKTOP_FIXTURE,'utf8'));
app.setPath('appData',config.appData);
// Delay one real preview in this owned fixture without changing the frozen preload API.
const handle=ipcMain.handle.bind(ipcMain);
let pendingCanvasRequests=0;
globalThis.canvasFixturePendingRequests=()=>pendingCanvasRequests;
globalThis.canvasCompletedModelReplies=require('./completed-model-replies.cjs').createCompletedModelReplies();
globalThis.canvasFixtureNativeTransport=require('./native-transport.cjs').createNativeTransport();
app.on('before-quit',()=>globalThis.canvasCompletedModelReplies.releaseAll());
ipcMain.handle=(channel,listener)=>handle(channel,async(event,...args)=>{
 if(channel==='com.matiq.canvas:request'&&globalThis.canvasDelayPreview&&args[0]==='photo'&&args[1]?.action==='preview-graph'){
  globalThis.canvasDelayPreview=false;await new Promise(resolve=>{globalThis.canvasPreviewRelease=resolve;});
 }
 if(channel==='com.matiq.canvas:request'&&globalThis.canvasDelayFill&&args[0]==='photo'&&args[1]?.action==='prepare-fill'){
  globalThis.canvasDelayFill=false;await new Promise(resolve=>{globalThis.canvasFillRelease=resolve;});
 }
 if(channel==='com.matiq.canvas:request'&&globalThis.canvasDelayHistory&&args[0]==='photo'&&args[1]?.action==='capture-history'){
  globalThis.canvasDelayHistory=false;await new Promise(resolve=>{globalThis.canvasHistoryRelease=resolve;});
 }
 if(channel==='com.matiq.canvas:request'&&globalThis.canvasDelayRetouch&&args[0]==='photo'&&args[1]?.action==='prepare-retouch'){
  globalThis.canvasDelayRetouch=false;await new Promise(resolve=>{globalThis.canvasRetouchRelease=resolve;});
 }
 if(channel==='com.matiq.canvas:request'&&globalThis.canvasDelayWorkPath&&args[0]==='photo'&&args[1]?.action==='prepare-path'){
  globalThis.canvasDelayWorkPath=false;await new Promise(resolve=>{globalThis.canvasWorkPathRelease=resolve;});
 }
 if(channel==='com.matiq.canvas:request'&&globalThis.canvasDelaySelection&&args[0]==='photo'&&['prepare-selection','prepare-smart-selection'].includes(args[1]?.action)){
  globalThis.canvasDelaySelection=false;await new Promise(resolve=>{globalThis.canvasSelectionRelease=resolve;});
 }
 if(channel==='com.matiq.canvas:request'&&globalThis.canvasDelayExport&&args[0]==='photo'&&args[1]?.action==='export-graph'){
  globalThis.canvasDelayExport=false;await new Promise(resolve=>{globalThis.canvasExportRelease=resolve;});
 }
 if(channel==='com.matiq.canvas:request'&&globalThis.canvasDelayChannelSave&&args[0]==='photo-draft'){
  globalThis.canvasDelayChannelSave=false;await new Promise(resolve=>{globalThis.canvasChannelSaveRelease=resolve;});
 }
 const invoke=(...next)=>globalThis.canvasCompletedModelReplies.deliver(channel,next,async()=>{
  if(channel!=='com.matiq.canvas:request')return listener(event,...next);
  pendingCanvasRequests++;
  try{return await listener(event,...next);}
  finally{pendingCanvasRequests--;}
 });
 return channel==='com.matiq.canvas:request'?globalThis.canvasFixtureNativeTransport.deliver(args,invoke):invoke(...args);
});

globalThis.canvasFixtureErrors=[];
globalThis.canvasFixtureEvents=[];
app.on('web-contents-created',(_event,contents)=>{
 for(const name of ['did-start-navigation','dom-ready','did-finish-load','did-fail-load','render-process-gone','destroyed']){
  contents.on(name,()=>globalThis.canvasFixtureEvents.push({event:name,id:contents.id,url:contents.isDestroyed()?'destroyed':contents.getURL(),at:Date.now()}));
 }
});
dialog.showErrorBox=(title,message)=>globalThis.canvasFixtureErrors.push({title,message});
// OS chooser presentation is covered by native qualification; this fixture exercises real writes.
dialog.showOpenDialog=async(_window,options)=>{globalThis.canvasOpenTitle=options.title;const choice=globalThis.canvasFixtureOpen;if(!choice)throw Error('Provide the owned fixture file/folder before requesting a chooser.');globalThis.canvasFixtureOpen=null;return choice;};
dialog.showSaveDialog=async(_window,options)=>{globalThis.canvasSaveTitle=options.title;return {canceled:false,filePath:path.join(config.exports,path.basename(options.defaultPath))};};
const launch=config.mode==='standalone'?()=>require('@matiq-solutions/runtime/standalone.cjs').launch({root:config.source,profile:config.profile,appearance:config.appearance}):()=>require(path.join(config.suite,'app/main.cjs')).launch({profile:config.profile,publishers:config.publishers,catalog:config.catalog,download:async url=>{if(url!==config.packageURL)throw Error('Unexpected fixture download URL.');return fs.readFile(config.packageFile);}});
launch().then(value=>{globalThis.canvasFixtureHost=value;}).catch(error=>{console.error(error);app.exit(1);});
