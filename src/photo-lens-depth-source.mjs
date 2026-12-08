const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const HASH=/^[a-f0-9]{64}$/,ID=/^[-a-zA-Z0-9_]{1,100}$/;
const plain=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
export function lensDepthSelector(source){
 if(!plain(source)||Object.keys(source).sort().join(',')!=='id,kind'||!['channel','layerMask'].includes(source.kind)||(source.kind==='channel'?typeof source.id!=='string'||!ID.test(source.id):typeof source.id!=='string'||!(/^(base|native:-?[0-9]+|pixel:[-a-zA-Z0-9_]{1,100}|vector:[-a-zA-Z0-9_]{1,100})$/).test(source.id)))throw Error('Choose one stable saved alpha channel or retained layer mask for the Lens depth source.');
 if(source.kind==='layerMask'&&source.id.startsWith('native:')){const value=Number(source.id.slice(7));if(!Number.isSafeInteger(value)||'native:'+value!==source.id)throw Error('Retain the exact safe native identity of the Lens source mask.');}
 return source;
}
export function lensDepthReference(reference){
 if(!plain(reference)||Object.keys(reference).sort().join(',')!=='checkpointHash,contextHash,height,id,role,source,sourceHash,sourceOrigin,version,width'||reference.version!==1||reference.role!=='lens-depth'||typeof reference.id!=='string'||!UUID.test(reference.id)||![reference.sourceHash,reference.checkpointHash,reference.contextHash].every(value=>typeof value==='string'&&HASH.test(value))||![reference.width,reference.height].every(value=>Number.isSafeInteger(value)&&value>0&&value<=4096)||reference.width*reference.height>1048576||!Array.isArray(reference.sourceOrigin)||reference.sourceOrigin.length!==2||Array.from(reference.sourceOrigin).some(value=>!Number.isSafeInteger(value)||Math.abs(value)>100000))throw Error('Restore one immutable Lens depth source with exact hashes, role and original frame up to one megapixel.');
 lensDepthSelector(reference.source);return reference;
}
export function lensDepthRecord(reference,record){
 lensDepthReference(reference);
 if(!plain(record)||Object.keys(record).sort().join(',')!=='checkpoint,checkpointHash,contextHash,createdAt,depth,height,id,kind,layers,name,schema,source,sourceHash,sourceOrigin,width'||record.kind!=='lens-depth'||record.schema!==1||!plain(record.layers)||Object.keys(record.layers).length!==0||record.depth!==32||record.name!=='Canvas Lens depth'||typeof record.checkpoint!=='string'||typeof record.createdAt!=='string'||!Number.isFinite(Date.parse(record.createdAt)))throw Error('Restore the exact blank RGB32 checkpoint and native Gray32 Lens depth channel.');
 const expected={version:1,id:record.id,role:record.kind,sourceHash:record.sourceHash,checkpointHash:record.checkpointHash,contextHash:record.contextHash,width:record.width,height:record.height,source:record.source,sourceOrigin:record.sourceOrigin};lensDepthReference(expected);
 if(['id','sourceHash','checkpointHash','contextHash','width','height'].some(key=>reference[key]!==expected[key])||reference.source.kind!==expected.source.kind||reference.source.id!==expected.source.id||reference.sourceOrigin.some((value,index)=>value!==expected.sourceOrigin[index]))throw Error('Restore matching immutable Lens depth source metadata before applying it.');
 return record;
}
