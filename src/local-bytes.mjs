/** Read an explicitly imported file without fetching a data URL through connect-src. */
export function embeddedDataBlob(url,maxBytes,label){
 if(typeof url!=='string'||!url.startsWith('data:'))throw Error('Restore the embedded '+label+' before exporting.');
 if(url.length>Math.ceil(maxBytes/3)*4+1024)throw Error('Choose an embedded '+label+' below the export size limit.');
 const comma=url.indexOf(','),header=url.slice(5,comma);
 if(comma<0||header.length>1024||!header.endsWith(';base64'))throw Error('Reimport this '+label+' as a base64 local file before exporting.');
 let raw;try{raw=atob(url.slice(comma+1));}catch{throw Error('Reimport this '+label+'; its embedded base64 data is malformed.');}
 if(raw.length>maxBytes)throw Error('Choose an embedded '+label+' below the export size limit.');
 return new Blob([Uint8Array.from(raw,c=>c.charCodeAt(0))],{type:header.split(';')[0]});
}
