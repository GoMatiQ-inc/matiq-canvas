import {filterSourceKey} from './photo-filter-lifetime.mjs';
import {validateNativeStyleTargets} from './photo-style-targets.mjs';
import {photoPlacementParent,photoPlacementStack} from './photo-placement.mjs';
import {beginPhotoReplay,appendPhotoReplay,compilePhotoReplay,replayProjection,recordPhotoReplay} from './photo-replay.mjs';
import {groupImportedLayer,retainedImportedLayers,duplicateImportedLayer} from './photo-imported-layers.mjs';
import {convertImportedSmart} from './photo-smart-convert.mjs';
import {photoLayers} from './photo-layer-order.mjs';
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value,same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
// The group and conversion are derived on a disposable candidate; admission publishes one event.
export function createNativePhotoFilter(image,operation,source){
 const before=structuredClone(image),candidate=structuredClone(image),sourceHash=image.nativeSource?.sourceHash||image.replay?.sourceHash;
 if(!sourceHash||!Number.isSafeInteger(source))throw Error('Select a retained native layer for chronological filtering; other filter targets keep their guarded legacy workflow.');
 const row=retainedImportedLayers(candidate).find(row=>row.id===source);if(!row||row.kind==='Adjustment')throw Error('Select a drawable retained native filter source.');
 beginPhotoReplay(candidate,sourceHash,{styles:true});
 const grouped=structuredClone(candidate),group=groupImportedLayer(grouped,source,'Editable '+operation.label.toLowerCase()+' source');
 appendPhotoReplay(candidate,'native',null,{action:group,consumed:[],changes:[],imageProps:{}});candidate.nativeTarget=group.id;
 convertImportedSmart(candidate,group.id,{chronological:true,filterSource:true});
 group.appearance={visible:row.visible!==false,opacity:row.opacity??1,blend:row.blend==='passThrough'?'normal':row.blend??'normal'};
 candidate.nativeEdits.find(action=>action.kind==='group'&&action.id===group.id).appearance=structuredClone(group.appearance);
 const action=candidate.nativeEdits.at(-1),survivors=new Set(photoLayers(candidate).map(entry=>entry.key)),consumed=photoLayers(before).filter(entry=>!survivors.has(entry.key)).map(entry=>({kind:entry.kind,id:entry.layer.id})),changes=[];
 for(const row of candidate.nativeLayerChanges||[]){const previous=(before.nativeLayerChanges||[]).find(item=>item.id===row.id)||{id:row.id},patch={};for(const [key,value]of Object.entries(row))if(key!=='id'&&!same(previous[key],value))patch[key]=structuredClone(value);if(Object.keys(patch).length)changes.push({id:row.id,patch});}
 const imageProps={};for(const key of ['maskPresent','maskEnabled','maskLinked','baseVisible'])if(!same(before[key],candidate[key]))imageProps[key]=candidate[key];
 const retained={...structuredClone(operation),target:{kind:'native',id:group.id}},work=structuredClone(before);
 beginPhotoReplay(work,sourceHash,{styles:true});
 appendPhotoReplay(work,'filterCreate',null,{operation:retained,preparation:{group,convert:{action,consumed,changes,imageProps}}});
 candidate.operations||=[];candidate.operations.push(retained);
 if(before.nativeLayerChanges===undefined&&!candidate.nativeLayerChanges?.length)delete candidate.nativeLayerChanges;
 if(!same(replayProjection(work),replayProjection(candidate)))throw Error('Restore the exact filter source conversion projection before saving its chronological event.');
 compilePhotoReplay(work,{styles:true,filters:true,channels:true,depthSources:true});work.nativeTarget=group.id;
 for(const key of Object.keys(image))delete image[key];Object.assign(image,work);return retained;
}

export function createGeneratedPhotoFilter(image,operation,target,sourceHash){
 const work=structuredClone(image),field={pixel:'pixelLayers',vector:'vectorLayers'}[target?.kind],source=field&&work[field]?.find(row=>row.id===target.id);
 if(!source)throw Error('Choose an existing generated pixel or vector filter source.');if(source.locked)throw Error('Unlock '+(source.name||'the generated layer')+' before filtering it.');
 beginPhotoReplay(work,work.nativeSource?.sourceHash||work.replay?.sourceHash||sourceHash||work.nativeProject?.sourceHash,{styles:true});
 const parent=photoPlacementParent(work,target.kind+':'+target.id);if(parent!==null&&parent!==undefined&&!parent.startsWith('native:'))throw Error('Restore a retained native parent for the generated filter source.');
 const vector=target.kind==='vector',marker={kind:'filterWrapper',operationId:operation.id,...(!vector?{after:source.strokes?.length||0}:{}),afterMask:source.mask?.length||0},retained={...structuredClone(operation),target:structuredClone(target)};
 appendPhotoReplay(work,'filterCreate',null,{operation:retained,preparation:{generated:{target:structuredClone(target),parent:parent===null||parent===undefined?null:Number(parent.slice(7)),marker}}});
 compilePhotoReplay(work,{styles:true,filters:true,channels:true,depthSources:true});for(const key of Object.keys(image))delete image[key];Object.assign(image,work);return retained;
}

export function createScenePhotoFilter(image,operation,{all=false,sourceHash}={}){
 const work=structuredClone(image);
 if(!all&&work.nativeSource)throw Error('Choose a retained native layer for an original-only filter.');
 if(all&&photoLayers(work).some(entry=>entry.kind==='adjustment'&&entry.layer.enabled===false&&entry.layer.nativeIdentity!==1))throw Error('Enable or move every generated adjustment before grouping the complete editable filter source.');
 beginPhotoReplay(work,work.nativeSource?.sourceHash||work.replay?.sourceHash||sourceHash||work.nativeProject?.sourceHash,{styles:true});
 const allocated=(work.nativeEdits||[]).flatMap(action=>['group','groupSources'].includes(action.kind)?[action.id]:action.kind==='duplicate'?[...(action.members||[]),...(action.generatedMembers||[])].map(member=>member.id):[]),id=Math.min(0,...allocated)-1,trackedBase=(work.nativeEdits||[]).some(action=>action.kind==='groupSources'&&action.members.some(member=>member.kind==='base'));
 const members=all?photoPlacementStack(work).filter(row=>row.depth===0).map(row=>({kind:row.kind,id:row.kind==='native'?Number(row.key.slice(7)):row.key.slice(row.kind.length+1)})):[{kind:'base'}];
 if(all&&!work.nativeSource&&!trackedBase)members.push({kind:'base'});
 const group={kind:'groupSources',id,name:all?'Editable complete filter source':'Editable original filter source',members,all,...(!all?{sourceVisible:work.baseVisible!==false}:{})},consumed=all?photoLayers(work).map(entry=>({kind:entry.kind,id:entry.layer.id})):[],imageProps={maskPresent:false,maskEnabled:true,maskLinked:true,...(all&&!work.nativeSource?{baseVisible:true}:{})},retained={...structuredClone(operation),target:work.nativeSource?{kind:'native',id}:{kind:'base'}};
 appendPhotoReplay(work,'filterCreate',null,{operation:retained,preparation:{group,convert:{action:{kind:'convertSmart',layer:id,masks:[]},consumed,changes:[],imageProps}}});
 compilePhotoReplay(work,{styles:true,filters:true,channels:true,depthSources:true});if(work.nativeSource)work.nativeTarget=id;for(const key of Object.keys(image))delete image[key];Object.assign(image,work);return retained;
}

// Copy-time filter descriptors are separate source origins; later edits never rewrite their source.
export function copyFilteredPhotoSubtree(image,id,capture,{independent=false}={}){
 const before=structuredClone(image),work=structuredClone(image),previousIds=new Set((before.operations||[]).map(operation=>operation.id)),action=duplicateImportedLayer(work,id,{capture,independent}),copied=(work.operations||[]).filter(operation=>!previousIds.has(operation.id));
 const creators=new Map(before.replay.events.filter(event=>event.kind==='filterCreate').map(event=>[before.replay.payloads[event.payload].operation.id,{id:event.id,value:before.replay.payloads[event.payload]}]));
 const mapping=new Map([...action.members.map(member=>['native:'+member.source,member.id]),...(action.generatedMembers||[]).map(member=>[member.source,member.id])]);
 if(copied.some(operation=>!creators.has((before.operations||[]).find(row=>row.label===operation.label&&row.target?.kind==='native'&&mapping.get('native:'+row.target.id)===operation.target.id)?.id)))throw Error('Retain typed filter lifetimes before copying native operation descriptors.');
 const ownership=validateNativeStyleTargets(compilePhotoReplay(before,{styles:true,filters:true,channels:true,depthSources:true}),before.importedLayers||[]);
 const sources=(before.operations||[]).filter(operation=>creators.has(operation.id)&&!ownership?.contents.has(operation.id)&&mapping.has(filterSourceKey(creators.get(operation.id).value))).map((source,index)=>{
  const creator=creators.get(source.id),member=filterSourceKey(creator.value),descriptor=capture.metadata.members.find(row=>row.key===member),target=mapping.get(member);
  if(descriptor?.kind!=='Smart Object'||!descriptor.smartFilterHash)throw Error('Retain a typed independent filter source for every copied operation before copying this subtree.');
  return {operation:{...structuredClone(source),id:'copy-filter-'+Math.abs(action.members[0]?.id||target)+'-'+index,target:{kind:'native',id:target}},source,origin:creator.id,member};
 });
 if(before.operations===undefined)delete work.operations;else work.operations=structuredClone(before.operations);recordPhotoReplay(before,work,{styleEvents:true,filterLifetimes:true,depthSources:true});
 const event=work.replay.events.findLast(event=>event.kind==='native'&&work.replay.payloads[event.payload].action.nativeCopySource?.id===capture.reference.id);
 if(!event)throw Error('Retain the exact native copy event before adopting copied filter operations.');
 for(const {operation,source,origin,member}of sources)appendPhotoReplay(work,'filterCreate',null,{operation,preparation:{retainedCopy:{event:event.id,source:source.id,origin,member,index:0}}});
 validateNativeStyleTargets(compilePhotoReplay(work,{styles:true,filters:true,channels:true,depthSources:true}),image.importedLayers||[]);for(const key of Object.keys(image))delete image[key];Object.assign(image,work);return action;
}

export function filterCopyNeedsSnapshot(image,id){
 if(!image.replay)return false;
 const state=validateNativeStyleTargets(compilePhotoReplay(image,{styles:true,filters:true,channels:true,depthSources:true}),image.importedLayers||[]);
 return !!state&&(state.roots.has('native:'+id)||[...state.owners.values()].some(owner=>owner==='native:'+id));
}
