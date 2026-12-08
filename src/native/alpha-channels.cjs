const {nativeAlphaStroke}=require('./paint.cjs'),{validateChannelTransforms}=require('../photo-channels.mjs'),{coverageBinding}=require('../photo-coverage-binding.mjs');
function validateChannels(channels,{nativeSource,depth,brushAssets,selectionChecks=new Map()}={}){
 const channelIds=new Set(),channelNames=new Set(),nativeChannelIndices=new Set();if(channels!==undefined&&(!Array.isArray(channels)||channels.length>32))throw Error('Keep at most 32 saved alpha channels per image.');
 for(const channel of channels||[]){
  if(!channel||typeof channel.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(channel.id)||channelIds.has(channel.id))throw Error('Restore unique retained alpha channel identities.');channelIds.add(channel.id);
  const imported=channel.nativeIndex!==undefined;
  if(imported&&(!nativeSource||!Number.isSafeInteger(channel.nativeIndex)||channel.nativeIndex<0||nativeChannelIndices.has(channel.nativeIndex)||typeof channel.originalName!=='string'))throw Error('Restore a unique imported alpha channel identity.');if(imported)nativeChannelIndices.add(channel.nativeIndex);
  if(channel.deleted!==undefined&&(typeof channel.deleted!=='boolean'||!imported))throw Error('Retain imported alpha deletion as an explicit choice.');
  if(typeof channel.name!=='string'||!channel.name.trim()||channel.name!==channel.name.trim()||channel.name.length>120||!channel.deleted&&channelNames.has(channel.name.toLowerCase())&&(!imported||channel.name!==channel.originalName))throw Error('Use unique alpha channel names between 1 and 120 characters.');if(!channel.deleted)channelNames.add(channel.name.toLowerCase());
  if(channel.spot!==undefined){const spot=channel.spot;if(!spot||typeof spot!=='object'||Array.isArray(spot)||Object.keys(spot).sort().join(',')!=='color,solidity'||!Number.isFinite(spot.solidity)||spot.solidity<0||spot.solidity>100||!(typeof spot.color==='string'&&/^#[a-fA-F0-9]{6}$/.test(spot.color)||Array.isArray(spot.color)&&spot.color.length===3&&spot.color.every(v=>Number.isFinite(v)&&v>=0&&v<=1)))throw Error('Choose a spot ink color and solidity between 0 and 100 percent.');}
  const selection=channel.selection;
  if(selection!==undefined||!imported){
   const binding=coverageBinding(selection);if(typeof binding==='object'){if(binding.width!==selection.width||binding.height!==selection.height)throw Error('Restore matching retained alpha coverage dimensions.');}
   else{
   if(!selection||typeof selection.source!=='string'||!/^data:image\/png;base64,/.test(selection.source)||selection.source.length>24*1024*1024)throw Error('Restore an embedded PNG selection below 18 MiB for each alpha channel.');
   let size=selectionChecks.get(selection.source);if(!size){const bytes=Buffer.from(selection.source.split(',')[1],'base64');if(bytes.length<24||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Restore each alpha channel at its retained selection dimensions.');size=[bytes.readUInt32BE(16),bytes.readUInt32BE(20)];selectionChecks.set(selection.source,size);}if(size[0]!==selection.width||size[1]!==selection.height)throw Error('Restore each alpha channel at its retained selection dimensions.');
   }
  }
  if(channel.strokes!==undefined&&(!Array.isArray(channel.strokes)||channel.strokes.length>10000))throw Error('Keep at most ten thousand strokes in each alpha channel.');for(const stroke of channel.strokes||[]){coverageBinding(stroke,'selectionSource');nativeAlphaStroke(stroke,{depth,channel:0,brushAssets});}validateChannelTransforms(channel);
 }
}
// Duplicate the immutable original plane, preserving native channel precision and ink metadata.
async function duplicateOriginalChannel(engine,jobs,{checkpoint,channel,destination,width,height,original}){
 const identity=rows=>rows.map(({index,name,path,width,height})=>({index,name,path,width,height})),before=await engine.request('session.list'),same=rows=>JSON.stringify(identity(rows))===JSON.stringify(identity(before.documents));let owned=false,released=false,primary;
 const execute=(command,params={})=>engine.request('engine.execute',{command,params}),cleanup=async()=>{
  if(await jobs?.skipNativeCleanup()){released=true;return;}if(released)return;
  const now=await engine.request('session.list');
  if(now.documents.length===before.documents.length&&same(now.documents))released=true;
  else if(now.documents.length===before.documents.length+1&&same(now.documents.slice(0,-1))&&now.documents.at(-1).path===checkpoint){owned=true;await engine.request('doc.close',{index:before.documents.length});released=true;}
  else throw Error('Preserve the original channel: its temporary native document ownership changed.');
  if(before.active!==null&&before.active!==undefined)await execute('document.activate',{document:before.active});
 };
 jobs?.track(cleanup,cleanup);
 try{
  const opened=await engine.request('doc.open',{path:checkpoint}),now=await engine.request('session.list');
  if(opened.index!==before.documents.length||now.documents.length!==before.documents.length+1||!same(now.documents.slice(0,-1))||now.documents.at(-1).path!==checkpoint)throw Error('Append the exact immutable original before restoring channel coverage.');owned=true;
  if(opened.warnings?.length)throw Error('Review native warnings before restoring original channel coverage.');
  const info=await engine.request('doc.inspect'),row=info.channels?.alpha?.[channel];if(info.width!==width||info.height!==height||!row||row.name!==original.name||!!row.spot!==!!original.spot)throw Error('Restore the original canvas and alpha or spot identity before resetting channel transforms.');
  const copied=await execute('channel.duplicate',{channel,document:destination,name:original.name});if(!Number.isSafeInteger(copied.channel))throw Error('Retain the copied original channel index before resetting its transforms.');return copied.channel;
 }catch(error){primary=error;throw error;}
 finally{try{await cleanup();jobs?.forget(cleanup);}catch(error){if((owned||!released)&&jobs?.active)jobs.active.nativeCleanupFailed=true;const failure=new AggregateError([primary,error].filter(Boolean),'Original channel cleanup needs recovery. Preserve the photo and retry owned cleanup.');failure.retryCleanup=cleanup;throw failure;}}
}
module.exports={validateChannels,duplicateOriginalChannel};
