import {nativePhotoGraph} from './photo-native-source.mjs';
export const photoGraphActions=new Set(['import-file','import-linked-source','reimport-pdf','redecode-raw','refresh-smart-source','export-graph','prepare-smart-selection','prepare-path','prepare-selection','prepare-retouch','prepare-refinement','capture-original-smart','capture-subtree','capture-lens-depth','capture-history','prepare-inpaint','prepare-fill','inspect-fill','inspect-pattern-fill','inspect-type','inspect-shape','inspect-adjustment','open-smart-contents','save-smart-contents','preview-graph','render-graph']);
export function createPhotoGraphRequest(send){
 const pending=new Map();
 async function request(value,{signal}={}){
  if(!photoGraphActions.has(value.action))return send(value);
  signal?.throwIfAborted();
  if(value.graph?.nativeSource||value.graph?.modelOriginalGraph)value={...value,graph:nativePhotoGraph(value.graph)};
  const token=crypto.randomUUID();let cancellation=Promise.resolve(),cancelError,primary;
  const cancel=()=>{cancellation=send({action:'cancel-graph',operationToken:token}).catch(error=>{cancelError=error;});return cancellation;};
  cancel.failure=()=>cancelError;pending.set(token,cancel);
  try{const running=send({...value,operationToken:token});signal?.addEventListener('abort',cancel,{once:true});if(signal?.aborted)cancel();return await running;}
  catch(error){primary=error;throw error;}
  finally{signal?.removeEventListener('abort',cancel);await cancellation;pending.delete(token);if(cancelError)throw new AggregateError([primary,cancelError].filter(Boolean),'Photo cancellation could not finish. Preserve the image and retry cancellation.');}
 }
 request.cancelAll=()=>pending.size?Promise.all([...pending.values()].map(async cancel=>{const result=await cancel();if(cancel.failure())throw cancel.failure();return result;})):send({action:'recover-graph'}).then(result=>[result]);
 return request;
}
