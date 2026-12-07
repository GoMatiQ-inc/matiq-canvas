import {subtreeReference,subtreeMemberKey,subtreeMetadata} from './photo-subtree-copy.mjs';
export function adjustmentMaskReference(ref){
 const fields=['version','id','layer','member','sourceHash','checkpointHash','contextHash','width','height','pixel','vector'];
 if(!ref||typeof ref!=='object'||Array.isArray(ref)||![Object.prototype,null].includes(Object.getPrototypeOf(ref))||Object.keys(ref).some(key=>!fields.includes(key)))throw Error('Restore one content-bound Adjustment mask reference without unrelated fields.');
 const {version,member,width,height,pixel,vector,...source}=ref;subtreeReference(source);
 const target=subtreeMemberKey(member);if(version!==1||target.kind!=='adjustment'||target.path||!source.layer.startsWith('native:'))throw Error('Capture the declared Adjustment member inside its immutable mask source.');
 if(![width,height].every(value=>Number.isSafeInteger(value)&&value>0&&value<=4096)||width*height>16000000)throw Error('Restore Adjustment masks within the original 4096-side and sixteen-million-pixel bounds.');
 if(typeof pixel!=='boolean'||typeof vector!=='boolean'||!pixel&&!vector)throw Error('Capture at least one native pixel or vector mask before duplicating this Adjustment.');return ref;
}

export function adjustmentMaskRecord(reference,record){
 const ref=adjustmentMaskReference(reference);
 if(!record||record.kind!=='subtree'||record.sourceHash!==ref.sourceHash||record.checkpointHash!==ref.checkpointHash||record.contextHash!==ref.contextHash||record.width!==ref.width||record.height!==ref.height)throw Error('Restore the exact original-bound Adjustment mask record.');
 const metadata=subtreeMetadata(record.copyMetadata),member=metadata.members[1];
 if(metadata.members.length!==2||metadata.root!==ref.layer||member.key!==ref.member||member.kind!=='Adjustment'||member.hasMask!==ref.pixel||member.hasVectorMask!==ref.vector||!Number.isSafeInteger(record.layers?.[ref.layer])||!Number.isSafeInteger(record.layers?.[ref.member])||record.layers[ref.layer]===record.layers[ref.member])throw Error('Restore the declared Adjustment mask member and native identities.');
 return record;
}
