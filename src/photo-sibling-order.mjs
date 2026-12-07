import {photoPlacementPeers,validatePhotoPlacement} from './photo-placement.mjs';
import {nativeMoveWitness} from './photo-native-move.mjs';
import {beginPhotoReplay,appendPhotoReplay} from './photo-replay.mjs';
function target(key){
 if(typeof key!=='string')throw Error('Choose one typed current Photo layer before arranging it.');const at=key.indexOf(':'),kind=key.slice(0,at),id=key.slice(at+1);
 if(kind==='native'){const value=Number(id);if(!Number.isSafeInteger(value)||String(value)!==id)throw Error('Use the exact retained native layer identity.');return {kind,id:value};}
 if(!['pixel','vector','adjustment'].includes(kind)||!/^[-a-zA-Z0-9_]{1,100}$/.test(id))throw Error('Choose a retained pixel, vector or Adjustment stacking identity.');return {kind,id};
}
const revision=image=>({image:image.id??null,source:image.replay?.sourceHash||image.nativeSource?.sourceHash||null,nativeSource:image.nativeSource?.id??null,events:image.replay?.events.length??null,last:image.replay?.events.at(-1)?.id??null,nativeActions:image.nativeEdits?.length||0});
export function photoSiblingMovePlan(image,sourceKey,anchorKey,position){
 const source=target(sourceKey),anchor=target(anchorKey);if(!['above','below'].includes(position))throw Error('Choose above or below the selected Photo sibling.');const state=photoPlacementPeers(image,sourceKey),destination=state.siblings.find(row=>row.key===anchorKey);
 if(!destination)throw Error('Choose two live Photo siblings in the same retained parent.');if(state.locked)throw Error('Unlock '+state.locked+' before arranging its Photo layers.');if(state.inactive||destination.inactive)throw Error('Activate the disabled Adjustment before arranging its native stacking identity.');if(sourceKey===anchorKey)return null;
 const keys=state.siblings.map(row=>row.key),remaining=keys.filter(key=>key!==sourceKey),at=remaining.indexOf(anchorKey)+(position==='below'?1:0);remaining.splice(at,0,sourceKey);if(keys.every((key,index)=>key===remaining[index]))return null;
 const parent=state.parent===null?null:target(state.parent).id;
 if(source.kind==='native')return {sourceKey,anchorKey,position,revision:revision(image),action:{kind:'move',layer:source.id,...(anchor.kind==='native'?{target:anchor.id}:{anchor,parent,...nativeMoveWitness(keys,sourceKey,anchorKey,position)}),position}};
 const placement={above:anchor,position,parent};validatePhotoPlacement(placement);return {sourceKey,anchorKey,position,revision:revision(image),target:source,placement};
}
export function photoSiblingReorderPlan(image,sourceKey,direction){
 if(![-1,1].includes(direction))throw Error('Choose forward or backward for Photo arrangement.');const state=photoPlacementPeers(image,sourceKey),at=state.siblings.findIndex(row=>row.key===sourceKey),anchor=state.siblings[at-direction];if(!anchor)return null;return photoSiblingMovePlan(image,sourceKey,anchor.key,direction===1?'above':'below');
}
export function applyPhotoSiblingMove(image,plan,sourceHash){
 if(!plan)return false;const current=photoSiblingMovePlan(image,plan.sourceKey,plan.anchorKey,plan.position);if(JSON.stringify(current)!==JSON.stringify(plan))throw Error('The Photo sibling order changed. Start this stacking move again.');
 beginPhotoReplay(image,sourceHash,{styles:true});if(plan.action)appendPhotoReplay(image,'native',null,{action:plan.action,consumed:[],changes:[],imageProps:{}});else appendPhotoReplay(image,'place',plan.target,{placement:plan.placement});delete image.nativeProject;return true;
}
