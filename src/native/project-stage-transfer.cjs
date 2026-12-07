const {FILE_NATIVE_BYTES}=require('./project-limits.cjs');
const filesystem=require('node:fs/promises'),{constants}=require('node:fs'),path=require('node:path'),{createHash}=require('node:crypto');
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const sameFile=(a,b)=>a?.isFile?.()&&b?.isFile?.()&&a.dev===b.dev&&a.ino===b.ino;
const unchanged=(a,b)=>sameFile(a,b)&&a.size===b.size&&a.mtimeNs===b.mtimeNs&&a.ctimeNs===b.ctimeNs;
const sameDirectory=(a,b)=>a?.isDirectory?.()&&b?.isDirectory?.()&&a.dev===b.dev&&a.ino===b.ino;
async function transferArchiveStage(source,target,{stageRoot,maxBytes,expectedHash,expectedBytes,fs=filesystem}){
 if(!UUID.test(path.basename(stageRoot))||!['archive-imports','archive-staging'].includes(path.basename(path.dirname(stageRoot)))||!Number.isSafeInteger(maxBytes)||maxBytes<0||maxBytes>FILE_NATIVE_BYTES||expectedHash!==undefined&&!/^[a-f0-9]{64}$/.test(expectedHash))throw Error('Transfer only a bounded, owned project archive staging file.');
 source=path.resolve(source);target=path.resolve(target);stageRoot=path.resolve(stageRoot);
 const root=path.resolve(stageRoot,'../..');
 if(!path.resolve(source).startsWith(path.resolve(stageRoot)+path.sep)||!path.resolve(target).startsWith(root+path.sep)||path.resolve(source)===path.resolve(target))throw Error('Keep archive transfers inside their owned staging and destination roots.');
 const handles=new Set(),directories=new Map(),deadline=Date.now()+120000;let input,before,canonicalRoot,rootIdentity,attempted=false,collision=false;
 const check=()=>{if(Date.now()>deadline)throw Error('Archive staging verification exceeded two minutes. Preserve the source and retry its owned transfer.');};
 const close=async handle=>{try{await handle.close();}finally{if(handle.fd===-1)handles.delete(handle);}};
 const closeAll=async()=>{const errors=[];for(const handle of [...handles])try{await close(handle);}catch(error){errors.push(error);}if(errors.length)throw new AggregateError(errors,'Close every owned archive transfer descriptor before removing its files.');};
 const stat=async file=>{try{return await fs.lstat(file,{bigint:true});}catch(error){if(error.code==='ENOENT')return null;throw error;}};
 const namespace=async()=>{
  if(await fs.realpath(root)!==canonicalRoot||!sameDirectory(await stat(canonicalRoot),rootIdentity))throw Error('Restore the configured Canvas root directory identity before archive cleanup.');
  for(const [folder,bound]of directories)if(!sameDirectory(await stat(folder),bound.identity)||await fs.realpath(folder)!==bound.canonical)throw Error('Restore the exact regular archive directory identities before namespace writes or cleanup.');
 };
 const parents=async(folder,create=false,allowMissing=false)=>{
  const relative=path.relative(root,folder);if(path.isAbsolute(relative)||relative==='..'||relative.startsWith('..'+path.sep))throw Error('Keep archive parent directories inside the configured Canvas root.');
  let cursor=root;
  for(const part of relative.split(path.sep).filter(Boolean)){
   await namespace();cursor=path.join(cursor,part);let identity=await stat(cursor);
   if(!identity){if(!create){if(allowMissing)return;throw Error('Restore the owned archive staging directory before transferring its source.');}await namespace();await fs.mkdir(cursor,{mode:0o700});identity=await stat(cursor);}
   const canonical=path.join(canonicalRoot,path.relative(root,cursor)),known=directories.get(cursor);
   if(!identity?.isDirectory()||await fs.realpath(cursor)!==canonical||known&&!sameDirectory(identity,known.identity))throw Error('Use regular archive directories bound to the canonical Canvas root, without symlinked parents or UUID stages.');
   directories.set(cursor,{canonical,identity});
  }
 };
 const sync=async folder=>{
  await namespace();if(process.platform==='win32')return;const handle=await fs.open(folder,'r');handles.add(handle);
  try{if(!sameDirectory(await handle.stat({bigint:true}),directories.get(folder)?.identity||rootIdentity))throw Error('Confirm the owned archive directory descriptor before syncing it.');await namespace();await handle.sync();}finally{await close(handle);}
 };
 const canonicalFile=file=>path.join(canonicalRoot,path.relative(root,file));
 const sourceNamed=async()=>{await namespace();const named=await stat(source);if(!sameFile(named,before)||await fs.realpath(source)!==canonicalFile(source))throw Error('The named archive source no longer matches its verified owned descriptor.');return named;};
 const rollback=async()=>{
  await closeAll();if(!canonicalRoot)return;await namespace();await parents(stageRoot);await parents(path.dirname(source));await parents(path.dirname(target),false,true);if(collision&&await stat(target))throw Error('Preserve the pre-existing archive destination until its exact foreign path is absent.');if(!attempted)return;
  const destination=await stat(target),original=await stat(source);
  if(!destination){if(!original||!sameFile(original,before))throw Error('Preserve the archive transfer: neither exact owned source nor destination is confirmed.');await sync(path.dirname(target));return;}
  if(!sameFile(destination,before)||original&&!sameFile(original,before))throw Error('Preserve the changed archive transfer paths until their exact owned inode is restored.');
  if(!original){await namespace();await fs.link(target,source);await namespace();}
  await sync(path.dirname(source));await namespace();if(!sameFile(await stat(target),before))throw Error('Preserve the changed archive destination before unlinking its alias.');await fs.unlink(target);await sync(path.dirname(target));
 };
 const hashHandle=async()=>{const buffer=Buffer.alloc(64*1024),hash=createHash('sha256');let bytes=0;for(;;){check();const result=await input.read(buffer,0,buffer.length,bytes);if(!result.bytesRead)break;bytes+=result.bytesRead;if(bytes>maxBytes)throw Error('Keep archive transfers within their admitted native byte allowance.');hash.update(buffer.subarray(0,result.bytesRead));}return {bytes,sha256:hash.digest('hex')};};
 try{
  canonicalRoot=await fs.realpath(root);rootIdentity=await stat(canonicalRoot);if(!rootIdentity?.isDirectory())throw Error('Restore the regular canonical Canvas root before archive transfer.');await parents(stageRoot);await parents(path.dirname(source));if(await fs.realpath(source)!==canonicalFile(source))throw Error('Preserve the archive source inside its exact canonical owned staging directory.');
  const named=await stat(source);if(!named?.isFile())throw Error('Transfer regular archive staging files without symbolic links.');
  input=await fs.open(source,constants.O_RDONLY|(constants.O_NOFOLLOW||0)|(constants.O_NONBLOCK||0));handles.add(input);before=await input.stat({bigint:true});
  if(!sameFile(named,before)||before.size>BigInt(maxBytes)||expectedBytes!==undefined&&before.size!==BigInt(expectedBytes))throw Error('The owned archive source changed before transfer.');
  const verified=await hashHandle();if(!unchanged(before,await input.stat({bigint:true}))||BigInt(verified.bytes)!==before.size||expectedHash!==undefined&&verified.sha256!==expectedHash)throw Error('The owned archive source failed its exact descriptor identity, length or hash check.');
  await parents(path.dirname(target),true);check();await sourceNamed();
  attempted=true;try{await fs.link(source,target);}catch(error){if(['EEXIST','EXDEV'].includes(error.code))attempted=false;if(error.code==='EEXIST')collision=true;throw error;}
  await namespace();if(!sameFile(await stat(target)||{},before)||await fs.realpath(target)!==canonicalFile(target))throw Error('The linked archive destination does not match its verified source descriptor.');
  const linked=await input.stat({bigint:true}),confirmed=await hashHandle();
  if(!unchanged(linked,await input.stat({bigint:true}))||confirmed.bytes!==verified.bytes||confirmed.sha256!==verified.sha256)throw Error('The archive source changed while its destination was linked.');
  await input.sync();await sync(path.dirname(target));await closeAll();input=null;
  check();if(!unchanged(linked,await sourceNamed()))throw Error('The verified archive source changed before its owned unlink.');await fs.unlink(source);await sync(path.dirname(source));
  return verified;
 }catch(error){
  try{await rollback();}catch(cleanup){const failure=new AggregateError([error,cleanup],'Archive transfer cleanup needs recovery. Preserve both owned staging paths and retry their exact descriptors.');failure.retryCleanup=rollback;throw failure;}
  throw Error('Could not transfer the owned archive file. Preserve its source and retry on the same filesystem: '+error.message,{cause:error});
 }
}
module.exports={transferArchiveStage};
