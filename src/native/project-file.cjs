const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {Zip,ZipPassThrough}=require('fflate');
const {copyAtomicFile,recoverAtomicCleanup}=require('./atomic-file.cjs');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const {PROJECT_BYTES:MAX,ZIP_OVERHEAD_BYTES,MANIFEST_BYTES}=require('./project-limits.cjs');
const CHUNK=64*1024;
function blobBytes(blob){
 if(!blob||blob.encoding!=='base64'||typeof blob.data!=='string'||!Number.isSafeInteger(blob.size)||blob.size<0||blob.size>40*1024*1024)throw Error('Restore a complete local asset below 40 MiB before backing up this project.');
 const bytes=Buffer.from(blob.data,'base64');if(bytes.length!==blob.size||bytes.toString('base64')!==blob.data)throw Error('The saved project asset has incomplete bytes. Recover its source before exporting.');
 return bytes;
}
function assetReferences(document){
 const ids=new Set();
 function visit(value,depth=0){if(depth>64||!value||typeof value!=='object')return;if(Array.isArray(value)){for(const item of value)visit(item,depth+1);return;}for(const [key,item]of Object.entries(value)){if(typeof item==='string'&&(key==='src'||key==='url'||key==='source'&&value.type==='pattern')){const match=/^idb:\/\/([0-9a-f-]{36})$/i.exec(item);if(match)ids.add(match[1].toLowerCase());}else visit(item,depth+1);}}
 visit(document.pages);visit(document.audioTracks);return ids;
}
async function exportProjectFile({archive,store,id,assetIds,root,target,recovery=new Map()}){
 for(const cleanup of recovery.values())await cleanup();
 if(typeof id!=='string'||!UUID.test(id)||!Array.isArray(assetIds)||assetIds.length>4999||new Set(assetIds).size!==assetIds.length||assetIds.some(id=>typeof id!=='string'||!UUID.test(id)))throw Error('Choose one saved project and its unique local assets before backing up.');
 const design=await store.read('designs',id);if(!design)throw Error('Save this project successfully before exporting its backup.');
 const referenced=assetReferences(design.document);if(referenced.size!==assetIds.length||assetIds.some(id=>!referenced.has(id)))throw Error('The saved project assets changed. Save the project and retry its backup.');
 const directory=path.join(root,'archive-exports',randomUUID()),file=path.join(directory,'project.mqcanvas');
 await fs.mkdir(directory,{recursive:true,mode:0o700});let handle,failure,tail=Promise.resolve(),output=0,input=0,entryCount=0;const handles=new Set();
 const close=async file=>{try{await file.close();}finally{if(file.fd===-1)handles.delete(file);}};
 try{
  handle=await fs.open(file,'wx',0o600);handles.add(handle);
  const zip=new Zip((error,chunk)=>{if(error){failure??=error;return;}output+=chunk.length;if(output>MAX){failure??=Error('Keep the complete project archive within its bounded ZIP32 byte allowance.');return;}tail=tail.then(async()=>{if(failure)throw failure;let offset=0;while(offset<chunk.length){const result=await handle.write(chunk,offset,chunk.length-offset);if(!result.bytesWritten)throw Error('Restore writable storage before saving this backup.');offset+=result.bytesWritten;}});tail.catch(error=>{failure??=error;});});
  const drain=async()=>{await tail;if(failure)throw failure;};
  const account=size=>{if(++entryCount>5002)throw Error('Keep at most 5002 files in one portable project archive.');input+=size;if(input>MAX-ZIP_OVERHEAD_BYTES)throw Error('Keep expanded project files within the ZIP32 allowance, including directory headroom.');};
  const addBytes=async(name,bytes)=>{account(bytes.length);const entry=new ZipPassThrough(name);zip.add(entry);for(let offset=0;offset<bytes.length;offset+=CHUNK){entry.push(bytes.subarray(offset,offset+CHUNK),false);await drain();}entry.push(new Uint8Array(),true);await drain();};
  const sidecar=await archive.exportEntries(design.document,async(source,name,expected)=>{
   account(expected);const entry=new ZipPassThrough(name),hash=createHash('sha256');zip.add(entry);let count=0;
   const sourceFile=await fs.open(source,'r');handles.add(sourceFile);try{const bytes=Buffer.alloc(CHUNK);for(;;){const {bytesRead}=await sourceFile.read(bytes,0,bytes.length,null);if(!bytesRead)break;count+=bytesRead;if(count>expected)throw Error('The retained source changed during backup. Save the project and retry.');const chunk=bytes.subarray(0,bytesRead);hash.update(chunk);entry.push(chunk,false);await drain();}}finally{await close(sourceFile);}
   if(count!==expected)throw Error('The retained source changed during backup. Save the project and retry.');entry.push(new Uint8Array(),true);await drain();return {sha256:hash.digest('hex')};
  },{fileBacked:true});
  delete sidecar.entries;
  const assets=[];
  for(const assetId of assetIds){const asset=await store.read('assets',assetId);if(!asset)throw Error('Recover every local file used by this design before exporting.');if(typeof asset.name!=='string'||asset.name.length>500||typeof asset.mime!=='string'||!/^(image\/(png|jpeg|webp|gif|avif|svg\+xml)|audio\/[a-z0-9.+-]+(;.*)?)$/i.test(asset.mime)||!Number.isFinite(asset.width)||!Number.isFinite(asset.height))throw Error('Restore valid local asset metadata before exporting.');const entry='assets/'+assetId.toLowerCase();await addBytes(entry,blobBytes(asset.blob));assets.push({id:assetId.toLowerCase(),path:entry,name:asset.name,mime:asset.mime,width:asset.width,height:asset.height});}
  const manifest={format:'doory-project',version:sidecar.records.length?2:1,exportedAt:new Date().toISOString(),title:design.title,document:design.document,assets,...(sidecar.records.length?{sidecar}:{})};
  if(design.thumbnail){if(!/^image\/(png|jpeg|webp)$/i.test(design.thumbnail.mime))throw Error('Restore a PNG, JPEG or WebP project thumbnail before exporting.');await addBytes('thumbnail',blobBytes(design.thumbnail));manifest.thumbnail={path:'thumbnail',mime:design.thumbnail.mime};}
  const metadata=Buffer.from(JSON.stringify(manifest));if(metadata.length>MANIFEST_BYTES)throw Error('Keep project metadata below ten MiB before exporting.');await addBytes('project.json',metadata);
  zip.end();await drain();await handle.sync();await close(handle);handle=null;
  await copyAtomicFile(file,target);
 }catch(error){failure=error;}finally{
  try{await tail;}catch(error){failure??=error;}
  const cleanup=async()=>{await recoverAtomicCleanup(failure);for(const file of [...handles])await close(file);if(handles.size)throw Error('Close every owned project backup file before deleting its staging.');await fs.rm(directory,{recursive:true,force:true});recovery.delete(directory);};
  try{await cleanup();}catch(error){recovery.set(directory,cleanup);failure=failure?new AggregateError([failure,error],'Project backup cleanup needs recovery. Retry backup before closing Canvas.'):error;}
 }
 if(failure)throw failure;return {saved:true};
}
module.exports={exportProjectFile};
