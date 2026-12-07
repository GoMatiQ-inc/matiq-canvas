const HASH=/^[a-f0-9]{64}$/;
export function validateBrushAssets(assets=[],strokes=[]){
 if(!Array.isArray(assets)||assets.length>32)throw Error('Keep at most 32 retained PNG brush tips in one image.');
 if(!Array.isArray(strokes))throw Error('Restore the retained brush stroke list.');
 const byHash=new Map();let total=0;
 for(const asset of assets){
  if(!asset||typeof asset!=='object'||!HASH.test(asset.hash)||byHash.has(asset.hash))throw Error('Restore unique SHA256 identities for retained PNG brush tips.');
  if(typeof asset.name!=='string'||!asset.name.trim()||asset.name!==asset.name.trim()||Array.from(asset.name).length>120||/[\x00-\x1f\x7f]/.test(asset.name))throw Error('Name each PNG brush tip with one to 120 characters without surrounding spaces or control characters.');
  if(typeof asset.source!=='string'||!asset.source.startsWith('data:image/png;base64,')||asset.source.length>12*1024*1024)throw Error('Retain the original PNG brush tip below eight MiB.');
  const encoded=asset.source.slice(22);if(encoded.length%4||!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded))throw Error('Restore complete base64 PNG brush tip bytes.');
  const bytes=encoded.length/4*3-(encoded.endsWith('==')?2:encoded.endsWith('=')?1:0);total+=bytes;
  if(bytes<33||bytes>8*1024*1024||total>16*1024*1024)throw Error('Keep retained PNG brush tip bytes within eight MiB each and sixteen MiB per image.');
  if(!Number.isInteger(asset.width)||!Number.isInteger(asset.height)||asset.width<1||asset.height<1||asset.width>2500||asset.height>2500||asset.width*asset.height>1048576)throw Error('Choose a sampled PNG brush tip up to one megapixel and 2500 pixels per side.');
  byHash.set(asset.hash,asset);
 }
 const used=new Set();
 for(const stroke of strokes){const hash=stroke?.brush?.asset;if(hash===undefined)continue;if(!HASH.test(hash)||!byHash.has(hash))throw Error('Restore the original retained PNG brush tip before replaying its stroke.');used.add(hash);}
 const referenced=[...used].map(hash=>byHash.get(hash));
 if(referenced.length>8||referenced.reduce((sum,asset)=>sum+asset.width*asset.height,0)>4*1048576)throw Error('Keep the active PNG brush tips within eight presets and four megapixels before replaying.');
 return referenced;
}

export function bindBrushAsset(image,catalog,brush){
 if(brush?.asset===undefined)return;
 const asset=validateBrushAssets(catalog,[{brush}])[0],current=image.brushAssets===undefined?[]:image.brushAssets;validateBrushAssets(current,[]);const existing=current.find(row=>row.hash===asset.hash);
 if(existing&&(existing.source!==asset.source||existing.width!==asset.width||existing.height!==asset.height))throw Error('Restore matching original PNG brush bytes before painting this image.');
 const next=existing?current:[...current,structuredClone(asset)];validateBrushAssets(next,[{brush}]);image.brushAssets=next;
}
export function brushAssetStrokes(graph){
 return [graph,...(graph.pixelLayers||[]),...(graph.vectorLayers||[]),...(graph.adjustments||[]),...(graph.channels||[])].flatMap(row=>[...(row.strokes||[]),...(row.mask||[])]);
}
