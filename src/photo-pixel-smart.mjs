export function pixelSmartKey(target){
 if(!target||target.kind!=='pixel'||typeof target.id!=='string'||!target.id.length||target.id.length>100)throw Error('Choose a retained generated pixel-layer target.');
 return 'pixel:'+target.id;
}
export function pixelIsSmart(layer){return !!layer?.nativeSmartSource||(layer?.moves||[]).some(move=>move.kind==='convertSmart');}
export function sourceReference(reference){
 if(!reference||typeof reference.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(reference.id)||typeof reference.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(reference.sourceHash))throw Error('Import and review a retained local replacement before applying it.');
 return {id:reference.id,sourceHash:reference.sourceHash};
}
export function pixelSmartAction(image,target,action){
 pixelSmartKey(target);const layer=image.pixelLayers?.find(layer=>layer.id===target.id);
 if(!layer||!pixelIsSmart(layer))throw Error('Convert the selected pixel layer before using smart-object actions.');
 if(layer.locked)throw Error('Unlock '+layer.name+' before changing its smart object.');
 if(!['replaceContents','resetSmart','embedSmart'].includes(action.kind))throw Error('Choose a supported pixel smart-object action.');
 const next=structuredClone(action);if(next.kind==='replaceContents'){next.nativeSource=sourceReference(next.nativeSource);if(next.linked!==undefined&&typeof next.linked!=='boolean')throw Error('Choose an explicit local-source link state.');}
 if(layer.moves.length>=4096)throw Error('Keep at most 4096 pixel layer moves.');
 layer.moves.push({after:layer.strokes?.length||0,afterMask:layer.mask?.length||0,...next});delete image.nativeProject;return next;
}
export function convertPixelSmart(image,id){
 const layer=image.pixelLayers?.find(layer=>layer.id===id);if(!layer||pixelIsSmart(layer))throw Error('Select an unconverted generated pixel layer.');
 if(layer.locked)throw Error('Unlock '+layer.name+' before converting it.');
 if(layer.nativePlacement)throw Error('Convert a newly painted pixel layer; conversion of retained refinements is still being connected.');
 if((layer.moves?.length||0)>=4096)throw Error('Keep at most 4096 pixel layer moves.');
 const action={kind:'convertSmart',after:layer.strokes?.length||0,afterMask:layer.mask?.length||0,maskPresent:!!(layer.maskPresent||layer.mask?.length),maskEnabled:layer.maskEnabled!==false};layer.moves||=[];layer.moves.push(action);layer.maskPresent=false;layer.maskEnabled=true;delete image.nativeProject;return action;
}
