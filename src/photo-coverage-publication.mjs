import {coverageIdentity} from './photo-coverage-binding.mjs';
export async function withCoverageResult(result,request,operation,onPending){
 let keep=false,begun=false,failure;
 try{return await operation(()=>{keep=true;},()=>{begun=true;});}
 catch(error){failure=error;throw error;}
 finally{
  if(result?.coverageToken&&failure&&begun&&!keep)onPending?.(false);
  else if(result?.coverageToken)try{await request({action:'finish-coverage',token:result.coverageToken,keep});}
  catch(error){onPending?.(keep);if(failure)throw new AggregateError([failure,error],'The coverage publication needs recovery. Preserve the current Photo work before retrying.');throw error;}
 }
}

function containsCoverage(root,reference){
 const wanted=coverageIdentity({coverageSource:reference}),stack=[root];
 while(stack.length){const value=stack.pop();if(!value||typeof value!=='object')continue;
  if(value.coverageSource&&coverageIdentity(value)===wanted)return true;
  for(const child of Object.values(value))if(child&&typeof child==='object')stack.push(child);
 }
 return false;
}
export function createCoveragePublication(request){
 const pending=new Map();
 return {
  run(result,operation){return withCoverageResult(result,request,operation,keep=>pending.set(result.coverageToken,{token:result.coverageToken,coverageSource:structuredClone(result.coverageSource),keep}));},
  async recover(authoritative,{discover=false,transient,confirmedSave=false}={}){
   if(discover){const result=await request({action:'pending-coverage'});if(!Array.isArray(result?.pending)||result.pending.length>8)throw Error('Restore the bounded native coverage recovery inventory.');
    const live=new Set(result.pending.map(row=>row.token));
    for(const token of pending.keys())if(!live.has(token))pending.delete(token);
    for(const row of result.pending){if(row.coverageSource!==null)coverageIdentity({coverageSource:row.coverageSource});else if(row.phase!=='preparing')throw Error('Preserve the incomplete coverage owner before retrying.');const old=pending.get(row.token);if(old&&(!row.coverageSource||coverageIdentity(old)!==coverageIdentity(row)))throw Error('Preserve the conflicting coverage recovery owner before retrying.');if(!old)pending.set(row.token,{...row,keep:false});}
   }
   for(const [token,row] of pending){
    const local=!!row.coverageSource&&containsCoverage(transient,row.coverageSource),saved=!!row.coverageSource&&containsCoverage(authoritative,row.coverageSource);
    if(!row.keep&&!saved&&local&&!confirmedSave)continue;
    const keep=row.keep||saved||local&&confirmedSave;await request({action:'finish-coverage',token,keep});pending.delete(token);
   }
  }
 };
}
