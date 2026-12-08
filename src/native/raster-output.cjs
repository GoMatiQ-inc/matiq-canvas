const fs=require('node:fs/promises'),{constants}=require('node:fs'),path=require('node:path'),{randomUUID,createHash}=require('node:crypto');
const MAX_BYTES=80*1024*1024;
async function encodedOutput(engine,root,params,check=()=>{},field=false){
 check();const child=engine.child,filename=engine.rasterOutputPath??(engine.rasterOutputPath=path.join(root,'raster-'+randomUUID()+'.bin'));
 const same=()=>{check();if(engine.child!==child||engine.failure)throw engine.failure||Error('Discard raster output from a replaced native export worker.');};
 const metadata=await engine.request(field?'canvas.saveImageField':'canvas.saveRasterOutput',{path:filename,...(field?{field:params}:{render:{mode:engine.renderMode,...params}})});same();
 const limit=field?Math.min(24*1024*1024,params.maxBytes??24*1024*1024):MAX_BYTES,size=metadata?.encodedBytes,expectedMime=field?'image/png':params.avif!=null?'image/avif':params.jpeg!=null?'image/jpeg':'image/png';
 if(!Number.isSafeInteger(size)||size<1||size>limit||!/^[a-f0-9]{64}$/.test(metadata.sha256||'')||metadata.mime!==expectedMime||![metadata.width,metadata.height].every(v=>Number.isInteger(v)&&v>0&&v<=4096))throw Error('Restore bounded native raster dimensions, byte count and SHA-256 before export.');
 const input=await fs.open(filename,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 let bytes,failure,closed=false,tail=Promise.resolve();
 const retryCleanup=()=>{const work=tail.then(async()=>{if(!closed)try{await input.close();closed=true;}catch(error){if(input.fd===-1)closed=true;throw error;}});tail=work.catch(()=>{});return work;};
 try{
  const before=await input.stat({bigint:true}),named=await fs.lstat(filename,{bigint:true});
  if(!before.isFile()||before.size!==BigInt(size)||before.nlink!==1n||named.isSymbolicLink()||named.dev!==before.dev||named.ino!==before.ino)throw Error('Preserve the exact owned native raster file before reading output.');
  bytes=Buffer.alloc(size);const hash=createHash('sha256');let offset=0;
  while(offset<size){same();const {bytesRead}=await input.read(bytes,offset,Math.min(64*1024,size-offset),offset);if(!bytesRead)throw Error('Restore every encoded native raster byte before export.');hash.update(bytes.subarray(offset,offset+bytesRead));offset+=bytesRead;}
  same();const after=await input.stat({bigint:true}),current=await fs.lstat(filename,{bigint:true});
  if(after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs||current.dev!==before.dev||current.ino!==before.ino||current.isSymbolicLink()||hash.digest('hex')!==metadata.sha256)throw Error('Reject changed native raster output and preserve its owned export job for cleanup.');
 }catch(error){failure=error;}
 try{await retryCleanup();}catch(error){const cleanup=new AggregateError([failure,error].filter(Boolean),'Native raster input closure needs recovery. Preserve its owned job until the descriptor is closed.');cleanup.retryCleanup=retryCleanup;Object.defineProperty(cleanup,'atomicFile',{enumerable:true,get:()=>({cleanupPending:!closed})});throw cleanup;}
 if(failure)throw failure;
 if(metadata.mime==='image/png'&&(bytes.length<33||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.toString('ascii',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==metadata.width||bytes.readUInt32BE(20)!==metadata.height||bytes[24]!==8||![2,6].includes(bytes[25]))||metadata.mime==='image/jpeg'&&(bytes.length<3||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)||metadata.mime==='image/avif'&&(bytes.length<16||bytes.toString('ascii',4,8)!=='ftyp'||!['avif','avis'].includes(bytes.toString('ascii',8,12))))throw Error('Restore matching native raster encoding and geometry before export.');
 const {encodedBytes,sha256,...result}=metadata;if(!field)engine.renderInfo=result.rendering||null;return {...result,base64:bytes.toString('base64')};
}
const renderOutput=(engine,root,params,check)=>encodedOutput(engine,root,params,check);
const renderImageField=(engine,root,params,check)=>encodedOutput(engine,root,params,check,true);
module.exports={renderOutput,renderImageField,MAX_BYTES};
