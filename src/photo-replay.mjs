import {photoLayerBlend} from './photo-layer-blends.mjs';
// A logical legacy prefix plus immutable typed deltas; no raster/checkpoint rebasing.
const FIELDS=['pixelLayers','vectorLayers','adjustments','layerOrder','nativeEdits','nativeBaselineChanges','nativeLayerChanges','strokes','mask','maskPresent','maskEnabled','maskLinked','operations','baseVisible','paths','nativePathsManaged','channels','spotChannels','maskCoverage'];
const FIELD={pixel:'pixelLayers',vector:'vectorLayers',adjustment:'adjustments'};
const LIMIT=32*1024*1024,EVENTS=16384;
const clone=value=>structuredClone(value),canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value,same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const own=(o,k)=>Object.hasOwn(o,k);
const fail=message=>{throw Error(message);};
export function replayProjection(graph){const out={};for(const key of FIELDS)if(own(graph,key))out[key]=clone(graph[key]);return out;}
function shape(value,keys,message){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))fail(message);}
function keyTarget(target){shape(target,['kind','id'],'Restore one stable replay target.');if(!own(FIELD,target.kind)||typeof target.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(target.id))fail('Restore a generated replay target identity.');return target.kind+':'+target.id;}
function fieldTarget(state,target,copy=true){keyTarget(target);const field=FIELD[target.kind],index=(state[field]||[]).findIndex(layer=>layer.id===target.id);if(index<0)fail('Restore the existing replay target before editing it.');if(copy){state[field]=[...state[field]];state[field][index]={...state[field][index]};}return {field,index,layer:state[field][index]};}
function activeOperations(state){return (state.operations||[]).filter(op=>op.enabled!==false&&!['Image color and depth','Image size and resampling'].includes(op.label));}
export function beginPhotoReplay(image,sourceHash){
 if(image.replay)return image.replay;
 if(typeof sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(sourceHash))fail('Render the retained source before starting chronological editing.');
 if(image.vectorMasks!==undefined)fail('Root vector masks require their typed chronological source integration before conversion.');
 if(activeOperations(image).length)fail('Keep existing operations before chronological group conversion; operation-history integration is still required.');
 const replay={version:1,sourceHash,initialTarget:image.nativeTarget??null,initial:replayProjection(image),payloads:{},events:[]};admit(replay);image.replay=replay;return replay;
}
function admit(replay){if(replay.events.length>EVENTS||Object.keys(replay.payloads).length>EVENTS||new TextEncoder().encode(JSON.stringify(replay)).length>LIMIT)fail('Keep chronological replay within 16384 events and 32 MiB of retained parameters.');}
function payload(replay,value){const bytes=JSON.stringify(canonical(value));for(const [id,item]of Object.entries(replay.payloads))if(JSON.stringify(canonical(item))===bytes)return id;const id='p'+(Object.keys(replay.payloads).length+1);replay.payloads[id]=clone(value);return id;}
function removeTarget(state,target,copy=true){const {field,index}=fieldTarget(state,target,copy);state[field].splice(index,1);if(state.layerOrder)state.layerOrder=state.layerOrder.filter(key=>key!==keyTarget(target));}
export function reducePhotoReplay(state,event,value,{inPlace=false}={}){
 shape(event,['id','kind','target','payload'],'Restore supported replay event fields.');
 if(typeof event.id!=='string'||!/^e[1-9][0-9]*$/.test(event.id))fail('Restore a stable chronological event identity.');
 const next=inPlace?state:{...state};
 if(event.kind==='create'){
  keyTarget(event.target);shape(value,['layer'],'Restore one immutable layer creation descriptor.');
  if(!value.layer||value.layer.id!==event.target.id||(next[FIELD[event.target.kind]]||[]).some(layer=>layer.id===event.target.id))fail('Create each replay layer once with its matching identity.');
  if(inPlace)(next[FIELD[event.target.kind]]||=[]).push(clone(value.layer));else next[FIELD[event.target.kind]]=[...(next[FIELD[event.target.kind]]||[]),clone(value.layer)];if(next.layerOrder)next.layerOrder=[...next.layerOrder,keyTarget(event.target)];
 }else if(event.kind==='delete'){if(value!==null)fail('Delete a replay layer without unrelated parameters.');removeTarget(next,event.target,!inPlace);
 }else if(event.kind==='paint'||event.kind==='mask'||event.kind==='transform'||event.kind==='vectorMask'){
  const target=fieldTarget(next,event.target,!inPlace);if(event.target.kind!=='pixel')fail('Chronological append editing currently requires a generated pixel target.');
  if(event.kind==='transform'&&(value.after!==(target.layer.strokes?.length||0)||(value.afterMask??0)!==(target.layer.mask?.length||0)))fail('Place a chronological transform after exactly its recorded paint and mask events.');if(event.kind==='vectorMask'&&value.after!==(target.layer.moves?.length||0))fail('Place chronological vector masks after their recorded transform event.');
  const list={paint:'strokes',mask:'mask',transform:'moves',vectorMask:'vectorMasks'}[event.kind];if(inPlace)(target.layer[list]||=[]).push(clone(value));else target.layer[list]=[...(target.layer[list]||[]),clone(value)];if(event.kind==='transform'&&value.kind==='convertSmart'){target.layer.maskPresent=false;target.layer.maskEnabled=true;}
 }else if(event.kind==='props'){
  const target=fieldTarget(next,event.target,!inPlace);shape(value,['name','opacity','visible','locked','blend','maskPresent','maskEnabled','maskLinked'],'Change supported replay appearance fields.');
  for(const [key,v]of Object.entries(value)){if(key==='opacity'&&(typeof v!=='number'||!Number.isFinite(v)||v<0||v>100))fail('Use chronological layer opacity between zero and one hundred.');if(['visible','locked','maskPresent','maskEnabled','maskLinked'].includes(key)&&typeof v!=='boolean')fail('Use explicit boolean chronological layer appearance values.');if(key==='name'&&(typeof v!=='string'||v.length>1024||v.includes('\0')))fail('Retain a layer name within 1024 characters without nulls.');}
  if(value.blend!==undefined)photoLayerBlend(value.blend);
  Object.assign(target.layer,clone(value));
 }else if(event.kind==='place'){
  const target=fieldTarget(next,event.target,!inPlace);shape(value,['placement'],'Restore one retained placement change.');if(value.placement===null)delete target.layer.nativePlacement;else target.layer.nativePlacement=clone(value.placement);
 }else if(event.kind==='order'){
  if(event.target!==undefined||!Array.isArray(value)||new Set(value).size!==value.length)fail('Restore one unique replay stacking order.');next.layerOrder=clone(value);
 }else if(event.kind==='nativeProps'){
  shape(event.target,['kind','id'],'Restore a native chronological appearance target.');if(!(event.target.kind==='base'&&event.target.id===undefined||event.target.kind==='native'&&Number.isSafeInteger(event.target.id)))fail('Restore a stable native appearance identity.');
  shape(value,event.target.kind==='base'?['maskPresent','maskEnabled','maskLinked','baseVisible']:['name','opacity','visible','locked','blend','maskPresent','maskEnabled','maskLinked'],'Change supported native appearance fields.');
  for(const [key,v]of Object.entries(value)){if(key==='opacity'&&(typeof v!=='number'||!Number.isFinite(v)||v<0||v>1))fail('Use native appearance opacity between zero and one.');if(['visible','locked','maskPresent','maskEnabled','maskLinked','baseVisible'].includes(key)&&typeof v!=='boolean')fail('Use explicit native appearance booleans.');}
  if(value.name!==undefined&&(typeof value.name!=='string'||value.name.length>1024||value.name.includes('\0')))fail('Retain a native layer name within 1024 characters without nulls.');if(value.blend!==undefined)photoLayerBlend(value.blend,{group:true});
  if(event.target.kind==='base')Object.assign(next,clone(value));else{next.nativeLayerChanges=(next.nativeLayerChanges||[]).map(row=>({...row}));let row=next.nativeLayerChanges.find(row=>row.id===event.target.id);if(!row){row={id:event.target.id};next.nativeLayerChanges.push(row);}Object.assign(row,clone(value));}
 }else if(event.kind==='native'){
  if(event.target!==undefined)fail('Keep native action targets in their retained action descriptor.');
  shape(value,['action','consumed','changes','imageProps','stroke'],'Restore a retained native action and its recorded projection changes.');
  if(!value.action||typeof value.action.kind!=='string')fail('Restore a native action before replaying it.');
  if(!next.nativeEdits)next.nativeBaselineChanges=clone(next.nativeLayerChanges||[]);
  if(inPlace)(next.nativeEdits||=[]).push(clone(value.action));else next.nativeEdits=[...(next.nativeEdits||[]),clone(value.action)];
  if(value.stroke){const field=value.action.kind==='paint'?'strokes':value.action.kind==='mask'?'mask':null;if(!field||value.stroke.id!==value.action.id)fail('Restore the native paint or mask stroke referenced by this action.');if(inPlace)(next[field]||=[]).push(clone(value.stroke));else next[field]=[...(next[field]||[]),clone(value.stroke)];}
  if((value.consumed?.length||0)&&!['delete','convertSmart'].includes(value.action.kind))fail('Consume generated children only in their structural native delete or conversion.');
  for(const target of value.consumed||[])removeTarget(next,target,!inPlace);
  for(const change of value.changes||[]){shape(change,['id','patch'],'Restore one native appearance projection change.');next.nativeLayerChanges=inPlace?(next.nativeLayerChanges||[]):(next.nativeLayerChanges||[]).map(row=>({...row}));let item=next.nativeLayerChanges.find(row=>row.id===change.id);if(!item){item={id:change.id};next.nativeLayerChanges.push(item);}Object.assign(item,clone(change.patch));}
  shape(value.imageProps||{},['maskPresent','maskEnabled','maskLinked','baseVisible'],'Restore supported image appearance projection changes.');Object.assign(next,clone(value.imageProps||{}));
 }else fail('Restore a supported chronological editing event.');
 return next;
}
function checkProjection(state){const keys=Object.entries(FIELD).flatMap(([kind,field])=>(state[field]||[]).map(layer=>kind+':'+layer.id));if(new Set(keys).size!==keys.length)fail('Keep generated replay identities unique.');if(state.layerOrder!==undefined&&(state.layerOrder.length!==keys.length||new Set(state.layerOrder).size!==keys.length||state.layerOrder.some(key=>!keys.includes(key))))fail('Restore all generated replay stacking positions.');}
export function compilePhotoReplay(graph){
 if(graph.replay===undefined)return null;
 if(graph.vectorMasks!==undefined)fail('Root vector masks require their typed chronological source integration before replay.');
 const replay=graph.replay;shape(replay,['version','sourceHash','initialTarget','initial','payloads','events'],'Restore a supported chronological source.');
 if(replay.initialTarget!==null&&!Number.isSafeInteger(replay.initialTarget))fail('Restore the retained legacy source target.');
 if(replay.version!==1||typeof replay.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(replay.sourceHash)||!Array.isArray(replay.events))fail('Restore chronological replay version one and its source identity.');
 shape(replay.initial,FIELDS,'Restore only rendering fields in the logical legacy prefix.');if(!replay.payloads||typeof replay.payloads!=='object'||Array.isArray(replay.payloads))fail('Restore immutable replay parameter payloads.');admit(replay);
 if(activeOperations(replay.initial).length||!same(replay.initial.operations,graph.operations))fail('Preserve chronological operation history before replaying structural edits.');
 let state=clone(replay.initial);checkProjection(state);
 for(const [index,event]of replay.events.entries()){
  if(event.id!=='e'+(index+1)||typeof event.payload!=='string'||!own(replay.payloads,event.payload))fail('Restore ordered replay events with existing immutable payloads.');
  const value=replay.payloads[event.payload];reducePhotoReplay(state,event,value,{inPlace:true});checkProjection(state);
 }
 if(!same(state,replayProjection(graph)))fail('The chronological source and editable layer projection differ. Preserve the source and recover the matching edit transaction.');
 // Crop and opacity are final-output wrappers, applied after this source program.
 // nativeTarget is view selection; its legacy rendering target is separately retained.
 // localTypeFaces is the content-addressed resource catalog, not a timed edit.
 const materialize=(projection,initial=false)=>{const next={...graph};delete next.replay;for(const key of FIELDS)delete next[key];Object.assign(next,projection);if(initial){if(replay.initialTarget===null)delete next.nativeTarget;else next.nativeTarget=replay.initialTarget;}return next;};
 // The stream owns one mutable projection; after is borrowed until its next iteration.
 return {initial:materialize(replay.initial,true),events:replay.events.map(event=>({event,value:replay.payloads[event.payload]})),steps:{*[Symbol.iterator](){const state=clone(replay.initial);for(const event of replay.events){const value=replay.payloads[event.payload];reducePhotoReplay(state,event,value,{inPlace:true});yield {event,value,after:materialize(state)};}}},sourceHash:replay.sourceHash};
}
export function appendPhotoReplay(image,kind,target,value){
 if(!image.replay)fail('Start chronological replay before appending an event.');
 const replay={...image.replay,payloads:{...image.replay.payloads},events:[...image.replay.events]},event={id:'e'+(replay.events.length+1),kind,...(target?{target:clone(target)}:{}),payload:payload(replay,value)};
 const next=reducePhotoReplay(replayProjection(image),event,value);checkProjection(next);replay.events.push(event);admit(replay);
 for(const key of FIELDS)delete image[key];Object.assign(image,next,{replay});delete image.nativeProject;return event;
}
function prefix(before,after,label){if(!Array.isArray(after)||!Array.isArray(before)||after.length<before.length||before.some((row,index)=>!same(row,after[index])))fail('Keep prior '+label+' events immutable; editing their history is not connected to chronological replay yet.');return after.slice(before.length);}
function difference(before,after,allowed,label){const patch={};for(const key of new Set([...Object.keys(before),...Object.keys(after)]))if(!same(before[key],after[key])){if(!allowed.includes(key)||!own(after,key))fail('Chronological '+label+' cannot change '+key+' without its matching typed event.');patch[key]=clone(after[key]);}return patch;}
// Capture a supported UI transaction against the current source; unsupported changes fail before save.
export function recordPhotoReplay(before,image,{producer}={}){
 if(producer==='restoreOriginal'){if(image.replay)compilePhotoReplay(image);return;}
 if(before?.replay&&!image.replay)fail('Preserve the chronological source when editing this image; restore an earlier document through undo instead of discarding its history.');
 if(!image.replay)return;
 const sameImportedSource=before?.nativeSource?.sourceHash&&before.nativeSource.sourceHash===image.nativeSource?.sourceHash;
 for(const key of ['source','nativeSource','importedLayers','vectorMasks'])if(before?.replay&&!same(key==='nativeSource'?before[key]?.sourceHash:key==='source'&&sameImportedSource?null:before[key],key==='nativeSource'?image[key]?.sourceHash:key==='source'&&sameImportedSource?null:image[key]))fail('Preserve the original '+key+' binding of this chronological source before saving an edit.');
 const projected={...image};delete projected.replay;delete projected.nativeProject;
 const replay=image.replay,state=clone(replay.initial);for(const event of replay.events)reducePhotoReplay(state,event,replay.payloads[event.payload],{inPlace:true});
 const base={...image,...state,replay:clone(replay)};for(const key of FIELDS)if(!own(state,key))delete base[key];
 const target=replayProjection(projected),work=clone(base),old=replayProjection(work),actions=prefix(old.nativeEdits||[],target.nativeEdits||[],'native');
 if(!same(old.operations,target.operations)||!same(old.nativeBaselineChanges,target.nativeBaselineChanges)&&!(old.nativeEdits===undefined&&same(target.nativeBaselineChanges,old.nativeLayerChanges||[])))fail('Preserve chronological operation and baseline history; this mutation needs its typed replay integration.');
 const changedGenerated=Object.entries(FIELD).some(([kind,field])=>(target[field]||[]).some(layer=>{const previous=(old[field]||[]).find(row=>row.id===layer.id);return !previous||!same(previous,layer);}));
 const created=Object.entries(FIELD).flatMap(([kind,field])=>(target[field]||[]).filter(layer=>!(old[field]||[]).some(row=>row.id===layer.id)).map(layer=>({kind,layer})));
 const refinement=producer==='refinement'&&created.length===1&&created[0].kind==='pixel'&&created[0].layer.nativeLayerSource&&actions.length===1&&actions[0].kind==='props'&&same(actions[0].patch,{visible:false})&&created[0].layer.nativePlacement?.above?.kind==='native'&&created[0].layer.nativePlacement.above.id===actions[0].layer&&Object.entries(FIELD).every(([kind,field])=>(old[field]||[]).every(layer=>same(layer,(target[field]||[]).find(row=>row.id===layer.id))));
 const nativeDelete=producer==='nativeDelete'&&actions.length===1&&actions[0].kind==='delete'&&created.length===0&&Object.entries(FIELD).every(([kind,field])=>(target[field]||[]).every(layer=>{const previous=(old[field]||[]).find(row=>row.id===layer.id);if(!previous)return false;const a={...previous},b={...layer};delete a.nativePlacement;delete b.nativePlacement;return same(a,b);}));
 if(actions.length&&changedGenerated&&!refinement&&!nativeDelete)fail('Emit an explicit typed sequence for mixed native and generated edits; their order cannot be inferred from final state.');
 const removed=[];for(const [kind,field]of Object.entries(FIELD))for(const layer of old[field]||[])if(!(target[field]||[]).some(next=>next.id===layer.id))removed.push({kind,id:layer.id});
 const changes=[];for(const row of target.nativeLayerChanges||[]){const prior=(old.nativeLayerChanges||[]).find(item=>item.id===row.id)||{id:row.id};if(!same(prior,row)){const patch={...row};delete patch.id;changes.push({id:row.id,patch});}}
 if((old.nativeLayerChanges||[]).some(row=>!(target.nativeLayerChanges||[]).some(next=>next.id===row.id)))fail('Retain native appearance history while replaying chronological edits.');
 const imageProps={};for(const key of ['maskPresent','maskEnabled','maskLinked','baseVisible'])if(!same(old[key],target[key])){if(!own(target,key))fail('Preserve image appearance fields in chronological source.');imageProps[key]=clone(target[key]);}
 const consumed=actions.length===1&&['convertSmart','delete'].includes(actions[0].kind)?removed:[];
 if(removed.length&&actions.length>1)fail('Record structural native actions as separate chronological transactions.');
 for(const [index,action]of actions.entries()){
  const value={action,consumed:index===actions.length-1?consumed:[],changes:index===actions.length-1?changes:[],imageProps:index===actions.length-1?imageProps:{}};
  if(action.kind==='paint'||action.kind==='mask'){const field=action.kind==='paint'?'strokes':'mask';value.stroke=(target[field]||[]).find(stroke=>stroke.id===action.id);if(!value.stroke)fail('Restore the recorded native stroke before committing its replay.');}
  appendPhotoReplay(work,'native',null,value);
 }
 if(!actions.length){for(const change of changes)appendPhotoReplay(work,'nativeProps',{kind:'native',id:change.id},change.patch);if(Object.keys(imageProps).length)appendPhotoReplay(work,'nativeProps',{kind:'base'},imageProps);}
 for(const target of removed)if(!consumed.some(row=>same(row,target)))appendPhotoReplay(work,'delete',target,null);
 for(const [kind,field]of Object.entries(FIELD))for(const next of target[field]||[]){
  const previous=(old[field]||[]).find(layer=>layer.id===next.id),targetRef={kind,id:next.id};
  if(!previous){appendPhotoReplay(work,'create',targetRef,{layer:next});continue;}
  const a={...previous},b={...next};for(const key of ['strokes','mask','moves','vectorMasks','nativePlacement']){delete a[key];delete b[key];}
  const props=difference(a,b,['name','opacity','visible','locked','blend','maskPresent','maskEnabled','maskLinked'],kind+' properties');if(kind==='pixel'&&(next.moves||[]).slice(previous.moves?.length||0).some(move=>move.kind==='convertSmart')){if(props.maskPresent===false)delete props.maskPresent;if(props.maskEnabled===true)delete props.maskEnabled;}if(Object.keys(props).length)appendPhotoReplay(work,'props',targetRef,props);
  if(kind!=='pixel'){for(const key of ['strokes','mask','moves','vectorMasks','nativePlacement'])if(!same(previous[key],next[key]))fail('Record generated '+kind+' layout through typed chronological events.');continue;}
  const strokes=prefix(previous.strokes||[],next.strokes||[],'paint'),masks=prefix(previous.mask||[],next.mask||[],'mask'),moves=prefix(previous.moves||[],next.moves||[],'transform'),vectorMasks=prefix(previous.vectorMasks||[],next.vectorMasks||[],'vector mask');
  let paintAt=previous.strokes?.length||0,maskAt=previous.mask?.length||0,moveAt=previous.moves?.length||0;
  const paintTo=n=>{while(paintAt<n)appendPhotoReplay(work,'paint',targetRef,next.strokes[paintAt++]);},maskTo=n=>{while(maskAt<n)appendPhotoReplay(work,'mask',targetRef,next.mask[maskAt++]);};
  for(const move of moves){if(move.after<paintAt||(move.afterMask??0)<maskAt)fail('Keep chronological transform paint positions monotonic.');paintTo(move.after);maskTo(move.afterMask??0);for(const mask of vectorMasks.filter(row=>row.after===moveAt))appendPhotoReplay(work,'vectorMask',targetRef,mask);appendPhotoReplay(work,'transform',targetRef,move);moveAt++;}
  paintTo((previous.strokes?.length||0)+strokes.length);maskTo((previous.mask?.length||0)+masks.length);for(const mask of vectorMasks.filter(row=>row.after===moveAt))appendPhotoReplay(work,'vectorMask',targetRef,mask);
  if(vectorMasks.some(mask=>mask.after<(previous.moves?.length||0)||mask.after>moveAt))fail('Preserve vector-mask event positions in chronological source.');
  if(!same(previous.nativePlacement,next.nativePlacement))appendPhotoReplay(work,'place',targetRef,{placement:next.nativePlacement??null});
 }
 if(!same(work.layerOrder,target.layerOrder)&&target.layerOrder!==undefined)appendPhotoReplay(work,'order',null,target.layerOrder);
 // Native paint/mask append is represented by its native event; other root-array edits need their own event.
 if(!same(replayProjection(work),target))fail('This image mutation has unrecorded chronological fields. Preserve its prior source and use a connected edit.');
 image.replay=work.replay;compilePhotoReplay(image);
}
export function replayResourceGraph(graph,program){
 if(!program)return graph;
 const resources={...graph},fields=['nativeEdits','pixelLayers','vectorLayers','adjustments','operations','strokes','mask'];
 const seen=Object.fromEntries(fields.map(field=>[field,new Set()]));for(const field of fields)resources[field]=[];
 const add=(field,value)=>{const key=JSON.stringify(canonical(value));if(!seen[field].has(key)){seen[field].add(key);resources[field].push(value);}};
 for(const field of fields)for(const value of program.initial[field]||[])add(field,value);
 for(const {event,value}of program.events){
  if(event.kind==='create')add(FIELD[event.target.kind],value.layer);
  if(event.kind==='paint')add('strokes',value);
  if(event.kind==='native'){add('nativeEdits',value.action);if(value.stroke)add(value.action.kind==='paint'?'strokes':'mask',value.stroke);}
 }
 for(const field of fields)for(const value of graph[field]||[])add(field,value);
 return resources;
}
