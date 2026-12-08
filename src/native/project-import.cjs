const fs=require('node:fs/promises'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto'),{Inflate}=require('fflate');
const {transferArchiveStage}=require('./project-stage-transfer.cjs');
const {projectNativeRefs,remapProjectNative}=require('../project-native-refs.mjs');
const {PROJECT_BYTES,ZIP_OVERHEAD_BYTES,FILE_NATIVE_BYTES,MANIFEST_BYTES:MANIFEST}=require('./project-limits.cjs');
const COMPRESSED=PROJECT_BYTES,EXPANDED=PROJECT_BYTES-ZIP_OVERHEAD_BYTES,ASSET=40*1024*1024;
const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let bit=0;bit<8;bit++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
function crcUpdate(crc,bytes){for(const byte of bytes)crc=crcTable[(crc^byte)&255]^(crc>>>8);return crc>>>0;}
function safeName(name){return typeof name==='string'&&name.length>0&&name.length<=512&&/^[a-zA-Z0-9._/-]+$/.test(name)&&!name.startsWith('/')&&!name.split('/').some(p=>!p||p==='.'||p==='..');}
async function readAt(handle,position,length){const bytes=Buffer.alloc(length);let at=0;while(at<length){const result=await handle.read(bytes,at,length-at,position+at);if(!result.bytesRead)throw Error('The project archive ended before its declared ZIP metadata.');at+=result.bytesRead;}return bytes;}
async function directory(handle,size){
 const tail=await readAt(handle,Math.max(0,size-65557),Math.min(size,65557));let end=-1;
 for(let i=tail.length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){end=i;break;}
 if(end<0)throw Error('Restore a complete single-volume ZIP project archive.');
 const e=tail.subarray(end),count=e.readUInt16LE(10),length=e.readUInt32LE(12),offset=e.readUInt32LE(16),endOffset=size-tail.length+end;
 if(e.readUInt16LE(4)||e.readUInt16LE(6)||e.readUInt16LE(8)!==count||count<1||count>5002||count===65535||length>8*1024*1024||offset+length!==endOffset)throw Error('Keep project ZIP metadata within 5002 files; split unsupported multipart or ZIP64 archives.');
 const central=await readAt(handle,offset,length),rows=[],names=new Set();let at=0,total=0;
 for(let i=0;i<count;i++){
  if(at+46>central.length||central.readUInt32LE(at)!==0x02014b50)throw Error('Restore complete project ZIP directory records.');
  const flags=central.readUInt16LE(at+8),method=central.readUInt16LE(at+10),crc=central.readUInt32LE(at+16),compressed=central.readUInt32LE(at+20),bytes=central.readUInt32LE(at+24),n=central.readUInt16LE(at+28),extra=central.readUInt16LE(at+30),comment=central.readUInt16LE(at+32),local=central.readUInt32LE(at+42),mode=central.readUInt32LE(at+38)>>>16;
  if(at+46+n+extra+comment>central.length||n>512||extra>1024||comment>512||central.readUInt16LE(at+34)||flags&~0x80e||![0,8].includes(method)||(mode&0xf000)&&((mode&0xf000)!==0x8000))throw Error('Use unencrypted regular ZIP files with stored or deflated project entries.');
  const name=central.toString('utf8',at+46,at+46+n);if(!safeName(name)||names.has(name))throw Error('Use unique relative project archive paths without traversal or directory entries.');names.add(name);
  total+=bytes;if(bytes>EXPANDED||total>EXPANDED||compressed>COMPRESSED||local>=offset||method===0&&compressed!==bytes)throw Error('Keep expanded project archive files within their bounded ZIP32 allowance.');
  rows.push({name,flags,method,crc,compressed,bytes,local});at+=46+n+extra+comment;
 }
 if(at!==central.length)throw Error('Remove undeclared ZIP directory records before importing.');
 let next=0;
 for(const row of rows.slice().sort((a,b)=>a.local-b.local)){
  if(row.local!==next)throw Error('Use a project ZIP with complete, nonoverlapping local file ownership.');
  const h=await readAt(handle,row.local,30);if(h.readUInt32LE(0)!==0x04034b50||h.readUInt16LE(6)!==row.flags||h.readUInt16LE(8)!==row.method)throw Error('The project ZIP local and central metadata disagree.');
  const n=h.readUInt16LE(26),extra=h.readUInt16LE(28);if(n>512||extra>1024)throw Error('Keep local ZIP names and extra metadata bounded.');
  if((await readAt(handle,row.local+30,n)).toString('utf8')!==row.name)throw Error('The project ZIP path changed between directory and local records.');
  if(!(row.flags&8)&&(h.readUInt32LE(14)!==row.crc||h.readUInt32LE(18)!==row.compressed||h.readUInt32LE(22)!==row.bytes))throw Error('The project ZIP sizes or CRC disagree.');
  row.start=row.local+30+n+extra;next=row.start+row.compressed;
  if(row.flags&8){let d=await readAt(handle,next,12);if(d.readUInt32LE(0)===0x08074b50){d=await readAt(handle,next+4,12);next+=4;}if(d.readUInt32LE(0)!==row.crc||d.readUInt32LE(4)!==row.compressed||d.readUInt32LE(8)!==row.bytes)throw Error('The streamed ZIP descriptor does not match its project entry.');next+=12;}
  if(next>offset)throw Error('Project ZIP entries overlap directory metadata.');
 }
 if(next!==offset)throw Error('Remove undeclared local ZIP bytes before importing.');return rows;
}
function manifestEntries(manifest,rows){
 if(!manifest||manifest.format!=='doory-project'||![1,2].includes(manifest.version)||!manifest.document||typeof manifest.document!=='object'||!Array.isArray(manifest.assets)||manifest.version===2&&!manifest.sidecar||manifest.version===1&&manifest.sidecar)throw Error('Restore valid project metadata and its matching native format version.');
 const declared=new Set(['project.json']),assets=new Set();
 for(const a of manifest.assets){if(!a||typeof a.id!=='string'||!/^[-0-9a-f]{36}$/i.test(a.id)||a.path!=='assets/'+a.id||assets.has(a.path))throw Error('Restore unique declared local project assets.');assets.add(a.path);declared.add(a.path);}
 if(manifest.thumbnail){if(manifest.thumbnail.path!=='thumbnail')throw Error('Restore the declared project thumbnail path.');assets.add('thumbnail');declared.add('thumbnail');}
 if(manifest.sidecar){if(manifest.sidecar.schema!==1||!Array.isArray(manifest.sidecar.records))throw Error('Restore valid native archive metadata.');for(const item of manifest.sidecar.records){if(!item?.files||typeof item.files!=='object')throw Error('Restore declared retained native file roles.');for(const f of Object.values(item.files)){if(!f||!safeName(f.path)||!f.path.startsWith('native/')||declared.has(f.path))throw Error('Restore unique native archive paths.');declared.add(f.path);}}}
 if(rows.length!==declared.size||rows.some(r=>!declared.has(r.name)))throw Error('This project archive has missing or undeclared files.');
 for(const row of rows)if(assets.has(row.name)&&row.bytes>ASSET)throw Error('Keep each project asset and thumbnail below 40 MiB.');return assets;
}
class NativeProjectImport{
 constructor({root,archive}){this.root=root;this.archive=archive;this.pending=new Map();}
 entry(token){const entry=this.pending.get(token);if(!entry||!entry.ready)throw Error('Use a current staged project import token.');return entry;}
 async close(entry,handle){try{await handle.close();}finally{if(handle.fd===-1)entry.handles.delete(handle);}}
 async cleanup(entry){await entry.writeTail?.catch(()=>{});for(const handle of [...entry.handles])await this.close(entry,handle);if(entry.handles.size)throw Error('Close every owned archive file before removing its staging.');await fs.rm(entry.root,{recursive:true,force:true});this.pending.delete(entry.token);}
 async stage(file){
  for(const entry of this.pending.values())if(entry.decision!==undefined)await this.finish(entry.token,entry.decision);
  if(this.pending.size>=8)throw Error('Finish pending project imports before opening another backup.');
  const token=randomUUID(),entry={token,root:path.join(this.root,'archive-imports',token),handles:new Set(),ready:false,rows:new Map(),deadline:Date.now()+240000};this.pending.set(token,entry);
  const check=()=>{if(Date.now()>entry.deadline)throw Error('Project archive extraction exceeded four minutes; retry a smaller backup.');};
  try{
   await fs.mkdir(entry.root,{recursive:true,mode:0o700});const input=await fs.open(file,'r');entry.handles.add(input);const before=await input.stat();if(!before.isFile()||before.size<22||before.size>COMPRESSED)throw Error('Choose a complete project ZIP within the bounded ZIP32 byte allowance.');
   const rows=await directory(input,before.size);if(rows.filter(row=>row.name.startsWith('native/')).reduce((total,row)=>total+row.bytes,0)>FILE_NATIVE_BYTES)throw Error('Keep file-backed native project sources within the charged ZIP32 byte allowance.');let total=0;
   for(const row of rows){
    check();if(row.name==='project.json'&&row.bytes>MANIFEST)throw Error('Keep project metadata below ten MiB.');
    const target=path.join(entry.root,row.name);await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});const output=await fs.open(target,'wx',0o600);entry.handles.add(output);let count=0,crc=0xffffffff,failure,tail=Promise.resolve();const hash=createHash('sha256');
    const emit=bytes=>{count+=bytes.length;total+=bytes.length;if(count>row.bytes||total>EXPANDED){failure??=Error('The expanded project data exceeds its verified ZIP lengths.');return;}crc=crcUpdate(crc,bytes);hash.update(bytes);tail=tail.then(async()=>{let at=0;while(at<bytes.length){const r=await output.write(bytes,at,bytes.length-at);if(!r.bytesWritten)throw Error('Restore writable project staging before importing.');at+=r.bytesWritten;}});entry.writeTail=tail;tail.catch(error=>{failure??=error;});};
    const inflate=row.method===8?new Inflate(emit):null;
    for(let at=0;at<row.compressed;){check();const length=Math.min(row.method===8?1024:65536,row.compressed-at),bytes=await readAt(input,row.start+at,length);at+=length;if(inflate)inflate.push(bytes,at===row.compressed);else emit(bytes);await tail;if(failure)throw failure;}
    if(inflate&&!row.compressed)inflate.push(new Uint8Array(),true);await tail;if(failure)throw failure;
    if(count!==row.bytes||((crc^0xffffffff)>>>0)!==row.crc)throw Error('The project ZIP entry has incomplete bytes or a failed CRC check.');
    await output.sync();await this.close(entry,output);entry.rows.set(row.name,{path:row.name,file:target,bytes:count,sha256:hash.digest('hex')});
   }
   const after=await input.stat();if(before.size!==after.size||before.mtimeMs!==after.mtimeMs||before.ino!==after.ino||before.dev!==after.dev)throw Error('The chosen project archive changed during extraction. Choose its stable saved copy.');await this.close(entry,input);
   const metadata=entry.rows.get('project.json');if(!metadata||metadata.bytes>MANIFEST)throw Error('Restore a bounded project.json file.');
   entry.manifest=JSON.parse(await fs.readFile(metadata.file,'utf8'));entry.assets=manifestEntries(entry.manifest,rows);entry.ready=true;
   return {token,manifest:structuredClone(entry.manifest),entries:[...entry.rows.values()].map(({path,bytes,sha256})=>({path,bytes,sha256}))};
  }catch(error){entry.decision=false;try{await this.cleanup(entry);}catch(cleanupError){throw new AggregateError([error,cleanupError],'Project import cleanup needs recovery. Retry finish for token '+token+'.');}throw error;}
 }
 async verify(entry,row,collect=false){
  const input=await fs.open(row.file,'r');entry.handles.add(input);try{
   const stat=await input.stat();if(!stat.isFile()||stat.size!==row.bytes||collect&&stat.size>ASSET)throw Error('The staged project file changed; discard this import and choose its original backup.');
   const hash=createHash('sha256'),parts=[];for(let at=0;at<stat.size;at+=65536){const bytes=await readAt(input,at,Math.min(65536,stat.size-at));hash.update(bytes);if(collect)parts.push(bytes);}
   const after=await input.stat();if(hash.digest('hex')!==row.sha256||stat.size!==after.size||stat.mtimeMs!==after.mtimeMs)throw Error('The staged project file failed its retained hash check.');
   return collect?Buffer.concat(parts):undefined;
  }finally{await this.close(entry,input);}
 }
 async asset(token,name){const entry=this.entry(token);if(entry.restoring||entry.decision!==undefined)throw Error('Finish the active project restore before reading another asset.');if(!entry.assets.has(name))throw Error('Read only a declared project asset or thumbnail.');entry.readers=(entry.readers||0)+1;try{const row=entry.rows.get(name),bytes=await this.verify(entry,row,true);if(bytes.length>ASSET||bytes.length!==row.bytes||createHash('sha256').update(bytes).digest('hex')!==row.sha256)throw Error('The staged project asset changed; discard this import and choose its original backup.');return {encoding:'base64',size:bytes.length,data:bytes.toString('base64')};}finally{entry.readers--;}}

 async restore(token,document){
  const entry=this.entry(token);if(entry.restored||entry.restoring||entry.readers||entry.decision!==undefined)throw Error('Restore retained native data once per staged project.');
  const sidecar=entry.manifest.sidecar;
  if(!sidecar){if(projectNativeRefs(document).length)throw Error('This backup omits the retained native Photo originals; re-export it from its source device.');entry.restored=true;return {document:remapProjectNative(document,new Map())};}
  entry.restoring=true;let result;try{result=await this.archive.restoreEntries(document,sidecar,{fileBacked:true,names:[...entry.rows.keys()].filter(name=>name.startsWith('native/')),copy:async(file,target,remaining)=>{
   const row=entry.rows.get(file.path);if(!row||row.bytes>remaining||row.sha256!==file.sha256)throw Error('Restore verified native files within their admitted remaining byte allowance.');return transferArchiveStage(row.file,target,{stageRoot:entry.root,maxBytes:remaining,expectedBytes:row.bytes,expectedHash:row.sha256});
  }});}catch(error){entry.restoring=false;entry.rollbackOnly=true;if(error.nativeRestoreToken)entry.nativeToken=error.nativeRestoreToken;try{await this.finish(token,false);}catch(cleanupError){throw new AggregateError([error,cleanupError],'Project import retained files need cleanup. Retry importing to finish the owned rollback.');}throw error;}entry.restoring=false;entry.nativeToken=result.token;entry.restored=true;return {document:result.document};
 }
 async finish(token,keep){
  const entry=this.pending.get(token);if(!entry||typeof keep!=='boolean')throw Error('Finish an active staged project import with an explicit keep choice.');
  if(entry.restoring||entry.readers)throw Error('Wait for this project import operation to settle before finishing its owned staging.');
  if(entry.rollbackOnly&&keep)throw Error('Roll back the failed native project import before opening another backup.');
  if(entry.decision!==undefined&&entry.decision!==keep)throw Error('Preserve the completed project import decision while retrying staging cleanup.');
  entry.decision=keep;if(entry.nativeToken){await this.archive.finish(entry.nativeToken,keep);entry.nativeToken=null;}await this.cleanup(entry);return {finished:true};
 }
}
module.exports={NativeProjectImport};
