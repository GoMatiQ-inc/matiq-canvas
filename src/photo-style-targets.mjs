import {photoPlacementStack} from './photo-placement.mjs';
import {replayProjection,reducePhotoReplay} from './photo-replay.mjs';
import {retainedImportedLayers,importedSubtree} from './photo-imported-layers.mjs';
export function validateNativeStyleTargets(program,importedLayers=[]){
 if(!program?.styles&&!program?.filters)return;
 const relevant=operation=>operation?.label==='Layer styles'&&(!operation.target||['native','base'].includes(operation.target.kind));
 if(!(program.originalInitial.operations||[]).some(relevant)&&!program.originalEvents.some(({event,value})=>event.kind==='filterCreate'||event.kind==='styleCreate'&&relevant(value.operation)))return;
 let rows=importedLayers,base=program.originalInitial.nativeTarget,index=new Map(rows.map(row=>[row.id,row]));
 const advance=action=>{
  const conversion=action.kind==='convertSmart'||action.kind==='transform'&&action.settings?.transform==='puppet warp';
  if(!['duplicate','group','groupSources','ungroup','reparent','delete'].includes(action.kind)&&!conversion)return;
  if(action.layer==='base'){if(!program.originalInitial.nativeSource&&!importedLayers.length&&!Number.isSafeInteger(base))return;if(!Number.isSafeInteger(base))throw Error('Select an explicit retained native source before styling a historical base conversion.');action={...action,layer:base};}
  const includesBareBase=action.kind==='groupSources'&&action.members.some(member=>member.kind==='base');
  if(includesBareBase&&Number.isSafeInteger(base))action={...action,members:action.members.map(member=>member.kind==='base'?{kind:'native',id:base}:member)};
  const containsBase=Number.isSafeInteger(base)&&(action.kind==='groupSources'?action.members.some(member=>member.kind==='native'&&importedSubtree(rows,member.id).some(row=>row.id===base)):importedSubtree(rows,action.layer).some(row=>row.id===base));
  rows=retainedImportedLayers({importedLayers:rows,nativeEdits:[action],nativeBaselineChanges:[],nativeLayerChanges:[]});index=new Map(rows.map(row=>[row.id,row]));
  if(includesBareBase)base=action.id;
  if(containsBase){if(action.kind==='groupSources')base=action.id;else if(conversion)base=action.layer;else if(action.kind==='delete')base=undefined;}
 };
 for(const action of program.originalInitial.nativeEdits||[])advance(action);
 const check=operation=>{
  if(!relevant(operation))return;const explicit=operation.target?.kind==='native';
  if(!explicit&&!importedLayers.length)return;
  const row=index.get(explicit?operation.target.id:base);
  if(!row)throw Error('Restore the existing native style target at its original chronological position.');
  if(row.kind==='Adjustment')throw Error('Choose drawable native pixels, Type, Shape, Fill, Smart objects or groups for this historical style.');
 };
 for(const operation of program.originalInitial.operations||[])check(operation);
 const filterOwners=new Map(),contentsScoped=new Set(),contentsRoots=new Set(),baseKey=()=>Number.isSafeInteger(base)?'native:'+base:'base';
 const sourceKeys=key=>{const stack=photoPlacementStack(context),at=stack.findIndex(row=>row.key===key),keys=new Set([key]);if(at>=0)for(let i=at+1;i<stack.length&&stack[i].depth>stack[at].depth;i++)keys.add(stack[i].key);return keys;};
 const projection=replayProjection(program.originalInitial),context={...program.originalInitial,...projection,importedLayers,replay:{initial:replayProjection(program.originalInitial),events:[],payloads:{}}};
 for(const {event,value}of program.originalEvents){
  if(event.kind==='filterCreate'){
   if(value.preparation.retainedCopy){filterOwners.set(value.operation.id,'native:'+value.operation.target.id);}else{
   const group=value.preparation.group,owner=value.preparation.generated?value.preparation.generated.target.kind+':'+value.preparation.generated.target.id:'native:'+group.id;
   const wrapped=value.preparation.generated?sourceKeys(owner):group.kind==='groupSources'&&group.all?new Set([...photoPlacementStack(context).map(row=>row.key),baseKey()]):sourceKeys(group.kind==='groupSources'?baseKey():'native:'+group.layer);
   let nested=false;for(const [id,key]of filterOwners)if(wrapped.has(key)){filterOwners.set(id,owner);contentsScoped.add(id);nested=true;}for(const key of [...contentsRoots])if(wrapped.has(key)){contentsRoots.delete(key);nested=true;}if(nested)contentsRoots.add(owner);filterOwners.set(value.operation.id,owner);}
  }else if(event.kind==='filterDelete')filterOwners.delete(value.id);
  else if(event.kind==='native'&&(['duplicate','convertSmart','delete'].includes(value.action.kind)||value.action.kind==='transform'&&value.action.settings?.transform==='puppet warp')){
   const action=value.action,key=action.layer==='base'?baseKey():typeof action.layer==='string'?action.layer:'native:'+action.layer,keys=sourceKeys(key);
   if(action.kind==='duplicate'){const needed=[...filterOwners].filter(([,owner])=>keys.has(owner)),direct=needed.filter(([id])=>!contentsScoped.has(id)),adopted=program.originalEvents.filter(row=>row.event.kind==='filterCreate'&&row.value.preparation.retainedCopy?.event===event.id).map(row=>row.value.preparation.retainedCopy.source);const nested=[...contentsRoots].some(root=>keys.has(root));if((needed.length||nested)&&(!action.nativeCopySource||direct.some(([id])=>!adopted.includes(id))||adopted.length!==direct.length))throw Error('Retain independent filter source-copy descriptors before duplicating this filtered subtree.');if(nested){const copy=typeof action.layer==='string'?(action.generatedMembers||[]).find(member=>member.source===action.layer)?.id:action.members?.find(member=>member.source===action.layer)?.id;if(!Number.isSafeInteger(copy))throw Error('Restore the exact copied Smart source root before retaining its scoped filter lifetimes.');contentsRoots.add('native:'+copy);}}
   if(action.kind==='convertSmart'||action.kind==='transform'&&action.settings?.transform==='puppet warp'){let nested=false;for(const [id,owner]of filterOwners)if(keys.has(owner)){filterOwners.set(id,key);if(owner!==key){contentsScoped.add(id);nested=true;}else if(contentsScoped.has(id))nested=true;}for(const root of [...contentsRoots])if(keys.has(root)){contentsRoots.delete(root);nested=true;}if(nested)contentsRoots.add(key);}
   else if(action.kind==='delete'){for(const [id,owner]of filterOwners)if(keys.has(owner)){filterOwners.delete(id);contentsScoped.delete(id);}for(const root of [...contentsRoots])if(keys.has(root))contentsRoots.delete(root);}
  }else if(event.kind==='delete'){const key=event.target.kind+':'+event.target.id;for(const [id,owner]of filterOwners)if(owner===key)filterOwners.delete(id);}
  if(event.kind==='native')advance(value.action);
  else if(event.kind==='filterCreate'&&value.preparation.group){
   const group=value.preparation.group;
   if(group.kind==='groupSources'){
    if(!group.all&&program.originalInitial.nativeSource)throw Error('Use a retained native target for an imported original-only filter.');
    if(group.all){
     const expected=photoPlacementStack(context).filter(row=>row.depth===0).map(row=>row.key),trackedBase=(context.nativeEdits||[]).some(action=>action.kind==='groupSources'&&action.members.some(member=>member.kind==='base'));
     if(!context.nativeSource&&!trackedBase)expected.push('base');
     const declared=group.members.map(member=>member.kind==='base'?'base':member.kind+':'+member.id);
     if(JSON.stringify(expected.sort())!==JSON.stringify(declared.sort()))throw Error('Restore the exact retained native and generated root inventory before filtering the complete source.');
    }
   }else{const source=index.get(group.layer);if(!source||source.kind==='Adjustment')throw Error('Restore a drawable native filter source at its original chronological position.');
    if(group.appearance){const change=projection.nativeLayerChanges?.find(row=>row.id===group.layer)||{},visible=change.visible??source.visible??true,opacity=change.opacity??source.opacity??1,blend=change.blend??source.blend??'normal';if(group.appearance.visible!==visible||Math.abs(group.appearance.opacity-opacity)>1e-6||group.appearance.blend!==(blend==='passThrough'?'normal':blend))throw Error('Restore the stored native filter appearance and declared property lifetime before normalization.');}
   }
   advance(group);advance(value.preparation.convert.action);
  }else if(event.kind==='styleCreate')check(value.operation);
  reducePhotoReplay(projection,event,value,{inPlace:true});Object.assign(context,projection);context.replay.events.push(event);context.replay.payloads[event.payload]=value;
 }
 return {owners:filterOwners,contents:contentsScoped,roots:contentsRoots};
}
