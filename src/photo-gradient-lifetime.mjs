import {validateBaseMaskDescriptor} from './photo-base-mask-lifetime.mjs';
import {validateCoverageSource} from './photo-coverage-source.mjs';
const clone=value=>structuredClone(value),fail=message=>{throw Error(message);};
const identity=value=>typeof value==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value);
function object(value,keys,message){if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Object.keys(value).some(key=>!keys.includes(key)))fail(message);}
function json(value,depth=0){if(depth>32)fail('Keep Gradient parameters within thirty-two levels.');if(value===null||typeof value==='string'||typeof value==='boolean')return;if(typeof value==='number'&&Number.isFinite(value))return;if(!value||typeof value!=='object'||!Array.isArray(value)&&![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('Keep Gradient parameters finite plain JSON.');for(const child of Object.values(value))json(child,depth+1);}
export const gradientEvents=new Set(['gradientCreate','gradientRevision','gradientDelete']);
export function gradientOperation(operation){
 object(operation,['id','label','tool','settings','geometry','selection','enabled','opacity','native'],'Restore one retained Gradient descriptor.');
 if(!identity(operation.id)||operation.label!=='Gradient'||operation.tool!=='gradient')fail('Restore a stable Gradient operation identity and tool.');
 if(operation.enabled!==undefined&&typeof operation.enabled!=='boolean'||operation.opacity!==undefined&&(!Number.isFinite(operation.opacity)||operation.opacity<0||operation.opacity>100))fail('Keep Gradient enablement explicit and opacity between zero and one hundred.');
 const settings=operation.settings||{};object(settings,['paintColor','endColor','style','reverse','dither'],'Use connected Gradient parameters.');
 for(const key of ['paintColor','endColor'])if(settings[key]!==undefined&&(typeof settings[key]!=='string'||!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(settings[key])))fail('Choose hexadecimal Gradient colors.');
 if(settings.style!==undefined&&!['linear','radial','angle','reflected','diamond'].includes(settings.style))fail('Choose a connected Gradient style.');
 for(const key of ['reverse','dither'])if(settings[key]!==undefined&&typeof settings[key]!=='boolean')fail('Keep Gradient flags boolean.');
 const points=operation.geometry?.points;if(!Array.isArray(points)||points.length<2||points.length>16384)fail('Retain bounded Gradient start and end points.');
 for(const p of points)if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)||Math.abs(p.x)>100000||Math.abs(p.y)>100000)fail('Retain finite bounded Gradient coordinates.');
 if(points[0].x===points.at(-1).x&&points[0].y===points.at(-1).y)fail('Use distinct Gradient start and end points.');
 if(operation.selection!==null&&operation.selection!==undefined){const s=operation.selection;validateBaseMaskDescriptor({...s.source?{maskCoverage:s.source}:{},...s.coverageSource?{coverageSource:s.coverageSource}:{}});if(s.source&&s.coverageSource)fail('Retain one authoritative Gradient selection binding.');if(s.coverageSource)validateCoverageSource(s.coverageSource);else if(typeof s.source!=='string'||!s.source.startsWith('data:image/png;base64,'))fail('Retain the exact Gradient selection coverage.');if(!Number.isSafeInteger(s.width)||s.width<1||!Number.isSafeInteger(s.height)||s.height<1||s.coverageSource&&(s.width!==s.coverageSource.width||s.height!==s.coverageSource.height))fail('Match the Gradient selection to its original coverage frame.');}
 if(operation.selection?.source){const h=Uint8Array.from(atob(operation.selection.source.slice(22,66)),c=>c.charCodeAt(0)),v=new DataView(h.buffer);if(v.getUint32(16)!==operation.selection.width||v.getUint32(20)!==operation.selection.height||operation.selection.width>4096||operation.selection.height>4096||operation.selection.width*operation.selection.height>16000000)fail('Match the Gradient PNG selection to its original admitted frame.');}
 json(operation);return operation;
}
export function gradientValue(value,revision=true){
 object(value,revision?['id','origin','patch']:['id','origin'],'Retain one original Gradient lifetime.');if(!identity(value.id)||value.origin!=='initial'&&!(typeof value.origin==='string'&&/^e[1-9][0-9]*$/.test(value.origin)))fail('Restore the original Gradient event identity.');
 if(revision){object(value.patch,['settings','unsetSettings','enabled','opacity'],'Revise Gradient settings without replacing its captured geometry or selection.');if(!Object.keys(value.patch).length)fail('Choose changed Gradient parameters.');if(value.patch.settings!==undefined)object(value.patch.settings,['paintColor','endColor','style','reverse','dither'],'Use connected Gradient settings.');if(value.patch.unsetSettings!==undefined&&(!Array.isArray(value.patch.unsetSettings)||new Set(value.patch.unsetSettings).size!==value.patch.unsetSettings.length||value.patch.unsetSettings.some(key=>!['paintColor','endColor','style','reverse','dither'].includes(key)||Object.hasOwn(value.patch.settings||{},key))))fail('Remove each Gradient setting once.');}
}
export function applyGradientPatch(operation,patch){const next={...operation};for(const key of ['enabled','opacity'])if(patch[key]!==undefined)next[key]=patch[key];if(patch.settings!==undefined||patch.unsetSettings?.length){next.settings={...next.settings,...clone(patch.settings||{})};for(const key of patch.unsetSettings||[])delete next.settings[key];}return gradientOperation(next);}
export function gradientHistory(replay){
 const origins=new Map(),live=new Set(),checks=[],effective=new Map();
 const create=(operation,origin)=>{gradientOperation(operation);if(origins.has(operation.id))fail('Never reuse a Gradient operation identity.');const row={origin,operation:{...operation,settings:clone(operation.settings||{})}};origins.set(operation.id,row);live.add(operation.id);checks.push({...operation});return row;};
 for(const operation of replay.initial.operations||[])if(operation.label==='Gradient')create(operation,'initial');
 for(const event of replay.events){if(!gradientEvents.has(event.kind))continue;if(event.target!==undefined)fail('Keep Gradient ownership inside its operation lifetime.');const value=replay.payloads[event.payload];
  if(event.kind==='gradientCreate'){object(value,['operation'],'Create one Gradient source.');effective.set(event.id,create(value.operation,event.id));}
  else{gradientValue(value,event.kind==='gradientRevision');const row=origins.get(value.id);if(!row||row.origin!==value.origin||!live.has(value.id))fail('Revise or delete only the matching live Gradient source.');if(event.kind==='gradientRevision'){row.operation=applyGradientPatch(row.operation,value.patch);checks.push({...row.operation});}else{row.operation={...row.operation,enabled:false};live.delete(value.id);}}
 }
 return {checks,initial:operation=>origins.get(operation.id)?.operation||operation,effective};
}
