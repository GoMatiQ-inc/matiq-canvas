// Bottom-to-top order shared by the Photo panel and native layer creation.
export function photoLayers(image={}){
 const entries=[['pixel','pixelLayers'],['vector','vectorLayers'],['adjustment','adjustments']].flatMap(([kind,field])=>(image[field]||[]).map((layer,index)=>({kind,layer,key:kind+':'+(layer.id??'@'+index)})));
 const byKey=new Map(entries.map(entry=>[entry.key,entry]));if(byKey.size!==entries.length)throw Error('Keep unique IDs for each Photo layer.');
 if(image.layerOrder===undefined)return entries;
 if(!Array.isArray(image.layerOrder)||image.layerOrder.length!==entries.length||new Set(image.layerOrder).size!==entries.length||image.layerOrder.some(key=>!byKey.has(key)))throw Error('Restore one unique stacking position for every Photo layer.');
 return image.layerOrder.map(key=>byKey.get(key));
}
export function reconcilePhotoLayerOrder(before,image){
 const previous=photoLayers(before),next=photoLayers({...image,layerOrder:undefined}),keys=new Set(next.map(entry=>entry.key));
 if(JSON.stringify(image.layerOrder)!==JSON.stringify(before.layerOrder)){photoLayers(image);return;}
 if(previous.length===next.length&&previous.every(entry=>keys.has(entry.key)))return;
 const old=new Set(previous.map(entry=>entry.key));image.layerOrder=[...previous.filter(entry=>keys.has(entry.key)),...next.filter(entry=>!old.has(entry.key))].map(entry=>entry.key);
}

export function nativeJournal(image){
 if((image.nativeEdits?.length||0)>=4096)throw Error('Keep at most 4096 ordered image editing actions.');
 if(!image.nativeEdits){image.nativeBaselineChanges=structuredClone(image.nativeLayerChanges||[]);image.nativeEdits=[];}return image.nativeEdits;
}
