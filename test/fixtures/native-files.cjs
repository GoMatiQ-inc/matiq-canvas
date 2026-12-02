// Synthetic uncompressed 16-bit CFA DNG. No camera sample or user data is included.
function dng(width=32,height=24){
 const short=values=>{const b=Buffer.alloc(values.length*2);values.forEach((v,i)=>b.writeUInt16LE(v,i*2));return b;},long=value=>{const b=Buffer.alloc(4);b.writeUInt32LE(value);return b;},rational=values=>{const b=Buffer.alloc(values.length*8);values.forEach((v,i)=>{b.writeInt32LE(v,i*8);b.writeInt32LE(1,i*8+4);});return b;};
 const pixels=Buffer.alloc(width*height*2);for(let y=0;y<height;y++)for(let x=0;x<width;x++)pixels.writeUInt16LE(2000+Math.round(x/(width-1)*50000),(y*width+x)*2);
 const entries=[[256,4,long(width)],[257,4,long(height)],[258,3,short([16])],[259,3,short([1])],[262,3,short([32803])],[271,2,Buffer.from('Canvas\0')],[272,2,Buffer.from('Synthetic CFA\0')],[273,4,long(0)],[277,3,short([1])],[278,4,long(height)],[279,4,long(pixels.length)],[284,3,short([1])],[33421,3,short([2,2])],[33422,1,Buffer.from([0,1,1,2])],[50706,1,Buffer.from([1,4,0,0])],[50708,2,Buffer.from('Canvas Synthetic CFA\0')],[50714,4,long(0)],[50717,4,long(65535)],[50721,10,rational([1,0,0,0,1,0,0,0,1])],[50728,5,rational([1,1,1])],[50778,3,short([23])]].sort((a,b)=>a[0]-b[0]);
 const sizes={1:1,2:1,3:2,4:4,5:8,10:8},base=8+2+entries.length*12+4;let offset=base;const blocks=[];const header=Buffer.alloc(base);header.write('II');header.writeUInt16LE(42,2);header.writeUInt32LE(8,4);header.writeUInt16LE(entries.length,8);
 for(const [i,[tag,type,bytes]]of entries.entries()){const at=10+i*12;header.writeUInt16LE(tag,at);header.writeUInt16LE(type,at+2);header.writeUInt32LE(bytes.length/sizes[type],at+4);if(tag===273){header.writeUInt32LE(base+entries.filter(e=>e[2].length>4).reduce((n,e)=>n+e[2].length,0),at+8);}else if(bytes.length<=4)bytes.copy(header,at+8);else{header.writeUInt32LE(offset,at+8);blocks.push(bytes);offset+=bytes.length;}}
 return Buffer.concat([header,...blocks,pixels]);
}
function patternedDng(){const bytes=dng(32,24),start=bytes.length-32*24*2;for(let y=0;y<24;y++)for(let x=0;x<32;x++)bytes.writeUInt16LE(1000+((x*1973+y*3191+x*y*347)%52000),start+(y*32+x)*2);return bytes;}
function previewDng(jpeg){
 const original=dng(32,24),count=original.readUInt16LE(8),start=8+2+count*12+4,records=[],sizes={1:1,2:1,3:2,4:4,5:8,10:8};
 for(let i=0;i<count;i++){const record=Buffer.from(original.subarray(10+i*12,22+i*12)),tag=record.readUInt16LE(0),type=record.readUInt16LE(2),n=record.readUInt32LE(4);if(n*sizes[type]>4||tag===273)record.writeUInt32LE(record.readUInt32LE(8)+24,8);if(tag===259)record.writeUInt16LE(65000,8);records.push(record);}
 for(const [tag,value]of [[513,original.length+24],[514,jpeg.length]]){const record=Buffer.alloc(12);record.writeUInt16LE(tag);record.writeUInt16LE(4,2);record.writeUInt32LE(1,4);record.writeUInt32LE(value,8);records.push(record);}
 records.sort((a,b)=>a.readUInt16LE(0)-b.readUInt16LE(0));const header=Buffer.alloc(start+24);original.copy(header,0,0,8);header.writeUInt16LE(records.length,8);records.forEach((record,i)=>record.copy(header,10+i*12));return Buffer.concat([header,original.subarray(start),jpeg]);
}
module.exports={dng,patternedDng,previewDng};
