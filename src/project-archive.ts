import {collectLocalAssetIds} from '@/lib/document';
import {exportLocalProject,importLocalProject,restoreLocalProjectManifest,projectFilename,type ProjectArchiveHooks} from '@/lib/local/projectArchive';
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
export async function exportCanvasProject(id:string,repository:LocalRepository,bridge:any):Promise<{blob:Blob;filename:string}|{saved:true}|{canceled:true}>{
 const context=await bridge.request('context');
 if(context.simulated)return exportLocalProject(id,repository,hooks(bridge));
 const design=await repository.getDesign(id);if(!design)throw Error('Save this project successfully before exporting its backup.');
 return bridge.request('project-native',{action:'export-file',id,name:projectFilename(design.title).replace(/\.doory$/i,'.mqcanvas'),assetIds:collectLocalAssetIds(design.document)});
}
export const importCanvasProject=(file:Blob,repository:LocalRepository,bridge:any)=>importLocalProject(file,repository,hooks(bridge));

export async function importCanvasProjectFromDevice(repository:LocalRepository,bridge:any){
 const staged=await bridge.request('project-native',{action:'import-file'});if(staged.canceled)return null;
 let nativeRestoreAttempted=false;
 try{
  return await restoreLocalProjectManifest(staged.manifest,async path=>{
   const entry=await bridge.request('project-native',{action:'import-entry',token:staged.token,path});
   if(!entry||entry.encoding!=='base64'||typeof entry.data!=='string'||!Number.isSafeInteger(entry.size)||entry.size<0||entry.size>40*1024*1024)throw Error('The staged project entry is incomplete. Preserve the backup and retry.');
   const bytes=Uint8Array.from(atob(entry.data),c=>c.charCodeAt(0));if(bytes.length!==entry.size)throw Error('The staged project entry changed. Preserve the backup and retry.');return bytes;
  },repository,{
   async pack(){throw Error('Use the project backup export command.');},
   async restore(document){
    nativeRestoreAttempted=true;
    const result=await bridge.request('project-native',{action:'import-restore',token:staged.token,document});
    return {document:result.document,async finish(keep){await bridge.request('project-native',{action:'import-finish',token:staged.token,keep});}};
   },
  });
 }catch(error){
  if(!nativeRestoreAttempted)try{await bridge.request('project-native',{action:'import-finish',token:staged.token,keep:false});}catch(cleanup){throw new AggregateError([error,cleanup],'Project import failed and its owned archive staging needs cleanup. Preserve the backup and retry.');}
  throw error;
 }
}
