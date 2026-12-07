import {nativeMoveTarget,nativeMoveWitness} from './photo-native-move.mjs';
import {photoLayers} from './photo-layer-order.mjs';
import {retainedImportedLayers,retainedPixelAnchor} from './photo-imported-layers.mjs';
export const placementKey=anchor=>anchor.kind+':'+(anchor.id??'')+':'+(anchor.position||'above');
export function validatePhotoPlacement(placement){
 if(!placement||typeof placement!=='object'||Array.isArray(placement)||Object.keys(placement).some(key=>!['above','position','parent'].includes(key)))throw Error('Restore one explicit retained layer placement.');
 const anchor=placement.above;if(!anchor||typeof anchor!=='object'||Array.isArray(anchor)||Object.keys(anchor).some(key=>!['kind','id'].includes(key))||!['root','native','pixel','vector','adjustment'].includes(anchor.kind))throw Error('Choose an immediate retained placement anchor.');
 if(anchor.kind==='native'?!Number.isSafeInteger(anchor.id):anchor.kind==='root'?anchor.id!==undefined:typeof anchor.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(anchor.id))throw Error('Restore the retained placement anchor identity.');
 if(placement.position!==undefined&&!['above','below','into'].includes(placement.position)||anchor.kind==='root'&&placement.position!==undefined||placement.position==='into'&&anchor.kind!=='native'||Object.hasOwn(placement,'parent')&&placement.parent!==null&&!Number.isSafeInteger(placement.parent))throw Error('Restore a supported retained placement position and parent.');
 return placement;
}
// Top-to-bottom order, retaining native groups and the Photo layers placed beside them.
function legacyPlacementTree(image){
 const native=retainedImportedLayers(image),nodes=new Map(native.map(layer=>['native:'+layer.id,{key:'native:'+layer.id,kind:'native',native:true,type:layer.kind,name:layer.name,locked:layer.locked===true,parent:layer.parent===null||layer.parent===undefined?null:'native:'+layer.parent,children:[]} ])),roots=[],tops=new Map();
 for(const node of nodes.values()){const list=node.parent===null?roots:nodes.get(node.parent)?.children;if(!list)throw Error('Restore the imported layer parents before arranging this image.');list.push(node);}
 for(const {kind,layer,key}of photoLayers(image)){
  const anchor=kind==='pixel'?retainedPixelAnchor(image,layer):layer.nativePlacement?{...layer.nativePlacement.above,...(layer.nativePlacement.position?{position:layer.nativePlacement.position}:{})}:null,node={key,kind,name:layer.name||layer.kind,locked:layer.locked===true,inactive:kind==='adjustment'&&layer.enabled===false&&layer.nativeIdentity!==1,parent:null,children:[]};let list=roots,index=0;
  if(anchor){
   const previous=tops.get(placementKey(anchor)),target=previous||nodes.get(anchor.kind+':'+anchor.id),position=previous?'above':anchor.position||'above';
   if(anchor.kind==='root'&&!previous){const bottom=roots.findLastIndex(item=>item.native);index=bottom<0?roots.length:bottom;}
   else{if(!target)throw Error('Restore the retained placement anchor before arranging this image.');if(position==='into'){if(target.type!=='Group')throw Error('Choose an imported group for retained inside placement.');node.parent=target.key;list=target.children;index=0;}
    else{node.parent=target.parent;list=node.parent===null?roots:nodes.get(node.parent)?.children;if(!list)throw Error('Restore the retained placement parent.');index=list.indexOf(target)+(position==='below'?1:0);}
   }tops.set(placementKey(anchor),node);
  }
  list.splice(index,0,node);nodes.set(key,node);
 }
 return {roots,nodes};
}
function placementTree(image){
 if(!image.replay)return legacyPlacementTree(image);
 const tree=legacyPlacementTree({importedLayers:image.importedLayers,...image.replay.initial}),{roots,nodes}=tree,key=target=>target.kind+':'+target.id,list=node=>node.parent===null?roots:nodes.get(node.parent)?.children;
 const detach=node=>{const siblings=list(node),at=siblings?.indexOf(node);if(at===undefined)throw Error('Restore the retained parent before arranging this image.');if(at>=0)siblings.splice(at,1);};
 const remove=node=>{detach(node);const visit=current=>{for(const child of current.children)visit(child);nodes.delete(current.key);};visit(node);};
 const move=(node,target,position)=>{if(node===target)return;const parent=position==='into'?target.key:target.parent;if(position==='into'&&target.type!=='Group')throw Error('Choose a retained native group before placing a Photo layer inside it.');for(let at=target;at;at=at.parent===null?null:nodes.get(at.parent))if(at===node)throw Error('Keep retained placements acyclic.');detach(node);node.parent=parent;const siblings=list(node);if(!siblings)throw Error('Restore the retained placement parent.');siblings.splice(position==='into'?0:siblings.indexOf(target)+(position==='below'?1:0),0,node);};
 const place=(node,placement)=>{if(!placement){detach(node);node.parent=null;roots.unshift(node);return;}const target=placement.above.kind==='root'?roots.at(-1):nodes.get(key(placement.above)),position=placement.position||'above';if(!target)throw Error('Restore the immediate retained placement anchor.');const parent=position==='into'?target.key:target.parent;if(Object.hasOwn(placement,'parent')&&(placement.parent===null?null:'native:'+placement.parent)!==parent)throw Error('Restore the recorded retained placement parent.');move(node,target,position);};
 const requireUnlocked=node=>{const seen=new Set();for(let at=node;at;at=at.parent===null?null:nodes.get(at.parent)){if(seen.has(at.key))throw Error('Restore acyclic retained stacking parents.');seen.add(at.key);if(at.locked)throw Error('Unlock '+(at.name||at.key)+' before arranging its retained layers.');}};
 const subtree=node=>[node,...node.children.flatMap(subtree)];let baseNode;
 function* events(){for(const event of image.replay.events){const value=image.replay.payloads[event.payload];if(event.kind==='filterCreate'){if(value.preparation.generated)yield {event:{kind:'generatedSmart',target:value.preparation.generated.target},value:null};else if(value.preparation.group){yield {event:{kind:'native'},value:{action:value.preparation.group}};yield {event:{kind:'native'},value:value.preparation.convert};}}else yield {event,value};}}
 for(const {event,value}of events()){
  const target=event.target&&nodes.get(key(event.target));
  if(event.kind==='generatedSmart'){if(!target)throw Error('Restore the generated filter source in its original parent.');target.type='Smart Object';}
  else if(event.kind==='create'||event.kind==='adjustmentCreate'||event.kind==='adjustmentMaskCopy'){const node={key:key(event.target),kind:event.target.kind,name:value.layer.name||value.layer.kind,locked:value.layer.locked===true,parent:null,children:[]};if(nodes.has(node.key))throw Error('Keep retained placement identities unique.');nodes.set(node.key,node);place(node,value.layer.nativePlacement);}
  else if(event.kind==='delete'){if(!target)throw Error('Restore the deleted retained layer identity.');remove(target);}
  else if(event.kind==='place'){if(!target)throw Error('Restore the retained layer before placing it.');requireUnlocked(target);if(value.placement){const anchor=value.placement.above.kind==='root'?null:nodes.get(key(value.placement.above)),parent=value.placement.position==='into'?anchor:anchor?.parent===null?null:nodes.get(anchor?.parent);if(parent)requireUnlocked(parent);}place(target,value.placement);}
  else if(event.kind==='adjustmentActivate'){if(!target)throw Error('Restore the activated Adjustment placement.');target.inactive=false;}
  else if((event.kind==='props'||event.kind==='nativeProps')&&value.locked!==undefined){if(target)target.locked=value.locked;}
  else if(event.kind==='order'){const previous=new Map();for(const entry of value){const node=nodes.get(entry);if(!node)throw Error('Restore every retained stacking identity.');const anchor=previous.get(node.parent);if(anchor)move(node,anchor,'above');previous.set(node.parent,node);}}
  else if(event.kind==='native'){
   const action=value.action;
   if(action.kind==='groupSources'){
    const members=action.members.map(member=>{if(member.kind==='base'){if(!baseNode){baseNode={key:'base',kind:'base',parent:null,children:[]};nodes.set(baseNode.key,baseNode);roots.push(baseNode);}return baseNode;}return nodes.get(key(member));});
    if(members.some(node=>!node||node.parent!==null)||new Set(members).size!==members.length||action.all&&(members.length!==roots.length||roots.some(node=>!members.includes(node)))||nodes.has('native:'+action.id))throw Error('Restore the exact root-source inventory before grouping the complete filter image.');
    const selected=roots.filter(node=>members.includes(node)),at=Math.min(...selected.map(node=>roots.indexOf(node))),group={key:'native:'+action.id,kind:'native',native:true,type:'Group',parent:null,children:selected};
    for(const node of selected){detach(node);node.parent=group.key;}roots.splice(at,0,group);nodes.set(group.key,group);continue;
   }
   const source=nodes.get(typeof action.layer==='string'&&action.layer!=='base'?action.layer:'native:'+action.layer);if(['paint','mask'].includes(action.kind)||action.layer==='base')continue;if(!source)throw Error('Restore the native source before arranging its retained tree.');
   if(action.kind==='delete'||action.kind==='convertSmart'||action.kind==='transform'&&action.settings?.transform==='puppet warp'&&source?.type!=='Smart Object'){
    const containsBase=baseNode&&subtree(source).includes(baseNode),generated=subtree(source).slice(1).filter(node=>['pixel','vector','adjustment'].includes(node.kind)).map(node=>node.key).sort(),consumed=(value.consumed||[]).map(key).sort();if(JSON.stringify(generated)!==JSON.stringify(consumed))throw Error('Retain every generated descendant consumed by this structural action.');
    if(action.kind==='delete'){remove(source);if(containsBase)baseNode=undefined;}else{for(const child of [...source.children])remove(child);source.type='Smart Object';if(containsBase)baseNode=source;}
   }else if(action.kind==='move'){const anchor=nativeMoveTarget(action),destination=nodes.get(key(anchor));if(!destination||source.parent!==destination.parent)throw Error('Choose live retained siblings before arranging them.');requireUnlocked(source);if(action.anchor){const witness=nativeMoveWitness(list(source).map(node=>node.key),source.key,destination.key,action.position);if(source.parent!==(action.parent===null?null:'native:'+action.parent)||witness.nativeAnchor!==action.nativeAnchor||witness.nativePosition!==action.nativePosition)throw Error('Restore the exact live mixed-sibling native-order witness.');if(destination.inactive)throw Error('Activate the disabled Adjustment before using its native stacking anchor.');}move(source,destination,action.position);}
   else if(action.kind==='props'&&action.patch?.locked!==undefined){source.locked=action.patch.locked;}
   else if(action.kind==='reparent'){if(action.parent===null){detach(source);source.parent=null;roots.unshift(source);}else{const parent=nodes.get('native:'+action.parent);if(!parent)throw Error('Restore the retained native parent.');move(source,parent,'into');}}
   else if(action.kind==='group'){if(nodes.has('native:'+action.id))throw Error('Restore a unique retained group identity.');const parent=source.parent,siblings=list(source),at=siblings.indexOf(source),group={key:'native:'+action.id,kind:'native',native:true,type:'Group',parent,children:[source]};detach(source);source.parent=group.key;siblings.splice(at,0,group);nodes.set(group.key,group);}
   else if(action.kind==='ungroup'){const siblings=list(source),at=siblings.indexOf(source),children=source.children;detach(source);for(const child of children)child.parent=source.parent;siblings.splice(at,0,...children);nodes.delete(source.key);}
   else if(action.kind==='duplicate'){
    const mapping=new Map([...(action.members||[]).map(member=>['native:'+member.source,'native:'+member.id]),...(action.generatedMembers||[]).map(member=>[member.source,'native:'+member.id])]);let copy;
    if(action.copyMetadata){const created=new Map();for(const member of action.copyMetadata.members){const copiedKey=mapping.get(member.key);if(!copiedKey)throw Error('Restore every copied retained identity.');const node={key:copiedKey,kind:'native',native:true,type:member.kind,name:member.name,locked:member.locked===true,parent:member.key===action.copyMetadata.root?source.parent:mapping.get(member.parent),children:[]};created.set(node.key,node);nodes.set(node.key,node);if(member.key===action.copyMetadata.root)copy=node;else{const parent=created.get(node.parent);if(!parent)throw Error('Restore topologically ordered copied parents.');parent.children.push(node);}}}
    else{const clone=(node,parent)=>{const copiedKey=mapping.get(node.key);if(!copiedKey)throw Error('Convert this mixed group before duplicating its unregistered refinements.');const copy={...node,key:copiedKey,kind:'native',native:true,parent,children:[]};nodes.set(copy.key,copy);copy.children=node.children.map(child=>clone(child,copy.key));return copy;};copy=clone(source,source.parent);}
    if(!copy)throw Error('Restore the copied retained root.');const siblings=list(source);siblings.splice(siblings.indexOf(source),0,copy);
   }
  }
 }
 return tree;
}
export function photoPlacementPeers(image,key){
 const tree=placementTree(image),source=tree.nodes.get(key);if(!source)throw Error('Choose an existing retained Photo layer before arranging it.');const siblings=source.parent===null?tree.roots:tree.nodes.get(source.parent)?.children;if(!siblings)throw Error('Restore the retained stacking parent.');
 const seen=new Set();let locked;for(let row=source;row;row=row.parent===null?null:tree.nodes.get(row.parent)){if(seen.has(row.key))throw Error('Restore acyclic retained stacking parents.');seen.add(row.key);if(row.locked)locked=row.name||row.key;}
 return {parent:source.parent,locked,inactive:source.inactive===true,siblings:siblings.map(row=>({key:row.key,kind:row.kind,inactive:row.inactive===true}))};
}
export function photoPlacementParent(image,key){return placementTree(image).nodes.get(key)?.parent;}
export function photoPlacementStack(image){
 const {roots,nodes}=placementTree(image),result=[],visit=(list,depth)=>{for(const node of list){result.push({key:node.key,kind:node.kind,depth});visit(node.children,depth+1);}};visit(roots,0);
 if(result.length!==nodes.size)throw Error('Restore acyclic imported parents before arranging this image.');return result;
}
