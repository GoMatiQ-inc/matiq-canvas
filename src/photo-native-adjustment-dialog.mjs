import {nativeAdjustmentSchemas,nativeAdjustmentPatch} from './photo-native-adjustment.mjs';
import {$,el,button,input,openDialog,closeDialog,actions,validateNumericInputs} from './ui.mjs';
export async function retainedAdjustmentDialog({read,current,preview,apply}){
 const root=openDialog('Retained Adjustment','Edit this native Adjustment while retaining its source, masks and layer placement.'),heading=root.firstElementChild,owns=()=>current()&&$('#action-dialog').open&&root.firstElementChild===heading;
 const info=await read();if(!owns())throw Error('The Adjustment target changed. Reopen its parameters before editing.');
 const {kind,params}=info.adjustment||{},schema=nativeAdjustmentSchemas[kind];if(!Object.hasOwn(nativeAdjustmentSchemas,kind))throw Error('This imported Adjustment remains retained; its parameter editor is not connected.');
 root.append(el('h3',info.name+' · '+kind));const draft=structuredClone(params),grid=el('div',undefined,'photo-parameter-grid'),editable=Object.fromEntries(Object.entries(params).filter(([key])=>Object.hasOwn(schema,key)));root.append(grid);
 if(!Object.keys(editable).length){root.append(el('p','This Adjustment has no editable parameters. Its visibility, opacity and masks remain editable in the layer stack.'));actions(root,button('Close',closeDialog));return;}
 nativeAdjustmentPatch(kind,editable);let count=0;
 const label=key=>key.replace(/([A-Z])/g,' $1').replace(/^./,s=>s.toUpperCase()),draw=(value,spec,path,names)=>{
  if(spec.object){for(const [key,item]of Object.entries(value))draw(item,spec.object[key],[...path,key],[...names,label(key)]);return;}
  if(spec.array||spec.tuple){value.forEach((item,index)=>draw(item,spec.array||spec.tuple[index],[...path,index],[...names,String(index+1)]));return;}
  if(++count>4096)throw Error('Keep the retained Adjustment editor within 4096 explicit controls.');
  const change=value=>{let owner=draft;for(const key of path.slice(0,-1))owner=owner[key];owner[path.at(-1)]=spec.boolean?value==='true':value;};
  const field=input(names.join(' · '),spec.boolean?String(value):value,change,spec.boolean||spec.values?'select':spec.color?'color':'number',spec.boolean?[['true','Yes'],['false','No']]:spec.values?.map(v=>[v,v])),control=field.querySelector('input');
  if(control?.type==='number'){control.min=spec.min;control.max=spec.max;control.step=spec.integer?'1':'any';}grid.append(field);
 };
 for(const [key,value]of Object.entries(editable))draw(value,schema[key],[key],[label(key)]);
 const patch=()=>{validateNumericInputs(grid);const changed={};for(const key of Object.keys(editable))if(JSON.stringify(draft[key])!==JSON.stringify(params[key]))changed[key]=draft[key];if(kind==='brightnessContrast'&&Object.hasOwn(changed,'contrast'))changed.legacy=draft.legacy;if(kind==='hueSaturation'&&['hue','saturation'].some(key=>Object.hasOwn(changed,key)))changed.colorize=draft.colorize;if(kind==='levels'&&['inBlack','inWhite'].some(key=>Object.hasOwn(changed,key))){changed.inBlack=draft.inBlack;changed.inWhite=draft.inWhite;}return Object.keys(changed).length?nativeAdjustmentPatch(kind,changed,params):null;};
 const picture=el('img');picture.style.maxWidth='100%';picture.hidden=true;root.append(picture);let pending=false;
 const execute=async commit=>{if(pending)return;if(!owns())throw Error('The retained Adjustment changed. Reopen its parameter editor.');const value=patch();if(!value){if(commit)closeDialog();return;}pending=true;grid.inert=true;previewButton.disabled=true;applyButton.disabled=true;
  try{if(commit){await apply(kind,value);if($('#action-dialog').open&&root.firstElementChild===heading)closeDialog();}else{const result=await preview(kind,value);if(owns()){picture.src='data:'+result.mime+';base64,'+result.base64;picture.hidden=false;}}}finally{pending=false;grid.inert=false;previewButton.disabled=false;applyButton.disabled=false;}
 };
 const previewButton=button('Preview Adjustment',()=>execute(false)),applyButton=button('Apply Adjustment parameters',()=>execute(true),'primary');actions(root,button('Cancel',closeDialog),previewButton,applyButton);
}
