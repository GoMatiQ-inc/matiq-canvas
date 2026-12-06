export const $ = selector => document.querySelector(selector);
export function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
export function message(text,error=false){$('#status').textContent=text;$('#status').classList.toggle('error',error);$('#status').setAttribute('role',error?'alert':'status');}
export async function run(action){try{if($('#status')?.classList.contains('error'))message('');return await action();}catch(error){message(error.message,true);if($('#action-dialog').open){let alert=$('#dialog-content [role=alert]');if(!alert){alert=el('p');alert.setAttribute('role','alert');$('#dialog-content').append(alert);}alert.textContent=error.message;}}}
export function button(text,action,cls){const b=el('button',text,cls);b.type='button';b.onclick=()=>run(action);return b;}
export function input(label,value,change,type='text',options){const wrap=el('label',label);const control=el(type==='textarea'?'textarea':type==='select'?'select':'input');if(type==='select')for(const [v,t] of options){const o=el('option',t);o.value=v;control.append(o);}else if(type!=='textarea')control.type=type;control.value=value??'';control.setAttribute('aria-label',label);control.onchange=()=>run(()=>change(type==='number'||type==='range'?Number(control.value):control.value));wrap.append(control);return wrap;}
export function openDialog(title,body=''){const content=$('#dialog-content');content.className='';content.replaceChildren(el('h2',title));if(body)content.append(el('p',body));if(!$('#action-dialog').open)$('#action-dialog').showModal();return content;}
export const closeDialog=()=>$('#action-dialog').close();
export function actions(parent,...buttons){const row=el('div',undefined,'dialog-actions');row.append(...buttons);parent.append(row);}
export function svgNode(tag,attrs={}){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;}

export function validateNumericInputs(root){
 for(const control of root.querySelectorAll('input[type="number"]')){
  if(control.disabled||control.closest('[hidden]'))continue;
  const name=control.getAttribute('aria-label')||'this numeric field',value=control.valueAsNumber;
  if(!control.value.trim()||!Number.isFinite(value))throw Error('Enter a finite value for '+name+'.');
  const min=control.min===''?-Infinity:Number(control.min),max=control.max===''?Infinity:Number(control.max);
  if(value<min||value>max)throw Error(Number.isFinite(min)&&Number.isFinite(max)?'Set '+name+' between '+min+' and '+max+'.':Number.isFinite(min)?'Set '+name+' to at least '+min+'.':'Set '+name+' to at most '+max+'.');
 }
}
