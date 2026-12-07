const HASH=/^[a-f0-9]{64}$/,UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,KINDS=['Group','Pixel','Background','Type','Shape','Smart Object','Adjustment','Fill'];
const shape=(value,fields,message)=>{if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!fields.includes(key)))throw Error(message);};
export function subtreeMemberKey(key){
 if(typeof key!=='string')throw Error('Restore a stable copied source member identity.');
 if(/^native:-?(0|[1-9][0-9]*)$/.test(key)){const id=Number(key.slice(7));if(Number.isSafeInteger(id)&&String(id)===key.slice(7))return {kind:'native',id};}
 const match=/^(pixel|vector|adjustment):([-a-zA-Z0-9_]{1,100})(?::part:((?:0|[1-9][0-9]*)(?::(?:0|[1-9][0-9]*))*))?$/.exec(key);if(match&&(!match[3]||match[3].split(':').length<=64&&match[3].split(':').every(index=>Number(index)<4096)))return {kind:match[1],id:match[2],...(match[3]?{path:match[3].split(':').map(Number)}:{})};
 throw Error('Restore a stable copied source member identity.');
}
export function subtreeRootKey(value){
 const key=Number.isSafeInteger(value)?'native:'+value:value,target=subtreeMemberKey(key);
 if(!['native','pixel','vector'].includes(target.kind)||target.path)throw Error('Choose one native or generated Smart root for this immutable copy.');
 return key;
}
export function subtreeReference(reference){
 shape(reference,['id','layer','sourceHash','checkpointHash','contextHash'],'Restore a content-bound native subtree source.');
 if(typeof reference.id!=='string'||!UUID.test(reference.id)||!['sourceHash','checkpointHash','contextHash'].every(key=>typeof reference[key]==='string')||!HASH.test(reference.sourceHash)||!HASH.test(reference.checkpointHash)||!HASH.test(reference.contextHash)||subtreeRootKey(reference.layer)!==reference.layer)throw Error('Restore the original and checkpoint hashes of this native subtree source.');return reference;
}
export function subtreeMetadata(metadata){
 shape(metadata,['version','root','members'],'Restore complete copied subtree metadata.');
 if(metadata.version!==1||subtreeRootKey(metadata.root)!==metadata.root||!Array.isArray(metadata.members)||!metadata.members.length||metadata.members.length>4096)throw Error('Keep copied native subtrees within 4096 declared members.');
 const seen=new Map();for(const [index,member]of metadata.members.entries()){
  shape(member,['key','parent','kind','name','depth','visible','opacity','locked','blend','hasMask','hasVectorMask','maskEnabled','maskLinked','bounds','fillKind','smartFilterHash'],'Restore declared copied member appearance and context.');subtreeMemberKey(member.key);
  if(member.parent!==null)subtreeMemberKey(member.parent);
  if(seen.has(member.key)||!KINDS.includes(member.kind)||typeof member.name!=='string'||member.name.length>10000||member.name.includes('\0')||!Number.isInteger(member.depth)||member.depth<0||member.depth>4096||typeof member.opacity!=='number'||!Number.isFinite(member.opacity)||member.opacity<0||member.opacity>1||typeof member.blend!=='string'||!member.blend.length||member.blend.length>100||!Array.isArray(member.bounds)||member.bounds.length!==4||!member.bounds.every(Number.isSafeInteger))throw Error('Restore exact copied member identities, bounds and appearance.');
  for(const field of ['visible','locked','hasMask','hasVectorMask','maskEnabled','maskLinked'])if(typeof member[field]!=='boolean')throw Error('Restore explicit copied member '+field+' state.');
  if(member.smartFilterHash!==undefined&&(member.kind!=='Smart Object'||typeof member.smartFilterHash!=='string'||!HASH.test(member.smartFilterHash)))throw Error('Bind each copied Smart filter descriptor to its immutable source hash.');
  if(member.fillKind!==undefined&&!['solid','gradient','pattern'].includes(member.fillKind))throw Error('Restore a supported native Fill identity.');
  if(index===0){if(member.key!==metadata.root||!['Group','Smart Object'].includes(member.kind)||subtreeMemberKey(metadata.root).kind!=='native'&&member.kind!=='Smart Object')throw Error('Capture one retained native group or Smart object as the copied root.');}
  else if(!seen.has(member.parent)||member.depth!==seen.get(member.parent).depth+1)throw Error('Restore topologically ordered copied parent identities.');
  seen.set(member.key,member);
 }
 if(metadata.members[0].parent!==null&&seen.has(metadata.members[0].parent))throw Error('Keep the copied root outside its own subtree.');return metadata;
}
export function subtreeCopyMapping(action){
 subtreeReference(action.nativeCopySource);const metadata=subtreeMetadata(action.copyMetadata),mapping=new Map(),ids=new Set();
 for(const member of action.members||[]){shape(member,['source','id'],'Restore declared copied native identities.');const key='native:'+member.source;if(!Number.isSafeInteger(member.source)||mapping.has(key)||!Number.isSafeInteger(member.id)||member.id>=0||ids.has(member.id))throw Error('Restore unique copied native identities.');subtreeMemberKey(key);mapping.set(key,member.id);ids.add(member.id);}
 for(const member of action.generatedMembers||[]){shape(member,['source','id'],'Restore declared generated copy identities.');if(subtreeMemberKey(member.source).kind==='native'||mapping.has(member.source)||!Number.isSafeInteger(member.id)||member.id>=0||ids.has(member.id))throw Error('Restore unique generated copied identities.');mapping.set(member.source,member.id);ids.add(member.id);}
 if(action.nativeCopySource.layer!==metadata.root||metadata.root!==subtreeRootKey(action.layer)||metadata.members.length!==mapping.size||metadata.members.some(member=>!mapping.has(member.key)))throw Error('Declare every member of the content-bound copied subtree.');return mapping;
}
