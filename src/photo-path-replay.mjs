import {validateNativePath} from './photo-path-data.mjs';
import {transformParams,composeAffine} from './photo-transform.mjs';
const fail=message=>{throw Error(message);},plain=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value)),id=value=>typeof value==='string'&&/^[-a-zA-Z0-9_]{1,100}$/.test(value);
export function linkedAffineAction(action){
 if(!plain(action))fail('Retain one explicit affine path transform.');
 if(action.kind||action.projective||action.puppetFrame||action.warpFrame||action.smartWarpFrame)fail('Keep chronological linked-path transforms affine until their retained nonlinear frames are connected.');
 const params=transformParams(action);if(params.command||params.rect||params.quad)fail('Retain the exact nonlinear path source before recording this transform.');return params;
}
export function linkedPathSource(graph,vector){
 if(vector.type!=='path'||!id(vector.sourcePath)||!id(vector.id))fail('Bind an authored vector path to its stable saved source.');
 const matches=(graph.paths||[]).filter(path=>path.id===vector.sourcePath),path=matches[0];if(matches.length!==1||path.nativePath||!Array.isArray(path.points)||!Array.isArray(vector.points)||path.points.length!==vector.points.length||path.points.length<2||path.points.length>10000)fail('Retain one authored work path and its matching vector anchors.');
 if(![vector.x,vector.y,vector.w,vector.h].every(Number.isFinite)||vector.w<=0||vector.h<=0)fail('Restore the retained source frame before editing its linked path.');
 for(let i=0;i<path.points.length;i++){const a=path.points[i],b=vector.points[i];if(!a||!b||![a.x,a.y,b.x,b.y].every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=100000)||Math.abs(a.x-b.x-vector.x)>1e-8||Math.abs(a.y-b.y-vector.y)>1e-8)fail('Keep the saved path anchors in the vector original source frame.');}
 for(const action of vector.transforms||[])if(action.kind!=='filterWrapper')linkedAffineAction(action);else if(!plain(action)||Object.keys(action).some(key=>!['kind','operationId','afterMask'].includes(key))||!id(action.operationId)||!Number.isSafeInteger(action.afterMask)||action.afterMask<0)fail('Retain one explicit linked filter marker at its mask position.');
 return path;
}
export function advanceLinkedAffine(pose,index,step,nativePath){
 if(!pose||!Array.isArray(pose.matrix)||!Number.isSafeInteger(index)||index<0||index>=4096)fail('Restore the exact prior affine path pose and transform position.');
 linkedAffineAction({matrix:step});const matrix=composeAffine(step,pose.matrix);if(!matrix.every(Number.isFinite))fail('Keep the composed linked-path frame finite.');
 pose.matrix=matrix;pose.actions[index]=[...step];
 if(nativePath)for(const subpath of nativePath.subpaths)for(const knot of subpath.knots)for(const field of ['anchor','in','out'])if(knot[field]){const [x,y]=knot[field];knot[field]=[step[0]*x+step[2]*y+step[4],step[1]*x+step[3]*y+step[5]];}
 if(nativePath)validateNativePath(nativePath);return pose;
}

export function pathRevisionParams(graph,vector,value,actions=vector.transforms||[]){
 const allowed=['origin','path','points','curved','frames'];if(!plain(value)||Object.keys(value).some(key=>!allowed.includes(key))||value.origin!=='initial'&&!/^e[1-9][0-9]*$/.test(value.origin)||value.path!==vector.sourcePath||typeof value.curved!=='boolean'||!Array.isArray(value.frames)||value.frames.length>4096)fail('Revise one explicit linked path source and its bounded retained affine frames.');
 const path=linkedPathSource(graph,vector),points=value.points;
 if(!Array.isArray(points)||points.length<2||points.length>10000||points.some(point=>!plain(point)||Object.keys(point).some(key=>!['x','y','smooth'].includes(key))||![point.x,point.y].every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=100000)||point.smooth!==undefined&&typeof point.smooth!=='boolean'))fail('Retain two to ten thousand finite authored source anchors.');
 const used=new Set();for(const frame of value.frames){if(!frame||Object.keys(frame).sort().join(',')!=='index,matrix'||!Number.isSafeInteger(frame.index)||frame.index<0||frame.index>=actions.length||used.has(frame.index))fail('Bind each frozen affine frame to one original transform position.');linkedAffineAction(actions[frame.index]);linkedAffineAction({matrix:frame.matrix});used.add(frame.index);}
 const saved=points.map(point=>({...point,x:point.x+vector.x,y:point.y+vector.y}));if(saved.some(point=>Math.abs(point.x)>100000||Math.abs(point.y)>100000))fail('Keep the saved source path inside native coordinates.');
 return {path,vector:{points:structuredClone(points),curved:value.curved},saved:{points:saved},frames:value.frames};
}

export const pathEvents=new Set(['pathCreate','pathProps','pathDelete','pathDetach']);
export function validateReplayPath(path,{created=false}={}){
 if(!plain(path)||Object.keys(path).some(key=>!['id','name','points','curved','closed','nativePath','nativeIndex','originalName','clipping','clippingFlatness'].includes(key))||!id(path.id)||typeof path.name!=='string'||!path.name.length||path.name.length>(path.nativeIndex===undefined?120:10000)||path.nativeIndex===undefined&&path.name!==path.name.trim())fail('Retain a stable named work path within its native metadata bounds.');
 if(created&&path.nativeIndex!==undefined||path.nativeIndex!==undefined&&(!Number.isSafeInteger(path.nativeIndex)||path.nativeIndex<0||typeof path.originalName!=='string'))fail('Create authored paths separately from immutable imported path indices.');
 if(path.nativePath){if(path.points!==undefined)fail('Retain one native or authored path representation.');validateNativePath(path.nativePath);}
 else if(!Array.isArray(path.points)||path.points.length<2||path.points.length>10000||path.points.some(point=>!plain(point)||![point.x,point.y].every(value=>typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=100000)))fail('Retain two to ten thousand finite authored path anchors.');
 for(const key of ['curved','closed','clipping'])if(path[key]!==undefined&&typeof path[key]!=='boolean')fail('Retain explicit work-path flags.');
 return path;
}
export function reducePathReplay(state,event,value,{sourceOriginsApplied=false}={}){
 if(event.kind==='pathDetach'){
  if(!plain(value)||Object.keys(value).some(key=>!['path','nativePath'].includes(key))||!id(value.path)||!plain(event.target)||Object.keys(event.target).some(key=>!['kind','id'].includes(key))||event.target.kind!=='vector'||!id(event.target.id))fail('Detach one declared linked vector from its exact saved path.');
  const vector=(state.vectorLayers||[]).find(vector=>vector.id===event.target.id);if(!vector||vector.sourcePath!==value.path)fail('Restore the live linked source before detaching its conversion.');if(!sourceOriginsApplied)linkedPathSource(state,vector);
  const remaining=(state.vectorLayers||[]).filter(row=>row.id!==vector.id&&row.sourcePath===value.path);if(remaining.length?value.nativePath!==undefined:value.nativePath===undefined)fail('Freeze the saved native geometry only when detaching its final linked vector.');if(value.nativePath)validateNativePath(value.nativePath);
  return {...state,vectorLayers:state.vectorLayers.map(row=>{if(row.id!==vector.id)return row;const copy={...row};delete copy.sourcePath;return copy;}),...(remaining.length?{}:{paths:state.paths.map(path=>{if(path.id!==value.path)return path;const copy={...path,nativePath:structuredClone(value.nativePath)};delete copy.points;delete copy.curved;return copy;})})};
 }
 if(event.target!==undefined||!plain(value))fail('Record one explicit work-path lifetime without unrelated targets.');
 const paths=state.paths||[];
 if(event.kind==='pathCreate'){
  if(Object.keys(value).join(',')!=='path')fail('Create one immutable authored work-path descriptor.');validateReplayPath(value.path,{created:true});if(paths.some(path=>path.id===value.path.id))fail('Create each work-path identity once.');return {...state,paths:[...paths,structuredClone(value.path)]};
 }
 const index=paths.findIndex(path=>path.id===value.id);if(!id(value.id)||index<0)fail('Restore the live saved path before editing its lifetime.');
 if(event.kind==='pathProps'){
  if(Object.keys(value).some(key=>!['id','patch'].includes(key))||!plain(value.patch)||!Object.keys(value.patch).length||Object.keys(value.patch).some(key=>!['name','points','nativePath','curved','closed'].includes(key)))fail('Edit bounded saved-path metadata without changing its immutable identity.');
  if(Object.keys(value.patch).some(key=>key!=='name')&&(state.vectorLayers||[]).some(vector=>vector.sourcePath===value.id))fail('Revise a linked path through its explicit vector source and retained frames.');
  const path=validateReplayPath({...paths[index],...structuredClone(value.patch)}),next=[...paths];next[index]=path;return {...state,paths:next};
 }
 if(event.kind==='pathDelete'){
  if(Object.keys(value).some(key=>!['id','detach'].includes(key))||!Array.isArray(value.detach)||value.detach.length>4096||value.detach.some(key=>!id(key))||new Set(value.detach).size!==value.detach.length)fail('Delete a saved path with its exact declared linked vector identities.');
  const actual=(state.vectorLayers||[]).filter(vector=>vector.sourcePath===value.id).map(vector=>vector.id).sort();if(JSON.stringify(actual)!==JSON.stringify([...value.detach].sort()))fail('Detach every live linked vector exactly once before deleting its saved path.');
  return {...state,paths:paths.filter(path=>path.id!==value.id),...(actual.length?{vectorLayers:state.vectorLayers.map(vector=>{if(!actual.includes(vector.id))return vector;const next={...vector};delete next.sourcePath;return next;})}:{})};
 }
 fail('Choose a connected saved-path lifetime event.');
}
