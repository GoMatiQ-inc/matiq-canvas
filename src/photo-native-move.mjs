export function nativeMoveTarget(action){
 if(!Number.isSafeInteger(action?.layer)||!['above','below'].includes(action.position))throw Error('Choose one retained native layer and a sibling position.');
 if(action.anchor===undefined){if(!Number.isSafeInteger(action.target)||action.target===action.layer||['parent','nativeAnchor','nativePosition'].some(key=>Object.hasOwn(action,key)))throw Error('Choose two distinct retained native sibling identities.');return {kind:'native',id:action.target};}
 if(Object.keys(action).some(key=>!['kind','layer','anchor','parent','nativeAnchor','nativePosition','position'].includes(key))||action.target!==undefined||!action.anchor||typeof action.anchor!=='object'||Array.isArray(action.anchor)||Object.keys(action.anchor).some(key=>!['kind','id'].includes(key))||!['pixel','vector','adjustment'].includes(action.anchor.kind)||typeof action.anchor.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(action.anchor.id)||!Object.hasOwn(action,'parent')||!(action.parent===null||Number.isSafeInteger(action.parent))||!Object.hasOwn(action,'nativeAnchor')||!(action.nativeAnchor===null||Number.isSafeInteger(action.nativeAnchor)&&action.nativeAnchor!==action.layer)||!(action.nativeAnchor===null?action.nativePosition===null:['above','below'].includes(action.nativePosition)))throw Error('Restore the exact generated sibling anchor, native parent and native-order witness.');
 return action.anchor;
}
export function nativeMoveWitness(keys,source,target,position){
 if(!Array.isArray(keys)||new Set(keys).size!==keys.length||!keys.includes(source)||!keys.includes(target)||source===target||!['above','below'].includes(position))throw Error('Choose distinct live siblings for the retained stacking move.');
 const remaining=keys.filter(key=>key!==source),at=remaining.indexOf(target)+(position==='below'?1:0);
 for(let i=at-1;i>=0;i--)if(remaining[i].startsWith('native:'))return {nativeAnchor:Number(remaining[i].slice(7)),nativePosition:'below'};
 for(let i=at;i<remaining.length;i++)if(remaining[i].startsWith('native:'))return {nativeAnchor:Number(remaining[i].slice(7)),nativePosition:'above'};
 return {nativeAnchor:null,nativePosition:null};
}
