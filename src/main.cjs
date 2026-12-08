const path=require('node:path');
const {app,Menu,MenuItem,dialog}=require('electron');
const {configureUpdates,installUpdateMenu}=require('./updates.cjs');
async function main(){
 const root=path.join(__dirname,'..'),manifest=require('../matiq-tool.json');
 const launched=await require('@matiq-solutions/runtime/standalone.cjs').launch({root});
 if(!launched)return;
 const {window,instance}=launched;
 const updates=configureUpdates({app,window,instance,manifest,onChange:(_state,error)=>{if(error)dialog.showErrorBox('Canvas update could not finish',error.message);}});
 installUpdateMenu({app,Menu,MenuItem,dialog,window,updates});
 module.exports.updates=updates;
}
main().catch(error=>{dialog.showErrorBox('Could not start',error.message);app.quit();});
