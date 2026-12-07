const {isDeepStrictEqual}=require('node:util');
const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {validateCoverageSource}=require('../photo-coverage-source.mjs');
const {readSourceFile}=require('./source-file.cjs');
const NAME='Canvas coverage';
const documentIdentity=rows=>rows.map(({index,name,path,width,height})=>({index,name,path,width,height}));
function reference(record){return validateCoverageSource({version:1,id:record.id,sourceHash:record.sourceHash,checkpointHash:record.checkpointHash,width:record.width,height:record.height});}
function validateCoverageRecord(record){
 if(!record||Object.keys(record).sort().join(',')!=='checkpoint,checkpointHash,createdAt,depth,height,id,kind,name,sourceHash,width'||record.kind!=='coverage'||record.depth!==8||record.name!==NAME||typeof record.checkpoint!=='string'||typeof record.createdAt!=='string'||!Number.isFinite(Date.parse(record.createdAt)))throw Error('Restore the retained eight-bit coverage record and its immutable checkpoint.');
 reference(record);return record;
}
async function verifiedCheckpoint(engine,record){
 validateCoverageRecord(record);
 const root=await fs.realpath(engine.root),file=await fs.realpath(record.checkpoint);
 if(!file.startsWith(root+path.sep)||path.extname(file)!=='.pcraft')throw Error('Restore coverage from its authorized Canvas checkpoint.');
 await readSourceFile(file,{expectedSourceHash:record.checkpointHash});return file;
}
async function temporaryDocument(engine,jobs,open,operation,savedPath){
 const before=await engine.request('session.list');let index,name,released=false,primary;
 const execute=(command,params={})=>engine.request('engine.execute',{command,params});
 const cleanup=async()=>{
  if(await jobs?.skipNativeCleanup()){released=true;return;}
  if(index===undefined&&!released){
   const now=await engine.request('session.list');
   if(JSON.stringify(documentIdentity(now.documents))!==JSON.stringify(documentIdentity(before.documents)))throw Error('Preserve the unreturned temporary coverage document: confirm its exact native owner before cleanup.');
   released=true;
  }
  if(index!==undefined&&!released){
   const now=await engine.request('session.list');
   if(now.documents.length===before.documents.length&&JSON.stringify(documentIdentity(now.documents))===JSON.stringify(documentIdentity(before.documents)))released=true;
   else{
   if(index!==before.documents.length||now.documents.length!==index+1||(now.documents[index]?.name!==name&&(!savedPath||now.documents[index]?.path!==savedPath))||JSON.stringify(documentIdentity(now.documents.slice(0,index)))!==JSON.stringify(documentIdentity(before.documents)))throw Error('Preserve the coverage checkpoint: its temporary native document ownership changed.');
   await engine.request('doc.close',{index});released=true;
   }
  }
  if(before.active!==null&&before.active!==undefined)await execute('document.activate',{document:before.active});
 };
 jobs?.track(cleanup,cleanup);
 try{
  const opened=await open(before);index=opened.index??opened.document;
  const now=await engine.request('session.list');name=now.documents[index]?.name;
  if(index!==before.documents.length||now.documents.length!==index+1||!name)throw Error('Append an owned temporary coverage document without replacing the open photo.');
  if(opened.warnings?.length)throw Error('Restore coverage without native import warnings: '+opened.warnings.join('; '));
  return await operation({index,before,execute});
 }catch(error){primary=error;throw error;}
 finally{
  try{await cleanup();jobs?.forget(cleanup);}
  catch(error){if(!released&&jobs?.active)jobs.active.nativeCleanupFailed=true;const failure=new AggregateError([primary,error].filter(Boolean),'Coverage native cleanup needs recovery. Preserve the checkpoint and retry owned cleanup.');failure.retryCleanup=cleanup;throw failure;}
 }
}
async function inspectCoverageSource(engine,record,{jobs}={}){
 const file=await verifiedCheckpoint(engine,record);
 return temporaryDocument(engine,jobs,()=>engine.request('doc.open',{path:file}),async()=>{
  const info=await engine.request('canvas.coverageInfo');
  if(info.width!==record.width||info.height!==record.height||info.depth!==8||info.channel!==0||info.name!==NAME||info.format!=='Gray8'||info.blankRgb!==true)throw Error('Restore an exact blank RGB8 checkpoint with one retained Gray8 coverage channel.');
  return info;
 });
}
class NativeCoverage{
 constructor({engine,root,store,jobs}){this.session=randomUUID();this.engine=engine;this.root=root;this.store=store;this.jobs=jobs;}
 preparationKey(token){return 'coverage-pending-'+token;}
 validatePreparation(value){
  if(!value||Object.keys(value).filter(key=>key!=='record').sort().join(',')!=='checkpoint,height,kind,nativePid,ownerSession,phase,schema,sourceHash,token,width'||value.schema!==1||value.kind!=='coverage-preparation'||!Number.isSafeInteger(value.nativePid)||value.nativePid<1||typeof value.checkpoint!=='string'||!['preparing','ready'].includes(value.phase))throw Error('Preserve the incomplete coverage ownership receipt and recover it before another selection.');
  validateCoverageSource({version:1,id:value.token,sourceHash:value.sourceHash,checkpointHash:'0'.repeat(64),width:value.width,height:value.height});
  validateCoverageSource({version:1,id:value.ownerSession,sourceHash:value.sourceHash,checkpointHash:'0'.repeat(64),width:1,height:1});
  if(value.checkpoint!==path.join(this.root,'history',value.token+'.pcraft'))throw Error('Keep coverage preparation ownership inside its exact history checkpoint path.');
  if(value.phase==='ready'&&!value.record)throw Error('Restore the complete immutable coverage publication receipt before finishing it.');
  if(value.record){validateCoverageRecord(value.record);if(value.record.id!==value.token||value.record.sourceHash!==value.sourceHash||value.record.width!==value.width||value.record.height!==value.height||value.record.checkpoint!==value.checkpoint)throw Error('Restore matching coverage preparation and immutable record identities.');}
  return value;
 }
 async preparations(){return (await this.store.coveragePreparations()).map(({token,value})=>{this.validatePreparation(value);if(value.token!==token)throw Error('Preserve the mismatched coverage receipt filename and recover its exact preparation owner.');return value;});}
 async prepared(initial){
  const value=this.validatePreparation({schema:1,kind:'coverage-preparation',phase:'preparing',token:initial.id,ownerSession:this.session,nativePid:initial.nativePid,sourceHash:initial.sourceHash,width:initial.width,height:initial.height,checkpoint:initial.checkpoint});
  return value;
 }
 async preparationRecord(value){
  this.validatePreparation(value);const record=await this.store.read('history',value.token);if(!record)return null;validateCoverageRecord(record);
  if(record.id!==value.token||record.sourceHash!==value.sourceHash||record.width!==value.width||record.height!==value.height||record.checkpoint!==value.checkpoint||value.record&&!isDeepStrictEqual(record,value.record))throw Error('Preserve conflicting coverage preparation metadata; recover its exact committed source before finishing.');return record;
 }
 async finishPreparation(value,keep,saved=value){
  this.validatePreparation(value);this.validatePreparation(saved);for(const key of ['token','ownerSession','nativePid','sourceHash','width','height','checkpoint'])if(value[key]!==saved[key])throw Error('Preserve changed coverage preparation ownership until its exact writer is reconciled.');if(value.record&&saved.record&&!isDeepStrictEqual(value.record,saved.record))throw Error('Preserve conflicting immutable coverage publication metadata.');const record=await this.preparationRecord(value);
  if(keep){if(!record)throw Error('Retain only a complete published coverage checkpoint. Recover or discard the incomplete preparation first.');await verifiedCheckpoint(this.engine,record);}
  else{
   if(value.ownerSession!==this.session){let gone=false;try{process.kill(value.nativePid,0);}catch(error){if(error.code==='ESRCH')gone=true;else throw error;}if(!gone)throw Error('Preserve this coverage checkpoint until its previous native worker has exited. A living or reused process ID cannot be adopted as a cleanup owner.');}
   if(record)await this.discard(record);else await this.store.reconcilePublication('history',value.token,null,null,()=>fs.rm(value.checkpoint,{force:true}));
  }
  await this.store.reconcilePublication('state',this.preparationKey(value.token),saved,null,async()=>{});return record;
 }
 async admit({sourceHash,width,height}){
  let count=0,bytes=0;for(const record of await this.store.list('history'))if(record.kind==='coverage'&&record.sourceHash===sourceHash){validateCoverageRecord(record);const allowed=await fs.realpath(path.join(this.root,'history')),file=await fs.realpath(record.checkpoint);if(!file.startsWith(allowed+path.sep))throw Error('Keep retained coverage in its owned history directory before admitting another source.');const stat=await fs.lstat(file);if(!stat.isFile())throw Error('Restore each regular owned coverage checkpoint before admitting another source.');bytes+=stat.size;count++;}
  const reservation=Math.ceil(width/256)*Math.ceil(height/256)*65536+1024*1024;
  if(count>=512||bytes+reservation>128*1024*1024)throw Error('Retained coverage for this original has reached its 512-source or 128 MiB admission budget. Preserve saved work and undo sources before creating another mask.');
  return reservation;
 }
 async capture({sourceHash,width,height},ownership={}){
  if(this.jobs&&!this.jobs.active)return this.jobs.within(()=>this.capture({sourceHash,width,height},ownership));
  const id=randomUUID(),checkpoint=path.join(this.root,'history',id+'.pcraft');
  validateCoverageSource({version:1,id,sourceHash,checkpointHash:'0'.repeat(64),width,height});
  const reservation=await this.admit({sourceHash,width,height});
  const source=await this.engine.request('doc.inspect');
  if(source.width!==width||source.height!==height||typeof source.hasSelection!=='boolean')throw Error('Capture coverage at the exact original canvas dimensions.');
  let candidate,nativeCleanup;
  const rollback=async()=>{if(nativeCleanup)await nativeCleanup();return this.store.reconcilePublication('history',id,candidate??null,null,()=>fs.rm(checkpoint,{force:true}));};
  this.jobs?.track(rollback,rollback);
  try{
   await ownership.prepare?.({id,sourceHash,width,height,checkpoint,nativePid:this.engine.child?.pid},rollback);
   await fs.mkdir(path.dirname(checkpoint),{recursive:true,mode:0o700});
   await temporaryDocument(this.engine,this.jobs,()=>this.engine.request('doc.new',{name:NAME,width,height,mode:'rgb',depth:8,background:'transparent'}),async({index,before,execute})=>{
    if(source.hasSelection){await execute('document.activate',{document:before.active});await execute('select.saveSelection',{document:index,name:NAME});await execute('document.activate',{document:index});}
    else await execute('channel.new',{name:NAME,fill:'black'});
    await execute('channel.target',{channel:'composite'});
    const info=await this.engine.request('canvas.coverageInfo');
    if(info.format!=='Gray8'||info.blankRgb!==true||info.width!==width||info.height!==height)throw Error('Retain only the original scalar coverage plane.');
    const saved=await this.engine.request('doc.save',{path:checkpoint,format:'pcraft'});
    if(saved.warnings?.length)throw Error('The coverage checkpoint reported warnings: '+saved.warnings.join('; '));
   },checkpoint);
   if((await fs.stat(checkpoint)).size>reservation)throw Error('The coverage checkpoint exceeded its pre-admitted scalar tile and metadata budget. Preserve the original and retry recovery.');
   const {sourceHash:checkpointHash}=await readSourceFile(checkpoint,{signal:this.jobs?.signal});
   candidate={kind:'coverage',id,sourceHash,checkpointHash,width,height,depth:8,checkpoint,name:NAME,createdAt:new Date().toISOString()};
   validateCoverageRecord(candidate);this.jobs?.check();
   const publish=()=>this.store.write('history',id,candidate);
   if(this.jobs)await this.jobs.commit(publish);else await publish();
   await ownership.published?.(candidate,rollback);return reference(candidate);
  }catch(error){if(error.retryCleanup)nativeCleanup=error.retryCleanup;if(!this.jobs)try{await rollback();}catch(cleanup){const failure=new AggregateError([error,cleanup],'Coverage publication needs recovery. Preserve its exact owned checkpoint.');failure.retryCleanup=rollback;throw failure;}throw error;}
 }
 async discard(record){validateCoverageRecord(record);const cleanup=()=>this.store.reconcilePublication('history',record.id,record,null,()=>fs.rm(record.checkpoint,{force:true}));try{await cleanup();}catch(error){const failure=Error('Coverage cleanup needs recovery. Preserve the exact retained checkpoint and retry its owned cleanup.',{cause:error});failure.retryCleanup=cleanup;throw failure;}}
 async record(ref,{sourceHash,width,height}){
  validateCoverageSource(ref);
  if(ref.sourceHash!==sourceHash||ref.width!==width||ref.height!==height)throw Error('Use coverage bound to this exact original source and canvas.');
  const record=validateCoverageRecord(await this.store.read('history',ref.id));
  if(record.id!==ref.id||record.sourceHash!==ref.sourceHash||record.checkpointHash!==ref.checkpointHash||record.width!==ref.width||record.height!==ref.height)throw Error('Restore the matching immutable coverage checkpoint.');
  return record;
 }
 async preview(ref,context){const record=await this.record(ref,context),file=await verifiedCheckpoint(this.engine,record);return temporaryDocument(this.engine,this.jobs,()=>this.engine.request('doc.open',{path:file}),()=>this.engine.request('canvas.coveragePreview',{maxSide:2048}));}
 async validate(ref,context){const record=await this.record(ref,context);return inspectCoverageSource(this.engine,record,{jobs:this.jobs});}
 async png(ref,context){
  const record=await this.record(ref,context),file=await verifiedCheckpoint(this.engine,record);
  return temporaryDocument(this.engine,this.jobs,()=>this.engine.request('doc.open',{path:file}),async()=>{await this.engine.request('canvas.coverageInfo');return (await this.engine.request('canvas.alphaPreview',{channel:0})).coverage;});
 }
 async load(ref,context,{crop}={}){
  const record=await this.record(ref,context),file=await verifiedCheckpoint(this.engine,record);
  const target=await this.engine.request('doc.inspect');
  const region=crop||{x:0,y:0,w:record.width,h:record.height};
  if(!['x','y','w','h'].every(k=>Number.isInteger(region[k]))||Math.abs(region.x)>100000||Math.abs(region.y)>100000||region.w<1||region.h<1||region.w>4096||region.h>4096||region.w*region.h>16000000||target.width!==region.w||target.height!==region.h)throw Error('Load coverage using the exact original or cropped canvas frame.');
  return temporaryDocument(this.engine,this.jobs,()=>this.engine.request('doc.open',{path:file}),async({index,before,execute})=>{
   const info=await this.engine.request('canvas.coverageInfo');
   if(info.width!==record.width||info.height!==record.height)throw Error('Restore coverage at its retained original dimensions.');
   if(crop)await execute('image.crop',{x:region.x,y:region.y,width:region.w,height:region.h,deleteCroppedPixels:true});
   await execute('document.activate',{document:before.active});
   return execute('select.loadSelection',{document:index,channel:0,operation:'replace'});
  });
 }
}
module.exports={NativeCoverage,validateCoverageRecord,inspectCoverageSource};
