import {resampleSettings} from './photo-resample.mjs';
const clone=value=>structuredClone(value),fail=message=>{throw Error(message);},identity=value=>typeof value==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value);
export const globalOperationLabels=new Set(['Image color and depth','Image size and resampling']);
export const globalOperationEvents=new Set(['globalOperationCreate','globalOperationRevision','globalOperationDelete']);
function object(value,allowed,message){if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Object.keys(value).some(key=>!allowed.includes(key)))fail(message);}
export function globalOperation(operation,{legacy=false}={}){
 object(operation,['id','label','tool','settings','geometry','selection','enabled','opacity','native'],'Restore a global image operation descriptor.');
 if((!legacy||operation.id!==undefined)&&!identity(operation.id)||!globalOperationLabels.has(operation.label))fail('Choose a stable connected global image operation identity.');
 if(operation.enabled!==undefined&&typeof operation.enabled!=='boolean'||operation.opacity!==undefined&&(!Number.isFinite(operation.opacity)||operation.opacity<0||operation.opacity>100))fail('Keep global operation enablement boolean and opacity bounded.');
 const settings=operation.settings;object(settings,operation.label==='Image color and depth'?['paintColor','model','profile','depth','intent','bpc','proof']:['paintColor','width','height','method','modelRevision'],'Use only connected global image settings.');
 if(settings.paintColor!==undefined&&(typeof settings.paintColor!=='string'||!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(settings.paintColor)))fail('Retain a hexadecimal tool color with the global operation.');
 if(operation.label==='Image size and resampling')resampleSettings(settings);
 else{
  if(settings.model!=='RGB'||!['sRGB','Display P3','Adobe RGB','ProPhoto RGB'].includes(settings.profile)||!['8-bit','16-bit','32-bit float'].includes(settings.depth))fail('Choose a bundled RGB working profile and connected bit depth.');
  if(settings.intent!==undefined&&!['perceptual','relative colorimetric','saturation','absolute colorimetric'].includes(settings.intent))fail('Choose a connected image rendering intent.');
  for(const key of ['bpc','proof'])if(settings[key]!==undefined&&typeof settings[key]!=='boolean')fail('Keep image color flags boolean.');
 }
 const visit=(value,depth=0)=>{if(depth>32)fail('Keep global image parameters within thirty-two levels.');if(value===null||typeof value==='string'||typeof value==='boolean')return;if(typeof value==='number'&&Number.isFinite(value))return;if(!value||typeof value!=='object'||!Array.isArray(value)&&![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('Keep global image operation parameters finite JSON.');for(const item of Object.values(value))visit(item,depth+1);};visit(operation);return operation;
}
function valueShape(value,revision){object(value,revision?['id','origin','patch']:['id','origin'],'Restore one original global image operation lifetime.');if(!identity(value.id)||value.origin!=='initial'&&!(typeof value.origin==='string'&&/^e[1-9][0-9]*$/.test(value.origin)))fail('Restore the original global image setting birth.');if(revision){object(value.patch,['settings','unsetSettings','opacity','enabled'],'Revise only global operation settings, enablement and opacity.');if(!Object.keys(value.patch).length)fail('Choose a changed global image setting.');if(value.patch.settings!==undefined)object(value.patch.settings,Object.keys(value.patch.settings||{}),'Retain changed global settings as an object.');if(value.patch.unsetSettings!==undefined&&(!Array.isArray(value.patch.unsetSettings)||new Set(value.patch.unsetSettings).size!==value.patch.unsetSettings.length||value.patch.unsetSettings.some(key=>typeof key!=='string'||Object.hasOwn(value.patch.settings||{},key))))fail('Remove each global image setting once.');}}
export function applyGlobalOperationPatch(operation,patch){const next={...operation};for(const key of ['enabled','opacity'])if(patch[key]!==undefined)next[key]=patch[key];if(patch.settings!==undefined||patch.unsetSettings?.length){next.settings={...next.settings,...clone(patch.settings||{})};for(const key of patch.unsetSettings||[])delete next.settings[key];}return globalOperation(next);}
export function reduceGlobalOperation(state,event,value,{inPlace=false}={}){
 if(event.target!==undefined)fail('Keep global image settings separate from layer targets.');const next=inPlace?state:{...state};
 if(event.kind==='globalOperationCreate'){object(value,['operation'],'Create one global image operation.');globalOperation(value.operation);if((next.operations||[]).some(operation=>operation.id===value.operation.id))fail('Create each global operation identity once.');next.operations=[...(next.operations||[]),clone(value.operation)];}
 else{valueShape(value,event.kind==='globalOperationRevision');const index=(next.operations||[]).findIndex(operation=>operation.id===value.id&&globalOperationLabels.has(operation.label));if(index<0)fail('Restore the live global image operation before changing it.');next.operations=[...next.operations];if(event.kind==='globalOperationDelete')next.operations.splice(index,1);else next.operations[index]=applyGlobalOperationPatch(next.operations[index],value.patch);}
 return next;
}
export function globalOperationHistory(replay){
 const entries=new Map(),checks=[];for(const operation of replay.initial.operations||[])if(globalOperationLabels.has(operation.label)){globalOperation(operation,{legacy:true});entries.set(operation.id,{origin:'initial',operation:{...operation,settings:clone(operation.settings||{})},live:true});checks.push({...operation});}
 for(const event of replay.events){if(!globalOperationEvents.has(event.kind))continue;const value=replay.payloads[event.payload];if(event.target!==undefined)fail('Keep global image operations independent of layer targets.');
  if(event.kind==='globalOperationCreate'){object(value,['operation'],'Create one global image setting.');globalOperation(value.operation);if(entries.has(value.operation.id))fail('Never reuse a global image operation identity.');entries.set(value.operation.id,{origin:event.id,operation:clone(value.operation),live:true});checks.push(clone(value.operation));}
  else{valueShape(value,event.kind==='globalOperationRevision');const row=entries.get(value.id);if(!row?.live||row.origin!==value.origin)fail('Revise or delete only the matching live global image source.');if(event.kind==='globalOperationDelete')row.live=false;else{row.operation=applyGlobalOperationPatch(row.operation,value.patch);checks.push({...row.operation});}}
 }return checks;
}
