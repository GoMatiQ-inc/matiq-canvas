function jpegFrame(bytes){
 if(bytes[0]!==255||bytes[1]!==216)throw Error('Decode an actual JPEG file before checking its frame.');
 let at=2;
 while(at+3<bytes.length){
  if(bytes[at++]!==255)throw Error('Preserve a valid JPEG marker stream.');while(bytes[at]===255)at++;const marker=bytes[at++];
  if(marker===218||marker===217)break;const size=bytes.readUInt16BE(at);if(size<2||at+size>bytes.length)throw Error('Preserve complete JPEG marker segments.');
  if(marker===192||marker===194)return {marker,width:bytes.readUInt16BE(at+5),height:bytes.readUInt16BE(at+3)};at+=size;
 }
 throw Error('Retain a baseline or progressive JPEG frame.');
}
module.exports={jpegFrame};
