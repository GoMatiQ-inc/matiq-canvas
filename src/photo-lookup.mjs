const formats=['cube','3dl','look'];
export function localLookup(value){
 if(!value||typeof value!=='object'||typeof value.data!=='string'||!value.data.length||value.data.length>8*1024*1024||new TextEncoder().encode(value.data).byteLength>8*1024*1024||!formats.includes(value.lutFormat)||typeof value.fileName!=='string'||!value.fileName.trim()||value.fileName.length>255||/[\\/\x00-\x1f]/.test(value.fileName))throw Error('Choose a local CUBE, 3DL or LOOK table below eight MiB with its original file name.');
 return {data:value.data,lutFormat:value.lutFormat,fileName:value.fileName};
}
export function lookupParams(settings={}){
 if(settings.file!==undefined)throw Error('Choose the lookup table through Import local LUT; file paths are not retained in Photo edits.');
 const interpolation=settings.interpolation??'trilinear',dither=settings.dither??false;
 if(!['trilinear','tetrahedral'].includes(interpolation)||typeof dither!=='boolean')throw Error('Choose trilinear or tetrahedral LUT interpolation and an explicit dither setting.');
 const choice=settings.lut??'neutral',builtins={neutral:'none','warm film':'warm','cool film':'cool','high contrast':'monoContrast'};
 if(choice==='custom local file')return {...localLookup(settings),interpolation,dither};
 if(!Object.hasOwn(builtins,choice))throw Error('Choose a listed color lookup or import a local LUT.');
 return {lut:builtins[choice],interpolation,dither};
}
