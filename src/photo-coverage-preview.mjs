import {coverageBinding,coverageIdentity,persistentCoverage} from './photo-coverage-binding.mjs';
const LIMIT=32*1024*1024;
export function selectionClip(selection){
 const value=persistentCoverage(selection);
 return value.coverageSource?value:value.source===undefined?{}:{selectionSource:value.source};
}
export function coverageSelection(result,{width,height,sourceHash},details={}){
 if(result?.width!==width||result.height!==height)throw Error('Restore coverage at the exact original image dimensions.');
 if(result.coverageSource){
  const ref=coverageBinding({coverageSource:result.coverageSource});
  if(ref.sourceHash!==sourceHash||ref.width!==width||ref.height!==height)throw Error('Refresh the native image preview before retaining coverage for this source.');
  return {...details,width,height,...persistentCoverage({coverageSource:ref})};
 }
 if(result.mime!=='image/png'||typeof result.base64!=='string')throw Error('Restore the native selection PNG or immutable coverage reference.');
 return {...details,width,height,source:'data:'+result.mime+';base64,'+result.base64};
}
export function createCoveragePreviews(request){
 const entries=new Map(),pending=new Map();let bytes=0,closed=false;
 const key=value=>typeof coverageBinding(value)==='object'?coverageIdentity(value):null;
 function get(value){
  const id=key(value);if(id===null)return coverageBinding(value);
  const entry=entries.get(id);if(!entry)return undefined;
  entries.delete(id);entries.set(id,entry);return entry.url;
 }
 function remember(value,preview){
  if(closed)throw Error('Open the current Photo workspace before loading coverage previews.');
  const id=key(value),ref=value.coverageSource;
  if(id===null)throw Error('Retain the immutable coverage identity before caching its preview.');
  if(preview?.mime!=='image/png'||![preview.width,preview.height].every(n=>Number.isInteger(n)&&n>0&&n<=2048)||preview.width>ref.width||preview.height>ref.height||Math.abs(preview.width*ref.height-preview.height*ref.width)>Math.max(ref.width,ref.height)||typeof preview.base64!=='string'||preview.base64.length>Math.ceil(LIMIT*4/3)+4)throw Error('Reload a bounded PNG preview at the original coverage aspect ratio.');
  const data=Uint8Array.from(atob(preview.base64),c=>c.charCodeAt(0)),view=new DataView(data.buffer);
  if(data.length<33||[137,80,78,71,13,10,26,10].some((n,i)=>data[i]!==n)||view.getUint32(16)!==preview.width||view.getUint32(20)!==preview.height||data.length>LIMIT)throw Error('Reload a PNG whose header matches the bounded coverage preview.');
  const old=entries.get(id);if(old){URL.revokeObjectURL(old.url);bytes-=old.bytes;entries.delete(id);}
  while(entries.size>=8||bytes+data.length>LIMIT){const first=entries.keys().next().value,entry=entries.get(first);URL.revokeObjectURL(entry.url);bytes-=entry.bytes;entries.delete(first);}
  const url=URL.createObjectURL(new Blob([data],{type:'image/png'}));entries.set(id,{url,bytes:data.length});bytes+=data.length;return url;
 }
 function ensure(value,graph){
  if(closed)return Promise.reject(Error('Open the current Photo workspace before loading coverage previews.'));
  const cached=get(value);if(cached!==undefined)return Promise.resolve(cached);
  const id=key(value);if(id===null)return Promise.resolve(undefined);if(pending.has(id))return pending.get(id).promise;
  for(const entry of pending.values())entry.controller.abort();pending.clear();
  const controller=new AbortController(),ref=structuredClone(value.coverageSource),captured=graph===undefined?undefined:structuredClone(graph);
  const promise=Promise.resolve().then(()=>request({action:'coverage-preview',coverageSource:ref,graph:captured},{signal:controller.signal})).then(result=>{if(controller.signal.aborted)throw Error('Coverage preview was canceled. Reopen the current selection to load it again.');return remember({coverageSource:ref},result);}).finally(()=>{if(pending.get(id)?.promise===promise)pending.delete(id);});
  pending.set(id,{promise,controller});return promise;
 }
 function clear(){for(const entry of entries.values())URL.revokeObjectURL(entry.url);entries.clear();bytes=0;for(const entry of pending.values())entry.controller.abort();pending.clear();}
 function dispose(){closed=true;clear();}
 return {get,remember,ensure,clear,dispose};
}
