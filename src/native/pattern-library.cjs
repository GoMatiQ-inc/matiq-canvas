const fs=require('node:fs/promises'),path=require('node:path');
const {PhotoEngine}=require('./photo.cjs'),{writeAtomicFile,finishAtomicCleanup}=require('./atomic-file.cjs'),{patternTile}=require('./pattern-tile.cjs');
async function inspectPatternLibrary({binary,root,bytes}){
 if(!Buffer.isBuffer(bytes)||bytes.length>8*1024*1024)throw Error('Choose a local PAT library below eight MiB.');
 await fs.mkdir(root,{recursive:true,mode:0o700});const folder=await fs.mkdtemp(path.join(root,'inspect-')),engine=new PhotoEngine({binary,root:folder,label:'pattern inspection',timeout:15000});
 let primaryError;try{const file=path.join(folder,'chosen.pat');await writeAtomicFile(file,bytes);const result=await engine.request('canvas.patternFile',{path:file});if(!Array.isArray(result.patterns)||!result.patterns.length||result.patterns.length>16)throw Error('Restore a bounded pattern catalog.');for(const tile of result.patterns){const decoded=patternTile(tile.source);if(decoded.width!==tile.width||decoded.height!==tile.height)throw Error('Restore matching PAT tile dimensions.');}return result;}
 catch(error){primaryError=error;throw error;}finally{await finishAtomicCleanup(primaryError,async()=>{await engine.dispose();await fs.rm(folder,{recursive:true,force:true});});}
}
module.exports={inspectPatternLibrary};
