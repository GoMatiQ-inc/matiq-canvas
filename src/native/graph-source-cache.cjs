const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const {readSourceFile,retainSourceBytes,readRetainedCheckpoint,SOURCE_LIMIT}=require('./source-file.cjs');
const {projectNativeRefs}=require('../project-native-refs.mjs');
const CACHE_RESULT_BYTES=32*1024*1024;
function clonePreview(value){
 if(Array.isArray(value))return value.map(clonePreview);
 if(!value||typeof value!=='object')return value;
 const prototype=Object.getPrototypeOf(value);
 if(prototype!==null&&prototype!==Object.prototype)throw Error('Cache only plain native preview data with its original dictionary prototypes.');
 const copy=Object.create(prototype);
 for(const key of Object.keys(value))Object.defineProperty(copy,key,{value:clonePreview(value[key]),enumerable:true,writable:true,configurable:true});
 return copy;
}
class GraphSourceCache{
 constructor({engine,root,store,jobs}){this.engine=engine;this.root=root;this.store=store;this.jobs=jobs;this.result=null;this.stats={sourceHits:0,sourceMisses:0,previewHits:0};}
 async bindRoot(){
  const canonical=await fs.realpath(this.root),stat=await fs.stat(canonical,{bigint:true});
  if(!stat.isDirectory())throw Error('Restore the retained Photo store directory before caching its sources.');
  if(this.rootIdentity&&(this.rootIdentity.path!==canonical||this.rootIdentity.dev!==stat.dev||this.rootIdentity.ino!==stat.ino))throw Error('Restore the original retained Photo store namespace before using its cache.');
  this.rootIdentity={path:canonical,dev:stat.dev,ino:stat.ino};return canonical;
 }
 async ensureSource(file,bytes,expected){
  const root=await this.bindRoot(),folder=path.join(root,'originals'),name=path.basename(file);
  if(path.dirname(path.resolve(file))!==path.join(path.resolve(this.root),'originals')||name!==expected+'.'+path.extname(name).slice(1)||!['png','jpeg','webp','bmp'].includes(path.extname(name).slice(1))||createHash('sha256').update(bytes).digest('hex')!==expected)throw Error('Retain the exact content-addressed embedded Photo source.');
  let parent;try{parent=await fs.lstat(folder,{bigint:true});}catch(error){if(error.code!=='ENOENT')throw error;await fs.mkdir(folder,{mode:0o700});parent=await fs.lstat(folder,{bigint:true});}
  if(!parent.isDirectory()||parent.isSymbolicLink()||await fs.realpath(folder)!==folder)throw Error('Restore the regular owned originals directory before retaining Photo bytes.');
  const target=path.join(folder,name),verify=async()=>{
   await this.bindRoot();const now=await fs.lstat(folder,{bigint:true});
   if(!now.isDirectory()||now.isSymbolicLink()||now.dev!==parent.dev||now.ino!==parent.ino)throw Error('Preserve source bytes until their owned originals directory is restored.');
   const stat=await fs.lstat(target);if(!stat.isFile()||stat.isSymbolicLink())throw Error('Restore a regular immutable embedded original before previewing.');
   await this.hash(target,expected);
  };
  try{await verify();return {reused:true};}catch(error){if(error.code!=='ENOENT')throw error;}
  try{await retainSourceBytes(bytes,{target,expectedSourceHash:expected,signal:this.jobs?.signal});}
  catch(error){if(error.code!=='EEXIST'||error.retryCleanup)throw error;}
  await verify();return {reused:false};
 }
 async hash(file,expected,checkpoint=false){
  const canonicalRoot=await this.bindRoot(),canonical=await fs.realpath(file);
  if(!canonical.startsWith(canonicalRoot+path.sep))throw Error('Restore cached Photo inputs inside their retained native store.');
  const stat=await fs.stat(canonical);
  if(!stat.isFile())throw Error('Restore a regular retained Photo source before using its cache.');
  // Cache admission never imposes a new size limit on an otherwise valid native document.
  if(!checkpoint&&stat.size>SOURCE_LIMIT)return null;
  return (await (checkpoint?readRetainedCheckpoint(canonical,{root:this.root,expectedSourceHash:expected,signal:this.jobs?.signal}):readSourceFile(canonical,{expectedSourceHash:expected,signal:this.jobs?.signal}))).sourceHash;
 }
 async sourceKey(file,{sourceHash,imported}){
  if(!/^[a-f0-9]{64}$/.test(sourceHash))throw Error('Bind cached source pixels to their exact original SHA-256 identity.');
  if(imported&&imported.checkpointHash===undefined)return null;
  const expected=imported?imported.checkpointHash:sourceHash;
  if(!/^[a-f0-9]{64}$/.test(expected))throw Error('Restore the original durable import checkpoint witness before caching its pixels.');
  const digest=await this.hash(file,expected,!!imported);if(digest===null)return null;
  return createHash('sha256').update(JSON.stringify([this.jobs?.generation??0,file,digest,{sourceHash,imported}])).digest('hex');
 }
 async clone(key){
  if(!key){this.result=null;await this.engine.request('canvas.sourceCache',{action:'clear'});this.stats.sourceMisses++;return null;}
  const result=await this.engine.request('canvas.sourceCache',{action:'clone',key});
  if(!result.cached){this.result=null;this.stats.sourceMisses++;return null;}
  this.stats.sourceHits++;return result;
 }
 async retain(key){if(key)return this.engine.request('canvas.sourceCache',{action:'retain',key});}
 async previewKey(graph,sourceKey,id,resources){
  if(!sourceKey)return null;
  const hash=createHash('sha256').update(JSON.stringify([sourceKey,id,this.engine.renderMode,resources,graph])),seen=new Set();
  for(const {kind,ref}of projectNativeRefs({canvasPhoto:{graph}})){
   const key=kind+':'+ref.id;if(seen.has(key))continue;seen.add(key);
   const record=await this.store.read(kind,ref.id);if(!record)throw Error('Restore every retained cache resource record before previewing.');
   hash.update(JSON.stringify([key,record]));
   for(const file of [...new Set([record.original,record.checkpoint].filter(Boolean))]){
    const digest=await this.hash(file,file===record.original?record.sourceHash:record.checkpointHash,file===record.checkpoint);
    if(digest===null)return null;hash.update(digest);
   }
  }
  return hash.digest('hex');
 }
 get(key){
  this.jobs?.check();
  if(this.jobs?.native?.failure||this.jobs?.native?.cleanupPending)return null;
  if(!key||this.result?.key!==key){this.result=null;return null;}
  this.stats.previewHits++;return clonePreview(this.result.value);
 }
 put(key,value){
  if(!key)return;
  const json=JSON.stringify(value);
  // UTF-16 strings and the caller's copy are charged separately from native source storage.
  if(json.length*2>CACHE_RESULT_BYTES){this.result=null;return;}
  this.result={key,value:clonePreview(value)};
 }
 async clear(){this.result=null;return this.engine.request('canvas.sourceCache',{action:'clear'});}
}
module.exports={GraphSourceCache};
