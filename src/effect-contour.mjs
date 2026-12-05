import {contourCurve,identityContour} from './photo-contour.mjs';
import {el,button,input,svgNode,run} from './ui.mjs';
let presetData;
const presets=()=>presetData??=fetch(new URL('./native/style-contours.json',import.meta.url)).then(r=>{if(!r.ok)throw Error('Reload Canvas: contour preset data is missing.');return r.json();}).catch(error=>{presetData=null;throw error;});
export function effectContourControls(root,values,key,{simulated=false,redraw}={}){
 const prefix=key==='glossContour'?'Gloss contour':key==='bevelContour'?'Bevel contour':'Effect contour',dataKey=key+'Curve',pane=el('section');pane.style.gridColumn='1/-1';root.append(pane);
 const alive=()=>pane.isConnected&&pane.closest('dialog')?.open;
 if(values[key]!=='Custom'){
  pane.append(button('Edit '+prefix.toLowerCase()+' as custom',async()=>{const name=values[key],data=await presets();if(!alive()||values[key]!==name)return;values[dataKey]=contourCurve({...data.presets[name],name:name+' custom'});values[key]='Custom';redraw();}));
  return ()=>{};
 }
 values[dataKey]||=identityContour();let curve=values[dataKey]=contourCurve(values[dataKey]),selected=0,drag=null,samples=null,ready=false,version=0,timer,busy=false,queued=false;
 const svg=svgNode('svg',{viewBox:'0 0 100 100',role:'group',tabindex:0,'aria-label':prefix+' editor'});svg.style.cssText='width:100%;height:250px;touch-action:none;background:#f7f7f4';
 const status=el('p'),validateInputs=()=>{for(const control of pane.querySelectorAll('input'))if(!control.checkValidity())throw Error(control.validationMessage||'Restore valid contour inputs.');contourCurve(curve);};
 const setCurve=value=>{curve=values[dataKey]=contourCurve(value);version++;samples=null;ready=false;draw();schedule();};
 const name=input(prefix+' name',curve.name,v=>{const candidate={...curve,name:v};try{nameControl.setCustomValidity('');setCurve(candidate);}catch(error){nameControl.setCustomValidity(error.message);throw error;}}),nameControl=name.querySelector('input');nameControl.required=true;nameControl.maxLength=80;
 const pick=input(prefix+' selected point','0',v=>{try{validateInputs();selected=Number(v);draw();}catch(error){pick.querySelector('select').value=String(selected);throw error;}},'select',[]);
 function numeric(label,axis){
  const wrap=input(label,0,v=>{const next=structuredClone(curve);next.points[selected][axis]=v/100;try{control.setCustomValidity('');setCurve(next);}catch(error){control.setCustomValidity(error.message);throw error;}},'number'),control=wrap.querySelector('input');control.min=0;control.max=100;control.step='any';control.required=true;return {wrap,control};
 }
 const x=numeric(prefix+' point input',0),y=numeric(prefix+' point output',1),corner=input(prefix+' point corner',false,()=>{},'checkbox'),cornerControl=corner.querySelector('input');cornerControl.onchange=()=>run(()=>{try{validateInputs();const next=structuredClone(curve);next.corners[selected]=cornerControl.checked;setCurve(next);}catch(error){cornerControl.checked=curve.corners[selected];throw error;}});
 function draw(sync=true){
  const focused=svg.querySelector(':focus')?.dataset.contourPoint;svg.replaceChildren();for(let n=0;n<=100;n+=25)svg.append(svgNode('path',{d:'M'+n+' 0V100M0 '+n+'H100',stroke:'#ddd','stroke-width':.3}));
  svg.append(svgNode('polyline',{points:curve.points.map(([a,b])=>[a*100,100-b*100].join(',')).join(' '),fill:'none',stroke:'#aaa','stroke-width':.5,'stroke-dasharray':'1 1'}));
  if(samples)svg.append(svgNode('polyline',{points:samples.map(([a,b])=>[a*100,100-b*100].join(',')).join(' '),fill:'none',stroke:'#245b9d','stroke-width':.8,'data-native-contour':'true'}));
  curve.points.forEach(([a,b],i)=>{const node=svgNode('circle',{cx:a*100,cy:100-b*100,r:1.7,fill:i===selected?'#245b9d':'white',stroke:'#245b9d',tabindex:0,role:'button','aria-label':prefix+' point '+(i+1),'data-contour-point':i});node.onkeydown=e=>run(()=>{const delta={ArrowLeft:[-.01,0],ArrowRight:[.01,0],ArrowUp:[0,.01],ArrowDown:[0,-.01]}[e.key];if(!delta)return;e.preventDefault();validateInputs();selected=i;move(a+delta[0]*(e.shiftKey?10:1),b+delta[1]*(e.shiftKey?10:1));svg.querySelector('[data-contour-point="'+i+'"]').focus();});svg.append(node);});
  if(drag)svg.focus();else if(focused!==undefined)svg.querySelector('[data-contour-point=\"'+focused+'\"]').focus();if(!sync)return;
  const select=pick.querySelector('select');select.replaceChildren(...curve.points.map((_,i)=>{const o=el('option','Point '+(i+1));o.value=String(i);return o;}));select.value=String(selected);if(!nameControl.validity.customError)nameControl.value=curve.name;if(!x.control.validity.customError)x.control.value=curve.points[selected][0]*100;if(!y.control.validity.customError)y.control.value=curve.points[selected][1]*100;cornerControl.checked=curve.corners[selected];add.disabled=curve.points.length>=16;remove.disabled=curve.points.length<=2;
 }
 function move(a,b){const lo=selected?curve.points[selected-1][0]+.00002:0,hi=selected+1<curve.points.length?curve.points[selected+1][0]-.00002:1,next=structuredClone(curve);next.points[selected]=[Math.max(lo,Math.min(hi,a)),Math.max(0,Math.min(1,b))];setCurve(next);}
 function position(e){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const at=p.matrixTransform(svg.getScreenCTM().inverse());return [at.x/100,1-at.y/100];}
 svg.onpointerdown=e=>run(()=>{if(e.button!==0||drag)return;e.preventDefault();validateInputs();const hit=e.target.dataset.contourPoint;if(hit===undefined)return;selected=Number(hit);drag={curve:structuredClone(curve),pointer:e.pointerId};svg.setPointerCapture(e.pointerId);draw();});
 svg.onpointermove=e=>run(()=>{if(!drag||!alive())return;e.preventDefault();move(...position(e));});
 svg.onpointerup=e=>{if(!drag)return;drag=null;if(svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);svg.querySelector('[data-contour-point=\"'+selected+'\"]').focus();};
 const cancel=()=>{if(!drag)return;const before=drag;drag=null;setCurve(before.curve);if(svg.hasPointerCapture(before.pointer))svg.releasePointerCapture(before.pointer);};
 svg.onpointercancel=cancel;svg.onlostpointercapture=cancel;svg.onkeydown=e=>{if(e.key==='Escape'&&drag){e.preventDefault();e.stopPropagation();cancel();}};
 function schedule(){if(timer)clearTimeout(timer);if(simulated){status.textContent='Prototype control points: native curve preview simulated.';ready=true;return;}status.textContent='Updating curve…';timer=setTimeout(()=>run(refresh),80);}
 async function refresh(){
  if(!alive())return;if(busy){queued=true;return;}busy=true;const stamp=version,snapshot=JSON.stringify(curve);
  try{const result=await window.tool.request('photo',{action:'contour-curve',curve:structuredClone(curve)});if(!alive()||stamp!==version||snapshot!==JSON.stringify(curve))return;const points=result.samples;if(!Array.isArray(points)||points.length!==256||points.some((p,i)=>!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0||v>1)||i&&p[0]<=points[i-1][0]))throw Error('Restore the native contour graph before applying.');samples=points;ready=true;status.textContent='Curve ready.';draw(false);}
  catch(error){if(alive()){ready=false;status.textContent=error.message;}throw error;}
  finally{busy=false;if(alive()&&(queued||stamp!==version)){queued=false;schedule();}}
 }
 const add=button('Add '+prefix.toLowerCase()+' point',()=>{validateInputs();if(curve.points.length>=16)throw Error('Keep at most sixteen contour points.');let at=0;for(let i=1;i<curve.points.length-1;i++)if(curve.points[i+1][0]-curve.points[i][0]>curve.points[at+1][0]-curve.points[at][0])at=i;const next=structuredClone(curve),a=next.points[at],b=next.points[at+1];next.points.splice(at+1,0,[(a[0]+b[0])/2,(a[1]+b[1])/2]);next.corners.splice(at+1,0,false);selected=at+1;setCurve(next);});
 const remove=button('Remove '+prefix.toLowerCase()+' point',()=>{validateInputs();if(curve.points.length<=2)throw Error('Keep at least two contour points.');const next=structuredClone(curve);next.points.splice(selected,1);next.corners.splice(selected,1);selected=Math.min(selected,next.points.length-1);setCurve(next);});
 pane.append(el('h3',prefix),el('p','Drag handles or use arrow keys; Shift moves farther. Corner points join straight segments. Up to 16 points keep the curve portable in PSD.'),svg,status,name,pick,x.wrap,y.wrap,corner,add,remove,button('Reset '+prefix.toLowerCase()+' curve',()=>{for(const control of pane.querySelectorAll('input'))control.setCustomValidity('');selected=0;setCurve(identityContour());}));draw();schedule();
 return ()=>{validateInputs();if(drag)throw Error('Finish moving the contour point before applying.');if(!ready)throw Error('Wait for the contour graph to finish updating before applying.');};
}
