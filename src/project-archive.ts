import {exportLocalProject,importLocalProject,type ProjectArchiveHooks} from '@/lib/local/projectArchive';
import type {LocalRepository} from '@/lib/local/repository';
import {projectNativeRefs,remapProjectNative} from './project-native-refs.mjs';

function hooks(bridge:any):ProjectArchiveHooks{
 return {
  async pack(document){
   const refs=projectNativeRefs(document),context=await bridge.request('context');
   if(context.simulated&&refs.length)throw Error('Native Photo backups require Canvas desktop with retained source files.');
   if(!refs.length)return {manifest:null,entries:{}};
   const bundle=await bridge.request('project-native',{action:'export',document}),entries:Record<string,Uint8Array>={};
   for(const [path,encoded]of Object.entries(bundle.entries))entries[path]=Uint8Array.from(atob(encoded as string),c=>c.charCodeAt(0));
   delete bundle.entries;return {manifest:bundle,entries};
  },
  async restore(document,manifest,entries){
   const refs=projectNativeRefs(document),context=await bridge.request('context');
   if(!manifest){if(refs.length)throw Error('This older backup omits native Photo originals or history. Re-export it from its original device before restoring.');return {document:remapProjectNative(document,new Map()),async finish(){}};}
   if(context.simulated)throw Error('Restore native Photo project backups in Canvas desktop.');
   const encoded:Record<string,string>={};
   for(const [path,bytes]of Object.entries(entries))if(path.startsWith('native/')){let raw='';for(let i=0;i<bytes.length;i+=32768)raw+=String.fromCharCode(...bytes.subarray(i,i+32768));encoded[path]=btoa(raw);}
   const result=await bridge.request('project-native',{action:'restore',document,bundle:{...manifest as object,entries:encoded}});
   return {document:result.document,async finish(keep){await bridge.request('project-native',{action:'finish',token:result.token,keep});}};
  },
 };
}
export const exportCanvasProject=(id:string,repository:LocalRepository,bridge:any)=>exportLocalProject(id,repository,hooks(bridge));
export const importCanvasProject=(file:Blob,repository:LocalRepository,bridge:any)=>importLocalProject(file,repository,hooks(bridge));
