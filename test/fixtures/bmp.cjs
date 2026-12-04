function bmp(){
 const width=24,height=16,stride=width*3,bytes=Buffer.alloc(54+stride*height);bytes.write('BM');bytes.writeUInt32LE(bytes.length,2);bytes.writeUInt32LE(54,10);bytes.writeUInt32LE(40,14);bytes.writeInt32LE(width,18);bytes.writeInt32LE(height,22);bytes.writeUInt16LE(1,26);bytes.writeUInt16LE(24,28);bytes.writeUInt32LE(stride*height,34);
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){const i=54+y*stride+x*3;bytes[i]=x<width/2?0:255;bytes[i+1]=64;bytes[i+2]=x<width/2?255:0;}return bytes;
}
module.exports={bmp};
