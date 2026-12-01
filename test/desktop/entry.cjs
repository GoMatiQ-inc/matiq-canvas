const path=require('node:path'),fs=require('node:fs/promises');
const {app,dialog}=require('electron');
const config=JSON.parse(require('node:fs').readFileSync(process.env.CANVAS_DESKTOP_FIXTURE,'utf8'));
app.setPath('appData',config.appData);
globalThis.canvasFixtureErrors=[];
dialog.showErrorBox=(title,message)=>globalThis.canvasFixtureErrors.push({title,message});
// OS chooser presentation is covered by native qualification; this fixture exercises real writes.
dialog.showSaveDialog=async(_window,options)=>{globalThis.canvasSaveTitle=options.title;return {canceled:false,filePath:path.join(config.exports,path.basename(options.defaultPath))};};
const launch=config.mode==='standalone'?()=>require('@matiq-solutions/runtime/standalone.cjs').launch({root:config.source,profile:config.profile}):()=>require(path.join(config.suite,'app/main.cjs')).launch({profile:config.profile,publishers:config.publishers,catalog:config.catalog,download:async url=>{if(url!==config.packageURL)throw Error('Unexpected fixture download URL.');return fs.readFile(config.packageFile);}});
launch().then(value=>{globalThis.canvasFixtureHost=value;}).catch(error=>{console.error(error);app.exit(1);});
