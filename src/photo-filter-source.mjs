import {photoPlacementParent,photoPlacementStack} from './photo-placement.mjs';
import {beginPhotoReplay,appendPhotoReplay,compilePhotoReplay,replayProjection} from './photo-replay.mjs';
import {groupImportedLayer,retainedImportedLayers} from './photo-imported-layers.mjs';
import {convertImportedSmart} from './photo-smart-convert.mjs';
import {photoLayers} from './photo-layer-order.mjs';
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value,same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
// The group and conversion are derived on a disposable candidate; admission publishes one event.
export function createNativePhotoFilter(image,operation,source){
 const before=structuredClone(image),candidate=structuredClone(image);
 if(!candidate.nativeSource||!Number.isSafeInteger(source))throw Error('Select a retained native layer for chronological filtering; other filter targets keep their guarded legacy workflow.');
 const row=retainedImportedLayers(candidate).find(row=>row.id===source);if(!row||row.kind==='Adjustment')throw Error('Select a drawable retained native filter source.');
 beginPhotoReplay(candidate,candidate.nativeSource.sourceHash,{styles:true});
 const grouped=structuredClone(candidate),group=groupImportedLayer(grouped,source,'Editable '+operation.label.toLowerCase()+' source');
 appendPhotoReplay(candidate,'native',null,{action:group,consumed:[],changes:[],imageProps:{}});candidate.nativeTarget=group.id;
 convertImportedSmart(candidate,group.id,{chronological:true,filterSource:true});
 group.appearance={visible:row.visible!==false,opacity:row.opacity??1,blend:row.blend==='passThrough'?'normal':row.blend??'normal'};
 candidate.nativeEdits.find(action=>action.kind==='group'&&action.id===group.id).appearance=structuredClone(group.appearance);
 const action=candidate.nativeEdits.at(-1),survivors=new Set(photoLayers(candidate).map(entry=>entry.key)),consumed=photoLayers(before).filter(entry=>!survivors.has(entry.key)).map(entry=>({kind:entry.kind,id:entry.layer.id})),changes=[];
 for(const row of candidate.nativeLayerChanges||[]){const previous=(before.nativeLayerChanges||[]).find(item=>item.id===row.id)||{id:row.id},patch={};for(const [key,value]of Object.entries(row))if(key!=='id'&&!same(previous[key],value))patch[key]=structuredClone(value);if(Object.keys(patch).length)changes.push({id:row.id,patch});}
 const imageProps={};for(const key of ['maskPresent','maskEnabled','maskLinked','baseVisible'])if(!same(before[key],candidate[key]))imageProps[key]=candidate[key];
 const retained={...structuredClone(operation),target:{kind:'native',id:group.id}},work=structuredClone(before);
 beginPhotoReplay(work,candidate.nativeSource.sourceHash,{styles:true});
 appendPhotoReplay(work,'filterCreate',null,{operation:retained,preparation:{group,convert:{action,consumed,changes,imageProps}}});
 candidate.operations||=[];candidate.operations.push(retained);
 if(before.nativeLayerChanges===undefined&&!candidate.nativeLayerChanges?.length)delete candidate.nativeLayerChanges;
 if(!same(replayProjection(work),replayProjection(candidate)))throw Error('Restore the exact filter source conversion projection before saving its chronological event.');
 compilePhotoReplay(work,{styles:true,filters:true});work.nativeTarget=group.id;
 for(const key of Object.keys(image))delete image[key];Object.assign(image,work);return retained;
}

export function createGeneratedPhotoFilter(image,operation,target,sourceHash){
 const work=structuredClone(image),field={pixel:'pixelLayers',vector:'vectorLayers'}[target?.kind],source=field&&work[field]?.find(row=>row.id===target.id);
 if(!source)throw Error('Choose an existing generated pixel or vector filter source.');if(source.locked)throw Error('Unlock '+(source.name||'the generated layer')+' before filtering it.');
 beginPhotoReplay(work,work.nativeSource?.sourceHash||work.replay?.sourceHash||sourceHash||work.nativeProject?.sourceHash,{styles:true});
 const parent=photoPlacementParent(work,target.kind+':'+target.id);if(parent!==null&&parent!==undefined&&!parent.startsWith('native:'))throw Error('Restore a retained native parent for the generated filter source.');
 const vector=target.kind==='vector',marker={kind:'filterWrapper',operationId:operation.id,...(!vector?{after:source.strokes?.length||0}:{}),afterMask:source.mask?.length||0},retained={...structuredClone(operation),target:structuredClone(target)};
 appendPhotoReplay(work,'filterCreate',null,{operation:retained,preparation:{generated:{target:structuredClone(target),parent:parent===null||parent===undefined?null:Number(parent.slice(7)),marker}}});
 compilePhotoReplay(work,{styles:true,filters:true});for(const key of Object.keys(image))delete image[key];Object.assign(image,work);return retained;
}

export function createScenePhotoFilter(image,operation,{all=false,sourceHash}={}){
 const work=structuredClone(image);
 if(!all&&work.nativeSource)throw Error('Choose a retained native layer for an original-only filter.');
 if(all&&photoLayers(work).some(entry=>entry.kind==='adjustment'&&entry.layer.enabled===false))throw Error('Enable or move every generated adjustment before grouping the complete editable filter source.');
 beginPhotoReplay(work,work.nativeSource?.sourceHash||work.replay?.sourceHash||sourceHash||work.nativeProject?.sourceHash,{styles:true});
 const allocated=(work.nativeEdits||[]).flatMap(action=>['group','groupSources'].includes(action.kind)?[action.id]:action.kind==='duplicate'?[...(action.members||[]),...(action.generatedMembers||[])].map(member=>member.id):[]),id=Math.min(0,...allocated)-1,trackedBase=(work.nativeEdits||[]).some(action=>action.kind==='groupSources'&&action.members.some(member=>member.kind==='base'));
 const members=all?photoPlacementStack(work).filter(row=>row.depth===0).map(row=>({kind:row.kind,id:row.kind==='native'?Number(row.key.slice(7)):row.key.slice(row.kind.length+1)})):[{kind:'base'}];
 if(all&&!work.nativeSource&&!trackedBase)members.push({kind:'base'});
 const group={kind:'groupSources',id,name:all?'Editable complete filter source':'Editable original filter source',members,all,...(!all?{sourceVisible:work.baseVisible!==false}:{})},consumed=all?photoLayers(work).map(entry=>({kind:entry.kind,id:entry.layer.id})):[],imageProps={maskPresent:false,maskEnabled:true,maskLinked:true,...(all&&!work.nativeSource?{baseVisible:true}:{})},retained={...structuredClone(operation),target:work.nativeSource?{kind:'native',id}:{kind:'base'}};
 appendPhotoReplay(work,'filterCreate',null,{operation:retained,preparation:{group,convert:{action:{kind:'convertSmart',layer:id,masks:[]},consumed,changes:[],imageProps}}});
 compilePhotoReplay(work,{styles:true,filters:true});if(work.nativeSource)work.nativeTarget=id;for(const key of Object.keys(image))delete image[key];Object.assign(image,work);return retained;
}
