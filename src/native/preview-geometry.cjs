const DISPLAY_SIDE=2048;
function sourceFrame(width,height,bounds){
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isSafeInteger)||bounds[0]!==0||bounds[1]!==0||bounds[2]!==width||bounds[3]!==height)throw Error('Keep the retained original: its artboard origin or bounds need a normalized Photo frame before editing.');
 return [0,0,width,height];
}
function previewGeometry(value,width,height,preview){
 const fields=['canvasSize','previewSize','scale','sourceBounds','version'];
 if(!value||value.version!==1||Object.keys(value).sort().join(',')!==fields.join(',')||!Array.isArray(value.canvasSize)||value.canvasSize.length!==2||value.canvasSize[0]!==width||value.canvasSize[1]!==height)throw Error('Restore the exact native canvas and display preview geometry.');
 sourceFrame(width,height,value.sourceBounds);
 const size=value.previewSize,scale=value.scale;
 if(!Array.isArray(size)||size.length!==2||!size.every(v=>Number.isSafeInteger(v)&&v>=1&&v<=DISPLAY_SIDE)||size[0]>width||size[1]>height||!Array.isArray(scale)||scale.length!==2||!scale.every(Number.isFinite)||scale[0]!==size[0]/width||scale[1]!==size[1]/height)throw Error('Restore the bounded display preview dimensions and exact source scales.');
 if(preview){
  if(preview.mime!=='image/png'||preview.profile!=='sRGB'||preview.width!==size[0]||preview.height!==size[1]||typeof preview.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(preview.base64))throw Error('Restore the matching native PNG display preview.');
  const header=Buffer.from(preview.base64.slice(0,44),'base64');
  if(header.length<33||!header.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||header.toString('ascii',12,16)!=='IHDR'||header.readUInt32BE(16)!==size[0]||header.readUInt32BE(20)!==size[1]||header[24]!==8||header[25]!==6)throw Error('Restore the exact RGBA8 PNG dimensions for the native display preview.');
 }
 return {version:1,canvasSize:[width,height],sourceBounds:[...value.sourceBounds],previewSize:[...size],scale:[...scale]};
}
module.exports={DISPLAY_SIDE,sourceFrame,previewGeometry};
