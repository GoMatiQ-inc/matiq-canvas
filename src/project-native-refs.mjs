// Walk linked Photo graphs, including originals retained in reusable component definitions.
export function projectNativeRefs(document){
 const refs=[];
 const graphRefs=graph=>{
  const add=(kind,ref)=>{if(ref&&typeof ref==='object')refs.push({kind,ref});};
  add('imports',graph.nativeSource);
  for(const snapshot of graph.historySnapshots||[])add('history',snapshot);
  const walk=value=>{if(!value||typeof value!=='object')return;
   if(value.historySource?.kind==='snapshot')add('history',value.historySource);
   add('history',value.sampleSource);
   for(const [key,child]of Object.entries(value))if(!['nativeSource','historySnapshots','nativeProject'].includes(key)){if(Array.isArray(child))child.forEach(walk);else walk(child);}
  };walk(graph);
 };
 const walk=value=>{if(!value||typeof value!=='object')return;if(value.canvasPhoto?.graph)graphRefs(value.canvasPhoto.graph);for(const [key,child]of Object.entries(value))if(key!=='canvasPhoto'){if(Array.isArray(child))child.forEach(walk);else walk(child);}};
 walk(document);return refs;
}
export function remapProjectNative(document,replacements){
 const next=structuredClone(document);
 for(const {kind,ref}of projectNativeRefs(next)){const id=replacements.get(kind+':'+ref.id);if(!id)throw Error('Restore every retained Photo source before opening this project.');ref.id=id;}
 const walk=value=>{if(!value||typeof value!=='object')return;
  if(value.canvasPhoto?.graph)delete value.canvasPhoto.graph.nativeProject;
  if(typeof value.settings?.source==='string'&&value.settings.source.startsWith('snapshot:')){const id=replacements.get('history:'+value.settings.source.slice(9));if(!id)throw Error('Restore the selected history snapshot before opening this project.');value.settings.source='snapshot:'+id;}
  for(const child of Object.values(value)){if(Array.isArray(child))child.forEach(walk);else walk(child);}
 };walk(next);return next;
}
