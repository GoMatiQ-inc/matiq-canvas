const clone=value=>structuredClone(value),fail=message=>{throw Error(message);},same=(a,b)=>JSON.stringify(a)===JSON.stringify(b),roles={rootPaintClear:{field:'strokes',kind:'paint'},rootMaskClear:{field:'mask',kind:'mask'}};
export const rootClearEvents=new Set(Object.keys(roles));
function object(value,keys){if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value))||Object.keys(value).some(key=>!keys.includes(key)))fail('Restore one exact root clear-history descriptor.');}
function witness(value){object(value,['origin','index','id']);if(value.origin==='initial'){if(!Number.isSafeInteger(value.index)||value.index<0)fail('Restore the exact initial clear-history birth index.');}else if(typeof value.origin!=='string'||!/^e[1-9][0-9]*$/.test(value.origin)||value.index!==undefined)fail('Restore the original timed paint or mask birth.');if(value.id!==undefined&&(typeof value.id!=='string'||!value.id))fail('Preserve the original clear-history stroke identity.');}
function descriptor(event,value,sourceHash){
 if(!rootClearEvents.has(event.kind))fail('Choose a typed root paint or mask clear.');object(event.target,['kind']);if(event.target.kind!=='base')fail('Clear only the original root paint or image-mask history.');
 object(value,['sourceHash','strokes','actions']);if(typeof value.sourceHash!=='string'||!/^[a-f0-9]{64}$/.test(value.sourceHash)||sourceHash!==undefined&&value.sourceHash!==sourceHash)fail('Preserve the exact original source before clearing its history.');
 for(const key of ['strokes','actions']){if(!Array.isArray(value[key]))fail('Retain the complete ordered clear-history witnesses.');for(const row of value[key])witness(row);}
 return roles[event.kind];
}
const birth=(origin,index,id)=>({origin,...(origin==='initial'?{index}:{}),...(id===undefined?{}:{id})});
function registry(replay){
 const rows={paint:{strokes:[],actions:[]},mask:{strokes:[],actions:[]}},ever=new Set();
 const remember=(kind,stroke,origin,index)=>{if(stroke?.id!==undefined){if(ever.has(stroke.id))fail('Never reuse a root stroke identity from earlier paint or mask history.');ever.add(stroke.id);}rows[kind].strokes.push(birth(origin,index,stroke?.id));};
 for(const [kind,field]of [['paint','strokes'],['mask','mask']])for(const [index,stroke]of (replay.initial[field]||[]).entries())remember(kind,stroke,'initial',index);
 for(const [index,action]of (replay.initial.nativeEdits||[]).entries())if(rows[action.kind])rows[action.kind].actions.push(birth('initial',index,action.id));
 return {rows,remember};
}
export function validateRootClearHistory(replay){
 const initial=clone(replay.initial),suppressed=new Set(),{rows,remember}=registry(replay);
 for(const event of replay.events){
  const value=replay.payloads[event.payload];
  if(event.kind==='native'&&rows[value?.action?.kind]){const kind=value.action.kind;if(!value.stroke||value.stroke.id!==value.action.id)fail('Restore the exact root stroke owned by its native history event.');remember(kind,value.stroke,event.id);rows[kind].actions.push(birth(event.id,undefined,value.action.id));continue;}
  if(!rootClearEvents.has(event.kind))continue;
  const {kind,field}=descriptor(event,value,replay.sourceHash),live=rows[kind];if(!live.strokes.length&&!live.actions.length)fail('Clear only a live root paint or image-mask history.');
  if(!same(value.strokes,live.strokes)||!same(value.actions,live.actions))fail('Clear the complete current root history using its exact original births.');
  for(const row of [...live.strokes,...live.actions])if(row.origin!=='initial')suppressed.add(row.origin);
  if(live.strokes.some(row=>row.origin==='initial'))initial[field]=[];
  if(live.actions.some(row=>row.origin==='initial'))initial.nativeEdits=(initial.nativeEdits||[]).filter(action=>action.kind!==kind);
  live.strokes=[];live.actions=[];
 }
 return {initial,suppressed};
}
export function reduceRootClearReplay(state,event,value,{inPlace=false,sourceOriginsApplied=false,sourceHash}={}){
 const {kind,field}=descriptor(event,value,sourceHash),next=inPlace?state:{...state};
 if(!sourceOriginsApplied){const strokes=state[field]||[],actions=(state.nativeEdits||[]).filter(action=>action.kind===kind);for(const [key,list]of [['strokes',strokes],['actions',actions]])if(value[key].length!==list.length||list.some((item,index)=>item.id!==value[key][index].id))fail('Preserve every live root stroke and action until its validated clear event.');}
 next[field]=[];if(state.nativeEdits!==undefined)next.nativeEdits=state.nativeEdits.filter(action=>action.kind!==kind);return next;
}
export function rootClearTransaction(work,target,{sourceHash,append,project}){
 const candidates=Object.entries(roles).filter(([,role])=>!same(work[role.field],target[role.field])&&Array.isArray(target[role.field])&&target[role.field].length===0||!same(work.nativeEdits,target.nativeEdits)&&(work.nativeEdits||[]).some(action=>action.kind===role.kind)&&same(target.nativeEdits,(work.nativeEdits||[]).filter(action=>action.kind!==role.kind)));
 if(!candidates.length)return false;if(candidates.length!==1)fail('Clear root paint and image-mask histories as separate transactions.');
 const [eventKind,{field,kind}]=candidates[0],expected=clone(project(work));expected[field]=[];if(expected.nativeEdits!==undefined)expected.nativeEdits=expected.nativeEdits.filter(action=>action.kind!==kind);
 if(!same(expected,target))fail('Clear only the selected root history; preserve all other source edits and actions.');
 const {rows,remember}=registry(work.replay);
 for(const event of work.replay.events){const value=work.replay.payloads[event.payload];if(event.kind==='native'&&rows[value?.action?.kind]){remember(value.action.kind,value.stroke,event.id);rows[value.action.kind].actions.push(birth(event.id,undefined,value.action.id));}else if(rootClearEvents.has(event.kind)){const role=roles[event.kind];rows[role.kind].strokes=[];rows[role.kind].actions=[];}}
 const live=rows[kind];if(!live.strokes.length&&!live.actions.length)return false;
 append(eventKind,{kind:'base'},{sourceHash,strokes:clone(live.strokes),actions:clone(live.actions)});return true;
}
