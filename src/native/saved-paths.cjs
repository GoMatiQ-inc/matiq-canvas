const fs=require('node:fs/promises'),{createHash}=require('node:crypto'),{outlinePath,validateNativePath}=require('./path-data.cjs');
// PSD and classic/BigTIFF containers can carry Photoshop clipping resources.
function photoshopPathContainer(bytes){return ['38425053','49492a00','4d4d002a','49492b00','4d4d002b'].includes(bytes.subarray(0,4).toString('hex'));}
async function readSavedPaths(engine,sourceHash){
 const inventory=await engine.request('canvas.savedPaths'),clipping=inventory.paths.find(p=>p.name===inventory.clippingPath?.name)?.index;
 return inventory.paths.map(p=>{if(typeof p.name!=='string'||!p.name.length||p.name.length>10000)throw Error('This saved-path name exceeds the editable metadata limit. The original remains retained.');return {id:'imported-path-'+createHash('sha256').update(sourceHash+':'+p.index).digest('hex').slice(0,32),nativeIndex:p.index,originalName:p.name,name:p.name,nativePath:validateNativePath(p.path),...(p.index===clipping?{clipping:true,clippingFlatness:inventory.clippingPath.flatness}:{})};});
}
async function restoreImportedClipping(engine,imported){
 if(!imported||imported.clippingRestored===true)return;
 if(!(await engine.request('canvas.savedPaths',{includeGeometry:false})).clippingPath)return;
 const file=await fs.open(imported.original,'r'),header=Buffer.alloc(4);try{await file.read(header,0,4,0);}finally{await file.close();}
 if(photoshopPathContainer(header))return engine.request('canvas.clippingMetadata',{action:'restore-psd'});
}
async function saveWorkPaths(engine,execute,graph,imported,geometry){
 const paths=graph.paths||[];
 if(graph.nativePathsManaged){
  if(!Array.isArray(imported?.paths))throw Error('Reimport the retained native file before managing its saved paths.');
  const managed=paths.filter(p=>p.nativeIndex!==undefined),seen=new Set();
  for(const p of managed){const original=imported.paths[p.nativeIndex];if(!original||original.id!==p.id||original.originalName!==p.originalName||seen.has(p.nativeIndex))throw Error('Restore the original saved-path identity before applying this edit.');seen.add(p.nativeIndex);}
  if(imported.paths.length||managed.length)await engine.request('canvas.syncSavedPaths',{expectedNames:imported.paths.map(p=>p.originalName),paths:managed.map(p=>({originalIndex:p.nativeIndex,name:p.name,path:outlinePath(p,{minimum:2,closed:p.closed??false})}))});
 }
 const added=paths.filter(p=>p.nativeIndex===undefined);if(!added.length)return;
 const existing=new Set((await engine.request('canvas.savedPaths',{includeGeometry:false})).paths.map(p=>p.name));
 for(const p of added){const base='Canvas - '+p.name;let name=base,index=2;while(existing.has(name))name=base+' ('+(index++)+')';await execute('path.set',{name,path:geometry.get(p.id)||outlinePath(p,{minimum:2,closed:p.closed??false})});existing.add(name);}
}
module.exports={readSavedPaths,saveWorkPaths,restoreImportedClipping,photoshopPathContainer};
