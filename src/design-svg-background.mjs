import {linearSvgLayers} from './design-shared-fields.mjs';
export function nativeSvgPageBackground(kind,scene,size,paint,images,budget){
 const node=scene?.objects?.[0];
 if(kind==='gradient'){
  if(!node||node.kind!=='rect'||node.objectId!==undefined||node.width!==size.width||node.height!==size.height||!['linear','radial'].includes(node.fill?.kind)||JSON.stringify(node.matrix)!==JSON.stringify([1,0,0,1,size.width/2,size.height/2])||node.opacity!==1||node.stroke||node.styles?.length||node.clips?.length)throw Error('Restore the exact prepared native page gradient before SVG composition.');
  return paint(['M0 0L'+size.width+' 0L'+size.width+' '+size.height+'L0 '+size.height+'Z'],node.fill,1);
 }
 if(kind==='image'){
  const base='<rect x="0" y="0" width="'+size.width+'" height="'+size.height+'" fill="#ffffff"/>';
  if(scene.background!=='#ffffffff')throw Error('Restore the exact prepared native image page base before SVG composition.');
  if(node?.kind==='rect'&&node.fill?.kind==='pattern'){
   if(node.objectId!==undefined||node.width!==size.width||node.height!==size.height||JSON.stringify(node.matrix)!==JSON.stringify([1,0,0,1,size.width/2+.5,size.height/2+.5])||!Number.isFinite(node.opacity)||node.opacity<0||node.opacity>1||node.stroke||node.styles?.length||node.clips?.length)throw Error('Restore the exact prepared native page tile geometry before SVG composition.');
   const tile=paint(['M0.5 0.5L'+(size.width+.5)+' 0.5L'+(size.width+.5)+' '+(size.height+.5)+'L0.5 '+(size.height+.5)+'Z'],node.fill,node.opacity);
   return linearSvgLayers([base,tile],size,budget,['source-over','source-over']);
  }
  const markup=node?.kind==='image'&&node.objectId&&images.get(node.objectId);
  if(typeof markup!=='string'||!markup)throw Error('Restore the exact owned native background image field before SVG composition.');
  return linearSvgLayers([base,markup],size,budget,['source-over','source-over']);
 }
 throw Error('Choose a supported native gradient or image page background.');
}
