const {createHash}=require('node:crypto'),{subtreeMemberKey}=require('../photo-subtree-copy.mjs');
const LIMIT=32*1024*1024,fail=()=>{throw Error('Restore the bounded immutable Smart filter descriptors for this copied subtree.');};
function canonical(value,depth=0){if(depth>64)fail();if(value===null||typeof value==='boolean'||typeof value==='string'||typeof value==='number'&&Number.isFinite(value))return value;if(Array.isArray(value))return value.map(item=>canonical(item,depth+1));if(!value||typeof value!=='object'||![Object.prototype,null].includes(Object.getPrototypeOf(value)))fail();return Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key],depth+1)]));}
function filterStateHash(value){return createHash('sha256').update(JSON.stringify(canonical(value))).digest('hex');}
function filterState(row){return {enabled:row.smartFiltersEnabled!==false,filters:structuredClone(row.smartFilters||[])};}
function validateSubtreeFilters(record,layers){
 const declared=record.copyMetadata.members.filter(row=>row.smartFilterHash!==undefined);
 if(record.filterStates!==undefined)throw Error('Retain native filter parameters in their immutable checkpoint, with hashes only in project metadata.');
 if(!layers)return 0;
 const actual=new Map(layers.map(row=>[row.id,row]));let bytes=0;
 for(const member of declared){
  subtreeMemberKey(member.key);const row=actual.get(record.layers[member.key]);
  if(member.kind!=='Smart Object'||row?.kind!=='Smart Object')fail();const state=filterState(row);
  if(typeof state.enabled!=='boolean'||!Array.isArray(state.filters)||state.filters.length>256)fail();
  for(const filter of state.filters)if(!filter||Object.keys(filter).sort().join(',')!=='blend,command,opacity,params,visible'||typeof filter.command!=='string'||!filter.command.length||filter.command.length>200||!filter.params||typeof filter.params!=='object'||Array.isArray(filter.params)||typeof filter.visible!=='boolean'||!Number.isFinite(filter.opacity)||filter.opacity<0||filter.opacity>1||typeof filter.blend!=='string'||!filter.blend.length||filter.blend.length>100)fail();
  const encoded=JSON.stringify(canonical(state));bytes+=Buffer.byteLength(encoded);if(bytes>LIMIT||createHash('sha256').update(encoded).digest('hex')!==member.smartFilterHash)fail();
 }
 return bytes;
}
async function inspectSubtreeFilters(engine,record){
 validateSubtreeFilters(record);if(!record.copyMetadata.members.some(row=>row.smartFilterHash!==undefined))return;
 const before=await engine.request('session.list');let opened,primary;
 try{
  opened=await engine.request('doc.open',{path:record.checkpoint});const state=await engine.request('session.list');
  if(opened.index!==before.documents.length||state.active!==opened.index||state.documents.length!==opened.index+1||opened.warnings?.length||opened.width!==record.width||opened.height!==record.height)throw Error('Restore the exact owned subtree document before verifying copied filters.');
  validateSubtreeFilters(record,require('./files.cjs').nativeLayers((await engine.request('doc.inspect')).layers));
 }catch(error){primary=error;throw error;}finally{
  const errors=[];try{const state=await engine.request('session.list'),tail=before.documents.length;
   if(state.documents.length!==tail){if(state.documents.length!==tail+1||state.active!==tail||opened&&opened.index!==tail)throw Error('Preserve the project: copied-filter verification lost its owned session tail.');await engine.request('doc.close',{index:tail});}
   if(before.active!==null&&before.active!==undefined)await engine.request('engine.execute',{command:'document.activate',params:{document:before.active}});
  }catch(error){errors.push(error);}
  if(errors.length)throw new AggregateError([primary,...errors].filter(Boolean),'Copied-filter verification failed and its owned native document needs recovery.');
 }
}
module.exports={filterStateHash,filterState,validateSubtreeFilters,inspectSubtreeFilters};
