// Runs in Electron's main context; process.mainModule may be its loader.
async function waitForUpdaterMain(_electron,{modulePath,timeoutMs=15000}){
 const started=Date.now();
 if(!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>15000)throw Error('Keep updater readiness within the existing 15-second fixture budget.');
 for(;;){
  const captured=globalThis.canvasUpdaterMain;
  if(captured){
   if(captured.filename!==modulePath||captured.module?.filename!==modulePath||captured.module.exports!==captured.exports)throw Error('Updater fixture did not capture the exact required Canvas main module.');
   const updates=captured.exports.updates;
   if(captured.module.loaded&&updates&&['check','download','restart'].every(key=>typeof updates[key]==='function')&&updates.state)return {filename:captured.filename,loader:process.mainModule?.filename??null,waitedMs:Date.now()-started};
  }
  if(globalThis.canvasUpdaterErrors?.length)throw Error('Canvas startup failed: '+JSON.stringify(globalThis.canvasUpdaterErrors));
  if(Date.now()-started>=timeoutMs)throw Error('Actual Canvas main updater was not ready within '+timeoutMs+'ms; loader='+String(process.mainModule?.filename)+', captured='+String(captured?.filename));
  await new Promise(resolve=>setTimeout(resolve,Math.min(50,timeoutMs)));
 }
}
module.exports={waitForUpdaterMain};
