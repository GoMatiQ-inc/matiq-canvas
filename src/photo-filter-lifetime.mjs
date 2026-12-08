import {lensDepthReference} from './photo-lens-depth-source.mjs';
import {coverageBinding} from './photo-coverage-binding.mjs';
import {subtreeCopyMapping} from './photo-subtree-copy.mjs';
import {photoLayerBlend} from './photo-layer-blends.mjs';
import {filterFamilies} from './photo-tools.mjs';
const labels=new Set([...Object.values(filterFamilies).flat(),'RAW develop']);
export const isFilterLabel=label=>labels.has(label);
const own=(value,key)=>Object.hasOwn(value,key),id=value=>typeof value==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value);
const fail=message=>{throw Error(message);};
const shape=(value,keys,message)=>{if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Object.keys(value).some(key=>!keys.includes(key)))fail(message);};
export const filterEvents=new Set(['filterCreate','filterRevision','filterDelete','filterDepthSource']);
export function filterOperation(operation){
 shape(operation,['id','label','tool','target','settings','geometry','selection','enabled','opacity','native','nativeDepthSource'],'Restore one immutable chronological filter descriptor.');
 if(!id(operation.id)||!labels.has(operation.label))fail('Choose a connected filter and a stable operation identity.');
 shape(operation.target,['kind','id'],'Choose the declared retained Smart filter wrapper.');
 if(operation.target.kind==='base'?operation.target.id!==undefined:operation.target.kind==='native'?!Number.isSafeInteger(operation.target.id)||operation.target.id>=0:!['pixel','vector'].includes(operation.target.kind)||!id(operation.target.id))fail('Retain the explicit native or generated identity of the Smart filter wrapper.');
 if(operation.enabled!==undefined&&typeof operation.enabled!=='boolean'||operation.opacity!==undefined&&(!Number.isFinite(operation.opacity)||operation.opacity<0||operation.opacity>100))fail('Choose explicit filter enablement and opacity between zero and one hundred.');
 if(operation.settings!==undefined)shape(operation.settings,Object.keys(operation.settings||{}),'Restore filter settings as a plain parameter object.');
 if(operation.nativeDepthSource!==undefined){lensDepthReference(operation.nativeDepthSource);if(operation.label!=='Lens blur'||!['channel','layerMask'].includes(operation.settings?.depth))fail('Bind an immutable scalar source only to a Lens depth filter.');}
 const visit=(value,depth=0)=>{if(depth>32)fail('Keep chronological filter parameters within thirty-two nested levels.');if(value===null||typeof value==='string'||typeof value==='boolean')return;if(typeof value==='number'){if(!Number.isFinite(value))fail('Restore finite chronological filter parameters.');return;}if(!value||typeof value!=='object'||!Array.isArray(value)&&![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('Retain filter parameters as plain JSON.');for(const child of Object.values(value))visit(child,depth+1);};visit(operation);
 if(operation.settings?.useSelection!==undefined&&typeof operation.settings.useSelection!=='boolean')fail('Choose an explicit selection-mask enablement for the filter.');
 const selection=coverageBinding(operation.selection);
 if(operation.settings?.useSelection&&!selection)fail('Save the exact selection before creating a masked filter.');
 if(selection!==undefined){if(![operation.selection.width,operation.selection.height].every(value=>Number.isSafeInteger(value)&&value>0))fail('Restore the original filter selection dimensions.');if(typeof selection==='object'){if(selection.width!==operation.selection.width||selection.height!==operation.selection.height)fail('Restore matching retained filter coverage dimensions.');}else if(typeof selection!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/]*={0,2}$/.test(selection)||selection.length>24*1024*1024)fail('Restore the retained PNG filter selection, original dimensions and 18 MiB source limit.');}
 return operation;
}
export function filterCreation(value){
 shape(value,['operation','preparation'],'Restore the filter and its explicit source conversion as one event.');filterOperation(value.operation);
 const prep=value.preparation;shape(prep,['group','convert','generated','retainedCopy'],'Retain the exact filter group and Smart conversion.');
 if(prep.retainedCopy!==undefined){
  if(prep.group!==undefined||prep.convert!==undefined||prep.generated!==undefined||value.operation.target.kind!=='native')fail('Adopt one copied native Smart filter without recreating its source wrapper.');
  const copy=prep.retainedCopy;shape(copy,['event','source','origin','member','index'],'Restore the exact copied native filter source lifetime.');
  if(!/^e[1-9][0-9]*$/.test(copy.event)||!id(copy.source)||!/^e[1-9][0-9]*$/.test(copy.origin)||typeof copy.member!=='string'||copy.index!==0)fail('Retain one source operation, copied member and native filter index.');
  return value;
 }
 if(prep.generated!==undefined){
  if(prep.group!==undefined||prep.convert!==undefined)fail('Keep native and generated filter preparations distinct.');
  const generated=prep.generated;shape(generated,['target','parent','marker'],'Retain one generated filter source and its original parent.');
  shape(generated.target,['kind','id'],'Restore the generated filter source identity.');
  if(!['pixel','vector'].includes(generated.target.kind)||!id(generated.target.id)||generated.target.kind!==value.operation.target.kind||generated.target.id!==value.operation.target.id||generated.parent!==null&&!Number.isSafeInteger(generated.parent))fail('Keep a generated filter on its declared layer and retained parent.');
  const marker=generated.marker;shape(marker,['kind','operationId','after','afterMask'],'Retain the exact generated filter mask-baking boundary.');
  if(marker.kind!=='filterWrapper'||marker.operationId!==value.operation.id||!Number.isSafeInteger(marker.afterMask)||marker.afterMask<0||(generated.target.kind==='pixel'?!Number.isSafeInteger(marker.after)||marker.after<0:marker.after!==undefined))fail('Record each generated filter wrapper after its exact paint and mask positions.');
  return value;
 }
 if(!['native','base'].includes(value.operation.target.kind))fail('Use a generated preparation for a generated filter source.');
 const group=prep.group;shape(group,['kind','layer','id','name','members','all','sourceVisible','appearance'],'Restore one declared source group for the filter.');
 if(!Number.isSafeInteger(group.id)||group.id>=0||value.operation.target.kind==='native'&&group.id!==value.operation.target.id||typeof group.name!=='string'||!group.name.trim()||group.name!==group.name.trim()||group.name.length>120)fail('Create one fresh named native filter wrapper around its exact source.');
 if(group.appearance!==undefined){shape(group.appearance,['visible','opacity','blend'],'Retain the native filter source appearance before isolation.');if(group.kind!=='group'||typeof group.appearance.visible!=='boolean'||!Number.isFinite(group.appearance.opacity)||group.appearance.opacity<0||group.appearance.opacity>1)fail('Restore native filter source visibility and opacity.');photoLayerBlend(group.appearance.blend);}
 if(group.kind==='groupSources'){
  if(group.layer!==undefined||typeof group.all!=='boolean'||!Array.isArray(group.members)||!group.members.length||group.members.length>4096)fail('Declare the complete bounded filter source inventory.');
  const keys=new Set();for(const member of group.members){shape(member,['kind','id'],'Declare one retained filter source member.');if(member.kind==='base'?member.id!==undefined:member.kind==='native'?!Number.isSafeInteger(member.id):!['pixel','vector','adjustment'].includes(member.kind)||!id(member.id))fail('Retain exact native, generated or original filter source identities.');const key=member.kind+':'+(member.id??'');if(keys.has(key))fail('Declare each filter source once.');keys.add(key);}
  if(!group.all&&(group.members.length!==1||group.members[0].kind!=='base'||typeof group.sourceVisible!=='boolean')||group.all&&group.sourceVisible!==undefined)fail('Keep original-only filters separate from the complete image source.');
  if(group.all&&value.operation.label==='Lens blur'&&value.operation.settings?.depth==='layerMask')fail('Choose a single layer mask or a saved channel for Lens depth; the complete image has no single source mask.');
 }else if(group.kind!=='group'||!Number.isSafeInteger(group.layer)||group.id===group.layer||value.operation.target.kind!=='native'||group.members!==undefined||group.all!==undefined||group.sourceVisible!==undefined)fail('Retain one existing native source for this filter group.');

 const conversion=prep.convert;shape(conversion,['action','consumed','changes','imageProps'],'Retain the consumed filter conversion members and appearance changes.');
 const action=conversion.action;shape(action,['kind','layer','masks'],'Restore the exact native filter wrapper conversion.');
 if(action.kind!=='convertSmart'||action.layer!==group.id||!Array.isArray(action.masks)||action.masks.length>4096||new Set(action.masks.map(mask=>mask?.layer)).size!==action.masks.length)fail('Convert only the declared filter wrapper with unique mask states.');
 for(const mask of action.masks){shape(mask,['layer','enabled'],'Retain each filter source mask state.');if(!Number.isSafeInteger(mask.layer)||typeof mask.enabled!=='boolean')fail('Retain explicit filter source mask identities and enablement.');}
 if(!Array.isArray(conversion.consumed)||conversion.consumed.length>256||!Array.isArray(conversion.changes)||conversion.changes.length>4096)fail('Retain bounded complete generated members and native appearance changes for the filter conversion.');
 return value;
}
export function filterDepthSource(value){
 shape(value,['id','origin','operation','sourceEvent'],'Retain one explicit timed Lens source revision.');
 filterOperation(value.operation);
 if(!id(value.id)||value.id!==value.operation.id||typeof value.origin!=='string'||!/^e[1-9][0-9]*$/.test(value.origin)||value.operation.label!=='Lens blur')fail('Bind the changed Lens depth to its existing filter creation and scalar source.');
 if(value.sourceEvent!==undefined&&(!/^e[1-9][0-9]*$/.test(value.sourceEvent)||typeof value.sourceEvent!=='string'||!value.operation.nativeDepthSource))fail('Reuse one earlier explicit immutable Lens capture event.');
 const settings=value.operation.settings||{};if(value.operation.nativeDepthSource===undefined){if(!['none','transparency'].includes(settings.depth))fail('Retain an immutable scalar artifact for saved-channel or target-mask Lens depth.');return value;}
 const ref=lensDepthReference(value.operation.nativeDepthSource);
 if(settings.depth!==ref.source.kind||settings.depth==='channel'&&settings.depthChannel!==ref.source.id||settings.depth==='layerMask'&&value.sourceEvent===undefined&&ref.source.id!==(value.operation.target.kind==='base'?'base':value.operation.target.kind+':'+value.operation.target.id))fail('Retain the exact declared channel or target mask identity of the Lens scalar source.');
 return value;
}
export function lensNeedsFirstDepthCapture(graph,operation){
 if(operation?.label!=='Lens blur'||operation.enabled!==false||!['channel','layerMask'].includes(operation.settings?.depth))return false;
 const events=graph.replay?.events||[],value=event=>graph.replay.payloads[event.payload];
 return events.some(event=>event.kind==='filterCreate'&&value(event).operation.id===operation.id&&value(event).operation.enabled===false)&&!events.some(event=>event.kind==='filterDepthSource'&&value(event).id===operation.id&&value(event).operation.enabled!==false);
}
const depthIdentity=value=>{if(!value)return null;const ref=lensDepthReference(value);return JSON.stringify([ref.version,ref.id,ref.role,ref.sourceHash,ref.checkpointHash,ref.contextHash,ref.width,ref.height,ref.source.kind,ref.source.id,...ref.sourceOrigin]);};
export function retainedLensSourceEvent(replay,value,{before=replay.events.length,entries=new Map(replay.events.map((event,index)=>[event.id,{event,index,value:replay.payloads[event.payload]}]))}={}){
 if(value.sourceEvent===undefined)return null;
 const capture=entries.get(value.sourceEvent);if(!capture||capture.index>=before||capture.event.kind!=='filterDepthSource'||capture.value.sourceEvent!==undefined||depthIdentity(capture.value.operation.nativeDepthSource)!==depthIdentity(value.operation.nativeDepthSource))fail('Reuse only the exact earlier immutable Lens capture, never a future, chained or substituted source.');
 let owner=value.id,origin=value.origin,limit=before;
 while(owner!==capture.value.id){
  const creation=entries.get(origin),copy=creation?.value.preparation?.retainedCopy,source=copy&&entries.get(copy.origin),copied=copy&&entries.get(copy.event);
  if(!creation||creation.index>=limit||creation.event.kind!=='filterCreate'||creation.value.operation.id!==owner||!copy||!source||source.event.kind!=='filterCreate'||source.value.operation.id!==copy.source||!copied||copied.index>=creation.index||source.index>=copied.index||copied.event.kind!=='native'||!copied.value.action.nativeCopySource||depthIdentity(creation.value.operation.nativeDepthSource)!==depthIdentity(value.operation.nativeDepthSource)||subtreeCopyMapping(copied.value.action).get(filterSourceKey(source.value))!==creation.value.operation.target.id)fail('Retain the exact independent filter-copy lineage before reusing its inherited Lens source.');
  owner=copy.source;origin=copy.origin;limit=creation.index;
 }
 if(capture.value.origin!==origin)fail('Keep the reused Lens capture bound to its matching original filter.');
 sameLensDepthOwner(capture.value.operation,{...value.operation,id:owner,target:capture.value.operation.target});
 return capture;
}
export function sameLensDepthOwner(previous,operation){
 const immutable=value=>{const next={...value};for(const key of ['settings','opacity','enabled','nativeDepthSource'])delete next[key];return next;};
 if(!previous||previous.label!=='Lens blur'||JSON.stringify(immutable(previous))!==JSON.stringify(immutable(operation))||!!previous.settings?.useSelection!==!!operation.settings?.useSelection)fail('Change Lens scalar depth separately from filter target, saved mask and source identity.');
}
export function filterSourceKey(value){const prep=value.preparation,target=prep.generated?.target||value.operation.target;return prep.retainedCopy||prep.generated?target.kind+':'+target.id:'native:'+prep.group.id;}
export function filterRevision(value,revision=true){
 shape(value,revision?['id','origin','patch']:['id','origin'],'Restore one original chronological filter lifetime.');
 if(!id(value.id)||typeof value.origin!=='string'||!/^e[1-9][0-9]*$/.test(value.origin))fail('Retain the exact original filter creation event identity.');
 if(revision){
  shape(value.patch,['settings','unsetSettings','opacity','enabled'],'Revise only filter parameters, enablement or opacity at their original source.');
  if(!Object.keys(value.patch).length)fail('Choose changed filter parameters before revising their source.');
  if(value.patch.settings!==undefined)shape(value.patch.settings,Object.keys(value.patch.settings||{}),'Restore changed filter settings as a parameter object.');
  if(value.patch.unsetSettings!==undefined&&(!Array.isArray(value.patch.unsetSettings)||new Set(value.patch.unsetSettings).size!==value.patch.unsetSettings.length||value.patch.unsetSettings.some(key=>!id(key)||own(value.patch.settings||{},key))))fail('Remove each prior filter setting once without replacing it simultaneously.');
 }
}
export function applyFilterRevision(operation,patch){
 const next={...operation,settings:{...(operation.settings||{}),...structuredClone(patch.settings||{})}};
 for(const key of patch.unsetSettings||[])delete next.settings[key];
 for(const key of ['opacity','enabled'])if(own(patch,key))next[key]=patch[key];
 return filterOperation(next);
}
// Raw immutable preparations stay at their event; parameter overlays never move a wrapper.
export function compileFilterLifetimes(replay){
 const origins=new Map(),live=new Set(),effective=new Map(),current=new Map(),copies=new Map(),creations=new Map(),depthOrigins=new Map(),entries=new Map(replay.events.map((event,index)=>[event.id,{event,index,value:replay.payloads[event.payload]}]));
 const used=new Set((replay.initial.operations||[]).map(operation=>operation.id));
 for(const event of replay.events){
  const value=replay.payloads[event.payload];
  if(event.kind==='native'&&value.action.kind==='duplicate'&&value.action.nativeCopySource)copies.set(event.id,{action:value.action,operations:new Map([...current].map(([key,operation])=>[key,structuredClone(operation)])),origins:new Map(origins),creations:new Map(creations)});
  if(event.kind==='filterCreate'){
   filterCreation(value);const operation=value.operation,copy=value.preparation.retainedCopy;
   if(copy){
    const captured=copies.get(copy.event),source=captured?.operations.get(copy.source),action=captured?.action,mapping=action&&subtreeCopyMapping(action),member=action?.copyMetadata.members.find(row=>row.key===copy.member);
    const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).sort().map(key=>[key,canonical(v[key])])):v;
    if(!source||captured.origins.get(copy.source)!==copy.origin||copy.member!==filterSourceKey(captured.creations.get(copy.source))||mapping.get(copy.member)!==operation.target.id||member?.kind!=='Smart Object'||!member.smartFilterHash||JSON.stringify(canonical({...operation,id:source.id,target:source.target}))!==JSON.stringify(canonical(source)))fail('Adopt the exact copied filter parameters and independent native member at its recorded copy position.');
   }
   current.set(operation.id,structuredClone(operation));creations.set(operation.id,value);
   if(used.has(operation.id))fail('Never reuse an earlier operation identity for a filter source.');
   used.add(operation.id);live.add(operation.id);origins.set(operation.id,event.id);effective.set(event.id,structuredClone(value));
  }else if(event.kind==='filterDepthSource'){
   filterDepthSource(value);const previous=current.get(value.id);
   if(!live.has(value.id)||origins.get(value.id)!==value.origin||previous?.label!=='Lens blur'||JSON.stringify(previous.target)!==JSON.stringify(value.operation.target))fail('Retain the matching live Lens filter and target before changing its timed depth source.');
   sameLensDepthOwner(previous,value.operation);retainedLensSourceEvent(replay,value,{before:entries.get(event.id).index,entries});if(value.sourceEvent!==undefined&&depthIdentity(previous.nativeDepthSource)!==depthIdentity(value.operation.nativeDepthSource))fail('Reuse the live Lens source explicitly chosen before this enable event.');current.set(value.id,structuredClone(value.operation));effective.set(event.id,structuredClone(value));depthOrigins.set(value.id,event.id);
  }else if(event.kind==='filterRevision'||event.kind==='filterDelete'){
   filterRevision(value,event.kind==='filterRevision');
   if(!live.has(value.id)||origins.get(value.id)!==value.origin)fail('Revise or delete the matching live filter at its original creation event.');
   const source=effective.get(depthOrigins.get(value.id)||value.origin);if(event.kind==='filterRevision')current.set(value.id,applyFilterRevision(current.get(value.id),value.patch));else current.delete(value.id);if(event.kind==='filterRevision')source.operation=applyFilterRevision(source.operation,value.patch);else{source.operation.enabled=false;live.delete(value.id);}
  }else if(event.kind==='styleCreate'){if(used.has(value.operation.id))fail('Never reuse an earlier operation identity.');used.add(value.operation.id);}
 }
 return {effective,checks:{*[Symbol.iterator](){
  const current=new Map();
  for(const event of replay.events){const value=replay.payloads[event.payload];if(event.kind==='filterCreate'){const operation=structuredClone(value.operation);current.set(operation.id,operation);yield operation;}else if(event.kind==='filterDepthSource'){const operation=structuredClone(value.operation);current.set(operation.id,operation);yield operation;}else if(event.kind==='filterRevision'){const operation=applyFilterRevision(current.get(value.id),value.patch);current.set(value.id,operation);yield operation;}else if(event.kind==='filterDelete')current.delete(value.id);}
 }}};
}
