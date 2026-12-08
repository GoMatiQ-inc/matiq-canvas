const {historyMaskRecord}=require('../photo-history-mask.mjs');
const {lensDepthReference,lensDepthRecord}=require('../photo-lens-depth-source.mjs');
const {inspectLensDepthSource}=require('./lens-depth-sources.cjs');
const {inspectAdjustmentMaskSource,validateAdjustmentMaskTree}=require('./adjustment-masks.cjs');
const {adjustmentMaskReference,adjustmentMaskRecord}=require('../photo-adjustment-mask-source.mjs');
const {validateCoverageSource}=require('../photo-coverage-source.mjs');
const {validateCoverageRecord,inspectCoverageSource}=require('./coverage.cjs');
const {sourceFrame,previewGeometry}=require('./preview-geometry.cjs');
const {validateSubtreeFilters,inspectSubtreeFilters}=require('./subtree-filters.cjs');
const {subtreeMetadata,subtreeReference}=require('../photo-subtree-copy.mjs');
const {pdfImportMetadata}=require('../photo-pdf-import.mjs');
const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {projectNativeRefs,coverageGraphBindings,adjustmentMaskGraphBindings,lensDepthGraphBindings,remapProjectNative}=require('../project-native-refs.mjs');
const {transferArchiveStage}=require('./project-stage-transfer.cjs');
const {readSourceFile,readRetainedOriginal,readRetainedCheckpoint,ORIGINAL_FILE_LIMIT}=require('./source-file.cjs');
const {readHistoryCheckpoint,recoverHistoryReads}=require('./history-checkpoint.cjs');
const {nativeLayers,NativeFiles,fileDocumentOwner,confirmFileDocument,closeFileDocument}=require('./files.cjs');
const {NativeFonts,bundledFamilies}=require('./fonts.cjs');
const {photoFontAssets}=require('../photo-fonts.mjs');
const {readSavedPaths,restoreImportedClipping}=require('./saved-paths.cjs');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const {LEGACY_NATIVE_BYTES:LIMIT,FILE_NATIVE_BYTES}=require('./project-limits.cjs');
const HASH=/^[a-f0-9]{64}$/;
const WORKING_PROFILES=new Set(['srgb','display-p3','adobe-rgb-compat','prophoto-compat']);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const documentIdentity=rows=>rows.map(({index,identity,name,path,width,height})=>({index,identity,name,path,width,height}));
const fields=['schema','kind','id','name','createdAt','width','height','depth','workingProfile','sourceHash','originalRole','layers','maskLayers','maskCheckpointHash','layerStates','warnings','acceptedWarnings','scope','targetKey','crop','rawDecode','pdfImport','checkpointHash','contextHash','copyMetadata','previewGeometry','source','sourceOrigin'];
async function coverageAssociations(document,readImport){
 const identities=new Map();
 for(const {ref,graph}of [...coverageGraphBindings(document),...adjustmentMaskGraphBindings(document),...lensDepthGraphBindings(document)]){
  let expected=identities.get(graph);if(!expected){
   if(graph.nativeSource!==undefined){const source=graph.nativeSource,record=source&&await readImport(source.id);if(!record||!HASH.test(record.sourceHash)||record.sourceHash!==source.sourceHash)throw Error('Restore the original import bound to this coverage graph before backing up or opening it.');
    if(record.rawDecode&&(Object.keys(record.rawDecode).sort().join(',')!=='demosaic,stage'||!['sensor','preview'].includes(record.rawDecode.stage)||!['ahd','mhc','bilinear'].includes(record.rawDecode.demosaic)))throw Error('Restore the original RAW decoder identity for this coverage graph.');
    expected={sourceHash:record.rawDecode?.stage==='preview'?hash(record.sourceHash+'\0raw-preview'):record.rawDecode&&record.rawDecode.demosaic!=='ahd'?hash(record.sourceHash+'\0demosaic:'+record.rawDecode.demosaic):record.sourceHash,width:record.width,height:record.height};
   }else{if(typeof graph.source!=='string'||!/^data:image\/(png|jpeg|webp|bmp);base64,/.test(graph.source)||graph.source.length>56*1024*1024)throw Error('Restore the embedded original bound to this coverage graph.');const bytes=Buffer.from(graph.source.slice(graph.source.indexOf(',')+1),'base64');expected={sourceHash:hash(bytes)};if(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))){expected.width=bytes.readUInt32BE(16);expected.height=bytes.readUInt32BE(20);}}
   identities.set(graph,expected);
  }
  if(ref.sourceHash!==expected.sourceHash||ref.role!=='lens-depth'&&expected.width!==undefined&&(ref.width!==expected.width||ref.height!==expected.height))throw Error('Restore coverage for its enclosing graph original source and canvas before backing up or publishing the project.');
 }
}
function references(document){const refs=projectNativeRefs(document),unique=new Map();for(const {kind,ref}of refs){if(typeof ref.id!=='string'||!UUID.test(ref.id))throw Error('Restore a valid retained Photo source identity before backing up this project.');const key=kind+':'+ref.id;unique.set(key,{kind,id:ref.id});}if(unique.size>512)throw Error('Keep at most 512 native sources in one project backup.');return [...unique.values()];}
class NativeProjectArchive{
 constructor({engine,root,store,fontRoot,jobs}){this.jobs=jobs;this.fileAccess=new NativeFiles({engine,root,store,fontRoot,jobs});this.historyReads=new Set();this.engine=engine;this.root=root;this.store=store;this.pending=new Map();this.fonts=new NativeFonts({engine,root,resources:fontRoot});}
 originalRole(kind,record){
  if(record.originalRole!==undefined&&(kind!=='imports'||record.originalRole!=='checkpoint'||!HASH.test(record.checkpointHash)))throw Error('Keep an explicit checkpoint original role only on a hash-bound native import.');return record.originalRole==='checkpoint';
 }
 dimensions(kind,record,fileBacked,verifiedFrames){
  const large=record.width>4096||record.height>4096||record.kind==='coverage'&&record.width*record.height>16000000,frame=verifiedFrames?.get(record.sourceHash),coverage=kind==='history'&&record.kind==='coverage'&&frame?.width===record.width&&frame?.height===record.height;
  if(!Number.isSafeInteger(record.width)||!Number.isSafeInteger(record.height)||record.width<1||record.height<1||large&&!(fileBacked&&record.width<=12000&&record.height<=12000&&record.width*record.height<=24000000&&(coverage||kind==='imports'&&HASH.test(record.checkpointHash)&&record.previewGeometry)))throw Error('Restore supported native source dimensions; large originals require a file-backed import with exact checkpoint and display witnesses.');
  return large;
 }
 async inspectLargeImport(record,original,checkpoint){
  if(!this.jobs)throw Error('Validate large portable originals through the isolated owned scratch worker.');
  const inspect=async(open,sourceOpen=false)=>{
   const before=await this.engine.request('session.list'),owner=fileDocumentOwner(this.engine,before);let error;
   try{const opened=await open();await confirmFileDocument(this.engine,owner,opened);if(opened.warnings?.length&&!(sourceOpen&&record.acceptedWarnings&&opened.warnings.every(warning=>record.warnings?.includes(warning))))throw Error('Review archived native source warnings before restoring its large image.');const info=await this.engine.request('doc.inspect');sourceFrame(info.width,info.height,info.sourceBounds);if(opened.width!==record.width||opened.height!==record.height)throw Error('The archived original and checkpoint do not match their declared large-source frame.');return info;}
   catch(failure){error=failure;throw failure;}finally{try{if(!await this.jobs.skipNativeCleanup())await closeFileDocument(this.engine,owner,error);}catch(cleanup){if(this.jobs.active)this.jobs.active.nativeCleanupFailed=true;throw cleanup;}}
  };
  const ext=path.extname(original).toLowerCase();if(!['.png','.psd','.pcraft'].includes(ext))throw Error('Keep unqualified large original formats in their existing bounded workflow.');
  if(record.originalRole!=='checkpoint')await readRetainedOriginal(original,{root:this.root,expectedSourceHash:record.sourceHash,signal:this.jobs.signal,onVerified:async stat=>{
   if(ext==='.pcraft')await inspect(()=>this.fileAccess.openCheckpoint(original,record.sourceHash),true);
   else await inspect(()=>this.engine.request('canvas.openOwnedOriginal',{path:original,identity:{version:1,...Object.fromEntries(['dev','ino','size','mtimeNs','ctimeNs'].map(key=>[key,String(stat[key])]))}}),true);
  }});
  const info=await inspect(()=>this.fileAccess.openCheckpoint(checkpoint,record.checkpointHash));if(info.depth!==record.depth)throw Error('The archived large checkpoint depth does not match its retained metadata.');
 }
 async export(document){return this.exportEntries(document,async source=>{const bytes=await fs.readFile(source);return {sha256:hash(bytes),encoded:bytes.toString('base64')};});}
 async exportEntries(document,writeEntry,{fileBacked=false}={}){
  if(this.jobs&&!this.jobs.active)return this.jobs.within(()=>this.exportEntries(document,writeEntry,{fileBacked}));await recoverHistoryReads(this.historyReads);
  const limit=fileBacked?FILE_NATIVE_BYTES:LIMIT;
  const records=[],entries={},sources=references(document).sort((a,b)=>Number(b.kind==='imports')-Number(a.kind==='imports')),retained=new Map(),verifiedFrames=new Map();let total=0;
  for(const {kind,id}of sources){const stored=await this.store.read(kind,id);if(!stored)throw Error('The project is missing a retained '+kind+' source. Preserve its original device data before exporting.');if(stored.kind==='coverage')validateCoverageRecord(stored);if(stored.kind==='subtree'){subtreeMetadata(stored.copyMetadata);validateSubtreeFilters(stored);}else if(stored.filterStates!==undefined)throw Error('Keep copied filter descriptors on immutable subtree sources only.');if(stored.kind==='coverage')for(const item of projectNativeRefs(document))if(item.kind===kind&&item.ref.id===id){validateCoverageSource(item.ref);if(item.ref.sourceHash!==stored.sourceHash||item.ref.checkpointHash!==stored.checkpointHash||item.ref.width!==stored.width||item.ref.height!==stored.height)throw Error('Restore matching immutable coverage metadata before opening its native checkpoint.');}for(const item of projectNativeRefs(document))if(item.kind===kind&&item.ref.id===id&&item.ref.version===1&&item.ref.member!==undefined)adjustmentMaskRecord(item.ref,stored);for(const item of projectNativeRefs(document))if(item.kind===kind&&item.ref.id===id&&item.ref.role==='lens-depth')lensDepthRecord(item.ref,stored);retained.set(kind+':'+id,stored);}
  await coverageAssociations(document,id=>retained.get('imports:'+id));
  for(const {kind,id}of sources){
   const stored=retained.get(kind+':'+id),checkpointOriginal=this.originalRole(kind,stored);if(checkpointOriginal){if(!fileBacked&&(await fs.stat(stored.original)).size>LIMIT)throw Error('Use file-backed backup for retained sources above the legacy 128 MiB allowance.');await this.fileAccess.verifyOriginalCheckpoint(stored);}
   const large=this.dimensions(kind,stored,fileBacked,verifiedFrames);if(kind==='imports'&&(large||fileBacked&&[...retained.values()].some(row=>row.kind==='coverage'&&row.sourceHash===stored.sourceHash&&(row.width>4096||row.height>4096||row.width*row.height>16000000)))){if(!projectNativeRefs(document).some(item=>item.kind==='imports'&&item.ref.id===id&&item.ref.sourceHash===stored.sourceHash))throw Error('Bind this large portable import to its declared nativeSource.');await this.inspectLargeImport(stored,stored.original,stored.checkpoint);verifiedFrames.set(stored.sourceHash,{width:stored.width,height:stored.height});}
   if(stored.maskLayers!==undefined||stored.maskCheckpointHash!==undefined){if(kind!=='history')throw Error('Keep mask-source member witnesses on captured history records only.');historyMaskRecord(stored);}
   if(stored.workingProfile!==undefined&&(kind!=='imports'||stored.workingProfile!==null&&!WORKING_PROFILES.has(stored.workingProfile)))throw Error('Restore a supported import working profile before exporting its native witness.');
   if(kind==='imports'&&stored.checkpointHash!==undefined&&!HASH.test(stored.checkpointHash))throw Error('Restore a valid saved import checkpoint hash before backing up.');
   if(stored.previewGeometry!==undefined){if(kind!=='imports')throw Error('Retain display preview geometry only with its original import.');previewGeometry(stored.previewGeometry,stored.width,stored.height);}
   const record=Object.fromEntries(fields.filter(key=>stored[key]!==undefined).map(key=>[key,stored[key]])),files={};
   if(stored.kind==='subtree'){await inspectSubtreeFilters(this.engine,stored);for(const item of projectNativeRefs(document))if(item.kind===kind&&item.ref.id===id&&item.ref.member!==undefined)await inspectAdjustmentMaskSource(this.engine,stored,item.ref);}
   if(stored.kind==='coverage')await inspectCoverageSource(this.engine,stored,{store:this.store,jobs:this.jobs,pending:this.historyReads});
   if(stored.kind==='lens-depth')await inspectLensDepthSource(this.engine,stored,{root:this.root});
   for(const role of kind==='imports'?['original','checkpoint']:['checkpoint']){
    const source=stored[role],expected=kind==='imports'?path.join(this.root,'imports',id):path.join(this.root,'history');
    if(typeof source!=='string'||!path.resolve(source).startsWith(path.resolve(expected)+path.sep))throw Error('The retained Photo file is outside its owned storage. Preserve the project and recover its source.');
    const real=await fs.realpath(source),base=await fs.realpath(expected);if(!real.startsWith(base+path.sep))throw Error('The retained Photo source resolves outside its owned storage.');
    const stat=await fs.stat(real);total+=stat.size;if(!stat.isFile()||total>limit)throw Error(fileBacked?'Keep file-backed native project sources within the charged ZIP32 byte allowance; preserve larger originals separately.':'The retained Photo files exceed the current 128 MiB project backup limit. Use the desktop file-backed backup command.');
    const extension=role==='original'?path.extname(real):'.pcraft',entry='native/'+kind+'/'+id+'/'+role+extension;
    let result;const options={expectedSourceHash:role==='original'?stored.sourceHash:stored.checkpointHash,signal:this.jobs?.signal,onVerified:async()=>{result=await writeEntry(real,entry,stat.size);}};if(role==='original')await (checkpointOriginal?readRetainedCheckpoint(real,{root:this.root,...options}):fileBacked?readRetainedOriginal(real,{root:this.root,...options}):readSourceFile(real,options));else if(kind==='history')await readHistoryCheckpoint({root:this.root,store:this.store,id,jobs:this.jobs,pending:this.historyReads},real,options);else await readRetainedCheckpoint(real,{root:this.root,...options});if(!result||!HASH.test(result.sha256))throw Error('Verify each retained native archive file before completing the backup.');
    if(role==='checkpoint'&&stored.maskLayers!==undefined&&result.sha256!==stored.maskCheckpointHash)throw Error('The mask-history checkpoint changed after its original native member capture.');
    files[role]={path:entry,sha256:result.sha256};if(result.encoded!==undefined)entries[entry]=result.encoded;
   }
   if(stored.kind==='subtree'){subtreeMetadata(stored.copyMetadata);validateSubtreeFilters(stored);if(!HASH.test(stored.contextHash)||files.checkpoint.sha256!==stored.checkpointHash)throw Error('Restore the content-bound subtree checkpoint before backing it up.');}
   if(['coverage','lens-depth'].includes(stored.kind)&&files.checkpoint.sha256!==stored.checkpointHash)throw Error('Restore the immutable coverage checkpoint bytes before backing up this project.');
   if(kind==='imports'&&stored.checkpointHash!==undefined&&files.checkpoint.sha256!==stored.checkpointHash)throw Error('The retained import checkpoint no longer matches its saved hash. Preserve its source and recover its backup.');
   if(kind==='imports'&&files.original.sha256!==stored.sourceHash)throw Error('The retained original no longer matches its saved hash. Preserve the original and recover its backup.');
   for(const item of projectNativeRefs(document))if(item.kind===kind&&item.ref.id===id&&item.ref.checkpointHash!==undefined){if(item.ref.role==='lens-depth'){lensDepthRecord(item.ref,stored);continue;}if(record.kind==='coverage'){validateCoverageSource(item.ref);if(item.ref.sourceHash!==record.sourceHash||item.ref.checkpointHash!==record.checkpointHash||item.ref.width!==record.width||item.ref.height!==record.height)throw Error('Restore matching immutable coverage references before exporting this project.');continue;}(item.ref.version===1?adjustmentMaskReference:subtreeReference)(item.ref);if(item.ref.version===1)adjustmentMaskRecord(item.ref,record);if(record.kind!=='subtree'||item.ref.sourceHash!==record.sourceHash||item.ref.checkpointHash!==record.checkpointHash||item.ref.contextHash!==record.contextHash)throw Error('Restore matching immutable subtree references before exporting this project.');}
   records.push({kind,id,record,files});
  }
  return {schema:1,records,entries};
 }
 async restore(document,bundle){
  if(!bundle?.entries||typeof bundle.entries!=='object')throw Error('This project backup is missing its retained native Photo files.');
  return this.restoreEntries(document,bundle,{names:Object.keys(bundle.entries),async copy(file,target,remaining){
   const encoded=bundle.entries[file.path];if(typeof encoded!=='string'||encoded.length>Math.ceil(LIMIT/3)*4)throw Error('This project backup is missing a bounded native source file.');
   const bytes=Buffer.from(encoded,'base64');if(bytes.length>remaining||bytes.toString('base64')!==encoded)throw Error('This project backup has incomplete or changed native source bytes.');
   await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});const handle=await fs.open(target,'wx',0o600);let failure;
   const close=async()=>{if(handle.fd!==-1)await handle.close();};
   try{await handle.writeFile(bytes);await handle.sync();}catch(error){failure=error;}
   try{await close();}catch(error){const problem=new AggregateError([failure,error].filter(Boolean),'Legacy archive output cleanup needs recovery before removing its staged file.');problem.retryCleanup=close;throw problem;}
   if(failure)throw failure;return {bytes:bytes.length,sha256:hash(bytes)};
  }});
 }
 async restoreEntries(document,bundle,source){
  if(this.jobs&&!this.jobs.active)return this.jobs.within(()=>this.restoreEntries(document,bundle,source));await recoverHistoryReads(this.historyReads);
  const limit=source?.fileBacked===true?FILE_NATIVE_BYTES:LIMIT;
  const refs=references(document);if(!bundle||bundle.schema!==1||!Array.isArray(bundle.records)||bundle.records.length!==refs.length||!source||!Array.isArray(source.names)||typeof source.copy!=='function')throw Error('This project backup is missing its retained native Photo files.');
  for(const item of bundle.records){const record=item?.record;if(record?.kind==='lens-depth'){if(item.kind!=='history')throw Error('Keep immutable Lens scalars in history source storage.');lensDepthRecord({version:1,id:record.id,role:record.kind,sourceHash:record.sourceHash,checkpointHash:record.checkpointHash,contextHash:record.contextHash,width:record.width,height:record.height,source:record.source,sourceOrigin:record.sourceOrigin},{...record,checkpoint:'archive.pcraft'});}if(record?.kind==='coverage'){if(item.kind!=='history')throw Error('Keep immutable coverage in its dedicated history source scope.');validateCoverageRecord({...record,checkpoint:'archive.pcraft'});}if(record?.kind==='subtree'){subtreeMetadata(record.copyMetadata);validateSubtreeFilters(record);}else if(record?.filterStates!==undefined)throw Error('Retain filter parameters only in their native checkpoint.');}
  for(const {kind,ref}of projectNativeRefs(document))if(ref.version===1&&ref.checkpointHash!==undefined){const record=bundle.records.find(item=>item.kind===kind&&item.id===ref.id)?.record;if(ref.role==='lens-depth'){if(kind!=='history')throw Error('Keep immutable Lens scalars in history source storage.');lensDepthRecord(ref,{...record,checkpoint:'archive.pcraft'});continue;}if(ref.member!==undefined){if(kind!=='history')throw Error('Keep Adjustment masks in immutable native history storage.');adjustmentMaskRecord(ref,record);continue;}validateCoverageSource(ref);if(kind!=='history'||record?.kind!=='coverage'||record.sourceHash!==ref.sourceHash||record.checkpointHash!==ref.checkpointHash||record.width!==ref.width||record.height!==ref.height)throw Error('Restore the exact immutable coverage metadata declared by this project before opening native files.');}
  await coverageAssociations(document,id=>bundle.records.find(item=>item.kind==='imports'&&item.id===id)?.record);
  if(this.pending.size>=8)throw Error('Finish the pending project imports before restoring another backup.');
  const token=randomUUID(),stage=path.join(this.root,'archive-staging',token),created=[],replacements=new Map(),wanted=new Set(refs.map(r=>r.kind+':'+r.id)),entries=new Set(),cleanupRetries=new Set();let total=0,previous;const verifiedFrames=new Map();
  const cleanup=async()=>{for(const retry of [...cleanupRetries]){await retry();cleanupRetries.delete(retry);}const results=await Promise.allSettled(created.map(async item=>{await this.store.remove(item.kind,item.id);if(item.kind==='imports')await fs.rm(item.directory,{recursive:true,force:true});else await fs.rm(item.checkpoint,{force:true});}));const errors=results.filter(r=>r.status==='rejected').map(r=>r.reason);if(errors.length)throw new AggregateError(errors,'Project restore cleanup failed. Preserve local data and retry cleanup before importing again.');await fs.rm(stage,{recursive:true,force:true});};
  try{
   if(refs.length)for(const family of bundledFamilies)await this.fonts.ensure(family);for(const face of photoFontAssets(document))await this.fonts.ensureAsset(face);
   previous=await this.engine.request('session.list');
   for(const item of [...bundle.records].sort((a,b)=>Number(b?.kind==='imports')-Number(a?.kind==='imports'))){
    const {kind,id,record,files}=item||{},key=kind+':'+id;if(!wanted.delete(key)||!record||record.id!==id||!HASH.test(record.sourceHash)||![8,16,32].includes(record.depth)||!Number.isInteger(record.width)||!Number.isInteger(record.height)||record.width<1||record.height<1)throw Error('This project backup has invalid native source metadata.');
    const checkpointOriginal=this.originalRole(kind,record),large=this.dimensions(kind,record,source.fileBacked===true,verifiedFrames);
    if(Object.keys(record).some(key=>!fields.includes(key)))throw Error('This project backup contains unsupported native source metadata.');
    if(record.maskLayers!==undefined||record.maskCheckpointHash!==undefined){if(kind!=='history')throw Error('Keep mask-source member witnesses on captured history records only.');historyMaskRecord(record);}
    if(record.kind!=='lens-depth'&&(record.source!==undefined||record.sourceOrigin!==undefined))throw Error('Retain scalar source selectors and scope origins only on immutable Lens records.');
    if(record.previewGeometry!==undefined){if(kind!=='imports')throw Error('Retain display preview geometry only with its original import.');previewGeometry(record.previewGeometry,record.width,record.height);}
    if(kind==='imports'&&(!Array.isArray(record.warnings)||typeof record.acceptedWarnings!=='boolean'||!Array.isArray(record.layers)))throw Error('Restore the native import warning review and layer metadata.');
    if(record.pdfImport!==undefined){if(kind!=='imports')throw Error('Retain PDF page choices with their original import.');pdfImportMetadata(record.pdfImport);}
    if(record.workingProfile!==undefined&&(kind!=='imports'||record.workingProfile!==null&&!WORKING_PROFILES.has(record.workingProfile)))throw Error('Restore a supported archived import working profile.');
    if(record.rawDecode!==undefined&&(kind!=='imports'||!record.rawDecode||Object.keys(record.rawDecode).sort().join(',')!=='demosaic,stage'||!['ahd','mhc','bilinear'].includes(record.rawDecode.demosaic)||!['sensor','preview'].includes(record.rawDecode.stage)))throw Error('Restore a valid retained RAW decoder choice.');
    if(kind==='history'&&record.kind!=='coverage'&&(!['history','retouch','subtree','lens-depth'].includes(record.kind)||!record.layers||Object.values(record.layers).some(id=>!Number.isSafeInteger(id))))throw Error('Restore valid history layer identities.');
    if(kind==='history'&&record.kind==='retouch'&&(!['current layer','current and below','all layers'].includes(record.scope)||!Number.isSafeInteger(record.layers[record.targetKey])||record.crop!==null&&(!Array.isArray(record.crop)||record.crop.length!==4||!record.crop.every(Number.isFinite))))throw Error('Restore the retained retouch scope, target and crop.');
    if(kind==='imports'&&record.checkpointHash!==undefined&&!HASH.test(record.checkpointHash))throw Error('Restore a valid archived import checkpoint hash.');
    if(record.kind==='coverage')validateCoverageRecord({...record,checkpoint:'archive.pcraft'});
    if(record.kind==='lens-depth')lensDepthRecord({version:1,id:record.id,role:record.kind,sourceHash:record.sourceHash,checkpointHash:record.checkpointHash,contextHash:record.contextHash,width:record.width,height:record.height,source:record.source,sourceOrigin:record.sourceOrigin},{...record,checkpoint:'archive.pcraft'});
    if(!['subtree','lens-depth'].includes(record.kind)&&(record.kind==='coverage'||kind==='imports'?['contextHash','copyMetadata']:['checkpointHash','contextHash','copyMetadata']).some(key=>record[key]!==undefined))throw Error('Keep immutable subtree metadata on declared subtree sources only.');
    if(record.kind==='subtree'){subtreeMetadata(record.copyMetadata);validateSubtreeFilters(record);if(!HASH.test(record.checkpointHash)||!HASH.test(record.contextHash)||Object.keys(record.layers).length!==record.copyMetadata.members.length||record.copyMetadata.members.some(row=>!Number.isSafeInteger(record.layers[row.key])))throw Error('Restore every content-bound copied subtree member.');}
    const saved={};if(!files||Object.keys(files).sort().join(',')!==(kind==='imports'?'checkpoint,original':'checkpoint'))throw Error('Restore every original and native checkpoint declared by this project.');
    for(const role of Object.keys(files)){
     const file=files[role],prefix='native/'+kind+'/'+id+'/'+role,extension=role==='checkpoint'?'.pcraft':path.extname(file?.path||'');
     if(!file||!HASH.test(file.sha256)||!/^\.[a-z0-9]{1,8}$/.test(extension)||file.path!==prefix+extension||entries.has(file.path))throw Error('This project backup has an invalid native file path or hash.');
     const target=path.join(stage,id,role+extension),verified=await source.copy(file,target,Math.min(limit-total,role==='original'?(source.fileBacked===true?(checkpointOriginal?0xffffffff:ORIGINAL_FILE_LIMIT):LIMIT):0xffffffff));total+=verified.bytes;if(!Number.isSafeInteger(verified.bytes)||verified.bytes<0||total>limit||verified.sha256!==file.sha256)throw Error('This project backup has incomplete or changed native source bytes.');
     if(['subtree','coverage','lens-depth'].includes(record.kind)&&role==='checkpoint'&&file.sha256!==record.checkpointHash)throw Error('The archived copied subtree bytes no longer match their immutable source.');
     if(kind==='imports'&&role==='checkpoint'&&record.checkpointHash!==undefined&&file.sha256!==record.checkpointHash)throw Error('The archived import checkpoint does not match its retained hash.');
     if(role==='checkpoint'&&record.maskLayers!==undefined&&file.sha256!==record.maskCheckpointHash)throw Error('Restore the exact mask-history checkpoint bound to its captured native members.');
     if(role==='original'&&file.sha256!==record.sourceHash)throw Error('The archived original does not match its retained source hash.');
     saved[role]=target;entries.add(file.path);
    }
    if(checkpointOriginal)await this.fileAccess.verifyOriginalCheckpoint(record,saved.original);
    if(kind==='imports'&&(large||source.fileBacked===true&&bundle.records.some(item=>item.record?.kind==='coverage'&&item.record.sourceHash===record.sourceHash&&(item.record.width>4096||item.record.height>4096||item.record.width*item.record.height>16000000)))){if(!projectNativeRefs(document).some(item=>item.kind==='imports'&&item.ref.id===id&&item.ref.sourceHash===record.sourceHash))throw Error('Bind this large portable import to its declared nativeSource.');await this.inspectLargeImport(record,saved.original,saved.checkpoint);verifiedFrames.set(record.sourceHash,{width:record.width,height:record.height});}
    if(record.kind==='coverage'){const reservation=await this.fileAccess.coverage.admit(record);if((await fs.stat(saved.checkpoint)).size>reservation)throw Error('Restore coverage within its admitted scalar tile and metadata budget.');await inspectCoverageSource(this.engine,{...record,checkpoint:saved.checkpoint},{jobs:this.jobs,staged:true});}
    if(record.kind==='lens-depth')await inspectLensDepthSource(this.engine,{...record,checkpoint:saved.checkpoint},{root:this.root});
    const beforeOpen=await this.engine.request('session.list'),fileOwner=this.jobs?fileDocumentOwner(this.engine,beforeOpen):null;let opened,restoredPaths,ownedDocument,nativeReleased=false,nativeError,checkpointHash=record.checkpointHash,workingProfile;
    const closeNative=async()=>{
     if(nativeReleased)return;if(this.jobs){if(!await this.jobs.skipNativeCleanup())await closeFileDocument(this.engine,fileOwner,nativeError);nativeReleased=true;return;}const current=await this.engine.request('session.list');
     if(JSON.stringify(documentIdentity(current.documents))===JSON.stringify(documentIdentity(beforeOpen.documents))){nativeReleased=true;return;}
     if(!opened||!ownedDocument||opened.index!==beforeOpen.documents.length||current.documents.length!==opened.index+1||JSON.stringify(documentIdentity(current.documents.slice(0,opened.index)))!==JSON.stringify(documentIdentity(beforeOpen.documents))||JSON.stringify(documentIdentity([current.documents[opened.index]]))!==ownedDocument)throw Error('Preserve the native archive staging: its temporary document owner is not confirmed.');
     await this.engine.request('doc.close',{index:opened.index});const closed=await this.engine.request('session.list');if(JSON.stringify(documentIdentity(closed.documents))!==JSON.stringify(documentIdentity(beforeOpen.documents)))throw Error('Confirm the native archive document closed before releasing its staged files.');nativeReleased=true;
    };
    try{opened=await (this.jobs?this.fileAccess.openCheckpoint(saved.checkpoint,record.checkpointHash):this.engine.request('doc.open',{path:saved.checkpoint}));if(this.jobs)await confirmFileDocument(this.engine,fileOwner,opened);const appended=await this.engine.request('session.list');if(!Number.isSafeInteger(opened.index)||typeof opened.identity!=='string'||opened.index!==beforeOpen.documents.length||appended.documents.length!==opened.index+1||appended.documents[opened.index].identity!==opened.identity||JSON.stringify(documentIdentity(appended.documents.slice(0,opened.index)))!==JSON.stringify(documentIdentity(beforeOpen.documents)))throw Error('Append only the owned native archive validation document.');ownedDocument=JSON.stringify(documentIdentity([appended.documents[opened.index]]));if(opened.warnings?.length)throw Error('Review native checkpoint warnings before restoring: '+opened.warnings.join('; '));if(kind==='imports'){const clipping=await restoreImportedClipping(this.engine,{original:saved.original});restoredPaths=(await readSavedPaths(this.engine,record.sourceHash)).map(({nativePath,...reference})=>reference);if(clipping?.restored){const repaired=await (this.jobs?this.fileAccess.saveCheckpoint(saved.checkpoint):this.engine.request('doc.save',{path:saved.checkpoint,format:'pcraft'}));if(repaired.warnings?.length)throw Error('Review repaired checkpoint warnings before restoring: '+repaired.warnings.join('; '));if(checkpointHash!==undefined)checkpointHash=(await readRetainedCheckpoint(saved.checkpoint,{root:this.root})).sourceHash;}}const info=await this.engine.request('doc.inspect');if(kind==='imports'){workingProfile=info.mode==='Rgb'?(await this.engine.request('canvas.rgbWorkingProfile',{})).profile:null;if(record.workingProfile!==undefined&&workingProfile!==record.workingProfile)throw Error('The native checkpoint working profile does not match its archived witness.');}if(record.previewGeometry!==undefined)sourceFrame(info.width,info.height,info.sourceBounds);if(info.depth!==record.depth||opened.width!==record.width||opened.height!==record.height)throw Error('The native checkpoint does not match its archived dimensions or depth.');
     if(record.kind==='subtree'){validateSubtreeFilters(record,nativeLayers(info.layers));for(const item of projectNativeRefs(document))if(item.kind===kind&&item.ref.id===id&&item.ref.member!==undefined)validateAdjustmentMaskTree(item.ref,record,info.layers,await this.engine.request('canvas.layerStates'));}
     if(record.maskLayers!==undefined){const masks=new Set(nativeLayers(info.layers).filter(layer=>layer.hasMask).map(layer=>layer.id));if(Object.values(record.maskLayers).some(id=>!masks.has(id)))throw Error('The native history checkpoint is missing a declared original mask member.');}
     // All-layer retouch samples the retained scene; its pre-filter target IDs are not read.
     const ids=new Set(nativeLayers(info.layers).map(l=>l.id));if(kind==='history'&&record.kind!=='coverage'&&!(record.kind==='retouch'&&record.scope==='all layers')&&Object.values(record.layers).some(id=>!ids.has(id))||kind==='imports'&&nativeLayers(record.layers).some(layer=>!ids.has(layer.id)))throw Error('The native checkpoint is missing a retained layer identity.');
    }catch(error){nativeError=error;throw error;}finally{try{await closeNative();}catch(error){cleanupRetries.add(closeNative);const failure=new AggregateError([nativeError,error].filter(Boolean),'Native archive document cleanup needs recovery before transferring or removing its staging.');failure.retryCleanup=closeNative;throw failure;}}
    const nextId=randomUUID(),directory=path.join(this.root,'imports',nextId),checkpoint=kind==='imports'?path.join(directory,'checkpoint.pcraft'):path.join(this.root,'history',nextId+'.pcraft'),next={...record,id:nextId,checkpoint,...(kind==='imports'?{paths:restoredPaths,clippingRestored:true,workingProfile,...(checkpointHash!==undefined?{checkpointHash}:{})}:{})};
    created.push({kind,id:nextId,directory,checkpoint});await transferArchiveStage(saved.checkpoint,checkpoint,{stageRoot:stage,maxBytes:limit,...(checkpointHash!==undefined?{expectedHash:checkpointHash}:{})});
    if(saved.original){next.original=path.join(directory,'original'+path.extname(saved.original));await transferArchiveStage(saved.original,next.original,{stageRoot:stage,maxBytes:Math.min(limit,source.fileBacked===true?(checkpointOriginal?0xffffffff:ORIGINAL_FILE_LIMIT):LIMIT),expectedHash:record.sourceHash});}
    await this.store.write(kind,nextId,next);replacements.set(key,nextId);
   }
   if(source.names.length!==entries.size||source.names.some(name=>!entries.has(name)))throw Error('This project backup contains undeclared native files.');
   for(const {kind,ref}of projectNativeRefs(document))if(kind==='imports'){const item=bundle.records.find(item=>item.kind===kind&&item.id===ref.id);if(ref.sourceHash!==item.record.sourceHash)throw Error('The design and its retained original have different source hashes.');}
   for(const {kind,ref}of projectNativeRefs(document))if(ref.checkpointHash!==undefined){const item=bundle.records.find(item=>item.kind===kind&&item.id===ref.id);if(ref.role==='lens-depth'){lensDepthRecord(ref,{...item?.record,checkpoint:'archive.pcraft'});continue;}if(item?.record.kind==='coverage'){validateCoverageSource(ref);if(ref.sourceHash!==item.record.sourceHash||ref.checkpointHash!==item.record.checkpointHash||ref.width!==item.record.width||ref.height!==item.record.height)throw Error('Restore the exact immutable coverage source declared by the design.');continue;}(ref.version===1?adjustmentMaskReference:subtreeReference)(ref);if(ref.version===1)adjustmentMaskRecord(ref,item?.record);if(item?.record.kind!=='subtree'||item.record.checkpointHash!==ref.checkpointHash||item.record.contextHash!==ref.contextHash||item.record.sourceHash!==ref.sourceHash)throw Error('Restore the exact content-bound copied subtree declared by the design.');}
   const restored=remapProjectNative(document,replacements);await fs.rm(stage,{recursive:true,force:true});this.pending.set(token,cleanup);return {document:restored,token};
  }catch(error){if(typeof error.retryCleanup==='function')cleanupRetries.add(error.retryCleanup);try{await cleanup();}catch(cleanupError){cleanup.failed=true;this.pending.set(token,cleanup);const failure=new AggregateError([error,cleanupError],'The project restore failed and retained files require cleanup. Retry archive finish for token '+token+'.');failure.nativeRestoreToken=token;throw failure;}throw error;}
  finally{try{if(!this.jobs&&previous?.active!==null&&previous?.active!==undefined)await this.engine.request('engine.execute',{command:'document.activate',params:{document:previous.active}});}catch(error){if(this.pending.has(token)){cleanup.failed=true;error.nativeRestoreToken=token;}throw error;}}
 }
 async finish(token,keep){const cleanup=this.pending.get(token);if(!cleanup)throw Error('Finish an active project restore receipt.');if(keep&&cleanup.failed)throw Error('Roll back the failed native project restore before starting another import.');if(!keep)await cleanup();this.pending.delete(token);return {finished:true};}
}
module.exports={NativeProjectArchive};
