import {getExtraProps} from '../vendor/doory/frontend/src/editor/engine/serialization';
import {attachNativeHitAreas} from './native-hit-areas.mjs';
import {attachNativeTextPointer} from './native-text-pointer.mjs';
import {attachNativeTextEditing} from './native-text-editing.mjs';
import {bridge} from './local-adapter';
import {prepareViewportScene} from './native-design';
const states=new WeakMap<any,any>();
export const nativeViewportState=(engine:any)=>states.get(engine)||{phase:'idle'};
export function attachNativeViewport(engine:any){
 const id=crypto.randomUUID(),bindings=new Map<any,()=>void>(),hitAreas=new Map<any,ReturnType<typeof attachNativeHitAreas>>(),editors=new Map<any,ReturnType<typeof attachNativeTextEditing>>();let stopped=false,enabled=false,wasVisible=false,pending=false,running=false,controller:AbortController|null=null,lastKey='',lastView:any=null,revision=0;
 const section=document.querySelector('#page-editor'),notice=document.createElement('p');notice.className='native-preview-notice';notice.setAttribute('role','alert');notice.hidden=true;section?.prepend(notice);
 const state=(value:any)=>{const next={...nativeViewportState(engine),...value};states.set(engine,next);if(next.phase==='unavailable'){notice.setAttribute('role','alert');notice.textContent='Native preview unavailable: '+next.error+'. The editor is showing its preview renderer.';notice.hidden=false;}else if(next.pointerError){notice.setAttribute('role','alert');notice.textContent=next.pointerError;notice.hidden=false;}else if(next.textEditing?.phase==='unavailable'){notice.setAttribute('role','alert');notice.textContent='Native text editing unavailable: '+next.textEditing.error;notice.hidden=false;}else if(next.phase==='ready'||next.phase==='idle')notice.hidden=true;};
 const visible=()=>!document.querySelector<HTMLElement>('#page-editor')?.hidden;
 const snapshot=()=>{const doc=engine.getDocument(),page=doc.pages.find((p:any)=>p.id===engine.state.activePageId),view=engine.activeView();if(!page||!view||view.isDisposed()||engine.state.loadingPages.includes(page.id))return null;const live=view.serialize(page);return {doc,page:live,view,editingProjection:false,key:JSON.stringify([doc.width,doc.height,live])};};
 const frameFor=(view:any)=>{const current=nativeViewportState(engine);return !pending&&current.phase==='ready'&&lastView===view&&current.textToken?{id,token:current.textToken,targets:current.textTargets}:null;};
 function schedule(){
  if(stopped||!enabled)return;pending=true;const shown=visible();if(shown&&!wasVisible)lastKey='';wasVisible=shown;
  for(const view of engine.allViews())if(!bindings.has(view)){const hits=attachNativeHitAreas(view.canvas,(object:any)=>object.toObject(getExtraProps()));hitAreas.set(view,hits);const editing=attachNativeTextEditing(view.canvas,{active:()=>!stopped&&enabled&&visible()&&engine.activeView()===view&&!view.isDisposed(),frame:()=>frameFor(view),request:(value:any)=>bridge.request('design-text-geometry',value),notify:(value:any)=>state({textEditing:value,...(value.phase==='ready'?{pointerError:null}:{})})});editors.set(view,editing);const pointer=attachNativeTextPointer(view.canvas,{active:()=>!stopped&&enabled&&visible()&&engine.activeView()===view&&!view.isDisposed(),frame:()=>frameFor(view),request:(value:any)=>bridge.request('design-text-hit',value),notify:(error:string|null)=>state({pointerError:error})});const events=['object:moving','object:scaling','object:rotating','object:skewing','object:resizing','text:changed','text:editing:entered','text:editing:exited'];for(const event of events)view.canvas.on(event,schedule);bindings.set(view,()=>{for(const event of events)view.canvas.off(event,schedule);pointer.dispose();editing.dispose();editors.delete(view);hits.dispose();hitAreas.delete(view);});}
  for(const [view,off]of bindings)if(view.isDisposed()){off();bindings.delete(view);}
  for(const editor of editors.values())editor.sync();
  if(!visible()){controller?.abort();for(const editor of editors.values())editor.invalidate();return;}if(!running)void flush();
 }
 async function flush(){
  running=true;
  try{while(pending&&!stopped){
   pending=false;if(!visible())break;const captured=snapshot();if(!captured)break;if(captured.key===lastKey&&captured.view===lastView){if(nativeViewportState(engine).editingProjection!==captured.editingProjection)state({editingProjection:captured.editingProjection});editors.get(captured.view)?.sync();continue;}
   const token=++revision,operationToken=crypto.randomUUID(),abort=new AbortController();controller=abort;hitAreas.get(captured.view)?.invalidate();editors.get(captured.view)?.invalidate();state({phase:'rendering',revision:token,error:null,editingProjection:captured.editingProjection});let cancellation=Promise.resolve(),cancelError:unknown;
   const cancel=()=>{cancellation=bridge.request('design-cancel',{id,operationToken}).catch(error=>{cancelError=error;});};abort.signal.addEventListener('abort',cancel,{once:true});
   try{
    const scene=await prepareViewportScene(engine,captured.doc,captured.page,abort.signal);abort.signal.throwIfAborted();if(stopped)break;
    const frame=await bridge.request('design-preview',{id,scene,operationToken});abort.signal.throwIfAborted();const image=new Image();image.src='data:'+frame.mime+';base64,'+frame.base64;await image.decode();abort.signal.throwIfAborted();
    const current=snapshot();if(stopped||!visible())break;if(!current||current.key!==captured.key||current.view!==captured.view){lastKey='';pending=true;continue;}
    if(scene.objects.some((o:any)=>o.hitIds?.length)&&!Array.isArray(frame.hitBounds))throw Error('Restore the current native text hit response before selecting deformed text.');if(scene.objects.some((o:any)=>o.textId)&&(!Array.isArray(frame.textTargets)||typeof frame.textToken!=='string'))throw Error('Restore the current native text pointer response before editing deformed text.');hitAreas.get(captured.view)?.set(frame.hitBounds||[]);captured.view.setNativeFrame(image);lastKey=captured.key;lastView=captured.view;state({phase:'ready',revision:token,key:captured.key,error:null,width:frame.width,height:frame.height,rendering:frame.rendering,retained:frame.retained,previewId:id,textToken:frame.textToken,textTargets:frame.textTargets,source:image.src});editors.get(captured.view)?.sync();
   }catch(error){
    if(!abort.signal.aborted&&!stopped&&visible()){const current=snapshot();if(!current||current.key!==captured.key||current.view!==captured.view){lastKey='';pending=true;continue;}hitAreas.get(captured.view)?.clear();captured.view.setNativeFrame(null);lastKey=captured.key;lastView=captured.view;state({phase:'unavailable',revision:token,key:captured.key,error:(error as Error).message});window.postMessage({type:'canvas-native-preview-error',message:'Native preview unavailable: '+(error as Error).message},location.protocol==='file:'?'*':location.origin);}
   }finally{abort.signal.removeEventListener('abort',cancel);await cancellation;if(cancelError&&!stopped)state({phase:'unavailable',error:'Native preview cancellation failed: '+String(cancelError)});if(controller===abort)controller=null;}
  }}finally{running=false;if(stopped)await close();else if(pending&&visible())void flush();}
 }
 async function close(){
  if(!enabled)return;try{await bridge.request('design-preview-close',{id});}catch(error){state({phase:'unavailable',error:'Native preview cleanup failed: '+(error as Error).message});}
 }
 const unsubscribe=engine.store.subscribe(schedule),observer=new MutationObserver(schedule);if(section)observer.observe(section,{attributes:true,attributeFilter:['hidden']});
 void bridge.request('context').then(context=>{if(!stopped&&!context.simulated){enabled=true;schedule();}}).catch(error=>state({phase:'unavailable',error:error.message}));
 return ()=>{stopped=true;pending=false;controller?.abort();unsubscribe();observer.disconnect();notice.remove();for(const [view,off]of bindings){off();view.setNativeFrame(null);}bindings.clear();if(!running)void close();};
}
