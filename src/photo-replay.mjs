import {rootClearEvents,rootClearTransaction,reduceRootClearReplay,validateRootClearHistory} from './photo-root-clear-lifetime.mjs';
import {globalOperationEvents,globalOperationLabels,globalOperation,reduceGlobalOperation,globalOperationHistory} from './photo-global-operation-lifetime.mjs';
import {baseMaskEvents,baseMaskTransaction,reduceBaseMaskReplay,validateBaseMaskHistory} from './photo-base-mask-lifetime.mjs';
import {gradientEvents,gradientOperation,gradientValue,applyGradientPatch,gradientHistory} from './photo-gradient-lifetime.mjs';
import {nativeMoveTarget} from './photo-native-move.mjs';
import {nativeAdjustmentPatch} from './photo-native-adjustment.mjs';
import {linkedPathSource,linkedAffineAction,pathRevisionParams,pathEvents,reducePathReplay,validateReplayPath} from './photo-path-replay.mjs';
import {adjustmentMaskReference} from './photo-adjustment-mask-source.mjs';
import {channelEvents,channelTarget,reduceChannelReplay,channelHistory} from './photo-channel-lifetime.mjs';
import {nativeAdjustment} from './photo-adjustments.mjs';
import {adjustmentEvents,adjustmentRevision,applyAdjustmentRevision} from './photo-adjustment-lifetime.mjs';
import {validateCoverageSource} from './photo-coverage-source.mjs';
import {filterEvents,filterOperation,filterCreation,filterRevision,filterDepthSource,retainedLensSourceEvent,sameLensDepthOwner,applyFilterRevision,compileFilterLifetimes} from './photo-filter-lifetime.mjs';
import {styleKinds} from './photo-style-fields.mjs';
import {validatePhotoPlacement,photoPlacementStack} from './photo-placement.mjs';
import {photoTextLayout} from './photo-text.mjs';
import {photoLayerBlend} from './photo-layer-blends.mjs';
// A logical legacy prefix plus immutable typed deltas; no raster/checkpoint rebasing.
const FIELDS=['pixelLayers','vectorLayers','adjustments','layerOrder','nativeEdits','nativeBaselineChanges','nativeLayerChanges','strokes','mask','maskPresent','maskEnabled','maskLinked','operations','baseVisible','paths','nativePathsManaged','channels','spotChannels','maskCoverage','coverageSource'];
const FIELD={pixel:'pixelLayers',vector:'vectorLayers',adjustment:'adjustments'};
const SOURCE_FIELDS=['x','y','w','h','rotation','text','font','size','textLayout','align','direction','lineHeight','tracking','vertical','color','fill','stroke','strokeWidth','shape','radius','sides','inset','points','closed','curved','typeMask'];
const LIMIT=32*1024*1024,EVENTS=16384;
const clone=value=>structuredClone(value),canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value,same=(a,b)=>JSON.stringify(canonical(a))===JSON.stringify(canonical(b));
const own=(o,k)=>Object.hasOwn(o,k);
const fail=message=>{throw Error(message);};
export function replayProjection(graph){const out={};for(const key of FIELDS)if(own(graph,key))out[key]=clone(graph[key]);return out;}
function shape(value,keys,message){if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))fail(message);}
function keyTarget(target){shape(target,['kind','id'],'Restore one stable replay target.');if(!own(FIELD,target.kind)||typeof target.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(target.id))fail('Restore a generated replay target identity.');return target.kind+':'+target.id;}
function fieldTarget(state,target,copy=true){keyTarget(target);const field=FIELD[target.kind],index=(state[field]||[]).findIndex(layer=>layer.id===target.id);if(index<0)fail('Restore the existing replay target before editing it.');if(copy){state[field]=[...state[field]];state[field][index]={...state[field][index]};}return {field,index,layer:state[field][index]};}
function activeOperations(state){return (state.operations||[]).filter(op=>op.enabled!==false&&!['Image color and depth','Image size and resampling'].includes(op.label));}
const STYLE_EVENTS=new Set(['styleCreate','styleRevision','styleDelete']);
function styleOperation(operation){
 shape(operation,['id','label','tool','target','settings','geometry','selection','enabled','opacity','native'],'Restore a retained layer-style descriptor.');
 if(typeof operation.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(operation.id)||operation.label!=='Layer styles')fail('Restore a stable layer-style operation identity.');
 if(operation.enabled!==undefined&&typeof operation.enabled!=='boolean'||operation.opacity!==undefined&&(typeof operation.opacity!=='number'||!Number.isFinite(operation.opacity)||operation.opacity<0||operation.opacity>100))fail('Restore explicit style enablement and opacity between zero and one hundred.');
 if(operation.target!==undefined){const target=operation.target;shape(target,['kind','id'],'Restore one layer-style source target.');if(!['base','native','pixel','vector'].includes(target.kind)||target.kind==='base'&&target.id!==undefined||target.kind==='native'&&!Number.isSafeInteger(target.id)||['pixel','vector'].includes(target.kind)&&(typeof target.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(target.id)))fail('Choose a drawable retained layer-style source target.');}
 if(operation.settings!==undefined)shape(operation.settings,Object.keys(operation.settings||{}),'Restore style settings as a parameter object.');if(operation.settings?.effect!==undefined&&!styleKinds.includes(operation.settings.effect))fail('Choose a connected layer-style effect.');
 const visit=(value,depth=0)=>{if(depth>32)fail('Keep layer-style parameters within thirty-two nested levels.');if(value===null||typeof value==='string'||typeof value==='boolean')return;if(typeof value==='number'){if(!Number.isFinite(value))fail('Restore finite layer-style parameters.');return;}if(!value||typeof value!=='object'||!Array.isArray(value)&&![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail('Retain plain JSON layer-style parameters.');for(const child of Object.values(value))visit(child,depth+1);};visit(operation);
 return operation;
}
function styleValue(value,revision=true){
 shape(value,revision?['id','origin','patch']:['id','origin'],'Restore one original layer-style source lifetime.');
 if(typeof value.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(value.id)||value.origin!=='initial'&&!(typeof value.origin==='string'&&/^e[1-9][0-9]*$/.test(value.origin)))fail('Restore the matching original layer-style event identity.');
 if(revision){
  shape(value.patch,['settings','unsetSettings','opacity','enabled'],'Revise only editable layer-style parameters.');if(!Object.keys(value.patch).length)fail('Choose changed style parameters before revising their origin.');
  if(value.patch.settings!==undefined)shape(value.patch.settings,Object.keys(value.patch.settings||{}),'Restore changed style settings as a parameter object.');
  if(value.patch.unsetSettings!==undefined&&(!Array.isArray(value.patch.unsetSettings)||new Set(value.patch.unsetSettings).size!==value.patch.unsetSettings.length||value.patch.unsetSettings.some(key=>typeof key!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(key)||own(value.patch.settings||{},key))))fail('Remove each old style setting once without replacing it simultaneously.');
 }
}
function applyStylePatch(operation,patch){
 if(patch.enabled!==undefined)operation.enabled=patch.enabled;if(patch.opacity!==undefined)operation.opacity=patch.opacity;
 if(patch.settings!==undefined||patch.unsetSettings?.length){operation.settings={...(operation.settings||{}),...clone(patch.settings||{})};for(const key of patch.unsetSettings||[])delete operation.settings[key];}
 styleOperation(operation);return operation;
}
function styleChecks(replay){
 return {*[Symbol.iterator](){
  const operations=new Map();for(const operation of replay.initial.operations||[])if(operation.label==='Layer styles'){const value={...operation,settings:{...(operation.settings||{})}};operations.set(value.id,value);yield value;}
  for(const event of replay.events){const value=replay.payloads[event.payload];
   if(event.kind==='styleCreate'){const operation={...value.operation,settings:{...(value.operation.settings||{})}};operations.set(operation.id,operation);yield operation;}
   else if(event.kind==='styleRevision'){const operation=applyStylePatch({...operations.get(value.id),settings:{...(operations.get(value.id)?.settings||{})}},value.patch);operations.set(value.id,operation);yield operation;}
   else if(event.kind==='styleDelete')operations.delete(value.id);
  }
 }};
}

function adjustmentChecks(replay){return {*[Symbol.iterator](){
 const layers=new Map((replay.initial.adjustments||[]).map(layer=>[layer.id,structuredClone(layer)]));
 for(const layer of layers.values())if(layer.nativeIdentity===1)yield layer;
 for(const event of replay.events){const value=replay.payloads[event.payload];
  if(['create','adjustmentCreate','adjustmentMaskCopy'].includes(event.kind)&&event.target.kind==='adjustment'){const layer=structuredClone(value.layer);layers.set(layer.id,layer);if(layer.enabled!==false||layer.nativeIdentity===1)yield layer;}
  else if(event.kind==='adjustmentActivate'){const layer=layers.get(event.target.id);layer.nativeIdentity=1;yield layer;}
  else if(event.kind==='adjustmentRevision'){const layer=applyAdjustmentRevision({...layers.get(event.target.id)},value.patch);layers.set(layer.id,layer);yield layer;}
  else if(event.kind==='delete'&&event.target.kind==='adjustment')layers.delete(event.target.id);
 }
}};}

export function beginPhotoReplay(image,sourceHash,{styles=false}={}){
 if(image.replay)return image.replay;
 if(typeof sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(sourceHash))fail('Render the retained source before starting chronological editing.');
 if((image.vectorLayers||[]).some(layer=>layer.sourcePath&&layer.transforms?.some(action=>action.kind==='filterWrapper')))fail('Retain linked filter wrapper markers at their explicit creation events, never inside a legacy prefix.');
 if(image.vectorMasks!==undefined)fail('Root vector masks require their typed chronological source integration before conversion.');
 if(activeOperations(image).some(operation=>operation.label!=='Gradient'&&(!styles||operation.label!=='Layer styles')))fail('Keep existing operations before chronological group conversion; operation-history integration is still required.');
 if(styles)for(const operation of image.operations||[])if(operation.label==='Layer styles')styleOperation(operation);
 const replay={version:1,sourceHash,initialTarget:image.nativeTarget??null,initial:replayProjection(image),payloads:{},events:[]};admit(replay);image.replay=replay;return replay;
}
function admit(replay){if(replay.events.length>EVENTS||Object.keys(replay.payloads).length>EVENTS||new TextEncoder().encode(JSON.stringify(replay)).length>LIMIT)fail('Keep chronological replay within 16384 events and 32 MiB of retained parameters.');}
function payload(replay,value){const bytes=JSON.stringify(canonical(value));for(const [id,item]of Object.entries(replay.payloads))if(JSON.stringify(canonical(item))===bytes)return id;const id='p'+(Object.keys(replay.payloads).length+1);replay.payloads[id]=clone(value);return id;}
function removeTarget(state,target,copy=true){const {field,index}=fieldTarget(state,target,copy);state[field].splice(index,1);if(state.layerOrder)state.layerOrder=state.layerOrder.filter(key=>key!==keyTarget(target));}
export function reducePhotoReplay(state,event,value,{inPlace=false,sourceOriginsApplied=false,filterPreparation=false,adjustmentCreation=false}={}){
 shape(event,['id','kind','target','payload'],'Restore supported replay event fields.');
 if(typeof event.id!=='string'||!/^e[1-9][0-9]*$/.test(event.id))fail('Restore a stable chronological event identity.');
 const next=inPlace?state:{...state};
 if(rootClearEvents.has(event.kind))return reduceRootClearReplay(next,event,value,{inPlace:true,sourceOriginsApplied});
 if(globalOperationEvents.has(event.kind))return reduceGlobalOperation(next,event,value,{inPlace:true});
 if(baseMaskEvents.has(event.kind))return reduceBaseMaskReplay(next,event,value,{inPlace:true});
 if(gradientEvents.has(event.kind)){
  if(event.target!==undefined)fail('Keep Gradient ownership inside its lifetime.');
  if(event.kind==='gradientCreate'){shape(value,['operation'],'Create one Gradient descriptor.');gradientOperation(value.operation);if((next.operations||[]).some(operation=>operation.id===value.operation.id))fail('Create each Gradient identity once.');next.operations=[...(next.operations||[]),clone(value.operation)];}
  else{gradientValue(value,event.kind==='gradientRevision');const index=(next.operations||[]).findIndex(operation=>operation.id===value.id&&operation.label==='Gradient');if(index<0)fail('Restore the live Gradient source.');next.operations=[...next.operations];if(event.kind==='gradientDelete')next.operations.splice(index,1);else if(!sourceOriginsApplied)next.operations[index]=applyGradientPatch(next.operations[index],value.patch);}
  return next;
 }
 if(pathEvents.has(event.kind)){const result=reducePathReplay(next,event,value,{sourceOriginsApplied});return inPlace?Object.assign(next,result):result;}
 if(channelEvents.has(event.kind))return reduceChannelReplay(next,event,value,{inPlace});
 if(filterEvents.has(event.kind)){
  if(event.target!==undefined)fail('Keep filter targets inside their explicit source lifetime.');
  if(event.kind==='filterCreate'){
   filterCreation(value);const retainedDepth=value.preparation.retainedCopy&&(next.operations||[]).some(operation=>operation.id===value.preparation.retainedCopy.source&&operation.label==='Lens blur'&&operation.settings?.depth==='channel'&&operation.settings.depthChannel===value.operation.settings?.depthChannel);if(value.operation.label==='Lens blur'&&value.operation.settings?.depth==='channel'&&!retainedDepth&&!(next.channels||[]).some(channel=>channel.id===value.operation.settings.depthChannel&&!channel.deleted&&!channel.spot))fail('Choose a live saved alpha channel at the original Lens filter creation event; later channel sources cannot be sampled early.');if((next.operations||[]).some(operation=>operation.id===value.operation.id))fail('Create each chronological filter operation once.');
   const generated=value.preparation.generated;
   if(generated){
    const source=fieldTarget(next,generated.target,!inPlace).layer,vector=generated.target.kind==='vector',list=vector?'transforms':'moves',marker=generated.marker;
    if(source.sourcePath)linkedPathSource(next,source);
    if(marker.afterMask!==(source.mask?.length||0)||!vector&&marker.after!==(source.strokes?.length||0))fail('Place every generated filter wrapper after exactly its original paint and mask events.');
    if(inPlace)(source[list]||=[]).push(clone(marker));else source[list]=[...(source[list]||[]),clone(marker)];source.maskPresent=false;source.maskEnabled=true;source.maskLinked=true;
   }else if(!value.preparation.retainedCopy){
    const group=value.preparation.group,allocated=(next.nativeEdits||[]).flatMap(action=>['group','groupSources'].includes(action.kind)?[action.id]:action.kind==='duplicate'?[...(action.members||[]),...(action.generatedMembers||[])].map(member=>member.id):[]);
    if(allocated.includes(group.id))fail('Create a fresh native wrapper identity for each filter.');
    if(group.kind==='groupSources'){
     for(const target of group.members)if(own(FIELD,target.kind))fieldTarget(next,target,false);
     if(group.all){const expected=Object.entries(FIELD).flatMap(([kind,field])=>(next[field]||[]).map(layer=>kind+':'+layer.id)).sort(),actual=(value.preparation.convert.consumed||[]).map(keyTarget).sort();if(!same(expected,actual))fail('Consume every generated source exactly once when filtering the complete image.');}
    }
    reducePhotoReplay(next,{...event,kind:'native'},{action:group,consumed:[],changes:[],imageProps:{}},{inPlace:true,sourceOriginsApplied,filterPreparation:true});
    reducePhotoReplay(next,{...event,kind:'native'},value.preparation.convert,{inPlace:true,sourceOriginsApplied});
   }
   next.operations=[...(next.operations||[]),clone(value.operation)];
  }else if(event.kind==='filterDepthSource'){
   filterDepthSource(value);if(value.sourceEvent===undefined&&value.operation.settings.depth==='channel'&&!(next.channels||[]).some(channel=>channel.id===value.operation.settings.depthChannel&&!channel.deleted&&!channel.spot))fail('Capture a live saved alpha channel at the timed Lens depth source event; retain the artifact through later deletion.');const index=(next.operations||[]).findIndex(operation=>operation.id===value.id),previous=next.operations?.[index];
   if(index<0||previous.label!=='Lens blur'||!same(previous.target,value.operation.target))fail('Restore the same live Lens filter before changing its timed depth source.');
   sameLensDepthOwner(previous,value.operation);if(value.sourceEvent!==undefined&&!same(previous.nativeDepthSource,value.operation.nativeDepthSource))fail('Reuse only the currently retained Lens scalar source.');next.operations=[...next.operations];next.operations[index]=clone(value.operation);
  }else{
   filterRevision(value,event.kind==='filterRevision');const index=(next.operations||[]).findIndex(operation=>operation.id===value.id);
   if(index<0)fail('Restore the live chronological filter before revising or deleting it.');filterOperation(next.operations[index]);next.operations=[...next.operations];
   if(event.kind==='filterDelete')next.operations.splice(index,1);else if(!sourceOriginsApplied)next.operations[index]=applyFilterRevision(next.operations[index],value.patch);
  }
 }else if(STYLE_EVENTS.has(event.kind)){
  if(event.target!==undefined)fail('Keep style operation identities inside their typed lifetime descriptor.');
  if(event.kind==='styleCreate'){shape(value,['operation'],'Create one retained layer-style descriptor.');styleOperation(value.operation);if(['pixel','vector'].includes(value.operation.target?.kind))fieldTarget(next,value.operation.target,false);if((next.operations||[]).some(operation=>operation.id===value.operation.id))fail('Create each layer-style identity once.');next.operations=[...(next.operations||[]),clone(value.operation)];}
  else{styleValue(value,event.kind==='styleRevision');const index=(next.operations||[]).findIndex(operation=>operation.id===value.id&&operation.label==='Layer styles');if(index<0)fail('Restore the live layer-style source before revising or deleting it.');next.operations=[...next.operations];if(event.kind==='styleDelete')next.operations.splice(index,1);else if(!sourceOriginsApplied)next.operations[index]=applyStylePatch({...next.operations[index]},value.patch);}
 }else if(adjustmentEvents.has(event.kind)){
  keyTarget(event.target);if(event.target.kind!=='adjustment')fail('Choose a generated adjustment for its typed source lifetime.');
  if(event.kind==='adjustmentCreate'||event.kind==='adjustmentMaskCopy'){
   shape(value,['layer'],'Create one immutable adjustment source descriptor.');if(value.layer?.nativeIdentity!==1)fail('Create a stable native adjustment identity.');nativeAdjustment(value.layer);
   const anchor=value.layer.nativePlacement?.above,sourceId=event.kind==='adjustmentMaskCopy'?adjustmentMaskReference(value.layer.nativeMaskSource).member.slice(11):anchor?.kind==='adjustment'?anchor.id:null,source=(next.adjustments||[]).find(layer=>layer.id===sourceId);
   if(event.kind==='adjustmentMaskCopy'){const ref=adjustmentMaskReference(value.layer.nativeMaskSource);if(!source||ref.member!=='adjustment:'+source.id||value.layer.mask?.length||value.layer.vectorMasks?.length)fail('Create the copied Adjustment from its declared immutable native masks before adding later mask edits.');const a={...source},b={...value.layer};for(const key of ['id','name','nativeIdentity','nativePlacement','mask','vectorMasks','nativeMaskSource','maskPresent','maskEnabled','maskLinked']){delete a[key];delete b[key];}if(!sourceOriginsApplied&&!same(a,b))fail('Keep the copied Adjustment parameters at their original source until its later typed revision.');}
   else if(value.layer.nativeMaskSource!==undefined)fail('Create captured Adjustment masks through their dedicated copy event.');
   if(event.kind!=='adjustmentMaskCopy'&&source?.nativePlacement&&source.nativePlacement.parent!==null&&((source.mask?.length||0)||(source.vectorMasks?.length||0)))fail('Capture the placed adjustment mask from its retained native source before duplicating it; inherited mask movement is not connected yet.');
   return reducePhotoReplay(next,{...event,kind:'create'},value,{inPlace,sourceOriginsApplied,adjustmentCreation:true});
  }
  const target=fieldTarget(next,event.target,!inPlace);
  if(event.kind==='adjustmentActivate'){if(value!==null||target.layer.nativeIdentity===1)fail('Activate each existing adjustment native identity once.');nativeAdjustment(target.layer);target.layer.nativeIdentity=1;}
  else{adjustmentRevision(value);if(target.layer.nativeIdentity!==1)fail('Activate the adjustment before revising its original source.');if(!sourceOriginsApplied)applyAdjustmentRevision(target.layer,value.patch);nativeAdjustment(target.layer);}
 }else if(event.kind==='create'){
  keyTarget(event.target);shape(value,['layer'],'Restore one immutable layer creation descriptor.');if(event.target.kind==='adjustment'&&value.layer?.nativeIdentity!==undefined&&!adjustmentCreation)fail('Create native adjustment identities through their typed creation event.');
  if(event.target.kind==='adjustment'&&value.layer?.nativeMaskSource&&!adjustmentCreation)fail('Restore captured Adjustment masks through their dedicated lifetime event.');
  if(value.layer?.moves?.some(action=>action.kind==='filterWrapper')||value.layer?.transforms?.some(action=>action.kind==='filterWrapper'))fail('Copy filtered sources only through independent retained filter origins; never clone raw wrapper markers.');
  if(!value.layer||value.layer.id!==event.target.id||(next[FIELD[event.target.kind]]||[]).some(layer=>layer.id===event.target.id))fail('Create each replay layer once with its matching identity.');
  if(inPlace)(next[FIELD[event.target.kind]]||=[]).push(clone(value.layer));else next[FIELD[event.target.kind]]=[...(next[FIELD[event.target.kind]]||[]),clone(value.layer)];if(next.layerOrder)next.layerOrder=[...next.layerOrder,keyTarget(event.target)];
 }else if(event.kind==='pathSourceRevision'){
  const target=fieldTarget(next,event.target,!inPlace);if(event.target.kind!=='vector')fail('Revise only an explicitly linked vector source.');const revision=pathRevisionParams(next,target.layer,value);
  if(!sourceOriginsApplied){Object.assign(target.layer,revision.vector);if(target.layer.transforms!==undefined)target.layer.transforms=target.layer.transforms.map((action,index)=>{const frame=revision.frames.find(frame=>frame.index===index);return frame?{...action,matrix:clone(frame.matrix)}:action;});next.paths=(next.paths||[]).map(path=>path.id===value.path?{...path,...revision.saved}:path);}
 }else if(event.kind==='sourceRevision'){
  const target=fieldTarget(next,event.target,!inPlace);sourcePatch(event,value);if(target.layer.transforms?.some(action=>['convertSmart','filterWrapper'].includes(action.kind)))fail('Edit smart-object contents instead of revising its converted source.');
  if(!sourceOriginsApplied)Object.assign(target.layer,clone(value.patch));validateSourceLayer(target.layer);
 }else if(event.kind==='delete'){if(value!==null)fail('Delete a replay layer without unrelated parameters.');removeTarget(next,event.target,!inPlace);
 }else if(event.kind==='paint'||event.kind==='mask'||event.kind==='transform'||event.kind==='vectorMask'){
  const target=fieldTarget(next,event.target,!inPlace),vector=event.target.kind==='vector',transforms=vector?'transforms':'moves';
  if(!['pixel','vector'].includes(event.target.kind)&&!(event.target.kind==='adjustment'&&['mask','vectorMask'].includes(event.kind)&&target.layer.nativeIdentity===1)||vector&&event.kind==='paint')fail('Chronological paint requires pixels; masks and transforms require an editable pixel or vector target.');
  if(event.kind==='transform'){
   const smart=!!target.layer.nativeSmartSource||(target.layer[transforms]||[]).some(action=>['convertSmart','filterWrapper'].includes(action.kind));
   if(value.kind){if(!['convertSmart','resetSmart','replaceContents','embedSmart'].includes(value.kind))fail('Choose a supported chronological smart-object action.');if(value.kind==='convertSmart'?smart:!smart)fail(value.kind==='convertSmart'?'Convert each generated source once.':'Convert the generated source before its later smart-object action.');}
   if(value.component!==undefined&&smart)fail('Edit smart-object contents before moving its pixel components.');
  }
  if(vector&&event.kind==='transform'&&target.layer.sourcePath){linkedPathSource(next,target.layer);linkedAffineAction(value);}
  if(event.kind==='transform'&&(!vector&&value.after!==(target.layer.strokes?.length||0)||(value.afterMask??0)!==(target.layer.mask?.length||0)))fail('Place a chronological transform after exactly its recorded paint and mask events.');if(event.kind==='vectorMask'&&value.after!==(target.layer[transforms]?.length||0))fail('Place chronological vector masks after their recorded transform event.');
  const list={paint:'strokes',mask:'mask',transform:transforms,vectorMask:'vectorMasks'}[event.kind];if(inPlace)(target.layer[list]||=[]).push(clone(value));else target.layer[list]=[...(target.layer[list]||[]),clone(value)];if(event.kind==='transform'&&value.kind==='convertSmart'){target.layer.maskPresent=vector&&value.appearanceVersion===1?value.maskPresent:false;target.layer.maskEnabled=vector&&value.appearanceVersion===1?target.layer.maskEnabled:true;}
 }else if(event.kind==='props'){
  const target=fieldTarget(next,event.target,!inPlace);shape(value,['name','opacity','visible','locked','blend','maskPresent','maskEnabled','maskLinked',...(event.target.kind==='adjustment'?['enabled']:[])],'Change supported replay appearance fields.');if(event.target.kind==='adjustment'&&target.layer.nativeIdentity!==1)fail('Activate the adjustment before changing chronological appearance.');
  for(const [key,v]of Object.entries(value)){if(key==='opacity'&&(typeof v!=='number'||!Number.isFinite(v)||v<0||v>100))fail('Use chronological layer opacity between zero and one hundred.');if(['visible','enabled','locked','maskPresent','maskEnabled','maskLinked'].includes(key)&&typeof v!=='boolean')fail('Use explicit boolean chronological layer appearance values.');if(key==='name'&&(typeof v!=='string'||v.length>1024||v.includes('\0')))fail('Retain a layer name within 1024 characters without nulls.');}
  if(value.blend!==undefined)photoLayerBlend(value.blend);
  Object.assign(target.layer,clone(value));
 }else if(event.kind==='place'){
  const target=fieldTarget(next,event.target,!inPlace);shape(value,['placement'],'Restore one retained placement change.');if(value.placement!==null)validatePhotoPlacement(value.placement);if(value.placement===null)delete target.layer.nativePlacement;else target.layer.nativePlacement=clone(value.placement);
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
  if(value.action.kind==='move'){const anchor=nativeMoveTarget(value.action);if(value.action.anchor)fieldTarget(next,anchor,false);}
  if(value.action.kind==='adjustment'){shape(value.action,['kind','layer','adjustmentKind','patch'],'Restore one exact native Adjustment edit.');if(!Number.isSafeInteger(value.action.layer))fail('Restore a stable native Adjustment identity.');nativeAdjustmentPatch(value.action.adjustmentKind,value.action.patch);}
  if((value.action.kind==='groupSources'||value.action.kind==='group'&&value.action.appearance)&&!filterPreparation)fail('Group complete filter sources only through their atomic typed filter creation.');
  if(!next.nativeEdits)next.nativeBaselineChanges=clone(next.nativeLayerChanges||[]);
  if(inPlace)(next.nativeEdits||=[]).push(clone(value.action));else next.nativeEdits=[...(next.nativeEdits||[]),clone(value.action)];
  if(value.stroke){const field=value.action.kind==='paint'?'strokes':value.action.kind==='mask'?'mask':null;if(!field||value.stroke.id!==value.action.id)fail('Restore the native paint or mask stroke referenced by this action.');if(inPlace)(next[field]||=[]).push(clone(value.stroke));else next[field]=[...(next[field]||[]),clone(value.stroke)];}
  if((value.consumed?.length||0)&&!['delete','convertSmart'].includes(value.action.kind))fail('Consume generated children only in their structural native delete or conversion.');
  for(const target of value.consumed||[])removeTarget(next,target,!inPlace);
  for(const change of value.changes||[]){shape(change,['id','patch'],'Restore one native appearance projection change.');next.nativeLayerChanges=inPlace?(next.nativeLayerChanges||[]):(next.nativeLayerChanges||[]).map(row=>({...row}));let item=next.nativeLayerChanges.find(row=>row.id===change.id);if(!item){item={id:change.id};next.nativeLayerChanges.push(item);}Object.assign(item,clone(change.patch));}
  if(value.action.kind==='props'){const projected=(next.nativeLayerChanges||[]).find(row=>row.id===value.action.layer);if(Object.entries(value.action.patch||{}).some(([key,value])=>!same(projected?.[key],value)))fail('Declare the matching native property projection at the same chronological action.');}
  shape(value.imageProps||{},['maskPresent','maskEnabled','maskLinked','baseVisible'],'Restore supported image appearance projection changes.');Object.assign(next,clone(value.imageProps||{}));
 }else fail('Restore a supported chronological editing event.');
 return next;
}
function checkProjection(state){const keys=Object.entries(FIELD).flatMap(([kind,field])=>(state[field]||[]).map(layer=>kind+':'+layer.id));if(new Set(keys).size!==keys.length)fail('Keep generated replay identities unique.');if(state.layerOrder!==undefined&&(state.layerOrder.length!==keys.length||new Set(state.layerOrder).size!==keys.length||state.layerOrder.some(key=>!keys.includes(key))))fail('Restore all generated replay stacking positions.');}
function sourcePatch(event,value){
 keyTarget(event.target);if(event.target.kind!=='vector')fail('Revise only an explicit generated vector source origin.');
 shape(value,['origin','patch'],'Restore one original source event and its parameter patch.');if(value.origin!=='initial'&&!(typeof value.origin==='string'&&/^e[1-9][0-9]*$/.test(value.origin)))fail('Restore the original vector creation event identity.');
 shape(value.patch,SOURCE_FIELDS,'Revise source geometry, text and paint parameters through their original origin.');if(!Object.keys(value.patch).length)fail('Choose a changed vector source parameter before recording a revision.');
}
function validateSourceLayer(layer){
 for(const [key,min,max]of [['x',-100000,100000],['y',-100000,100000],['w',.001,100000],['h',.001,100000],['rotation',-100000,100000],['size',.1,1296],['strokeWidth',0,2000],['radius',0,Math.min(layer.w??1,layer.h??1)/2],['sides',3,100],['inset',0,100]])if(layer[key]!==undefined&&(typeof layer[key]!=='number'||!Number.isFinite(layer[key])||layer[key]<min||layer[key]>max||key==='sides'&&!Number.isInteger(layer[key])))fail('Restore finite vector source '+key+' within its native bounds.');
 for(const key of ['vertical','closed','curved','typeMask'])if(layer[key]!==undefined&&typeof layer[key]!=='boolean')fail('Use an explicit vector source '+key+' state.');
 for(const key of ['color','fill','stroke'])if(layer[key]!==undefined&&(typeof layer[key]!=='string'||layer[key]!=='none'&&!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(layer[key])))fail('Restore a hexadecimal vector source '+key+'.');
 if(layer.shape!==undefined&&!['triangle','polygon','star','customShape','line','ellipse','rect','roundedRect'].includes(layer.shape))fail('Choose a connected native vector source shape.');
 if(layer.font!==undefined&&(typeof layer.font!=='string'||!layer.font.length||layer.font.length>1024))fail('Restore one retained vector source font.');
 if(layer.type==='text'){if(typeof layer.text!=='string'||layer.text.length>100000)fail('Keep vector source text below 100000 characters.');photoTextLayout(layer);}
 if(layer.type==='path'&&(!Array.isArray(layer.points)||layer.points.length<2||layer.points.length>10000||layer.points.some(point=>![point.x,point.y].every(value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=100000))))fail('Restore a vector source path with 2–10000 finite points.');
}
function operationIdentities(replay){
 const ever=new Set();for(const operation of replay.initial.operations||[])if(operation.id!==undefined){if(ever.has(operation.id))fail('Never reuse an operation identity across source families.');ever.add(operation.id);}
 for(const event of replay.events)if(['gradientCreate','styleCreate','filterCreate','globalOperationCreate'].includes(event.kind)){const id=replay.payloads[event.payload]?.operation?.id;if(ever.has(id))fail('Never reuse an operation identity across source families.');ever.add(id);}
}
function effectiveReplay(replay,{styles=false}={}){
 operationIdentities(replay);
 const cleared=validateRootClearHistory(replay);
 const channelIdentities=new Set((replay.initial.channels||[]).map(channel=>channel.id));
 if((replay.initial.vectorLayers||[]).some(layer=>layer.sourcePath&&layer.transforms?.some(action=>action.kind==='filterWrapper')))fail('Retain linked filter wrapper markers at their explicit creation events, never inside a legacy prefix.');
 const gradients=gradientHistory(replay),initial=clone(cleared.initial),origins=new Map(),live=new Set(),ever=new Set(),sourceChecks=[],pathOrigins=new Map((initial.paths||[]).map(path=>[path.id,path])),transformOrigins=new Map();
 if(initial.operations)initial.operations=initial.operations.map(operation=>operation.label==='Gradient'?clone(gradients.initial(operation)):operation);
 const origin=(target,id,layer)=>{const key=keyTarget(target);if(ever.has(key))fail('Never reuse a generated identity from an earlier chronological source.');ever.add(key);live.add(key);origins.set(key,{id,layer});if(target.kind==='vector')transformOrigins.set(key,[...(layer.transforms||[])]);};
 for(const [kind,field]of Object.entries(FIELD))for(const layer of initial[field]||[])origin({kind,id:layer.id},'initial',layer);
 const styleOrigins=new Map(),styleLive=new Set();
 const styleOrigin=(operation,id)=>{styleOperation(operation);if(styleOrigins.has(operation.id))fail('Never reuse a layer-style identity from earlier chronological source.');styleOrigins.set(operation.id,{id,operation});styleLive.add(operation.id);};
 if(styles)for(const operation of initial.operations||[])if(operation.label==='Layer styles')styleOrigin(operation,'initial');
 const pathEver=new Set((initial.paths||[]).map(path=>path.id));for(const path of initial.paths||[])validateReplayPath(path);
 const events=replay.events.map((event,index)=>{
  if(event.id!=='e'+(index+1)||typeof event.payload!=='string'||!own(replay.payloads,event.payload))fail('Restore ordered replay events with existing immutable payloads.');
  const value=replay.payloads[event.payload],entry={event,value};if(event.kind==='gradientCreate')entry.value={operation:clone(gradients.effective.get(event.id).operation)};
  if(event.kind==='pathCreate'){validateReplayPath(value.path,{created:true});if(pathEver.has(value.path.id))fail('Never reuse a work-path identity from earlier history.');pathEver.add(value.path.id);entry.value={path:clone(value.path)};pathOrigins.set(value.path.id,entry.value.path);}
  else if(event.kind==='pathDelete')pathOrigins.delete(value.id);
  if(event.kind==='channelCreate'){const id=channelTarget(event.target);if(channelIdentities.has(id))fail('Never reuse a saved-channel identity from earlier chronological history.');channelIdentities.add(id);}
  if(event.kind==='styleCreate'){shape(value,['operation'],'Create one retained layer-style descriptor.');entry.value={operation:clone(value.operation)};styleOrigin(entry.value.operation,event.id);}
  else if(event.kind==='styleRevision'||event.kind==='styleDelete'){
   styleValue(value,event.kind==='styleRevision');const source=styleOrigins.get(value.id);if(!source||source.id!==value.origin||!styleLive.has(value.id))fail('Revise or delete the matching live style at its original retained event.');
   if(event.kind==='styleRevision')applyStylePatch(source.operation,value.patch);else{source.operation.enabled=false;styleLive.delete(value.id);}
  }
  else if(event.kind==='filterCreate'){for(const target of value.preparation.convert?.consumed||[])live.delete(keyTarget(target));if(value.preparation.generated?.target.kind==='vector')transformOrigins.get(keyTarget(value.preparation.generated.target))?.push(value.preparation.generated.marker);}
  else if(event.kind==='transform'&&event.target?.kind==='vector'){entry.value=clone(value);transformOrigins.get(keyTarget(event.target))?.push(entry.value);}
  else if(event.kind==='pathSourceRevision'){
   const key=keyTarget(event.target),source=origins.get(key),actions=transformOrigins.get(key);if(!live.has(key)||source?.id!==value.origin||!actions)fail('Revise the matching original linked path source.');const revision=pathRevisionParams({paths:[...pathOrigins.values()]},{...source.layer,transforms:actions},value,actions);
   Object.assign(source.layer,revision.vector);Object.assign(revision.path,revision.saved);for(const frame of revision.frames)actions[frame.index].matrix=clone(frame.matrix);sourceChecks.push({...source.layer,transforms:undefined});
  }
  else if(event.kind==='create'||event.kind==='adjustmentCreate'||event.kind==='adjustmentMaskCopy'){entry.value={...value,layer:clone(value.layer)};origin(event.target,event.id,entry.value.layer);}
  else if(event.kind==='delete')live.delete(keyTarget(event.target));
  else if(event.kind==='native')for(const target of value.consumed||[])live.delete(keyTarget(target));
  else if(event.kind==='adjustmentRevision'){
   adjustmentRevision(value);const key=keyTarget(event.target),source=origins.get(key);if(event.target.kind!=='adjustment'||!live.has(key)||!source||source.id!==value.origin)fail('Revise the matching live adjustment at its original creation event.');applyAdjustmentRevision(source.layer,value.patch);
  }
  else if(event.kind==='sourceRevision'){
   sourcePatch(event,value);const key=keyTarget(event.target),source=origins.get(key);if(!live.has(key)||!source||source.id!==value.origin)fail('Revise the matching live vector at its retained original creation event.');
   if(source.layer.transforms?.some(action=>['convertSmart','filterWrapper'].includes(action.kind)))fail('Edit smart-object contents instead of revising its converted source.');
   Object.assign(source.layer,clone(value.patch));validateSourceLayer(source.layer);const check={...source.layer};for(const key of ['mask','transforms','vectorMasks'])delete check[key];sourceChecks.push(check);
  }
  return entry;
 });
 return {initial,events,suppressedRootEvents:cleared.suppressed,sourceChecks};
}
export function revisePhotoReplayPath(image,target,value){
 keyTarget(target);const created=image.replay.events.find(event=>event.kind==='create'&&keyTarget(event.target)===keyTarget(target));return appendPhotoReplay(image,'pathSourceRevision',target,{...value,origin:created?.id||'initial'});
}
export function revisePhotoReplaySource(image,target,patch){
 keyTarget(target);if(target.kind!=='vector')fail('Choose a generated vector source before revising it.');
 const key=keyTarget(target),origin=image.replay?.events.find(event=>['create','adjustmentCreate','adjustmentMaskCopy'].includes(event.kind)&&keyTarget(event.target)===key)?.id??'initial';
 return appendPhotoReplay(image,'sourceRevision',target,{origin,patch});
}
export function revisePhotoReplayStyle(image,id,patch){
 const origin=image.replay?.events.find(event=>event.kind==='styleCreate'&&image.replay.payloads[event.payload].operation.id===id)?.id??'initial';
 return appendPhotoReplay(image,'styleRevision',null,{id,origin,patch});
}
export function deletePhotoReplayStyle(image,id){
 const origin=image.replay?.events.find(event=>event.kind==='styleCreate'&&image.replay.payloads[event.payload].operation.id===id)?.id??'initial';
 return appendPhotoReplay(image,'styleDelete',null,{id,origin});
}
function styleTransaction(work,target,{filters=false}={}){
 const old=work.operations||[],next=target.operations||[],filterIds=new Set(filters?work.replay.events.filter(event=>event.kind==='filterCreate').map(event=>work.replay.payloads[event.payload].operation.id):[]),managed=operation=>['Layer styles','Gradient',...globalOperationLabels].includes(operation.label)||filterIds.has(operation.id);
 const family=operation=>filterIds.has(operation.id)?'filter':operation.label==='Gradient'?'gradient':globalOperationLabels.has(operation.label)?'globalOperation':'style',origin=(operation,kind)=>work.replay.events.find(event=>event.kind===kind+'Create'&&work.replay.payloads[event.payload].operation.id===operation.id)?.id||'initial';
 if(!same(old.filter(operation=>!managed(operation)),next.filter(operation=>!managed(operation))))fail('Keep non-style operation lifetimes unchanged until their native interpreter is connected.');
 for(const previous of old.filter(managed)){
  const kind=family(previous),current=next.find(operation=>operation.id===previous.id),birth=origin(previous,kind);
  if(!current){appendPhotoReplay(work,kind+'Delete',null,{id:previous.id,origin:birth});continue;}
  (kind==='filter'?filterOperation:kind==='gradient'?gradientOperation:kind==='globalOperation'?globalOperation:styleOperation)(current);
  const a={...previous},b={...current};for(const key of ['settings','opacity','enabled']){delete a[key];delete b[key];}if(!same(a,b))fail('Keep style source identities and targets fixed at their original event.');
  const patch={};for(const key of ['opacity','enabled'])if(!same(previous[key],current[key])){if(!own(current,key))fail('Keep explicit style opacity and enablement when revising their source.');patch[key]=current[key];}
  const settings={};for(const [key,value]of Object.entries(current.settings||{}))if(!same(previous.settings?.[key],value))settings[key]=clone(value);
  const unset=Object.keys(previous.settings||{}).filter(key=>!own(current.settings||{},key));if(Object.keys(settings).length)patch.settings=settings;if(unset.length)patch.unsetSettings=unset;
  if(Object.keys(patch).length)appendPhotoReplay(work,kind+'Revision',null,{id:previous.id,origin:birth,patch});
 }
 for(const current of next)if(!old.some(operation=>operation.id===current.id)){
  const kind=current.label==='Gradient'?'gradient':globalOperationLabels.has(current.label)?'globalOperation':'style';
  (kind==='gradient'?gradientOperation:kind==='globalOperation'?globalOperation:styleOperation)(current);appendPhotoReplay(work,kind+'Create',null,{operation:current});
 }
 if(!same(work.operations,target.operations))fail('Declare style ordering through its connected native lifetime before rearranging operation rows.');
}

export function compilePhotoReplay(graph,{styles=false,filters=false,channels=true,depthSources=false}={}){
 if(graph.replay===undefined)return null;
 if(graph.vectorMasks!==undefined)fail('Root vector masks require their typed chronological source integration before replay.');
 for(const value of [graph,graph.replay.initial])if(value.coverageSource!==undefined)validateCoverageSource(value.coverageSource);
 if(!depthSources&&graph.replay.events?.some(event=>event.kind==='filterDepthSource'))fail('Connect the native immutable Lens source interpreter before replaying timed depth revisions.');
 const replay=graph.replay;shape(replay,['version','sourceHash','initialTarget','initial','payloads','events'],'Restore a supported chronological source.');
 if(replay.initialTarget!==null&&!Number.isSafeInteger(replay.initialTarget))fail('Restore the retained legacy source target.');
 if(replay.version!==1||typeof replay.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(replay.sourceHash)||!Array.isArray(replay.events))fail('Restore chronological replay version one and its source identity.');
 shape(replay.initial,FIELDS,'Restore only rendering fields in the logical legacy prefix.');if(!replay.payloads||typeof replay.payloads!=='object'||Array.isArray(replay.payloads))fail('Restore immutable replay parameter payloads.');admit(replay);
 if(!channels&&replay.events.some(event=>channelEvents.has(event.kind)))fail('Connect the native chronological channel interpreter before rendering saved-channel lifetimes.');
 if(!filters&&replay.events.some(event=>filterEvents.has(event.kind)))fail('Connect the native chronological filter interpreter before rendering filter lifetimes.');
 if(!styles&&replay.events.some(event=>STYLE_EVENTS.has(event.kind)))fail('Connect the native chronological style interpreter before rendering style lifetimes.');
 const filterIds=new Set(filters?replay.events.filter(event=>event.kind==='filterCreate').map(event=>replay.payloads[event.payload]?.operation?.id):[]),untimed=state=>(state.operations||[]).filter(operation=>!(styles&&operation.label==='Layer styles')&&operation.label!=='Gradient'&&!globalOperationLabels.has(operation.label)&&!filterIds.has(operation.id));
 if(activeOperations(replay.initial).some(operation=>operation.label!=='Gradient'&&(!styles||operation.label!=='Layer styles'))||!same(untimed(replay.initial),untimed(graph)))fail('Preserve chronological operation history before replaying structural edits.');
 validateBaseMaskHistory(replay);
 globalOperationHistory(replay);
 const filterProgram=filters?compileFilterLifetimes(replay):null,channelProgram=channels?channelHistory(replay):null;
 for(const adjustment of adjustmentChecks(replay))nativeAdjustment(adjustment);
 const effective=effectiveReplay(replay,{styles});
 if(filterProgram)for(const entry of effective.events)if(['filterCreate','filterDepthSource'].includes(entry.event.kind))entry.value=filterProgram.effective.get(entry.event.id);
 let state=clone(effective.initial);checkProjection(state);
 for(const {event,value}of effective.events){reducePhotoReplay(state,event,value,{inPlace:true,sourceOriginsApplied:true});checkProjection(state);}
 if(!same(state,replayProjection(graph)))fail('The chronological source and editable layer projection differ. Preserve the source and recover the matching edit transaction.');
 // Crop and opacity are final-output wrappers, applied after this source program.
 // nativeTarget is view selection; its legacy rendering target is separately retained.
 // localTypeFaces is the content-addressed resource catalog, not a timed edit.
 const materialize=(projection,initial=false)=>{const next={...graph};delete next.replay;for(const key of FIELDS)delete next[key];Object.assign(next,projection);if(initial){if(replay.initialTarget===null)delete next.nativeTarget;else next.nativeTarget=replay.initialTarget;}return next;};
 // The stream owns one mutable projection; after is borrowed until its next iteration.
 return {styles,suppressedRootEvents:effective.suppressedRootEvents,globalOperationChecks:globalOperationHistory(replay),gradientChecks:gradientHistory(replay).checks,channelChecks:channelProgram?.checks||[],channelPaintChecks:channelProgram?.paint||[],channelTransformChecks:channelProgram?.transforms||[],channels:channels&&replay.events.some(event=>channelEvents.has(event.kind)),filters:filters&&replay.events.some(event=>filterEvents.has(event.kind)),filterChecks:filterProgram?.checks||[],initial:materialize(effective.initial,true),originalInitial:materialize(replay.initial,true),originalEvents:replay.events.map(event=>({event,value:replay.payloads[event.payload]})),events:effective.events,sourceChecks:effective.sourceChecks,adjustmentChecks:adjustmentChecks(replay),styleChecks:styles?styleChecks(replay):[],steps:{*[Symbol.iterator](){const state=clone(effective.initial);for(const {event,value}of effective.events){reducePhotoReplay(state,event,value,{inPlace:true,sourceOriginsApplied:true});yield {event,value,after:materialize(state)};}}},sourceHash:replay.sourceHash};
}
export function appendPhotoReplay(image,kind,target,value){
 if(!image.replay)fail('Start chronological replay before appending an event.');
 if(kind==='create'||kind==='adjustmentCreate'||kind==='adjustmentMaskCopy'||kind==='sourceRevision'||kind==='pathSourceRevision'||kind==='adjustmentRevision'){
  const key=keyTarget(target),initial=(image.replay.initial[FIELD[target.kind]]||[]).some(layer=>layer.id===target.id),created=image.replay.events.find(event=>['create','adjustmentCreate','adjustmentMaskCopy'].includes(event.kind)&&keyTarget(event.target)===key);
  if(['create','adjustmentCreate','adjustmentMaskCopy'].includes(kind)&&(initial||created))fail('Never reuse a generated identity from an earlier chronological source.');
  if(kind==='adjustmentRevision'){adjustmentRevision(value);if(value.origin!==(initial?'initial':created?.id))fail('Revise the matching original adjustment source event.');}
  if(kind==='pathSourceRevision'){if(value.origin!==(initial?'initial':created?.id))fail('Revise the matching original linked vector source.');}
  if(kind==='sourceRevision'){sourcePatch({target},value);const origin=initial?'initial':created?.id;if(!origin||value.origin!==origin)fail('Revise the matching live vector at its retained original creation event.');}
 }
 if(kind==='pathCreate'&&((image.replay.initial.paths||[]).some(path=>path.id===value.path?.id)||image.replay.events.some(event=>event.kind==='pathCreate'&&image.replay.payloads[event.payload].path.id===value.path?.id)))fail('Never reuse a work-path identity from earlier history.');
 if(kind==='channelCreate'){const id=channelTarget(target);if((image.replay.initial.channels||[]).some(channel=>channel.id===id)||image.replay.events.some(event=>event.kind==='channelCreate'&&event.target.id===id))fail('Never reuse a saved-channel identity from earlier chronological history.');}
 if(['gradientCreate','styleCreate','filterCreate','globalOperationCreate'].includes(kind))operationIdentities({...image.replay,events:[...image.replay.events,{kind,payload:'new-operation'}],payloads:{...image.replay.payloads,'new-operation':value}});
 if(rootClearEvents.has(kind))validateRootClearHistory({...image.replay,events:[...image.replay.events,{id:'e'+(image.replay.events.length+1),kind,target,payload:'new-root-clear'}],payloads:{...image.replay.payloads,'new-root-clear':value}});
 if(globalOperationEvents.has(kind))globalOperationHistory({...image.replay,events:[...image.replay.events,{id:'e'+(image.replay.events.length+1),kind,...(target?{target}:{}),payload:'new-global-operation'}],payloads:{...image.replay.payloads,'new-global-operation':value}});
 if(baseMaskEvents.has(kind))validateBaseMaskHistory({...image.replay,events:[...image.replay.events,{id:'e'+(image.replay.events.length+1),kind,target,payload:'new-base-mask'}],payloads:{...image.replay.payloads,'new-base-mask':value}});
 if(gradientEvents.has(kind)){const candidate={...image.replay,events:[...image.replay.events,{id:'e'+(image.replay.events.length+1),kind,...(target?{target}:{}),payload:'new-gradient'}],payloads:{...image.replay.payloads,'new-gradient':value}};gradientHistory(candidate);}
 if(kind==='filterCreate'){
  filterCreation(value);if((image.replay.initial.operations||[]).some(operation=>operation.id===value.operation.id)||image.replay.events.some(event=>['filterCreate','styleCreate'].includes(event.kind)&&image.replay.payloads[event.payload].operation.id===value.operation.id))fail('Never reuse an earlier operation identity for a filter source.');
 }
 if(kind==='filterDepthSource'){
  filterDepthSource(value);retainedLensSourceEvent(image.replay,value);if(value.operation.nativeDepthSource&&value.operation.nativeDepthSource.sourceHash!==image.replay.sourceHash)fail('Bind the timed Lens scalar artifact to this exact original source.');const created=image.replay.events.find(event=>event.kind==='filterCreate'&&image.replay.payloads[event.payload].operation.id===value.id);
  if(value.origin!==created?.id)fail('Retain the matching Lens creation before appending a timed depth source.');
 }
 if(kind==='filterRevision'||kind==='filterDelete'){
  filterRevision(value,kind==='filterRevision');const created=image.replay.events.find(event=>event.kind==='filterCreate'&&image.replay.payloads[event.payload].operation.id===value.id);
  if(value.origin!==created?.id)fail('Revise or delete the matching filter source origin.');
 }
 if(kind==='styleCreate'){
  styleOperation(value.operation);if((image.replay.initial.operations||[]).some(operation=>operation.id===value.operation.id)||image.replay.events.some(event=>event.kind==='styleCreate'&&image.replay.payloads[event.payload].operation.id===value.operation.id))fail('Never reuse an identity from an earlier layer-style source.');
 }
 if(kind==='styleRevision'||kind==='styleDelete'){
  styleValue(value,kind==='styleRevision');const initial=(image.replay.initial.operations||[]).some(operation=>operation.id===value.id&&operation.label==='Layer styles'),created=image.replay.events.find(event=>event.kind==='styleCreate'&&image.replay.payloads[event.payload].operation.id===value.id);
  if(value.origin!==(initial?'initial':created?.id))fail('Revise or delete the matching style source origin.');
 }
 const replay={...image.replay,payloads:{...image.replay.payloads},events:[...image.replay.events]},event={id:'e'+(replay.events.length+1),kind,...(target?{target:clone(target)}:{}),payload:payload(replay,value)};
 const next=reducePhotoReplay(replayProjection(image),event,value);checkProjection(next);replay.events.push(event);admit(replay);
 for(const key of FIELDS)delete image[key];Object.assign(image,next,{replay});delete image.nativeProject;return event;
}
function prefix(before,after,label){if(!Array.isArray(after)||!Array.isArray(before)||after.length<before.length||before.some((row,index)=>!same(row,after[index])))fail('Keep prior '+label+' events immutable; editing their history is not connected to chronological replay yet.');return after.slice(before.length);}
function difference(before,after,allowed,label){const patch={};for(const key of new Set([...Object.keys(before),...Object.keys(after)]))if(!same(before[key],after[key])){if(!allowed.includes(key)||!own(after,key))fail('Chronological '+label+' cannot change '+key+' without its matching typed event.');patch[key]=clone(after[key]);}return patch;}
function channelTransaction(work,target){
 const old=work.channels||[],next=target.channels||[],removed=old.filter(channel=>!next.some(row=>row.id===channel.id)),created=next.filter(channel=>!old.some(row=>row.id===channel.id)),changed=next.filter(channel=>old.some(row=>row.id===channel.id&&!same(row,channel)));
 if(changed.length>1||removed.length&&created.length)fail('Record independent saved-channel mutations as separate declared transactions.');
 for(const channel of removed)appendPhotoReplay(work,'channelDelete',{kind:'channel',id:channel.id},null);
 for(const channel of next){const previous=old.find(row=>row.id===channel.id),targetRef={kind:'channel',id:channel.id};
  if(!previous){appendPhotoReplay(work,'channelCreate',targetRef,{channel});continue;}if(same(previous,channel))continue;
  if(previous.deleted)fail('Restore a deleted imported channel through undo before editing its lifetime.');
  if(channel.deleted){const expected={...previous,deleted:true};if(!same(expected,channel))fail('Record channel deletion separately from its other edits.');appendPhotoReplay(work,'channelDelete',targetRef,null);continue;}
  if(previous.nativeIndex!==channel.nativeIndex||previous.originalName!==channel.originalName||previous.id!==channel.id)fail('Preserve the original native channel identity while editing it.');
  const replacement=!same(previous.selection,channel.selection);if(replacement){if((channel.strokes?.length||0)||(channel.transforms?.length||0))fail('Replace channel coverage separately before adding new paint or transforms.');appendPhotoReplay(work,'channelReplace',targetRef,{selection:channel.selection});}
  const oldTransforms=previous.transforms||[],newTransforms=channel.transforms||[],oldPaint=previous.strokes||[],newPaint=channel.strokes||[];
  if(!replacement&&same(oldPaint,newPaint)&&!same(oldTransforms,newTransforms)&&!oldTransforms.every((action,index)=>same(action,newTransforms[index]))){
   const a={...previous},b={...channel};delete a.transforms;delete b.transforms;if(!same(a,b))fail('Revise saved-channel transforms separately from other channel edits.');
   if(!newTransforms.length)appendPhotoReplay(work,'channelTransformsReset',targetRef,null);
   else if(oldTransforms.length===newTransforms.length){const changed=oldTransforms.flatMap((action,index)=>same(action,newTransforms[index])?[]:[index]);if(changed.length!==1)fail('Revise one saved-channel transform per declared transaction.');appendPhotoReplay(work,'channelTransformEdit',targetRef,{index:changed[0],action:newTransforms[changed[0]]});}
   else if(oldTransforms.length===newTransforms.length+1){const index=oldTransforms.findIndex((action,index)=>!same(action,newTransforms[index]));if(!same(oldTransforms.filter((_,at)=>at!==index),newTransforms))fail('Remove one saved-channel transform per declared transaction.');appendPhotoReplay(work,'channelTransformEdit',targetRef,{index,action:null});}
   else fail('Revise one saved-channel transform per declared transaction.');continue;
  }
  const a={...previous},b={...channel};for(const key of ['selection','strokes','transforms']){delete a[key];delete b[key];}const props=difference(a,b,['name','spot'],'saved-channel properties'),base=work.channels.find(row=>row.id===channel.id),strokes=prefix(base.strokes||[],channel.strokes||[],'saved-channel paint'),transforms=prefix(base.transforms||[],channel.transforms||[],'saved-channel transform');
  if(Object.keys(props).length&&(replacement||strokes.length||transforms.length))fail('Record channel ink/name changes separately from coverage edits.');if(Object.keys(props).length)appendPhotoReplay(work,'channelProps',targetRef,props);
  let paintAt=base.strokes?.length||0;const paintTo=count=>{while(paintAt<count)appendPhotoReplay(work,'channelPaint',targetRef,{stroke:channel.strokes[paintAt++]});};for(const action of transforms){if(action.after<paintAt)fail('Keep saved-channel transform positions monotonic.');paintTo(action.after);appendPhotoReplay(work,'channelTransform',targetRef,{action});}paintTo(channel.strokes?.length||0);
 }
 if(!same(work.channels,target.channels))fail('Preserve the exact saved-channel transaction projection.');
}
// Capture a supported UI transaction against the current source; unsupported changes fail before save.
export function recordPhotoReplay(before,image,{producer,sourceRevision,pathTransaction,styleEvents=false,filterLifetimes=false,channelLifetimes=false,depthSources=false}={}){
 if(producer==='restoreOriginal'){if(image.replay)compilePhotoReplay(image,{styles:styleEvents,filters:filterLifetimes,depthSources});return;}
 if(before?.replay&&!image.replay)fail('Preserve the chronological source when editing this image; restore an earlier document through undo instead of discarding its history.');
 if(!image.replay)return;
 const sameImportedSource=before?.nativeSource?.sourceHash&&before.nativeSource.sourceHash===image.nativeSource?.sourceHash;
 for(const key of ['source','nativeSource','importedLayers','vectorMasks'])if(before?.replay&&!same(key==='nativeSource'?before[key]?.sourceHash:key==='source'&&sameImportedSource?null:before[key],key==='nativeSource'?image[key]?.sourceHash:key==='source'&&sameImportedSource?null:image[key]))fail('Preserve the original '+key+' binding of this chronological source before saving an edit.');
 const projected={...image};delete projected.replay;delete projected.nativeProject;
 const replay=image.replay,state=clone(replay.initial);for(const event of replay.events)reducePhotoReplay(state,event,replay.payloads[event.payload],{inPlace:true});
 const base={...image,...state,replay:clone(replay)};for(const key of FIELDS)if(!own(state,key))delete base[key];
 const target=replayProjection(projected),work=clone(base);let old=replayProjection(work);
 if(rootClearTransaction(work,target,{sourceHash:replay.sourceHash,append:(kind,target,value)=>appendPhotoReplay(work,kind,target,value),project:replayProjection}))old=replayProjection(work);
 const actions=prefix(old.nativeEdits||[],target.nativeEdits||[],'native');
 if(baseMaskTransaction(work,target,{sourceHash:replay.sourceHash,append:(kind,target,value)=>appendPhotoReplay(work,kind,target,value)}))old=replayProjection(work);
 if(pathTransaction){
  if(actions.length||sourceRevision||!pathTransaction||!['create','props','delete','source'].includes(pathTransaction.kind))fail('Declare saved-path editing separately from native or other source edits.');
  const previous=pathTransaction.id&&(old.paths||[]).find(path=>path.id===pathTransaction.id),next=pathTransaction.id&&(target.paths||[]).find(path=>path.id===pathTransaction.id);
  if(pathTransaction.kind==='create'){const added=(target.paths||[]).filter(path=>!(old.paths||[]).some(previous=>previous.id===path.id));if(added.length!==1||(old.paths||[]).some(path=>!same(path,(target.paths||[]).find(next=>next.id===path.id))))fail('Create one declared saved path before its linked vector.');appendPhotoReplay(work,'pathCreate',null,{path:added[0]});}
  else if(pathTransaction.kind==='delete'){if(!previous||next)fail('Delete exactly the declared saved path.');appendPhotoReplay(work,'pathDelete',null,{id:previous.id,detach:(old.vectorLayers||[]).filter(vector=>vector.sourcePath===previous.id).map(vector=>vector.id)});}
  else if(pathTransaction.kind==='props'){if(!previous||!next)fail('Edit one existing saved path.');const patch=difference(previous,next,['name','points','nativePath','curved','closed'],'saved-path metadata');if(Object.keys(patch).length)appendPhotoReplay(work,'pathProps',null,{id:previous.id,patch});}
  else{
   const vector=(old.vectorLayers||[]).find(vector=>vector.id===pathTransaction.vector),changed=(target.vectorLayers||[]).find(vector=>vector.id===pathTransaction.vector);if(!previous||!next||!vector||!changed||vector.sourcePath!==previous.id||changed.sourcePath!==previous.id)fail('Restore the exact linked vector and saved path before revising its source.');
   if((vector.transforms?.length||0)!==(changed.transforms?.length||0))fail('Revise path anchors separately from new transform operations.');const frames=[];for(const [index,action]of (changed.transforms||[]).entries()){const a={...(vector.transforms||[])[index]},b={...action};delete a.matrix;delete b.matrix;if(!same(a,b))fail('Retain the existing path transform settings while freezing their exact affine frames.');if(action.matrix)frames.push({index,matrix:action.matrix});}
   revisePhotoReplayPath(work,{kind:'vector',id:vector.id},{path:previous.id,points:changed.points,curved:changed.curved??false,frames});if(!same(work.paths,target.paths))fail('Keep unrelated saved-path metadata unchanged during a source revision.');
  }
  old=replayProjection(work);
 }else if(!same(old.paths,target.paths))fail('Declare the saved-path source or lifetime transaction before editing chronological paths.');
 if(!same(old.channels,target.channels)){if(!channelLifetimes)fail('Connect the saved-channel producer before recording its chronological mutations.');if(actions.length||sourceRevision||pathTransaction||FIELDS.some(key=>key!=='channels'&&!same(old[key],target[key])))fail('Declare channel editing separately from native, layer and effect transactions.');channelTransaction(work,target);compilePhotoReplay({...image,channels:work.channels,replay:work.replay},{styles:styleEvents,filters:filterLifetimes,channels:true,depthSources});image.channels=work.channels;image.replay=work.replay;delete image.nativeProject;return;}
 if((styleEvents||filterLifetimes)&&!same(old.operations,target.operations)){
  const deleted=Object.entries(FIELD).flatMap(([kind,field])=>(old[field]||[]).filter(layer=>!(target[field]||[]).some(next=>next.id===layer.id)).map(layer=>kind+':'+layer.id));
  const survivorsUnchanged=Object.entries(FIELD).every(([kind,field])=>(target[field]||[]).every(layer=>{const previous=(old[field]||[]).find(row=>row.id===layer.id);if(!previous)return false;const a={...previous},b={...layer};delete a.nativePlacement;delete b.nativePlacement;return same(a,b);}));
  const nativeDeletion=producer==='nativeDelete'&&actions.length===1&&actions[0].kind==='delete',generatedDeletion=producer==='generatedDelete'&&!actions.length&&deleted.length===1;
  if((nativeDeletion||generatedDeletion)&&survivorsUnchanged){
   const removedKeys=new Set(deleted);
   if(nativeDeletion){const stack=photoPlacementStack(before),key='native:'+actions[0].layer,at=stack.findIndex(row=>row.key===key);if(at<0)fail('Restore the native deleted subtree before ending its style lifetimes.');removedKeys.add(key);for(let i=at+1;i<stack.length&&stack[i].depth>stack[at].depth;i++)removedKeys.add(stack[i].key);}
   const filterIds=new Set(filterLifetimes?work.replay.events.filter(event=>event.kind==='filterCreate').map(event=>work.replay.payloads[event.payload].operation.id):[]);
   const removedStyles=(old.operations||[]).filter(operation=>(operation.label==='Layer styles'||filterIds.has(operation.id))&&removedKeys.has(operation.target?.kind==='base'?'base':operation.target?.kind+':'+operation.target?.id));
   if(!removedStyles.length||!same((old.operations||[]).filter(operation=>!removedStyles.includes(operation)),target.operations))fail('End only source styles owned by the explicitly deleted layer subtree.');
   for(const operation of removedStyles){if(filterIds.has(operation.id)){const origin=work.replay.events.find(event=>event.kind==='filterCreate'&&work.replay.payloads[event.payload].operation.id===operation.id).id;appendPhotoReplay(work,'filterDelete',null,{id:operation.id,origin});}else deletePhotoReplayStyle(work,operation.id);}old=replayProjection(work);
  }else{
  if(actions.length||sourceRevision||pathTransaction||FIELDS.some(key=>key!=='operations'&&!same(old[key],target[key])))fail('Declare style source edits separately from native, paint and generated-layer mutations.');
  styleTransaction(work,target,{filters:filterLifetimes,depthSources});if(!same(replayProjection(work),target))fail('Restore the complete style transaction projection before saving.');compilePhotoReplay(work,{styles:true,filters:filterLifetimes,depthSources});
  for(const key of FIELDS)delete image[key];Object.assign(image,replayProjection(work),{replay:work.replay});delete image.nativeProject;return;
  }
 }
 if(!same(old.operations,target.operations)||!same(old.nativeBaselineChanges,target.nativeBaselineChanges)&&!(old.nativeEdits===undefined&&same(target.nativeBaselineChanges,old.nativeLayerChanges||[])))fail('Preserve chronological operation and baseline history; this mutation needs its typed replay integration.');
 if(sourceRevision){
  keyTarget(sourceRevision);if(!['vector','adjustment'].includes(sourceRevision.kind)||actions.length)fail('Record generated source revisions separately from native actions.');
  const previous=fieldTarget(work,sourceRevision,false).layer,next=target[FIELD[sourceRevision.kind]]?.find(layer=>layer.id===sourceRevision.id);if(!next)fail('Restore the generated source before changing its parameters.');
  if(sourceRevision.kind==='vector'){
   const patch={};for(const key of SOURCE_FIELDS)if(!same(previous[key],next[key])){if(!own(next,key))fail('Keep explicit vector source values when revising their origin.');patch[key]=clone(next[key]);}
   if(Object.keys(patch).length)revisePhotoReplaySource(work,sourceRevision,patch);
  }else{
   if(previous.nativeIdentity!==1)appendPhotoReplay(work,'adjustmentActivate',sourceRevision,null);next.nativeIdentity=1;
   const patch={};if(!same(previous.value,next.value)){if(!own(next,'value'))fail('Retain an explicit adjustment amount when revising its origin.');patch.value=next.value;}
   const settings={},unsetSettings=[];for(const key of new Set([...Object.keys(previous.settings||{}),...Object.keys(next.settings||{})]))if(!same(previous.settings?.[key],next.settings?.[key])){if(own(next.settings||{},key))settings[key]=clone(next.settings[key]);else unsetSettings.push(key);}
   if(Object.keys(settings).length)patch.settings=settings;if(unsetSettings.length)patch.unsetSettings=unsetSettings;
   const created=work.replay.events.find(event=>['create','adjustmentCreate','adjustmentMaskCopy'].includes(event.kind)&&event.target?.kind==='adjustment'&&event.target.id===sourceRevision.id);
   if(Object.keys(patch).length)appendPhotoReplay(work,'adjustmentRevision',sourceRevision,{origin:created?.id||'initial',patch});
  }
  old=replayProjection(work);
 }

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
  if(!previous){if(kind==='adjustment')next.nativeIdentity=1;appendPhotoReplay(work,kind==='adjustment'?(next.nativeMaskSource?'adjustmentMaskCopy':'adjustmentCreate'):'create',targetRef,{layer:next});continue;}
  if(kind==='adjustment'&&!same(previous,next)){if(previous.nativeIdentity===1&&next.nativeIdentity!==1)fail('Preserve the activated adjustment native identity.');if(previous.nativeIdentity!==1)appendPhotoReplay(work,'adjustmentActivate',targetRef,null);next.nativeIdentity=1;}
  const a={...previous},b={...next};for(const key of ['strokes','mask','moves','transforms','vectorMasks','nativePlacement',...(kind==='adjustment'?['nativeIdentity']:[])]){delete a[key];delete b[key];}
  const props=difference(a,b,['name','opacity','visible','locked','blend','maskPresent','maskEnabled','maskLinked',...(kind==='adjustment'?['enabled']:[])],kind+' properties');if(kind==='pixel'&&(next.moves||[]).slice(previous.moves?.length||0).some(move=>move.kind==='convertSmart')){if(props.maskPresent===false)delete props.maskPresent;if(props.maskEnabled===true)delete props.maskEnabled;}if(kind==='vector'&&(next.transforms||[]).slice(previous.transforms?.length||0).some(move=>move.kind==='convertSmart'&&move.appearanceVersion!==1)){if(props.maskPresent===false)delete props.maskPresent;if(props.maskEnabled===true)delete props.maskEnabled;}if(Object.keys(props).length)appendPhotoReplay(work,'props',targetRef,props);
  if(kind==='vector'){
   if(!same(previous.strokes,next.strokes)||!same(previous.moves,next.moves))fail('Keep vector source descriptors separate from pixel paint.');if(!same(previous.nativePlacement,next.nativePlacement))appendPhotoReplay(work,'place',targetRef,{placement:next.nativePlacement??null});
   const masks=prefix(previous.mask||[],next.mask||[],'vector mask paint'),moves=prefix(previous.transforms||[],next.transforms||[],'vector transform'),vectorMasks=prefix(previous.vectorMasks||[],next.vectorMasks||[],'vector mask');
   let maskAt=previous.mask?.length||0,moveAt=previous.transforms?.length||0;const maskTo=n=>{while(maskAt<n)appendPhotoReplay(work,'mask',targetRef,next.mask[maskAt++]);};
   for(const move of moves){if((move.afterMask??0)<maskAt)fail('Keep vector transform mask positions monotonic.');maskTo(move.afterMask??0);for(const mask of vectorMasks.filter(row=>row.after===moveAt))appendPhotoReplay(work,'vectorMask',targetRef,mask);appendPhotoReplay(work,'transform',targetRef,move);moveAt++;}
   maskTo((previous.mask?.length||0)+masks.length);for(const mask of vectorMasks.filter(row=>row.after===moveAt))appendPhotoReplay(work,'vectorMask',targetRef,mask);
   if(vectorMasks.some(mask=>mask.after<(previous.transforms?.length||0)||mask.after>moveAt))fail('Preserve vector-mask event positions in chronological source.');continue;
  }
  if(kind==='adjustment'){
   for(const key of ['strokes','moves','transforms'])if(!same(previous[key],next[key]))fail('Keep adjustment pixels and transforms on their declared native source.');
   if(!same(previous.nativePlacement,next.nativePlacement))appendPhotoReplay(work,'place',targetRef,{placement:next.nativePlacement??null});
   for(const mask of prefix(previous.mask||[],next.mask||[],'adjustment mask'))appendPhotoReplay(work,'mask',targetRef,mask);
   for(const mask of prefix(previous.vectorMasks||[],next.vectorMasks||[],'adjustment vector mask'))appendPhotoReplay(work,'vectorMask',targetRef,mask);continue;
  }

  const strokes=prefix(previous.strokes||[],next.strokes||[],'paint'),masks=prefix(previous.mask||[],next.mask||[],'mask'),moves=prefix(previous.moves||[],next.moves||[],'transform'),vectorMasks=prefix(previous.vectorMasks||[],next.vectorMasks||[],'vector mask');
  let paintAt=previous.strokes?.length||0,maskAt=previous.mask?.length||0,moveAt=previous.moves?.length||0;
  const paintTo=n=>{while(paintAt<n)appendPhotoReplay(work,'paint',targetRef,next.strokes[paintAt++]);},maskTo=n=>{while(maskAt<n)appendPhotoReplay(work,'mask',targetRef,next.mask[maskAt++]);};
  for(const move of moves){if(move.after<paintAt||(move.afterMask??0)<maskAt)fail('Keep chronological transform paint positions monotonic.');paintTo(move.after);maskTo(move.afterMask??0);for(const mask of vectorMasks.filter(row=>row.after===moveAt))appendPhotoReplay(work,'vectorMask',targetRef,mask);appendPhotoReplay(work,'transform',targetRef,move);moveAt++;}
  paintTo((previous.strokes?.length||0)+strokes.length);maskTo((previous.mask?.length||0)+masks.length);for(const mask of vectorMasks.filter(row=>row.after===moveAt))appendPhotoReplay(work,'vectorMask',targetRef,mask);
  if(vectorMasks.some(mask=>mask.after<(previous.moves?.length||0)||mask.after>moveAt))fail('Preserve vector-mask event positions in chronological source.');
  if(!same(previous.nativePlacement,next.nativePlacement))appendPhotoReplay(work,'place',targetRef,{placement:next.nativePlacement??null});
 }
 if(!same(work.layerOrder,target.layerOrder)&&target.layerOrder!==undefined){for(const adjustment of work.adjustments||[])if(adjustment.nativeIdentity!==1){appendPhotoReplay(work,'adjustmentActivate',{kind:'adjustment',id:adjustment.id},null);target.adjustments.find(layer=>layer.id===adjustment.id).nativeIdentity=1;}}
 if(!same(work.layerOrder,target.layerOrder)&&target.layerOrder!==undefined)appendPhotoReplay(work,'order',null,target.layerOrder);
 // Native paint/mask append is represented by its native event; other root-array edits need their own event.
 if(!same(replayProjection(work),target))fail('This image mutation has unrecorded chronological fields. Preserve its prior source and use a connected edit.');
 compilePhotoReplay({...image,...(work.adjustments?{adjustments:work.adjustments}:{}),replay:work.replay},{styles:styleEvents,filters:filterLifetimes,depthSources});if(work.adjustments)image.adjustments=work.adjustments;image.replay=work.replay;
}
export function replayResourceGraph(graph,program){
 if(!program)return graph;
 const resources={...graph},fields=['nativeEdits','pixelLayers','vectorLayers','adjustments','operations','strokes','mask','channels'];
 const atoms=new Map(),fingerprint=value=>{if(typeof value==='string'&&value.length>1024){if(!atoms.has(value))atoms.set(value,atoms.size);return ['large-string',atoms.get(value)];}if(Array.isArray(value))return ['array',value.map(fingerprint)];if(value&&typeof value==='object')return ['object',Object.keys(value).sort().map(key=>[key,fingerprint(value[key])])];return [typeof value,value];};
 const seen=Object.fromEntries(fields.map(field=>[field,new Set()]));for(const field of fields)resources[field]=[];
 const add=(field,value)=>{const key=JSON.stringify(fingerprint(value));if(!seen[field].has(key)){seen[field].add(key);resources[field].push(value);}};
 for(const prefix of [program.originalInitial||program.initial,program.initial])for(const field of fields)for(const value of prefix[field]||[])add(field,value);
 for(const {event,value}of program.originalEvents||[]){if(['create','adjustmentCreate','adjustmentMaskCopy'].includes(event.kind))add(FIELD[event.target.kind],value.layer);if(event.kind==='styleCreate'||event.kind==='gradientCreate'||event.kind==='globalOperationCreate')add('operations',value.operation);}
 for(const {event,value}of program.events){
  if(['create','adjustmentCreate','adjustmentMaskCopy'].includes(event.kind))add(FIELD[event.target.kind],value.layer);
  if(event.kind==='styleCreate'||event.kind==='gradientCreate'||event.kind==='globalOperationCreate')add('operations',value.operation);
  if(event.kind==='paint')add('strokes',value);
  if(event.kind==='mask')add('mask',value);
  if(event.kind==='native'){add('nativeEdits',value.action);if(value.stroke)add(value.action.kind==='paint'?'strokes':'mask',value.stroke);}
 }
 for(const {event,value}of [...(program.originalEvents||[]),...(program.events||[])])if(event.kind==='filterCreate'){
  add('operations',value.operation);if(value.preparation.group){add('nativeEdits',value.preparation.group);add('nativeEdits',value.preparation.convert.action);}
 }
 for(const {event,value}of program.originalEvents||[]){if(event.kind==='mask')add('mask',value);else if(event.kind==='native'&&['mask','paint'].includes(value.action?.kind)){add('nativeEdits',value.action);if(value.stroke)add(value.action.kind==='paint'?'strokes':'mask',value.stroke);}}
 for(const {event,value}of program.originalEvents||[]){if(event.kind==='channelCreate')add('channels',value.channel);else if(event.kind==='channelReplace')add('channels',{id:event.target.id,selection:value.selection});else if(event.kind==='channelPaint')add('channels',{id:event.target.id,strokes:[value.stroke]});}
 for(const operation of program.filterChecks||[])add('operations',operation);
 for(const operation of program.styleChecks||[])add('operations',operation);
 for(const operation of program.gradientChecks||[])add('operations',operation);
 for(const operation of program.globalOperationChecks||[])add('operations',operation);
 for(const adjustment of program.adjustmentChecks||[])add('adjustments',adjustment);
 for(const field of fields)for(const value of graph[field]||[])add(field,value);
 return resources;
}
