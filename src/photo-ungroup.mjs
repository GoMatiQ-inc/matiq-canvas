import {nativeJournal,photoLayers} from './photo-layer-order.mjs';
import {retainedImportedLayers,retainedPixelAnchor} from './photo-imported-layers.mjs';
import {photoPlacementStack,placementKey} from './photo-placement.mjs';
export function ungroupImportedLayer(image,id){
 const tree=retainedImportedLayers(image),group=tree.find(l=>l.id===id),children=tree.filter(l=>l.parent===id);
 const stack=image.replay?photoPlacementStack(image):null,at=stack?.findIndex(row=>row.key==='native:'+id),generatedChildren=at>=0&&stack[at+1]?.depth>stack[at].depth;
 if(group?.kind!=='Group'||!children.length&&!generatedChildren)throw Error('Choose a nonempty imported group before ungrouping.');
 for(let layer=group;layer;layer=tree.find(l=>l.id===layer.parent))if(layer.locked)throw Error('Unlock '+layer.name+' before ungrouping.');
 if(group.visible===false||(group.opacity??1)!==1||group.blend!=='passThrough'||group.hasMask||group.maskPresent||group.hasVectorMask||(image.operations||[]).some(op=>op.target?.kind==='native'&&op.target.id===id))throw Error('Keep the group to retain its visibility, opacity, blending, masks or targeted effects.');
 if(image.replay){nativeJournal(image).push({kind:'ungroup',layer:id});image.nativeTarget=children[0]?.id??group.parent??retainedImportedLayers(image)[0]?.id??null;delete image.nativeProject;return true;}
 const before=photoPlacementStack(image).map(row=>row.key),order=photoLayers(image).map(row=>row.key),scopes=new Set();
 nativeJournal(image).push({kind:'ungroup',layer:id});
 for(const pixel of image.pixelLayers||[])if(pixel.nativePlacement?.above.kind==='native'&&pixel.nativePlacement.above.id===id){
  const below=pixel.nativePlacement.position==='below';pixel.nativePlacement={above:{kind:'native',id:(below?children.at(-1):children[0]).id},...(below?{position:'below'}:{}),parent:group.parent??null};scopes.add(placementKey(retainedPixelAnchor(image,pixel)));
 }
 image.layerOrder=order;
 for(const scope of scopes){const keys=new Set((image.pixelLayers||[]).filter(pixel=>{const anchor=retainedPixelAnchor(image,pixel);return anchor&&placementKey(anchor)===scope;}).map(pixel=>'pixel:'+pixel.id)),desired=before.filter(key=>keys.has(key)).reverse();let at=0;image.layerOrder=image.layerOrder.map(key=>keys.has(key)?desired[at++]:key);}
 image.nativeTarget=children[0].id;delete image.nativeProject;return true;
}
