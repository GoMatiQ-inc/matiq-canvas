import {coverageBinding} from './photo-coverage-binding.mjs';
const clone=value=>structuredClone(value),fail=message=>{throw Error(message);},keys=['maskCoverage','coverageSource','maskEnabled'];
export const baseMaskEvents=new Set(['baseMaskCreate','baseMaskRevision','baseMaskReset']);
function object(value,allowed,message){if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Object.keys(value).some(key=>!allowed.includes(key)))fail(message);}
function sourceIdentity(value){if(typeof value!=='string'||!/^[a-f0-9]{64}$/.test(value))fail('Restore the original source hash before editing its global composite mask.');}
export function baseMaskDescriptor(graph){const mask={};for(const key of keys)if(Object.hasOwn(graph,key))mask[key]=clone(graph[key]);return mask;}
export function validateBaseMaskDescriptor(mask,sourceHash){
 object(mask,keys,'Restore only global composite coverage and its enabled state.');
 if(Object.hasOwn(mask,'maskEnabled')&&typeof mask.maskEnabled!=='boolean')fail('Keep global composite mask enablement boolean.');
 if(Object.hasOwn(mask,'maskCoverage')&&mask.maskCoverage===undefined||Object.hasOwn(mask,'coverageSource')&&mask.coverageSource===undefined)fail('Remove absent global coverage fields instead of retaining undefined sources.');
 if(Object.hasOwn(mask,'maskCoverage')&&typeof mask.maskCoverage!=='string')fail('Retain legacy global mask coverage only as bounded PNG bytes; immutable references use coverageSource.');
 const binding=coverageBinding(mask,'maskCoverage');
 if(typeof binding==='object'){if(sourceHash!==undefined&&binding.sourceHash!==sourceHash)fail('Retain global mask coverage from this exact original source.');}
 else if(binding!==undefined){
  if(typeof binding!=='string'||binding.length>24*1024*1024||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(binding))fail('Retain a bounded embedded PNG or immutable global mask coverage source.');
  const raw=binding.slice(22);if(raw.length%4)fail('Restore complete base64 global mask PNG bytes.');
  let header;try{header=Uint8Array.from(atob(raw.slice(0,44)),char=>char.charCodeAt(0));}catch{fail('Restore complete base64 global mask PNG bytes.');}
  const signature=[137,80,78,71,13,10,26,10],view=new DataView(header.buffer);
  if(header.length<33||signature.some((byte,index)=>header[index]!==byte)||view.getUint32(8)!==13||String.fromCharCode(...header.subarray(12,16))!=='IHDR')fail('Restore a PNG header before retaining global mask pixels.');
  const width=view.getUint32(16),height=view.getUint32(20);if(!width||!height||width>12000||height>12000||width*height>24000000)fail('Keep global mask coverage within its admitted original canvas.');
 }
 return mask;
}
function valueFor(event,value,sourceHash){
 if(!baseMaskEvents.has(event.kind))fail('Choose a typed global composite mask event.');
 object(event.target,['kind'],'Restore the stable original composite mask target.');if(event.target.kind!=='base')fail('Keep the global composite mask bound to its original image.');
 object(value,event.kind==='baseMaskCreate'?['sourceHash','mask']:['sourceHash','origin','mask'],'Restore one exact global composite mask lifetime.');
 sourceIdentity(value.sourceHash);if(sourceHash!==undefined&&value.sourceHash!==sourceHash)fail('Preserve the global mask original source identity.');
 if(event.kind!=='baseMaskCreate'&&value.origin!=='initial'&&!(typeof value.origin==='string'&&/^e[1-9][0-9]*$/.test(value.origin)))fail('Restore the original global mask birth before revising or resetting it.');
 validateBaseMaskDescriptor(value.mask,value.sourceHash);const present=coverageBinding(value.mask,'maskCoverage')!==undefined;
 if(present===(event.kind==='baseMaskReset'))fail('Create or revise retained global coverage; reset must remove its source.');
 return value.mask;
}
function assign(state,mask){for(const key of keys)delete state[key];Object.assign(state,clone(mask));return state;}
export function reduceBaseMaskReplay(state,event,value,{inPlace=false,sourceHash}={}){
 const mask=valueFor(event,value,sourceHash),present=coverageBinding(state,'maskCoverage')!==undefined;
 if((event.kind==='baseMaskCreate')===present)fail('Create an absent global mask, or revise/reset its existing live source.');
 return assign(inPlace?state:{...state},mask);
}
export function validateBaseMaskHistory(replay){
 sourceIdentity(replay.sourceHash);let mask=validateBaseMaskDescriptor(baseMaskDescriptor(replay.initial),replay.sourceHash),origin=coverageBinding(mask,'maskCoverage')===undefined?null:'initial';const checks=[];
 if(origin)checks.push(clone(mask));
 for(const event of replay.events){
  if(!baseMaskEvents.has(event.kind))continue;const value=replay.payloads[event.payload];valueFor(event,value,replay.sourceHash);
  if(event.kind==='baseMaskCreate'){if(origin!==null)fail('Create a global mask only after its prior lifetime was reset.');origin=event.id;}
  else{if(origin===null||value.origin!==origin)fail('Revise or reset only the matching live global mask birth.');if(event.kind==='baseMaskReset')origin=null;}
  mask=clone(value.mask);if(origin)checks.push(clone(mask));
 }
 return {origin,mask,checks};
}
export function baseMaskTransaction(work,target,{sourceHash,append}){
 const old=baseMaskDescriptor(work),next=baseMaskDescriptor(target);if(JSON.stringify(old)===JSON.stringify(next))return false;
 // A source-free enablement change remains the existing ordinary image property.
 if(coverageBinding(old,'maskCoverage')===undefined&&coverageBinding(next,'maskCoverage')===undefined)return false;
 validateBaseMaskDescriptor(next,sourceHash);const {origin}=validateBaseMaskHistory(work.replay),present=coverageBinding(next,'maskCoverage')!==undefined;
 const kind=origin===null?'baseMaskCreate':present?'baseMaskRevision':'baseMaskReset',value={sourceHash,...(origin===null?{}:{origin}),mask:next};
 append(kind,{kind:'base'},value);return true;
}
