import type {LocalStore} from '@/lib/local/store';
import {LocalStorageError} from '@/lib/local/types';

// Keep the upstream repository contract; desktop persistence crosses the scoped SDK bridge.
export function createNativeStore(bridge:any):LocalStore {
 const request=async(kind:string,action:string,value:any={})=>{
  try{return await bridge.request('store',{kind,action,...value});}
  catch(error){throw new LocalStorageError(error instanceof Error?error.message:String(error),{cause:error});}
 };
 async function encode(record:any){const result={...record};for(const key of ['blob','thumbnail'])if(record[key] instanceof Blob){const blob=record[key] as Blob;const url=await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(Error('The local asset could not be read. Keep the source file and retry.'));reader.readAsDataURL(blob);});result[key]={encoding:'base64',mime:blob.type,size:blob.size,data:url.slice(url.indexOf(',')+1)};}return result;}
 function decode(record:any){if(!record)return undefined;const result={...record};for(const key of ['blob','thumbnail'])if(record[key]){const blob=record[key];if(blob.encoding!=='base64'||typeof blob.data!=='string'||!Number.isInteger(blob.size)||blob.size<0)throw Error('The saved local asset is invalid. Preserve the project and recover its backup.');const raw=atob(blob.data);if(raw.length!==blob.size)throw Error('The saved local asset has incomplete bytes. Preserve the project and recover its backup.');result[key]=new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:blob.mime});}return result;}
 return {
  listDesigns:async()=>(await request('designs','list')).map(decode),getDesign:async(id:string)=>decode(await request('designs','get',{id})),putDesign:async(record:any)=>request('designs','put',{record:await encode(record)}),deleteDesign:(id:string)=>request('designs','delete',{id}),
  listAssets:async()=>(await request('assets','list')).map(decode),getAsset:async(id:string)=>decode(await request('assets','get',{id})),putAsset:async(record:any)=>request('assets','put',{record:await encode(record)}),deleteAsset:(id:string)=>request('assets','delete',{id}),
  async clear(){throw Error('Remove individual projects or assets. Canvas does not erase all local work.');},
 };
}
