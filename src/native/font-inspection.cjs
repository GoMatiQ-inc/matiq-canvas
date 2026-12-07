const fs=require('node:fs/promises'),path=require('node:path');
const {PhotoEngine}=require('./photo.cjs');
const {writeAtomicFile,finishAtomicCleanup}=require('./atomic-file.cjs');
async function inspectFont({binary,root,base64}){
 if(typeof base64!=='string'||!base64.length||base64.length>Math.ceil(8*1024*1024/3)*4||!/^[A-Za-z0-9+/]*={0,2}$/.test(base64))throw Error('Choose a valid local font below eight MiB.');
 const bytes=Buffer.from(base64,'base64');if(bytes.toString('base64')!==base64||bytes.length>8*1024*1024)throw Error('Choose a local font below eight MiB.');
 await fs.mkdir(root,{recursive:true,mode:0o700});const folder=await fs.mkdtemp(path.join(root,'inspect-')),engine=new PhotoEngine({binary,root:folder,label:'font inspection',timeout:15000});
 let primaryError;try{
  const file=path.join(folder,'selected.font');await writeAtomicFile(file,bytes);
  const registered=await engine.request('canvas.registerFont',{path:file,alias:'CanvasImportedFace'});
  if(!registered.families?.includes('CanvasImportedFace'))throw Error('Choose a font that can be registered from its exact local bytes.');
  const info=await engine.request('engine.execute',{command:'type.fonts',params:{family:'CanvasImportedFace'}});
  if(info.faces?.length!==1)throw Error('Choose individual font faces. Extract a font collection into separate licensed files before importing.');
  const face=info.faces[0],axis=face.axes?.find(a=>a[0]==='wght'),weight=Number(face.weight);
  if(!Number.isFinite(weight)||weight<1||weight>1000||axis&&(!axis.slice(1).every(Number.isFinite)||axis[1]<1||axis[3]>1000||axis[1]>axis[2]||axis[2]>axis[3]))throw Error('Choose a font with a valid CSS weight or weight-axis range.');
  return {weight,style:face.italic?'italic':'normal',variable:!!face.axes?.length,...(axis?{weight_range:[axis[1],axis[3]]}:{})};
 }catch(error){primaryError=error;throw error;}finally{
  // Never remove a worker's files before its exit has been confirmed.
  await finishAtomicCleanup(primaryError,async()=>{await engine.dispose();await fs.rm(folder,{recursive:true,force:true});});
 }
}
module.exports={inspectFont};
