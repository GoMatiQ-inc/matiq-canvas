const fs=require('node:fs/promises'),path=require('node:path');
const {patternTile}=require('./pattern-tile.cjs'),{writeAtomicFile,finishAtomicCleanup}=require('./atomic-file.cjs'),{PhotoEngine}=require('./photo.cjs');
const {validateBrushAssets}=require('../photo-brush-assets.mjs');
class NativeBrushAssets{
 constructor({engine,root}){this.engine=engine;this.root=root;this.entries=new Map();this.tail=Promise.resolve();}
 prepare(assets,strokes){
  const result=this.tail.then(()=>this.prepareOwned(assets,strokes));this.tail=result.then(()=>{},()=>{});return result;
 }
 async prepareOwned(assets,strokes){
  const referenced=validateBrushAssets(assets,strokes).map(asset=>({hash:asset.hash})),decoded=new Map();
  for(const asset of assets||[]){const tip=patternTile(asset.source);if(tip.hash!==asset.hash||tip.width!==asset.width||tip.height!==asset.height)throw Error('The retained PNG brush tip changed. Restore its exact original bytes and dimensions.');decoded.set(asset.hash,tip);}
  if(!referenced.length)return new Map();
  const execute=(command,params)=>this.engine.request('engine.execute',{command,params}),presets=(await execute('brush.presets.list',{})).presets;
  if(!Array.isArray(presets))throw Error('Restore the native brush preset inventory before replaying.');
  const existing=new Map(presets.map(item=>[item.name.toLowerCase(),item])),needed=new Set(referenced.map(asset=>asset.hash));
  for(const [hash,entry]of this.entries){const current=existing.get(entry.name.toLowerCase());if(!current){this.entries.delete(hash);continue;}if(current.name!==entry.name||current.builtin||current.tip!=='sampled')throw Error('An owned native brush preset changed. Preserve the brush library and restart its isolated renderer.');}
  let pixels=[...this.entries.values()].reduce((sum,item)=>sum+item.pixels,0);
  const remove=async(hash,entry)=>{await execute('brush.presets.delete',{name:entry.name});this.entries.delete(hash);existing.delete(entry.name.toLowerCase());pixels-=entry.pixels;};
  const result=new Map();
  for(const asset of referenced){
   let entry=this.entries.get(asset.hash);
   if(entry){this.entries.delete(asset.hash);this.entries.set(asset.hash,entry);result.set(asset.hash,entry.name);continue;}
   const tip=decoded.get(asset.hash),area=tip.width*tip.height,name='Canvas Brush '+asset.hash;
   if(existing.has(name.toLowerCase()))throw Error('A native brush already uses this retained tip identity. Preserve the unowned preset and restart the isolated renderer.');
   while(this.entries.size>=8||pixels+area>4*1048576){const victim=[...this.entries].find(([hash])=>!needed.has(hash));if(!victim)throw Error('Release an unused retained PNG brush tip before importing another.');await remove(...victim);}
   await fs.mkdir(path.join(this.root,'brush-assets'),{recursive:true,mode:0o700});
   const folder=await fs.mkdtemp(path.join(this.root,'brush-assets','import-')),file=path.join(folder,'tip.png');let imported,failure;
   try{
    await writeAtomicFile(file,tip.bytes);imported=await this.engine.request('canvas.importBrushTip',{path:file,name});
    if(imported?.name!==name||!Number.isInteger(imported.width)||!Number.isInteger(imported.height)||imported.width<1||imported.height<1||imported.width>tip.width||imported.height>tip.height)throw Error('Restore the exact named native sampled PNG brush tip before replaying.');
    entry={name,pixels:area};this.entries.set(asset.hash,entry);existing.set(name.toLowerCase(),{name,builtin:false,tip:'sampled'});pixels+=area;result.set(asset.hash,name);
   }catch(error){
    failure=error;
    // The stable name was absent before this serialized import. Clean only its confirmed new preset.
    try{const after=(await execute('brush.presets.list',{})).presets,newName=imported?.name||name,current=after?.find(item=>item.name===newName);if(current&&!existing.has(newName.toLowerCase())&&!current.builtin)await execute('brush.presets.delete',{name:newName});}catch(cleanup){throw new AggregateError([error,cleanup],'Native brush import cleanup failed. Preserve its isolated renderer before retrying.');}
    throw error;
   }finally{await finishAtomicCleanup(failure,async()=>{await fs.rm(folder,{recursive:true,force:true});});}
  }
  return result;
 }
 dispose(){
  const result=this.tail.then(()=>this.disposeOwned());this.tail=result.then(()=>{},()=>{});return result;
 }
 async disposeOwned(){
  if(!this.entries.size)return;
  const execute=(command,params)=>this.engine.request('engine.execute',{command,params}),presets=(await execute('brush.presets.list',{})).presets;
  for(const [hash,entry]of this.entries){const current=presets.find(item=>item.name===entry.name);if(!current){this.entries.delete(hash);continue;}if(current.builtin||current.tip!=='sampled')throw Error('Preserve the changed native preset; dispose its isolated renderer to release owned brushes.');await execute('brush.presets.delete',{name:entry.name});this.entries.delete(hash);}
 }
}
async function inspectBrushAsset({binary,root,bytes,name}){
 if(!Buffer.isBuffer(bytes)||bytes.length>8*1024*1024)throw Error('Choose a local PNG brush tip below eight MiB.');
 const source='data:image/png;base64,'+bytes.toString('base64'),tip=patternTile(source),asset={hash:tip.hash,name,source,width:tip.width,height:tip.height};
 validateBrushAssets([asset],[{brush:{asset:asset.hash}}]);
 await fs.mkdir(root,{recursive:true,mode:0o700});const folder=await fs.mkdtemp(path.join(root,'inspect-brush-')),engine=new PhotoEngine({binary,root:folder,label:'brush inspection',timeout:15000}),manager=new NativeBrushAssets({engine,root:folder});
 let primaryError;try{await manager.prepare([asset],[{brush:{asset:asset.hash}}]);return {asset};}
 catch(error){primaryError=error;throw error;}finally{await finishAtomicCleanup(primaryError,async()=>{await engine.dispose();await fs.rm(folder,{recursive:true,force:true});});}
}
async function inspectBrushFile({binary,root,file}){
 const input=await fs.open(file,require('node:fs').constants.O_RDONLY|(require('node:fs').constants.O_NONBLOCK||0));
 try{
  const before=await input.stat({bigint:true});if(!before.isFile()||before.size>8n*1024n*1024n)throw Error('Choose a regular PNG brush file below eight MiB.');
  const bytes=Buffer.alloc(Number(before.size)+1);let count=0;
  while(count<bytes.length){const result=await input.read(bytes,count,bytes.length-count,null);if(!result.bytesRead)break;count+=result.bytesRead;}
  const after=await input.stat({bigint:true});if(BigInt(count)!==before.size||after.size!==before.size||after.mtimeNs!==before.mtimeNs||after.ctimeNs!==before.ctimeNs)throw Error('The PNG brush file changed while reading. Save it and choose it again.');
  return await inspectBrushAsset({binary,root,bytes:bytes.subarray(0,count),name:path.basename(file).trim()});
 }finally{await input.close();}
}
module.exports={NativeBrushAssets,inspectBrushAsset,inspectBrushFile};
