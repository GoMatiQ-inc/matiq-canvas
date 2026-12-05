import {clone} from './model.mjs';
import {el,button,input,svgNode} from './ui.mjs';

export function perspectiveWorkspace({root,values,image,activeImage,state,preview}){
 const crop=image.crop||{x:0,y:0,w:image.nativeWidth,h:image.nativeHeight},captured=JSON.stringify(image),quad=[[crop.x,crop.y],[crop.x+crop.w,crop.y],[crop.x+crop.w,crop.y+crop.h],[crop.x,crop.y+crop.h]];
 values.planes=clone(values.planes?.length?values.planes:[{src:quad,dst:quad}]);
 let plane=0,corner=0,mode='warp',drag=null,version=0;
 const view=svgNode('svg',{viewBox:[crop.x-crop.w*.15,crop.y-crop.h*.15,crop.w*1.3,crop.h*1.3].join(' '),role:'group',tabindex:0,'aria-label':'Perspective Warp planes'});
 view.style.cssText='display:block;width:100%;height:300px;touch-action:none;background:#ddd';
 const photo=svgNode('image',{x:crop.x,y:crop.y,width:crop.w,height:crop.h,preserveAspectRatio:'none',href:state.nativePreview?.graph===captured?state.nativePreview.source:image.source}),marks=svgNode('g');
 view.append(photo,marks);const status=el('p');
 const pick=input('Perspective plane','0',v=>{plane=Number(v);draw();},'select',[]),stage=input('Plane editing mode',mode,v=>{mode=v;draw();},'select',[['layout','Layout source corners'],['warp','Warp linked destinations']]),point=input('Plane corner','0',v=>{corner=Number(v);draw();},'select',[['0','Top left'],['1','Top right'],['2','Bottom right'],['3','Bottom left']]);
 const axis=(label,i)=>input(label,0,v=>{const p=[...selected()];p[i]=v;move(p);draw();},'number'),x=axis('Plane corner X',0),y=axis('Plane corner Y',1);
 function selected(){return values.planes[plane][mode==='layout'?'src':'dst'][corner];}
 function validate(){
  if(drag)throw Error('Release the plane corner before applying Perspective Warp.');
  if(activeImage()!==image)throw Error('The photo changed. Reopen Perspective Warp before applying.');
  if(!values.planes.length||values.planes.length>16||values.planes.some(p=>['src','dst'].some(k=>p[k].length!==4||p[k].some(c=>c.length!==2||c.some(v=>!Number.isFinite(v)||Math.abs(v)>1048574)))))throw Error('Keep 1–16 planes with finite corners within ±1048574 pixels.');
 }
 function move(to){
  if(to.some(v=>!Number.isFinite(v)||Math.abs(v)>1048574))throw Error('Keep finite plane corners within ±1048574 pixels.');
  const groups=[];values.planes.forEach((p,pi)=>p.src.forEach((c,ci)=>{const group=groups.find(g=>c.every((v,i)=>Math.abs(v-values.planes[g[0][0]].src[g[0][1]][i])<=.5));if(group)group.push([pi,ci]);else groups.push([[pi,ci]]);}));
  const linked=groups.find(g=>g.some(([pi,ci])=>pi===plane&&ci===corner));
  for(const [pi,ci]of linked){values.planes[pi].dst[ci]=[...to];if(mode==='layout')values.planes[pi].src[ci]=[...to];}
  version++;
 }
 function draw(){
  marks.replaceChildren();const select=pick.querySelector('select');select.replaceChildren();values.planes.forEach((_,i)=>{const o=el('option','Plane '+(i+1));o.value=String(i);select.append(o);});select.value=String(plane);point.querySelector('select').value=String(corner);
  x.querySelector('input').value=selected()[0];y.querySelector('input').value=selected()[1];
  values.planes.forEach((p,pi)=>{
   const points=p[mode==='layout'?'src':'dst'];marks.append(svgNode('polygon',{points:points.map(p=>p.join(',')).join(' '),fill:'transparent',stroke:pi===plane?'#2765bd':'#555','stroke-width':Math.max(.5,crop.w/400)}));
   points.forEach((p,ci)=>{const c=svgNode('circle',{cx:p[0],cy:p[1],r:Math.max(1,crop.w/70),fill:pi===plane&&ci===corner?'#2765bd':'#fff',stroke:'#2765bd',tabindex:0,role:'button','aria-label':'Plane '+(pi+1)+' corner '+(ci+1),'data-plane':pi,'data-corner':ci});
    c.onpointerdown=e=>{if(e.button!==0||drag)return;e.preventDefault();plane=pi;corner=ci;drag={pointer:e.pointerId,before:clone(values.planes)};view.setPointerCapture(e.pointerId);view.focus();draw();};
    c.onkeydown=e=>{const d={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];if(d){e.preventDefault();plane=pi;corner=ci;move(p.map((v,i)=>v+d[i]*(e.shiftKey?10:1)));draw();view.querySelector('[data-plane="'+plane+'"][data-corner="'+corner+'"]').focus();}};
    marks.append(c);
   });
  });remove.disabled=values.planes.length===1;splitV.disabled=splitH.disabled=values.planes.length>=16;
 }
 function at(e){const p=view.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(view.getScreenCTM().inverse());}
 function finish(cancel){if(!drag)return;const current=drag;if(cancel){values.planes=current.before;version++;}drag=null;if(view.hasPointerCapture(current.pointer))view.releasePointerCapture(current.pointer);draw();}
 view.onpointermove=e=>{if(!drag)return;e.preventDefault();const p=at(e);move([Math.max(-1048574,Math.min(1048574,p.x)),Math.max(-1048574,Math.min(1048574,p.y))]);draw();};
 view.onpointerup=e=>{if(drag){e.preventDefault();finish(false);}};
 view.onpointercancel=()=>finish(true);view.onkeydown=e=>{if(e.key==='Escape'&&drag){e.preventDefault();e.stopPropagation();finish(true);status.textContent='Corner drag canceled.';}};
 const split=vertical=>{validate();if(values.planes.length>=16)throw Error('Keep at most 16 Perspective Warp planes.');const p=values.planes[plane],parts=[{},{}],mid=(a,b)=>a.map((v,i)=>(v+b[i])/2);for(const k of ['src','dst']){const q=p[k],a=vertical?mid(q[0],q[1]):mid(q[0],q[3]),b=vertical?mid(q[3],q[2]):mid(q[1],q[2]);parts[0][k]=vertical?[q[0],a,b,q[3]]:[q[0],q[1],b,a];parts[1][k]=vertical?[a,q[1],q[2],b]:[a,b,q[2],q[3]];}values.planes.splice(plane,1,...clone(parts));version++;draw();};
 const splitV=button('Split plane vertically',()=>split(true)),splitH=button('Split plane horizontally',()=>split(false)),remove=button('Remove selected plane',()=>{validate();if(values.planes.length===1)return;values.planes.splice(plane,1);plane=Math.min(plane,values.planes.length-1);version++;draw();}),reset=button('Reset plane destinations',()=>{validate();for(const p of values.planes)p.dst=clone(p.src);version++;photo.setAttribute('href',state.nativePreview?.graph===captured?state.nativePreview.source:image.source);draw();});
 const refresh=button('Preview Perspective Warp',async()=>{
  validate();const snapshot=JSON.stringify(values),stamp=version;refresh.disabled=true;status.textContent='Rendering native Perspective Warp preview…';
  try{const result=await preview({label:'Perspective warp',settings:clone(values)});if(!view.isConnected||!root.closest('dialog')?.open)return;if(stamp!==version||snapshot!==JSON.stringify(values)||captured!==JSON.stringify(image)){status.textContent='Photo or settings changed. Preview the current planes again.';return;}photo.setAttribute('href','data:'+result.mime+';base64,'+result.base64);status.textContent='Native preview ready. Apply to retain these editable planes.';}catch(error){if(status.isConnected)status.textContent=error.message;throw error;}finally{refresh.disabled=false;}
 });
 root.append(el('p','Split planes to create linked edges. Layout moves source corners and resets their destinations; Warp moves linked destinations together. Drag, use arrow keys or enter exact coordinates. Cancel discards dialog changes.'),stage,pick,point,x,y,view,splitV,splitH,remove,reset,refresh,status);draw();return validate;
}
