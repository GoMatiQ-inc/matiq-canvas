import {el,button,input} from './ui.mjs';
// Style dialogs own these drafts; the document changes only when Add/Update applies.
export function effectGradientStops(root,values){
 const pane=el('section');pane.style.gridColumn='1/-1';root.append(pane);values.opacityStops||=[];
 const position=(label,value,change)=>{const field=input(label,value*100,v=>{if(!Number.isFinite(v)||v<0||v>100)throw Error('Set gradient stop position between 0 and 100.');change(v/100);},'number');field.querySelector('input').min=0;field.querySelector('input').max=100;field.querySelector('input').step='any';field.querySelector('input').required=true;return field;};
 const validate=()=>{for(const control of pane.querySelectorAll('input[type=number]'))if(!control.checkValidity())throw Error('Set all effect gradient positions and opacities between 0 and 100.');};
 function draw(){
  pane.replaceChildren();
  if(values.gradientMode==='custom stops'){
   values.stops||=[[0,values.paintColor||'#243d2d'],[1,values.toColor||'#ffffff']];pane.append(el('h3','Color stops'));
   values.stops.forEach((stop,i)=>{const row=el('div',undefined,'field-grid');row.append(position('Effect color stop '+(i+1)+' position',stop[0],v=>stop[0]=v),input('Effect color stop '+(i+1)+' color',stop[1],v=>stop[1]=v,'color'));if(values.stops.length>2)row.append(button('Remove effect color stop '+(i+1),()=>{validate();values.stops.splice(i,1);draw();}));pane.append(row);});
   const add=button('Add effect color stop',()=>{validate();values.stops.push([.5,'#808080']);values.stops.sort((a,b)=>a[0]-b[0]);draw();});add.disabled=values.stops.length>=64;pane.append(add);
  }
  pane.append(el('h3','Opacity stops'));if(!values.opacityStops.length)pane.append(el('p','No opacity stops: the gradient is fully opaque.'));
  values.opacityStops.forEach((stop,i)=>{const row=el('div',undefined,'field-grid');row.append(position('Effect opacity stop '+(i+1)+' position',stop[0],v=>stop[0]=v),input('Effect opacity stop '+(i+1)+' opacity',stop[1],v=>{if(!Number.isFinite(v)||v<0||v>100)throw Error('Set stop opacity between 0 and 100.');stop[1]=v;},'number'));if(values.opacityStops.length>2)row.append(button('Remove effect opacity stop '+(i+1),()=>{validate();values.opacityStops.splice(i,1);draw();}));const opacity=row.querySelectorAll('input')[1];opacity.min=0;opacity.max=100;opacity.step='any';opacity.required=true;pane.append(row);});
  const add=button(values.opacityStops.length?'Add effect opacity stop':'Add effect opacity stops',()=>{validate();values.opacityStops=values.opacityStops.length?[...values.opacityStops,[.5,50]].sort((a,b)=>a[0]-b[0]):[[0,100],[1,100]];draw();});add.disabled=values.opacityStops.length>=64;pane.append(add);if(values.opacityStops.length)pane.append(button('Clear effect opacity stops',()=>{validate();values.opacityStops=[];draw();}));
 }
 draw();return validate;
}
