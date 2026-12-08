import {validateCoverageSource} from './photo-coverage-source.mjs';
// Display previews live outside these persistent bindings; they never identify mask pixels.
export function coverageBinding(value,legacy='source'){
 if(!value)return undefined;
 const ref=value.coverageSource,source=value[legacy];
 if(ref!==undefined){validateCoverageSource(ref);if(source!==undefined)throw Error('Retain one authoritative coverage reference or legacy mask, without a second mutable pixel source.');return ref;}
 return source;
}
export function coverageIdentity(value,legacy='source'){
 const binding=coverageBinding(value,legacy);
 return typeof binding==='object'?JSON.stringify([binding.id,binding.sourceHash,binding.checkpointHash,binding.width,binding.height]):binding;
}
export function persistentCoverage(value,legacy='source'){
 const binding=coverageBinding(value,legacy);
 return typeof binding==='object'?{coverageSource:structuredClone(binding)}:binding===undefined?{}:{[legacy]:binding};
}
