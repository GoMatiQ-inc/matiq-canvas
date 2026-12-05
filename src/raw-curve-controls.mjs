import {rawCurve,rawCurveKeys,rawSplits} from './photo-raw-curve.mjs';
import {el,button,input,svgNode,run} from './ui.mjs';
export function rawCurveControls(root,values,{simulated=false}={}){
 const pane=el('section');pane.style.gridColumn='1/-1';root.append(pane);
 for(const key of rawCurveKeys)values[key]=rawCurve(values[key]);values.curveSplits=rawSplits(values.curveSplits);
 let key=rawCurveKeys[0],selected=0,drag=null,samples=null,busy=false,version=0,timer,queued=false;
 const alive=()=>pane.isConnected&&pane.closest('dialog')?.open,points=()=>values[key].length?values[key]:[[0,0],[255,255]],status=el('p');
 const validateInputs=()=>{for(const control of pane.querySelectorAll('input'))if(!control.checkValidity())throw Error(control.validationMessage||'Restore valid RAW curve inputs.');for(const channel of rawCurveKeys)rawCurve(values[channel]);rawSplits(values.curveSplits);};
 const splits=el('div',undefined,'photo-parameter-grid');
 for(const [index,label]of ['Shadow / dark split','Dark / light split','Light / highlight split'].entries()){
  const wrap=input(label,values.curveSplits[index],value=>{const next=[...values.curveSplits];next[index]=value;const control=wrap.querySelector('input');try{control.setCustomValidity('');values.curveSplits=rawSplits(next);}catch(error){control.setCustomValidity(error.message);throw error;}},'number'),control=wrap.querySelector('input');control.min=0;control.max=100;control.step='any';control.required=true;splits.append(wrap);
 }
 const svg=svgNode('svg',{viewBox:'0 0 255 255',role:'group',tabindex:0,'aria-label':'RAW point curve'});svg.style.cssText='width:100%;height:250px;touch-action:none;background:#f7f7f4';
 function setPoints(value){values[key]=rawCurve(value);version++;samples=null;draw();schedule();}
 function numeric(label,axis){
  const wrap=input(label,0,value=>{const next=structuredClone(points());next[selected][axis]=value;try{control.setCustomValidity('');setPoints(next);}catch(error){control.setCustomValidity(error.message);throw error;}},'number'),control=wrap.querySelector('input');control.min=0;control.max=255;control.step='any';control.required=true;return {wrap,control};
 }
 const x=numeric('RAW curve input',0),y=numeric('RAW curve output',1),pick=input('RAW selected point','0',value=>{try{validateInputs();selected=Number(value);draw();}catch(error){pick.querySelector('select').value=String(selected);throw error;}},'select',[]);
 const channel=input('RAW curve channel',key,value=>{try{cancel();validateInputs();key=value;selected=0;version++;samples=null;draw();schedule();}catch(error){channel.querySelector('select').value=key;throw error;}},'select',rawCurveKeys.map((key,i)=>[key,['RGB composite','Red','Green','Blue'][i]]));
 function draw(sync=true){
  const focused=svg.querySelector(':focus')?.dataset.rawPoint;svg.replaceChildren();for(let n=0;n<=255;n+=51)svg.append(svgNode('path',{d:'M'+n+' 0V255M0 '+n+'H255',stroke:'#ddd','stroke-width':.7}));
  svg.append(svgNode('polyline',{points:points().map(([a,b])=>a+','+(255-b)).join(' '),fill:'none',stroke:'#aaa','stroke-width':1,'stroke-dasharray':'3 3'}));
  if(samples)svg.append(svgNode('polyline',{points:samples.map((value,i)=>i+','+(255-value*255)).join(' '),fill:'none',stroke:'#245b9d','stroke-width':2,'data-native-raw-curve':'true'}));
  points().forEach(([a,b],i)=>{const node=svgNode('circle',{cx:a,cy:255-b,r:4.5,fill:i===selected?'#245b9d':'white',stroke:'#245b9d',tabindex:0,role:'button','aria-label':'RAW curve point '+(i+1),'data-raw-point':i});node.onkeydown=e=>run(()=>{const delta={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,1],ArrowDown:[0,-1]}[e.key];if(!delta)return;e.preventDefault();validateInputs();selected=i;move(a+delta[0]*(e.shiftKey?10:1),b+delta[1]*(e.shiftKey?10:1));svg.querySelector('[data-raw-point="'+i+'"]').focus();});svg.append(node);});
  if(drag)svg.focus();else if(focused!==undefined)svg.querySelector('[data-raw-point="'+focused+'"]')?.focus();if(!sync)return;
  const select=pick.querySelector('select');select.replaceChildren(...points().map((_,i)=>{const option=el('option','Point '+(i+1));option.value=String(i);return option;}));select.value=String(selected);
  if(!x.control.validity.customError)x.control.value=points()[selected][0];if(!y.control.validity.customError)y.control.value=points()[selected][1];add.disabled=points().length>=16||!points().some((p,i)=>i&&p[0]-points()[i-1][0]>=2);remove.disabled=points().length<=2;
 }
 function move(a,b){const current=points(),lo=selected?current[selected-1][0]+1:0,hi=selected+1<current.length?current[selected+1][0]-1:255,next=structuredClone(current);next[selected]=[Math.max(lo,Math.min(hi,a)),Math.max(0,Math.min(255,b))];setPoints(next);}
 function position(e){const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;const at=p.matrixTransform(svg.getScreenCTM().inverse());return [Math.round(at.x),Math.round(255-at.y)];}
 svg.onpointerdown=e=>run(()=>{if(e.button!==0||drag||e.target.dataset.rawPoint===undefined)return;e.preventDefault();validateInputs();selected=Number(e.target.dataset.rawPoint);drag={points:structuredClone(values[key]),pointer:e.pointerId};svg.setPointerCapture(e.pointerId);draw();});
 svg.onpointermove=e=>run(()=>{if(!drag||!alive())return;e.preventDefault();move(...position(e));});
 svg.onpointerup=e=>{if(!drag)return;drag=null;if(svg.hasPointerCapture(e.pointerId))svg.releasePointerCapture(e.pointerId);svg.querySelector('[data-raw-point="'+selected+'"]')?.focus();};
 function cancel(){if(!drag)return;const before=drag;drag=null;setPoints(before.points);if(svg.hasPointerCapture(before.pointer))svg.releasePointerCapture(before.pointer);}
 svg.onpointercancel=cancel;svg.onlostpointercapture=cancel;svg.onkeydown=e=>{if(e.key==='Escape'&&drag){e.preventDefault();e.stopPropagation();cancel();}};
 function schedule(){clearTimeout(timer);if(simulated){status.textContent='Prototype point controls; native RAW curve sampling is simulated.';return;}status.textContent='Updating RAW curve…';timer=setTimeout(()=>run(refresh),80);}
 async function refresh(){
  if(!alive())return;if(busy){queued=true;return;}busy=true;const stamp=version,current=key,snapshot=JSON.stringify(values[key]);
  try{const result=await window.tool.request('photo',{action:'raw-curve',points:structuredClone(values[key])});if(!alive()||stamp!==version||current!==key||snapshot!==JSON.stringify(values[key]))return;
   if(!Array.isArray(result.samples)||result.samples.length!==256||result.samples.some(v=>!Number.isFinite(v)||v<0||v>1))throw Error('Restore bounded native RAW curve samples before applying.');samples=result.samples;status.textContent='RAW curve ready.';draw(false);
  }catch(error){if(alive()){status.textContent=error.message;}throw error;}finally{busy=false;if(alive()&&(queued||stamp!==version)){queued=false;schedule();}}
 }
 const add=button('Add RAW curve point',()=>{validateInputs();if(add.disabled)return;const next=structuredClone(points());let at=0;for(let i=1;i<next.length-1;i++)if(next[i+1][0]-next[i][0]>next[at+1][0]-next[at][0])at=i;const a=next[at],b=next[at+1],value=Math.round((a[0]+b[0])/2);next.splice(at+1,0,[value,Math.round(a[1]+(b[1]-a[1])*(value-a[0])/(b[0]-a[0]))]);selected=at+1;setPoints(next);});
 const remove=button('Remove RAW curve point',()=>{validateInputs();if(points().length<=2)return;const next=structuredClone(points());next.splice(selected,1);selected=Math.min(selected,next.length-1);setPoints(next);});
 pane.append(splits,el('h3','Point curve'),el('p','Select RGB or a color channel. Drag points or use arrow keys; Shift moves ten levels. Up to 16 points. The blue line uses native RAW interpolation.'),channel,svg,status,pick,x.wrap,y.wrap,add,remove,button('Reset RAW curve',()=>{for(const control of [x.control,y.control])control.setCustomValidity('');selected=0;setPoints([]);}));draw();schedule();
 return ()=>{validateInputs();if(drag)throw Error('Finish moving the RAW curve point before applying.');};
}
