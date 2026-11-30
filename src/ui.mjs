export const $ = selector => document.querySelector(selector);
export function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
export function message(text,error=false){$('#status').textContent=text;$('#status').classList.toggle('error',error);}
export async function run(action){try{return await action();}catch(error){message(error.message,true);}}
export function button(text,action,cls){const b=el('button',text,cls);b.type='button';b.onclick=()=>run(action);return b;}
export function input(label,value,change,type='text',options){const wrap=el('label',label);const control=el(type==='textarea'?'textarea':type==='select'?'select':'input');if(type==='select')for(const [v,t] of options){const o=el('option',t);o.value=v;control.append(o);}else if(type!=='textarea')control.type=type;control.value=value??'';control.setAttribute('aria-label',label);control.onchange=()=>run(()=>change(type==='number'||type==='range'?Number(control.value):control.value));wrap.append(control);return wrap;}
export function openDialog(title,body=''){const content=$('#dialog-content');content.className='';content.replaceChildren(el('h2',title));if(body)content.append(el('p',body));if(!$('#action-dialog').open)$('#action-dialog').showModal();return content;}
export const closeDialog=()=>$('#action-dialog').close();
export function actions(parent,...buttons){const row=el('div',undefined,'dialog-actions');row.append(...buttons);parent.append(row);}
export function svgNode(tag,attrs={}){const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;}
