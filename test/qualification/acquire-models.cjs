// Explicit CI qualification only. No runtime import, app installation or bundled weights.
const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto'),{execFile}=require('node:child_process'),{promisify}=require('node:util');
const run=promisify(execFile),repo=path.resolve(__dirname,'../..'),{constants}=require('node:fs');
const manifests={sam:require('../../models/sam2.1-tiny.json'),lama:require('../../models/lama-fp32.json'),depth:require('../../models/depth-anything-v2-small.json'),realesrgan:require('../../models/realesrgan-general-x4v3.json')};
const upstream=require('../../vendor/realesrgan/source.json');
const referenceFiles=[
 {path:'reference-input.f32',bytes:2652,sha256:'7c18307221463fe1b93e894b545f2bbd25dc06bc281678f157adabe7f8aa3022'},
 {path:'reference-output.f32',bytes:42432,sha256:'0f77908fc1b03f295acf85dcdf22bdf92dfc9736e7a2190b046e1717ed1f2df0'}
];
function sources(name){
 return manifests[name].files.map(entry=>{
  if(entry.url)return {...entry,url:entry.url};
  if(entry.path==='LICENSE'||entry.path==='NOTICE')return {...entry,local:path.join(__dirname,'model-notices',name,entry.path)};
  const remote=entry.path==='model.onnx'?'onnx/model.onnx':entry.path;
  const base=name==='lama'?'Carve/LaMa-ONNX':'onnx-community/depth-anything-v2-small';
  return {...entry,url:'https://huggingface.co/'+base+'/resolve/'+manifests[name].revision+'/'+remote};
 });
}
async function verify(root,entries){
 for(const entry of entries){
  const file=path.join(root,entry.path),stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size!==entry.bytes)throw Error('Pinned model size/type mismatch: '+entry.path);
  const hash=createHash('sha256'),handle=await fs.open(file,'r');
  try{for await(const chunk of handle.createReadStream({autoClose:false}))hash.update(chunk);}finally{await handle.close();}
  if(hash.digest('hex')!==entry.sha256)throw Error('Pinned model SHA-256 mismatch: '+entry.path);
 }
}
const baselinePath=path.join(__dirname,'reference/realesrgan-output.f32');
function referenceDiagnostic(actual,baseline){
 const pin=referenceFiles[1],digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 if(baseline.length!==pin.bytes||digest(baseline)!==pin.sha256)throw Error('Restore the exact pinned synthetic reference baseline before diagnosing another export.');
 let nonFinite=0,different=0,compared=0,max=0;
 for(let offset=0;offset+4<=actual.length;offset+=4){
  const value=actual.readFloatLE(offset);
  if(!Number.isFinite(value)){nonFinite++;continue;}
  if(offset<baseline.length){compared++;const expected=baseline.readFloatLE(offset);if(value!==expected)different++;max=Math.max(max,Math.abs(value-expected));}
 }
 const complete=actual.length===pin.bytes;
 return {schema:1,referenceOnly:true,baselineHashRequired:true,rawRead:true,baselineSha256:pin.sha256,
  actualSha256:digest(actual),expectedBytes:pin.bytes,actualBytes:actual.length,
  expectedShape:[1,3,52,68],shapeMatches:complete,finite:actual.length%4===0&&nonFinite===0,
  nonFiniteSamples:nonFinite,differentFiniteSamples:different,
  comparedSamples:compared,
  maxAbsoluteDifference:complete&&nonFinite===0?max:null,maxFiniteAbsoluteDifference:max,
  existingRuntimeTestBound:3e-5,
  withinReportedRuntimeBound:complete&&nonFinite===0&&max<3e-5,
  note:'Fresh reference output uses finite raw comparison strictly below the existing runtime-test bound; the fixed baseline hash remains exact. No CPU cause is inferred.'};
}
async function readBoundedReference(file,{exact=false}={}){
 const max=referenceFiles[1].bytes,named=await fs.lstat(file);
 if(!named.isFile()||named.size>max||exact&&named.size!==max)throw Error('Use a regular bounded synthetic reference file before reading diagnostic bytes.');
 const handle=await fs.open(file,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const held=await handle.stat();
  if(!held.isFile()||held.dev!==named.dev||held.ino!==named.ino||held.size>max||exact&&held.size!==max)throw Error('Keep the exact regular reference descriptor within its diagnostic byte bound.');
  const data=Buffer.alloc(max+1);let size=0;
  while(size<data.length){const next=await handle.read(data,size,data.length-size,size);if(!next.bytesRead)break;size+=next.bytesRead;}
  if(size>max||size!==held.size)throw Error('Reference size changed during bounded diagnostic reading.');
  return data.subarray(0,size);
 }finally{await handle.close();}
}
async function verifyReference(output,root){
 let diagnostic;
 try{
  const file=path.join(output,referenceFiles[1].path),stat=await fs.lstat(file);
  if(!stat.isFile()||stat.size!==referenceFiles[1].bytes)throw Error('Pinned model size/type mismatch: reference-output.f32');
  const baseline=await readBoundedReference(baselinePath,{exact:true}),actual=await readBoundedReference(file);
  diagnostic=referenceDiagnostic(actual,baseline);
  if(!diagnostic.shapeMatches||!diagnostic.finite||!diagnostic.withinReportedRuntimeBound)throw Error('Fresh PyTorch reference must be complete, finite and match the fixed baseline raw values within existing <3e-5.');
  return {...diagnostic,accepted:true};
 }catch(original){
  try{
   if(!diagnostic){
    const file=path.join(output,referenceFiles[1].path),stat=await fs.lstat(file);
    if(!stat.isFile()||stat.size>referenceFiles[1].bytes){
     diagnostic={schema:1,diagnosticOnly:true,rawRead:false,
      actualBytes:stat.size,actualType:stat.isFile()?'regular':stat.isSymbolicLink()?'symlink':stat.isDirectory()?'directory':'nonregular',
      expectedBytes:referenceFiles[1].bytes,actualSha256:null,maxAbsoluteDifference:null,
      note:'Oversized or nonregular output was not read. Preserve the original integrity failure.'};
    }else{
     const baseline=await readBoundedReference(baselinePath,{exact:true}),actual=await readBoundedReference(file);
     diagnostic=referenceDiagnostic(actual,baseline);
    }
   }
   await fs.writeFile(path.join(root,'reference-diagnostic.json'),JSON.stringify(diagnostic,null,2)+'\n',{flag:'wx',mode:0o600});
  }catch(error){console.error('Reference diagnostic could not be retained: '+error.message);}
  throw original;
 }
}
async function verifyExport(output,root){
 await verify(output,[...manifests.realesrgan.files,referenceFiles[0]]);
 const conversion=JSON.parse(await fs.readFile(path.join(output,'conversion.json'),'utf8'));
 for(const key of Object.keys(manifests.realesrgan.conversion))if(JSON.stringify(conversion[key])!==JSON.stringify(manifests.realesrgan.conversion[key]))throw Error('Pinned export provenance differs: '+key);
 const referenceComparison=await verifyReference(output,root);
 return {conversion,referenceComparison};
}
async function acquireFile(root,entry,fetcher=fetch){
 const target=path.join(root,entry.path),partial=target+'.partial';
 await fs.mkdir(path.dirname(target),{recursive:true,mode:0o700});
 const handle=await fs.open(partial,'wx',0o600);let closed=false,published=false,bytes=0;const hash=createHash('sha256');
 try{
  let chunks;
  if(entry.local)chunks=[await fs.readFile(entry.local)];
  else{
   const response=await fetcher(entry.url,{signal:AbortSignal.timeout(120000)});
   if(!response.ok||!response.body)throw Error('Pinned model acquisition failed: '+response.status);
   chunks=response.body;
  }
  for await(const chunk of chunks){
   bytes+=chunk.length;if(bytes>entry.bytes)throw Error('Model response exceeded its pinned size: '+entry.path);
   hash.update(chunk);await handle.writeFile(chunk);
  }
  if(bytes!==entry.bytes||hash.digest('hex')!==entry.sha256)throw Error('Pinned model integrity check failed: '+entry.path);
  await handle.sync();await handle.close();closed=true;
  // Each package directory is create-new; do not replace any occupied destination.
  await fs.link(partial,target);published=true;await fs.unlink(partial);
 }finally{
  if(!closed)await handle.close();
  if(!published)await fs.unlink(partial);
 }
}
function exportLog(result){
 return Buffer.concat([Buffer.from('STDOUT (first 8192 bytes)\n'),Buffer.from(String(result.stdout||'')).subarray(0,8192),
  Buffer.from('\nSTDERR (first 8192 bytes)\n'),Buffer.from(String(result.stderr||'')).subarray(0,8192)]);
}
async function acquire(consent,destination,python,{fetcher=fetch,convert=run}={}){
 if(consent!=='--explicit-qualification-consent'||!destination||!python)throw Error('Supply explicit qualification consent, a create-new disposable directory and the pinned export Python; never acquire implicitly.');
 const root=path.resolve(destination);await fs.mkdir(root,{mode:0o700});
 for(const name of ['sam','lama','depth']){
  const folder=path.join(root,name);await fs.mkdir(folder,{mode:0o700});
  for(const entry of sources(name))await acquireFile(folder,entry,fetcher);
  await verify(folder,manifests[name].files);
 }
 const weights=upstream.files.find(file=>file.path==='realesr-general-x4v3.pth');
 await acquireFile(root,weights,fetcher);
 const output=path.join(root,'realesrgan');
 let exported;
 try{exported=await convert(python,[path.join(repo,'scripts/models/export-realesrgan.py'),path.join(root,weights.path),output],{timeout:180000,maxBuffer:1024*1024,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});}
 catch(error){
  try{await fs.writeFile(path.join(root,'realesrgan-export.log'),exportLog(error),{flag:'wx',mode:0o600});}
  catch(logError){console.error('Export log could not be retained: '+logError.message);}
  throw error;
 }
 let logFailure;
 try{await fs.writeFile(path.join(root,'realesrgan-export.log'),exportLog(exported),{flag:'wx',mode:0o600});}
 catch(error){logFailure=error;console.error('Export log could not be retained: '+error.message);}
 const {conversion,referenceComparison}=await verifyExport(output,root);
 if(logFailure)throw logFailure;
 const record={schema:1,qualificationOnly:true,packages:Object.fromEntries(Object.entries(manifests).map(([name,m])=>[name,{revision:m.revision,files:m.files.map(({path,bytes,sha256})=>({path,bytes,sha256}))}])),referenceFiles:referenceFiles.map((file,index)=>index===1?{...file,sha256:referenceComparison.actualSha256}:file),referenceComparison,conversion};
 await fs.writeFile(path.join(root,'acquisition.json'),JSON.stringify(record,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log('All four pinned optional qualification packages verified; no app model installed.');
 return root;
}
if(require.main===module)acquire(...process.argv.slice(2)).catch(error=>{console.error(error);process.exitCode=1;});
module.exports={acquire,acquireFile,verify,verifyReference,verifyExport,referenceDiagnostic,exportLog,baselinePath,sources,manifests,referenceFiles};
