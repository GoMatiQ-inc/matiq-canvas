const fs=require('node:fs/promises'),path=require('node:path'),{createHash}=require('node:crypto');
const {readHistoryCheckpoint}=require('./history-checkpoint.cjs');
const {projectNativeRefs}=require('../project-native-refs.mjs');
const {subtreeRootKey,subtreeMemberKey}=require('../photo-subtree-copy.mjs');
const HASH=/^[a-f0-9]{64}$/;
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
async function checkpointHash(root,checkpoint,expected,reader={}){
 const base=await fs.realpath(path.join(root,'history')),actual=typeof checkpoint==='string'?await fs.realpath(checkpoint):'';
 if(!actual.startsWith(base+path.sep))throw Error('Restore this copied subtree from owned retained history storage.');
 return (await readHistoryCheckpoint({...reader,root},checkpoint,{expectedSourceHash:expected})).sourceHash;
}
async function subtreeContext({root,store,graph,sourceHash,target,eventCount=graph.replay?.events.length,maskOnly=false}){
 if(typeof sourceHash!=='string'||!HASH.test(sourceHash)||!graph.replay||graph.replay.sourceHash!==sourceHash||!Number.isInteger(eventCount)||eventCount<0||eventCount>graph.replay.events.length||(maskOnly?(subtreeMemberKey(target).kind!=='adjustment'||subtreeMemberKey(target).path):subtreeRootKey(target)!==target))throw Error('Restore the exact chronological prefix before retaining a copied subtree.');
 const events=graph.replay.events.slice(0,eventCount),payloads={};
 for(const event of events){if(!Object.hasOwn(graph.replay.payloads,event.payload))throw Error('Restore every retained copy-prefix payload.');payloads[event.payload]=graph.replay.payloads[event.payload];}
 const prefix=structuredClone({...(maskOnly?{purpose:'adjustment-masks'}:{}),sourceHash,target,initialTarget:graph.replay.initialTarget,initial:graph.replay.initial,events,payloads});
 const resources=new Map(),normalized=new Set();
 for(const {kind,ref}of projectNativeRefs({canvasPhoto:{graph:prefix}})){
  if(normalized.has(ref))continue;normalized.add(ref);const key=kind+':'+ref.id;let identity=resources.get(key);
  if(!identity){const record=await store.read(kind,ref.id);if(!record||(kind==='imports'?record.sourceHash!==ref.sourceHash:record.sourceHash!==sourceHash))throw Error('Restore every original referenced by this copied chronological prefix.');
   if(kind==='imports'){
    if(!HASH.test(record.sourceHash))throw Error('Restore the immutable imported source identity.');
    identity={sourceHash:record.sourceHash,...(record.rawDecode?{rawDecode:record.rawDecode}:{}),...(record.pdfImport?{pdfImport:record.pdfImport}:{})};
   }else identity={checkpointHash:await checkpointHash(root,record.checkpoint,record.kind==='subtree'?record.checkpointHash:undefined,{store,id:ref.id})};
   resources.set(key,identity);
  }
  ref.id=JSON.stringify(canonical(identity));delete ref.preview;
 }
 const normalizeSettings=async value=>{
  if(!value||typeof value!=='object')return;
  if(typeof value.settings?.source==='string'&&value.settings.source.startsWith('snapshot:')){
   const id=value.settings.source.slice(9),key='history:'+id;let identity=resources.get(key);
   if(!identity){const record=await store.read('history',id);if(!record||record.sourceHash!==sourceHash)throw Error('Restore the selected retained history source before copying.');identity={checkpointHash:await checkpointHash(root,record.checkpoint,record.kind==='subtree'?record.checkpointHash:undefined,{store,id})};resources.set(key,identity);}
   value.settings.source='snapshot:'+JSON.stringify(canonical(identity));
  }
  for(const child of Object.values(value))await normalizeSettings(child);
 };await normalizeSettings(prefix);
 const fonts=new Set(),brushes=new Set();
 const walk=value=>{if(!value||typeof value!=='object')return;if(typeof value.font==='string'&&/^local:[a-f0-9]{64}$/.test(value.font))fonts.add(value.font.slice(6));if(value.brush?.asset)brushes.add(value.brush.asset);for(const child of Object.values(value))walk(child);};walk(prefix);
 const assets=(catalog,used,field)=>[...used].sort().map(hash=>{const asset=(catalog||[]).find(item=>item.hash===hash);if(!asset)throw Error('Restore each '+field+' referenced before this copy.');const bytes=Buffer.from(field==='font'?asset.base64:asset.source.slice(22),'base64');if(createHash('sha256').update(bytes).digest('hex')!==hash)throw Error('Restore matching original '+field+' bytes before copying.');return hash;});
 prefix.fonts=assets(graph.localTypeFaces,fonts,'font');prefix.brushes=assets(graph.brushAssets,brushes,'brush');
 return createHash('sha256').update(JSON.stringify(canonical(prefix))).digest('hex');
}
module.exports={checkpointHash,subtreeContext};
