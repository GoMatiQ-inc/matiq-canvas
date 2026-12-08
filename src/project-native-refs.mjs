import {lensDepthReference} from './photo-lens-depth-source.mjs';
import {validateCoverageSource} from './photo-coverage-source.mjs';
export function nativePreviewSource(reference){
 const preview=reference?.preview;if(preview===undefined)return null;
 if(typeof preview!=='string'||!/^data:image\/png;base64,/.test(preview)||preview.length>56*1024*1024)throw Error('Restore a bounded embedded PNG preview for this native layer.');
 return preview;
}
// Walk linked Photo graphs, including originals retained in reusable component definitions.
function collectNativeRefs(document,coverageContexts=false){
 const refs=[];
 const graphRefs=graph=>{
  const add=(kind,ref,coverage=false)=>{if(ref&&typeof ref==='object'){nativePreviewSource(ref);if(coverageContexts){if(coverageContexts==='lens'?ref.role==='lens-depth':coverageContexts==='masks'?ref.version===1&&ref.member?.startsWith('adjustment:'):coverage)refs.push({ref,graph});}else refs.push({kind,ref});}};
  add('imports',graph.nativeSource);
  if(graph.modelOriginalGraph)graphRefs(graph.modelOriginalGraph);
  for(const snapshot of graph.historySnapshots||[])add('history',snapshot);
  const walk=value=>{if(!value||typeof value!=='object')return;
   if(value.nativeDepthSource!==undefined)add('history',lensDepthReference(value.nativeDepthSource));
   if(value.coverageSource!==undefined)add('history',validateCoverageSource(value.coverageSource),true);
   if(value.kind==='replaceContents')add('imports',value.nativeSource);
   if(value.historySource?.kind==='snapshot')add('history',value.historySource);
   add('history',value.nativeCopySource);add('history',value.nativeSmartSource);add('history',value.sampleSource);add('history',value.nativeLayerSource);add('history',value.nativeMaskSource);
   for(const [key,child]of Object.entries(value))if(!['nativeSource','historySnapshots','nativeProject','modelOriginalGraph'].includes(key)){if(Array.isArray(child))child.forEach(walk);else walk(child);}
  };walk(graph);
 };
 const walk=value=>{if(!value||typeof value!=='object')return;if(value.canvasPhoto?.graph)graphRefs(value.canvasPhoto.graph);for(const [key,child]of Object.entries(value))if(key!=='canvasPhoto'){if(Array.isArray(child))child.forEach(walk);else walk(child);}};
 walk(document);return refs;
}
export function projectNativeRefs(document){return collectNativeRefs(document);}
export function coverageGraphBindings(document){return collectNativeRefs(document,true);}
export function adjustmentMaskGraphBindings(document){return collectNativeRefs(document,'masks');}
export function lensDepthGraphBindings(document){return collectNativeRefs(document,'lens');}
export function remapProjectNative(document,replacements){
 const next=structuredClone(document),mapped=new Set();
 for(const {kind,ref}of projectNativeRefs(next)){if(mapped.has(ref))continue;mapped.add(ref);const id=replacements.get(kind+':'+ref.id);if(!id)throw Error('Restore every retained Photo source before opening this project.');ref.id=id;}
 const visited=new Set();
 const walk=value=>{if(!value||typeof value!=='object'||visited.has(value))return;visited.add(value);
  if(value.canvasPhoto?.graph)delete value.canvasPhoto.graph.nativeProject;
  if(value.modelOriginalGraph)delete value.modelOriginalGraph.nativeProject;
  if(typeof value.settings?.source==='string'&&value.settings.source.startsWith('snapshot:')){const id=replacements.get('history:'+value.settings.source.slice(9));if(!id)throw Error('Restore the selected history snapshot before opening this project.');value.settings.source='snapshot:'+id;}
  for(const child of Object.values(value)){if(Array.isArray(child))child.forEach(walk);else walk(child);}
 };walk(next);return next;
}
