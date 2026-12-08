const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const HASH=/^[a-f0-9]{64}$/;
export function validateCoverageSource(reference){
 if(!reference||typeof reference!=='object'||Array.isArray(reference)||Object.keys(reference).sort().join(',')!=='checkpointHash,height,id,sourceHash,version,width'||reference.version!==1||!UUID.test(reference.id)||!HASH.test(reference.sourceHash)||!HASH.test(reference.checkpointHash)||![reference.width,reference.height].every(n=>Number.isInteger(n)&&n>0&&n<=12000)||reference.width*reference.height>24000000)throw Error('Restore the immutable coverage source identity, hashes and original canvas dimensions.');
 return reference;
}
