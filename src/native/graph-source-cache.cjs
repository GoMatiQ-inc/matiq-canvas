const {NativeFiles}=require('./files.cjs');
const {withDeferredSourceOpen}=require('./deferred-source-open.cjs');
const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const {readOriginalSourceFile,retainSourceBytes,readRetainedCheckpoint,ORIGINAL_FILE_LIMIT}=require('./source-file.cjs');
const {projectNativeRefs}=require('../project-native-refs.mjs');
const CACHE_RESULT_BYTES=32*1024*1024;
const HASH_ENTRIES=64;
const signature=stat=>Object.fromEntries(['dev','ino','size','mtimeNs','ctimeNs'].map(key=>[key,stat[key].toString()]));
const sameSignature=(a,b)=>!!a&&['dev','ino','size','mtimeNs','ctimeNs'].every(key=>a[key]===b[key]);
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
 constructor({engine,root,store,jobs}){this.engine=engine;this.root=root;this.store=store;this.jobs=jobs;this.result=null;this.witnesses=new Map();this.openWitness=null;this.stats={sourceHits:0,sourceMisses:0,previewHits:0,hashHits:0,hashReads:0};}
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
 async namespace(file){
  const root=await this.bindRoot(),requested=path.resolve(file),named=await fs.lstat(requested,{bigint:true}),canonical=await fs.realpath(requested);
  if(!named.isFile()||named.isSymbolicLink()||!canonical.startsWith(root+path.sep))throw Error('Restore a regular retained source inside its original native store.');
  const parentPath=path.dirname(canonical),parent=await fs.lstat(parentPath,{bigint:true});
  if(!parent.isDirectory()||parent.isSymbolicLink()||await fs.realpath(parentPath)!==parentPath)throw Error('Restore the owned source parent before reusing its digest.');
  return {requested,canonical,parent:{path:parentPath,dev:parent.dev.toString(),ino:parent.ino.toString()},identity:signature(named)};
 }
 async hash(file,expected,checkpoint=false){
  const generation=this.jobs?.generation??0;const check=()=>{this.jobs?.check();if((this.jobs?.generation??0)!==generation)throw Error('Discard source verification from a replaced native generation.');};check();const scope=await this.namespace(file);check();
  if(!checkpoint&&BigInt(scope.identity.size)>BigInt(ORIGINAL_FILE_LIMIT))return null;
  const eligible=['linux','darwin'].includes(process.platform)&&/^[a-f0-9]{64}$/.test(expected||''),key=JSON.stringify([this.jobs?.generation??0,scope.requested,expected,checkpoint]);
  const previous=this.witnesses.get(key),same=previous&&previous.canonical===scope.canonical&&JSON.stringify(previous.parent)===JSON.stringify(scope.parent)&&sameSignature(previous.identity,scope.identity);
  if(eligible&&same){check();this.witnesses.delete(key);this.witnesses.set(key,previous);this.stats.hashHits++;return previous.digest;}
  this.witnesses.delete(key);let verified;
  const options={expectedSourceHash:expected,signal:this.jobs?.signal,onVerified:identity=>{verified=signature(identity);}};
  const result=await (checkpoint?readRetainedCheckpoint(scope.canonical,{root:this.root,...options}):readOriginalSourceFile(scope.canonical,options));
  this.stats.hashReads++;
  check();const after=await this.namespace(file);
  if(!sameSignature(verified,scope.identity)||!sameSignature(verified,after.identity)||after.canonical!==scope.canonical||JSON.stringify(after.parent)!==JSON.stringify(scope.parent))throw Error('Preserve the source: its exact file or parent changed while hashing.');
  check();if(eligible){
   this.witnesses.set(key,{...after,digest:result.sourceHash});
   if(this.witnesses.size>HASH_ENTRIES)this.witnesses.delete(this.witnesses.keys().next().value);
  }return result.sourceHash;
 }

 async verifyOriginalRole(record){
  if(record.originalRole===undefined)return;
  if(record.originalRole!=='checkpoint'||!this.jobs)throw Error('Restore an explicit supported internal original role before source reuse.');
  await this.hash(record.original,record.sourceHash,true);
  const key=JSON.stringify([this.jobs.generation,path.resolve(record.original),record.sourceHash,true]),memo=this.witnesses.get(key),frame=JSON.stringify([record.width,record.height,record.depth,record.workingProfile,record.checkpointHash]);
  if(memo?.originalFrame===frame)return;
  this.originalFiles||=new NativeFiles({engine:this.engine,root:this.root,store:this.store,jobs:this.jobs});
  await this.originalFiles.verifyOriginalCheckpoint(record);
  if(memo)this.witnesses.set(key,{...memo,originalFrame:frame});
 }
 async sourceKey(file,{sourceHash,imported}){
  if(!/^[a-f0-9]{64}$/.test(sourceHash))throw Error('Bind cached source pixels to their exact original SHA-256 identity.');
  if(imported)await this.verifyOriginalRole(imported);
  if(imported&&imported.checkpointHash===undefined)return null;
  const expected=imported?imported.checkpointHash:sourceHash;
  if(!/^[a-f0-9]{64}$/.test(expected))throw Error('Restore the original durable import checkpoint witness before caching its pixels.');
  const digest=await this.hash(file,expected,!!imported);if(digest===null)return null;
  if(imported&&(Math.max(imported.width,imported.height)>4096||imported.width*imported.height>16000000)){
   if(!this.jobs){this.openWitness=null;return null;}
   if(![imported.width,imported.height].every(value=>Number.isSafeInteger(value)&&value>0&&value<=12000)||imported.width*imported.height>24000000)throw Error('Keep retained source reuse within the verified 24 megapixel native canvas.');
   await this.engine.request('session.list');
   const scratch=this.jobs.native?.scratchOwner;
   if(!scratch?.configured||scratch.jobs!==this.jobs||scratch.native!==this.jobs.native||this.jobs.native.failure||this.jobs.native.cleanupPending)throw Error('Recover the exact owned Photo worker before reusing this full-sized source.');
   scratch.checkWorker();
   const health=await this.engine.request('canvas.ownedScratchStatus');
   if(health?.configured!==true||health.healthy!==true)throw Error('Restore healthy bounded native storage before reusing this full-sized source.');
  }
  const key=createHash('sha256').update(JSON.stringify([this.jobs?.generation??0,file,digest,{sourceHash,imported}])).digest('hex');
  const memo=this.witnesses.get(JSON.stringify([this.jobs?.generation??0,path.resolve(file),expected,!!imported]));
  this.openWitness=memo?{key,generation:this.jobs?.generation??0,path:memo.canonical,identity:memo.identity}:null;return key;
 }
 async open(key,file){
  const witness=this.openWitness;
  if(this.jobs&&path.extname(file).toLowerCase()==='.pcraft'){
   const open=identity=>withDeferredSourceOpen({root:this.root,engine:this.engine,jobs:this.jobs},{sourcePath:file,identity:{version:1,...identity}},async value=>value);
   if(witness?.key===key&&witness.generation===this.jobs.generation){await this.namespace(file);return open(witness.identity);}
   let opened;await readRetainedCheckpoint(file,{root:this.root,signal:this.jobs.signal,onVerified:async stat=>{opened=await open(signature(stat));}});return opened;
  }
  if(witness?.key===key&&witness.generation===(this.jobs?.generation??0))return this.engine.request('canvas.openRetainedSource',{path:witness.path,identity:{version:1,...witness.identity}});
  return this.engine.request('doc.open',{path:file});
 }
 workingKey(sourceKey,{profile,depth,intent,bpc}){
  if(!['srgb','display-p3','adobe-rgb-compat','prophoto-compat'].includes(profile)||![8,16,32].includes(depth)||!['perceptual','relative','saturation','absolute'].includes(intent)||typeof bpc!=='boolean')throw Error('Choose a complete native working profile, depth, intent and black point setting before source reuse.');
  if(sourceKey===null)return null;
  if(!/^[a-f0-9]{64}$/.test(sourceKey||''))throw Error('Verify the immutable original before retaining a working-source prefix.');
  return createHash('sha256').update(JSON.stringify(['canvas-working-source-v1',sourceKey,profile,depth,intent,bpc])).digest('hex');
 }
 async clone(key){
  if(!key){await this.engine.request('canvas.sourceCache',{action:'clear'});this.stats.sourceMisses++;return null;}
  const result=await this.engine.request('canvas.sourceCache',{action:'clone',key});
  if(!result.cached){this.stats.sourceMisses++;return null;}
  this.stats.sourceHits++;return result;
 }
 async retain(key){if(key)return this.engine.request('canvas.sourceCache',{action:'retain',key});}
 async previewKey(graph,sourceKey,id,resources){
  if(!sourceKey)return null;
  const hash=createHash('sha256').update(JSON.stringify([sourceKey,id,this.engine.renderMode,resources,graph])),seen=new Set();
  for(const {kind,ref}of projectNativeRefs({canvasPhoto:{graph}})){
   const key=kind+':'+ref.id;if(seen.has(key))continue;seen.add(key);
   const record=await this.store.read(kind,ref.id);if(!record)throw Error('Restore every retained cache resource record before previewing.');
   hash.update(JSON.stringify([key,record]));if(record.originalRole!==undefined){if(kind!=='imports')throw Error('Keep the checkpoint original role on import records only.');await this.verifyOriginalRole(record);}
   for(const file of [...new Set([record.original,record.checkpoint].filter(Boolean))]){
    const digest=await this.hash(file,file===record.original?record.sourceHash:record.checkpointHash,file===record.checkpoint||file===record.original&&record.originalRole==='checkpoint');
    if(digest===null)return null;hash.update(digest);
   }
  }
  return hash.digest('hex');
 }
 async get(key){
  this.jobs?.check();
  if(this.jobs?.native?.failure||this.jobs?.native?.cleanupPending)return null;
  if(!key||this.result?.key!==key){this.result=null;return null;}
  try{const health=await this.engine.request('canvas.sourceCache',{action:'health'});if(health?.healthy!==true)throw Error('Confirm native source cache health before returning retained preview pixels.');this.jobs?.check();}
  catch(error){this.result=null;throw error;}
  this.stats.previewHits++;return clonePreview(this.result.value);
 }
 put(key,value){
  if(!key)return;
  const json=JSON.stringify(value);
  // UTF-16 strings and the caller's copy are charged separately from native source storage.
  if(json.length*2>CACHE_RESULT_BYTES){this.result=null;return;}
  this.result={key,value:clonePreview(value)};
 }
 async clear(){this.result=null;this.witnesses.clear();this.openWitness=null;return this.engine.request('canvas.sourceCache',{action:'clear'});}
}
module.exports={GraphSourceCache};
