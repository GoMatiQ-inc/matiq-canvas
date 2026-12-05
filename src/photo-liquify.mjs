import {clone} from './model.mjs';
import {el,button,svgNode} from './ui.mjs';

// Strokes use original photo coordinates; native replay resolves nested target origins.
export function liquifyWorkspace({root,values,image,state,preview}){
 values.strokes=clone(values.strokes||[]);
 const crop=image.crop||{x:0,y:0,w:image.nativeWidth,h:image.nativeHeight},captured=JSON.stringify(image);
 const view=svgNode('svg',{viewBox:[crop.x,crop.y,crop.w,crop.h].join(' '),role:'group',tabindex:0,'aria-label':'Liquify brush workspace'});
 view.style.cssText='display:block;width:100%;height:300px;touch-action:none;background:#ddd';
 const photo=svgNode('image',{x:crop.x,y:crop.y,width:crop.w,height:crop.h,preserveAspectRatio:'none',href:state.nativePreview?.graph===captured?state.nativePreview.source:image.source}),marks=svgNode('g',{'pointer-events':'none'});
 view.append(photo,marks);const status=el('p'),count=el('p');let stroke=null,last=0,version=0;
 const tools={'forward warp':'forwardWarp',reconstruct:'reconstruct',smooth:'smooth',twirl:'twirlCw','counterclockwise twirl':'twirlCcw',pucker:'pucker',bloat:'bloat','push left':'pushLeft','freeze mask':'freeze', 'thaw mask':'thaw'};
 function draw(){
  marks.replaceChildren();for(const s of [...values.strokes,...(stroke?[stroke]:[])])marks.append(svgNode('polyline',{points:s.points.map(p=>p.slice(0,2).join(',')).join(' '),fill:'none',stroke:s.tool==='freeze'?'#e44':'#16b','stroke-width':Math.max(1,crop.w/500),'stroke-linecap':'round'}));
  count.textContent=values.strokes.length+' recorded strokes · '+values.strokes.reduce((sum,s)=>sum+s.points.length,0)+' points';undo.disabled=!values.strokes.length||!!stroke;clear.disabled=!values.strokes.length||!!stroke;
 }
 function append(x,y,pressure,time){
  const all=[...values.strokes,stroke],points=all.reduce((sum,s)=>sum+s.points.length,0),work=all.reduce((sum,s)=>sum+s.size*s.size*s.points.length/16,0);
  if(points>=8192||work+stroke.size*stroke.size/16>16000000){status.textContent='Stroke budget reached. Use fewer points or a smaller brush.';return false;}
  stroke.points.push([Math.max(crop.x,Math.min(crop.x+crop.w,x)),Math.max(crop.y,Math.min(crop.y+crop.h,y)),pressure,Math.min(250,Math.max(0,time-last))]);last=time;version++;draw();return true;
 }
 function at(e){const p=view.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(view.getScreenCTM().inverse());}
 function held(current){
  if(stroke!==current)return;if(!view.isConnected||!root.closest('dialog')?.open){stroke=null;return;}const now=performance.now();
  if(now-last>=50){const p=stroke.points.at(-1);if(!append(p[0],p[1],p[2],now))return;}
  requestAnimationFrame(()=>held(current));
 }
 view.onpointerdown=e=>{
  if(e.button!==0||stroke)return;e.preventDefault();if(values.strokes.length>=64){status.textContent='Keep at most 64 strokes in one Liquify operation.';return;}
  const size=Number(values.size),pressure=Number(values.pressure),density=Number(values.density),rate=Number(values.rate);if(!Number.isFinite(size)||size<1||size>2000||!Number.isFinite(pressure)||pressure<0||pressure>100||!Number.isFinite(density)||density<0||density>100||!Number.isFinite(rate)||rate<0||rate>100){status.textContent='Choose brush size 1–2000 and pressure, density and rate 0–100.';return;}
  stroke={tool:tools[values.mode],size,pressure,density,rate,points:[]};last=performance.now();const p=at(e);if(!append(p.x,p.y,e.pointerType==='pen'?e.pressure:1,last)){stroke=null;draw();return;}view.setPointerCapture(e.pointerId);view.focus();status.textContent='Stroke recorded in source coordinates. Preview to inspect native pixels.';const current=stroke;requestAnimationFrame(()=>held(current));
 };
 view.onpointermove=e=>{if(!stroke)return;e.preventDefault();const p=at(e);append(p.x,p.y,e.pointerType==='pen'?e.pressure:1,performance.now());};
 view.onpointerup=e=>{if(!stroke)return;e.preventDefault();const p=at(e);append(p.x,p.y,e.pointerType==='pen'&&e.pressure>0?e.pressure:1,performance.now());if(stroke.points.length)values.strokes.push(stroke);stroke=null;if(view.hasPointerCapture(e.pointerId))view.releasePointerCapture(e.pointerId);draw();};
 view.onpointercancel=()=>{stroke=null;version++;draw();};
 view.onkeydown=e=>{if(e.key==='Escape'&&stroke){e.preventDefault();e.stopPropagation();stroke=null;version++;draw();status.textContent='Current stroke canceled.';}};
 const undo=button('Undo Liquify stroke',()=>{values.strokes.pop();version++;draw();status.textContent='Stroke removed. Preview the current strokes again.';}),clear=button('Clear Liquify strokes',()=>{values.strokes=[];version++;photo.setAttribute('href',state.nativePreview?.graph===captured?state.nativePreview.source:image.source);draw();status.textContent='Strokes cleared. Preview again before applying.';});
 const refresh=button('Preview Liquify',async()=>{
  if(stroke)throw Error('Release the brush before previewing Liquify.');if(!values.strokes.length)throw Error('Record a Liquify stroke before previewing.');
  const snapshot=JSON.stringify(values),stamp=version;refresh.disabled=true;status.textContent='Rendering native Liquify preview…';
  try{const result=await preview({label:'Liquify',settings:clone(values)});if(!view.isConnected||!root.closest('dialog')?.open)return;if(stamp!==version||snapshot!==JSON.stringify(values)||captured!==JSON.stringify(image)){status.textContent='Photo or settings changed. Preview the current strokes again.';return;}photo.setAttribute('href','data:'+result.mime+';base64,'+result.base64);marks.replaceChildren();root.querySelector('[role=alert]')?.remove();status.textContent='Native preview ready. Add or update the operation to retain these strokes.';}catch(error){if(status.isConnected)status.textContent=error.message;throw error;}finally{refresh.disabled=false;}
 });
 root.append(el('p','Drag on the photo to deform it. Freeze and thaw strokes affect subsequent strokes in this operation. Pen pressure and time held are retained. Cancel discards dialog changes.'),view,count,undo,clear,refresh,status);draw();return ()=>{if(stroke)throw Error('Release the Liquify brush before applying.');};
}
