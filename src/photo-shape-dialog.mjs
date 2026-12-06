import {effectPatternControls} from './effect-pattern.mjs';
import {fillAppearanceChanges} from './photo-fill.mjs';
import {patternFillChanges,patternFillAsset} from './photo-pattern-fill.mjs';
import {effectGradientStops} from './effect-gradient-stops.mjs';
import {shapeAppearanceDraft,shapeAppearancePatch} from './photo-shape.mjs';
import {$,el,button,input,message,openDialog,closeDialog,actions,validateNumericInputs} from './ui.mjs';
export async function shapeAppearance({read,current,apply,preview,editContents}){
 const root=openDialog('Shape appearance','Loading the retained shape…'),heading=root.firstElementChild,owns=()=>$('#action-dialog').open&&root.firstElementChild===heading&&current();actions(root,button('Cancel',closeDialog));
 const info=await read();if(!owns()){message('Shape appearance canceled. Current edits remain unchanged.');return;}
 if(info.smart){root.append(el('p','Open smart-object contents to edit this transformed shape.'));if(editContents)actions(root,button('Edit contents',()=>{closeDialog();return editContents();}));return;}
 if(info.fillLayer)heading.textContent='Fill appearance';else if(info.patternFill)heading.textContent='Pattern Fill appearance';root.replaceChildren(heading,el('p',info.fillLayer?'Keep preserves retained color precision. Only changed appearance fields are applied; masks stay editable. Replacing a picker color uses the displayed sRGB values.':info.patternFill?'Keep preserves the retained asset. Placement keeps its identity; Local PNG or PAT pattern explicitly replaces it while retaining masks.':'Keep existing paint retains imported gradients and patterns. Gradient replaces the paint using the displayed sRGB stops. Shape geometry stays editable.'));
 let gradientValidators=[];const gradientPanes=el('div',undefined,'field-grid');gradientPanes.style.gridColumn='1/-1';const values=shapeAppearanceDraft(info),grid=el('div',undefined,'field-grid'),controls=new Map(),fields=[
 ['fillMode','Shape fill','select',[['keep','Keep existing'],['solid','Solid color'],['gradient','Gradient'],['customPattern','Local PNG or PAT pattern'],...(values.patterns.length?[['pattern','Retained pattern']]:[]),['none','None']]],
 ['fillColor','Shape fill color','color'],['fillOpacity','Shape fill opacity (%)','number',null,0,100],
 ['strokeMode','Shape stroke paint','select',[['keep','Keep existing'],['solid','Solid color'],['gradient','Gradient'],['customPattern','Local PNG or PAT pattern'],...(values.patterns.length?[['pattern','Retained pattern']]:[]),['none','None']]],
 ['strokeColor','Shape stroke color','color'],['strokePaintOpacity','Shape stroke color opacity (%)','number',null,0,100],
 ['width','Shape stroke width','number',null,0,1000000],['opacity','Shape stroke opacity (%)','number',null,0,100],
 ['align','Shape stroke alignment','select',[['inside','Inside'],['center','Center'],['outside','Outside']]],
 ['cap','Shape stroke cap','select',[['butt','Butt'],['round','Round'],['square','Square']]],
 ['join','Shape stroke join','select',[['miter','Miter'],['round','Round'],['bevel','Bevel']]],
 ['miterLimit','Shape stroke miter limit','number',null,1,500],['dashes','Shape stroke dashes (widths)','text'],['dashOffset','Shape stroke dash offset','number',null,-1000000,1000000]];
 const sync=()=>{for(const [key,control]of controls){control.disabled=key.startsWith('fill')&&key!=='fillMode'?values.fillMode!=='solid':['strokeColor','strokePaintOpacity'].includes(key)?values.strokeMode!=='solid':!['fillMode','strokeMode'].includes(key)&&(values.strokeMode==='none'||!info.stroke&&values.strokeMode==='keep');}};

 function drawGradients(){
  gradientPanes.replaceChildren();gradientValidators=[];
  for(const side of ['fill','stroke'])if(values[side+'Mode']==='customPattern'){
   const paint=values[side+'CustomPattern'],prefix=info.patternFill?'Pattern Fill':'Shape '+side,group=el('section',undefined,'field-grid');group.style.gridColumn='1/-1';group.append(el('h3',prefix+' local pattern'));gradientPanes.append(group);gradientValidators.push(effectPatternControls(group,paint,{label:info.patternFill?'Pattern Fill':'shape '+side}));
   for(const [key,label,min,max]of [['scale','scale (%)',1,1000],['angle','angle',-180,180],['phaseX','offset X',-10000000,10000000],['phaseY','offset Y',-10000000,10000000]]){const index=key==='phaseX'?0:key==='phaseY'?1:null,field=input(prefix+' local pattern '+label,index===null?paint[key]:paint.phase[index],value=>{if(index===null)paint[key]=value;else paint.phase[index]=value;},'number'),control=field.querySelector('input');control.min=min;control.max=max;control.step='any';group.append(field);}
   group.append(input(prefix+' local pattern link',String(paint.link),value=>paint.link=value==='true','select',[['true','Linked to layer'],['false','Image origin']]));
  }
  for(const side of ['fill','stroke'])if(values[side+'Mode']==='pattern'){
   const paint=values[side+'Pattern'],prefix='Shape '+side,name=label=>info.patternFill?'Pattern '+label:prefix+' pattern '+label,group=el('section',undefined,'field-grid');group.style.gridColumn='1/-1';group.append(el('h3',prefix+' retained pattern'),el('p','The original pattern asset and identity remain embedded. Offsets are in image pixels.'));
   const patterns=[...new Map(values.patterns.map(p=>[p.id+'|'+p.pattern,p])).values()];
   if(info.patternFill)group.append(el('p','Pattern: '+paint.pattern));else group.append(input(prefix+' pattern source',paint.id+'|'+paint.pattern,value=>{values[side+'Pattern']=structuredClone(patterns.find(p=>p.id+'|'+p.pattern===value));drawGradients();},'select',patterns.map(p=>[p.id+'|'+p.pattern,p.pattern])));
   for(const [key,label,min,max]of [['scale','scale (%)',1,1000],['angle','angle',-180,180],['phaseX','offset X',-10000000,10000000],['phaseY','offset Y',-10000000,10000000]]){
    const index=key==='phaseX'?0:key==='phaseY'?1:null,field=input(name(label),Number((index===null?paint[key]:paint.phase[index]).toPrecision(7)),value=>{if(index===null)paint[key]=value;else paint.phase[index]=value;},'number'),control=field.querySelector('input');control.min=min;control.max=max;control.step='any';group.append(field);
   }
   group.append(input(name('link'),String(paint.link),value=>paint.link=value==='true','select',[['true','Linked to layer'],['false','Image origin']]));gradientPanes.append(group);
  }
  for(const side of ['fill','stroke'])if(values[side+'Mode']==='gradient'){
   const g=values[side+'Gradient'],prefix=info.fillLayer?'Fill':'Shape '+side,group=el('section',undefined,'field-grid');group.style.gridColumn='1/-1';group.append(el('h3',prefix+' gradient'));gradientPanes.append(group);
   for(const [key,label,type,min,max]of [['style','style','select'],['angle','angle','number',-360,360],['scale','scale (%)','number',1,1000],['offsetX','offset X (%)','number',-1000,1000],['offsetY','offset Y (%)','number',-1000,1000],['midpoints','midpoints (%)','text']]){
    const field=input(prefix+' gradient '+label,g[key],value=>g[key]=value,type,type==='select'?['linear','radial','angle','reflected','diamond'].map(v=>[v,v]):undefined);if(type==='number'){const control=field.querySelector('input');control.min=min;control.max=max;control.step='any';}group.append(field);
   }
   for(const key of ['reverse','dither','align'])group.append(input(prefix+' gradient '+key,String(g[key]),value=>g[key]=value==='true','select',[['true','Yes'],['false','No']]));
   group.append(el('p','Midpoints: one value from 5 to 95 per adjacent color pair, or leave blank for defaults.'));
   gradientValidators.push(effectGradientStops(group,g,{prefix,alpha:true,limit:1024}));
  }
 }
 for(const [key,label,type,options,min,max]of fields.filter(f=>info.fillLayer?['fillMode',...(info.fillLayer==='solid'?['fillColor','fillOpacity']:[])].includes(f[0]):!info.patternFill||f[0]==='fillMode')){const field=input(info.fillLayer?({fillMode:'Fill paint',fillColor:'Fill color',fillOpacity:'Fill color opacity (%)'}[key]):info.patternFill?'Pattern paint':label,values[key],value=>{values[key]=value;sync();if(['fillMode','strokeMode'].includes(key))drawGradients();},type,info.fillLayer?[['keep','Keep existing'],[info.fillLayer,info.fillLayer==='solid'?'Solid color':'Gradient']]:info.patternFill?[['keep','Keep existing'],['pattern','Retained pattern'],['customPattern','Local PNG or PAT pattern']]:options),control=field.querySelector('input,select');if(type==='number'){control.step='any';control.min=min;control.max=max;}controls.set(key,control);grid.append(field);}grid.append(gradientPanes);root.append(grid);sync();drawGradients();
 const patch=()=>{validateNumericInputs(grid);for(const validate of gradientValidators)validate();const draft={...values};for(const [key,control]of controls)if(!control.disabled)draft[key]=control.type==='number'?control.valueAsNumber:control.value;return info.fillLayer?fillAppearanceChanges(info,draft):info.patternFill?(draft.fillMode==='keep'?{}:draft.fillMode==='customPattern'?patternFillAsset(draft.fillCustomPattern):patternFillChanges(info,draft.fillPattern)):shapeAppearancePatch(info,draft);};
 let pending=false;const picture=el('img');picture.style.maxWidth='100%';picture.hidden=true;root.append(picture);
 const execute=async commit=>{if(pending)return;if(!owns())throw Error('The shape target changed. Reopen Shape appearance.');const change=patch();if(!Object.keys(change).length){if(commit)closeDialog();return;}pending=true;grid.inert=true;applyButton.disabled=true;previewButton.disabled=true;
  try{if(commit){await apply(change);if($('#action-dialog').open&&root.firstElementChild===heading)closeDialog();}else{const result=await preview(change);if(owns()){picture.src='data:'+result.mime+';base64,'+result.base64;picture.hidden=false;}}}finally{pending=false;grid.inert=false;applyButton.disabled=false;previewButton.disabled=false;}
 };
 const previewButton=button(info.fillLayer?'Preview Fill':info.patternFill?'Preview pattern':'Preview shape',()=>execute(false)),applyButton=button(info.fillLayer?'Apply Fill appearance':info.patternFill?'Apply pattern placement':'Apply shape appearance',()=>execute(true),'primary');actions(root,button('Cancel',closeDialog),previewButton,applyButton);
}
