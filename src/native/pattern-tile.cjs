const {decode}=require('fast-png'),{createHash}=require('node:crypto');
function patternTile(source){
 if(typeof source!=='string'||!source.startsWith('data:image/png;base64,')||source.length>12*1024*1024)throw Error('Choose an embedded pattern PNG below 8 MiB.');
 const encoded=source.slice(22),bytes=Buffer.from(encoded,'base64');
 if(bytes.length>8*1024*1024||bytes.toString('base64')!==encoded||bytes.length<33||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||bytes.toString('ascii',12,16)!=='IHDR')throw Error('Choose a complete pattern PNG.');
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);if(!width||!height||width>4096||height>4096||width*height>1048576)throw Error('Choose a pattern tile up to one megapixel and 4096 pixels per side.');
 let image;try{image=decode(bytes);}catch(error){throw Error('Choose a readable pattern PNG: '+error.message);}
 if(image.width!==width||image.height!==height)throw Error('Restore matching pattern tile dimensions.');
 return {bytes,width,height,hash:createHash('sha256').update(bytes).digest('hex')};
}
module.exports={patternTile};
