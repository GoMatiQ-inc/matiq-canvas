import {mountSetup} from '../node_modules/@matiq-solutions/shell/setup.mjs';
const $ = selector => document.querySelector(selector);
const context = await window.tool.request('context');
const flow = (command,args={}) => window.tool.request('setup',{command,...args});
const status = (message,error=false) => {$('#status').textContent=message;$('#status').classList.toggle('error',error);};
const run = async action => {try {await action();} catch(error){status(error.message,true);}};
const base = () => ({title:'Everyday green',headline:'Good things.\nSlowly grown.',palette:'green',font:'serif',image:'plant',cutout:false,exposure:0,saturation:100,adjustment:false,mask:[],format:'square',pages:1});
let doc=base(),saved=null,undo=[],redo=[],modelInstalled=false,selection='image',painting=false,dirty=false;
const dialog=$('#action-dialog'),content=$('#dialog-content');
function node(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
function button(text,action,primary=false){const b=node('button',text);b.type='button';if(primary)b.className='primary';b.onclick=()=>run(action);return b;}
function openDialog(title,body){content.replaceChildren(node('h2',title),node('p',body));if(!dialog.open)dialog.showModal();}
function dialogActions(...buttons){const row=node('div');row.className='dialog-actions';row.append(...buttons);content.append(row);}
const closeDialog=()=>dialog.close();
function page(name){
  for(const el of document.querySelectorAll('main>section'))el.hidden=el.id!=='page-'+name;
  for(const b of document.querySelectorAll('.sidebar nav button')){const active=b.dataset.page===name;b.classList.toggle('active',active);b.setAttribute('aria-current',active?'page':'false');}
  if(name==='settings')run(renderSettings);
}
function render(){
  $('#document-name').value=doc.title;$('#design-headline').textContent=doc.headline;
  $('#artboard').className='artboard '+doc.palette+(doc.format==='story'?' story':'')+(doc.font==='sans'?' sans':'');
  $('#image-object').classList.toggle('cutout',doc.cutout);$('#image-object').classList.toggle('painting',painting);
  $('#design-image').src='assets/'+doc.image+'.svg';
  // Visual preview only: production adjustments will use the color-managed engine.
  $('#design-image').style.filter='brightness('+2**(doc.exposure/100)+') saturate('+doc.saturation+'%)';
  $('#exposure').value=doc.exposure;$('#exposure-value').textContent=(doc.exposure/100).toFixed(2);
  $('#saturation').value=doc.saturation;$('#saturation-value').textContent=doc.saturation+'%';
  $('#headline').value=doc.headline;$('#font').value=doc.font;$('#page-color').value=doc.palette;
  $('#page-size').textContent=doc.format==='story'?'1080 × 1920 · sRGB':'1080 × 1080 · sRGB';$('#page-count').textContent=doc.pages;
  $('#adjust-layer').hidden=!doc.adjustment;$('#undo').disabled=!undo.length;$('#redo').disabled=!redo.length;
  dirty=JSON.stringify(doc)!==JSON.stringify(saved);$('#save-state').textContent=dirty?'Unsaved demo edits':'Saved demo · local browser';
  $('#model-state').textContent='Selection model: '+(modelInstalled?'demo installation ready':'not installed');
  $('#paint-mask').classList.toggle('active',painting);$('#canvas-hint').textContent=painting?'Paint on the image to preview a mask stroke.':'Select a layer to edit it.';
  $('#remove-background').textContent=doc.cutout?'Restore background':'Remove background';
  const svg=$('#paint-overlay');svg.replaceChildren();
  for(const point of doc.mask){const c=document.createElementNS('http://www.w3.org/2000/svg','circle');c.setAttribute('cx',point.x);c.setAttribute('cy',point.y);c.setAttribute('r','28');svg.append(c);}
  $('#project-name').textContent=(saved||doc).title;$('#project-meta').textContent=saved?'Saved demo project · .mqcanvas simulated':'Recovery draft available · not saved to a native file';
}
async function change(update){undo.push(structuredClone(doc));redo=[];update(doc);render();await window.tool.request('draft',doc);}
function selectLayer(name){selection=name;for(const b of document.querySelectorAll('[data-select]'))b.classList.toggle('selected',b.dataset.select===name);$('#inspector-title').textContent={headline:'Headline',image:'Product image',mask:'Image mask',adjustment:'Exposure',background:'Background'}[name];$('#inspector-text').hidden=name!=='headline';$('#inspector-image').hidden=['headline','background'].includes(name);$('#inspector-background').hidden=name!=='background';}
async function load(){const state=await window.tool.request('load');doc=state.draft||base();saved=state.saved;modelInstalled=state.modelInstalled;render();selectLayer(selection);}
const definition=await flow('state');
const setup=await mountSetup({name:'Canvas',steps:definition.steps.map(s=>({...s,body:()=>s.body.replaceAll('{app}',context.hostName)})),api:{read:()=>flow('state'),review:(id,value)=>flow('review',{id,value}),check:id=>flow('check',{id}),progress:step=>flow('progress',{step}),complete:()=>flow('complete'),reopen:()=>flow('reopen')},onComplete:async()=>{await load();status('Setup complete. This is an interactive design preview; native operations are simulated.');},onLeave:()=>status('Setup is incomplete. Resume setup to use Canvas.')});
if(setup.isComplete())await load();
for(const b of document.querySelectorAll('.sidebar nav button'))b.onclick=()=>page(b.dataset.page);
$('#open-setup').onclick=()=>run(()=>setup.open());
async function renderSettings(){const s=await flow('state');$('#settings-host').textContent='Host application: '+context.hostName+'. No OS permissions are changed in this preview.';const root=$('#settings-summary');root.replaceChildren();for(const step of definition.steps.filter(s=>s.kind!=='summary')){const section=node('section');section.className='setting-section setting-row';const text=node('div');text.append(node('h2',step.title));const value=s.values[step.id];text.append(node('p',step.kind==='choice'?step.options.find(o=>o[0]===value)?.[1]||'Not configured':value?'Reviewed and verified in this preview':'Incomplete'));section.append(text,button('Review',()=>setup.open()));root.append(section);}}
for(const b of document.querySelectorAll('[data-template]'))b.onclick=()=>run(async()=>{await change(d=>{Object.assign(d,base());if(b.dataset.template==='clay')Object.assign(d,{title:'Objects & stories',headline:'Made\nto stay.',palette:'clay',image:'vase'});if(b.dataset.template==='story')Object.assign(d,{title:'Room to grow',headline:'Room\nto grow.',format:'story',palette:'cream'});});page('editor');status('Template opened. Its text, image and layers remain editable.');});
$('#blank').onclick=()=>run(async()=>{await change(d=>Object.assign(d,base(),{title:'Untitled design',headline:'Your idea.\nYour canvas.',palette:'cream'}));page('editor');});
for(const b of document.querySelectorAll('[data-select]'))b.onclick=()=>selectLayer(b.dataset.select);
$('#headline').oninput=()=>run(()=>change(d=>{d.headline=$('#headline').value;}));
$('#font').onchange=()=>run(()=>change(d=>{d.font=$('#font').value;}));
$('#document-name').onchange=()=>run(()=>change(d=>{d.title=$('#document-name').value.trim()||'Untitled design';}));
$('#page-color').onchange=()=>run(()=>change(d=>{d.palette=$('#page-color').value;}));
for(const id of ['exposure','saturation'])$('#'+id).oninput=()=>run(()=>change(d=>{d[id]=Number($('#'+id).value);d.adjustment=true;}));
$('#add-adjustment').onclick=()=>run(async()=>{await change(d=>{d.adjustment=true;});selectLayer('adjustment');status('Exposure adjustment added above the embedded original.');});
$('#reset-adjustment').onclick=()=>run(()=>change(d=>{d.exposure=0;d.saturation=100;}));
$('#paint-mask').onclick=()=>{painting=!painting;selectLayer('mask');render();status(painting?'Painted mask overlay previews affected areas; production mask processing is simulated.':'Mask paint mode off.');};
$('#clear-mask').onclick=()=>run(()=>change(d=>{d.mask=[];}));
$('#paint-overlay').onpointerdown=event=>{if(!painting)return;const bounds=event.currentTarget.getBoundingClientRect();run(()=>change(d=>d.mask.push({x:Math.round((event.clientX-bounds.left)/bounds.width*500),y:Math.round((event.clientY-bounds.top)/bounds.height*650)})));};
$('#replace-image').onclick=()=>{openDialog('Replace image','Choose an original demo asset to simulate a local file picker. No personal files are opened or uploaded.');const choices=node('div');choices.className='image-options';for(const [image,label] of [['plant','Houseplant'],['vase','Ceramic vase']]){const b=button(label,async()=>{await change(d=>{d.image=image;d.cutout=false;});closeDialog();status('Image replaced. Its embedded source stays available for reversible edits.');});const img=node('img');img.src='assets/'+image+'.svg';img.alt='';b.prepend(img);choices.append(b);}content.append(choices);dialogActions(button('Cancel',closeDialog));};
$('#remove-background').onclick=()=>run(async()=>{
  if(doc.cutout){await change(d=>{d.cutout=false;});return;}
  if(!modelInstalled){openDialog('Optional local selection','Background selection needs a local model. Installation is your choice; manual masks remain available. This preview simulates a model download and never fetches weights.');content.append(node('p','Preview candidate: SAM 2.1 Tiny · Apache-2.0 · estimated 150 MB. Final artifact size and conversion require qualification.'));const s=await flow('state');dialogActions(button('Use manual mask',()=>{closeDialog();painting=true;selectLayer('mask');render();}),button(s.values.privacy==='offline'?'Simulate local model import':'Simulate install',async()=>{await window.tool.request('install-model',{consent:true});modelInstalled=true;await change(d=>{d.cutout=true;});closeDialog();status('Demo mask applied. No model was downloaded; the original image is untouched.');},true));return;}
  await change(d=>{d.cutout=true;});status('Demo background mask applied. Native inference is simulated.');
});
$('#undo').onclick=()=>run(async()=>{if(!undo.length)return;redo.push(structuredClone(doc));doc=undo.pop();render();await window.tool.request('draft',doc);});
$('#redo').onclick=()=>run(async()=>{if(!redo.length)return;undo.push(structuredClone(doc));doc=redo.pop();render();await window.tool.request('draft',doc);});
async function save(){await window.tool.request('save',doc);saved=structuredClone(doc);render();status('Demo project saved in this browser. No native .mqcanvas file was written.');}
$('#save').onclick=()=>run(save);
$('#resize').onclick=()=>{openDialog('Resize to another format','Create a new story variant while keeping the original square page. The preview reflows the same editable text and image.');dialogActions(button('Cancel',closeDialog),button('Create story · 1080 × 1920',async()=>{await change(d=>{d.format='story';d.pages=2;});closeDialog();status('Story variant created. The original square page is preserved in the preview.');},true),button('View square page',async()=>{await change(d=>{d.format='square';});closeDialog();}));};
$('#export').onclick=async()=>{openDialog('Export design','Choose an output. This preview demonstrates settings and validation, not a production encoder.');const label=node('label','Format'),select=node('select');select.id='export-format';select.setAttribute('aria-label','Export format');for(const [v,t] of [['png','PNG · screen, transparent pixels preserved'],['pdf','Print PDF/X-4 · CMYK, bleed and crop marks']]){const o=node('option',t);o.value=v;select.append(o);}content.append(label,select,node('p','Print preset: 3 mm bleed · crop marks · embedded output profile. Independent PDF/X-4 validation is required before a production release.'));dialogActions(button('Cancel',closeDialog),button('Preview export',async()=>{try{const result=await window.tool.request('export',{format:select.value,title:doc.title});content.replaceChildren(node('h2','Export preview ready'),node('p',result.filename),node('p','Simulation complete. No PNG or PDF was generated. Your design and source layers remain editable.'));dialogActions(button('Done',closeDialog,true));status('Export simulated. No production file was created.');}catch(error){let alert=content.querySelector('[role=alert]');if(!alert){alert=node('p');alert.setAttribute('role','alert');content.append(alert);}alert.textContent=error.message;}},true));};
for(const b of document.querySelectorAll('[data-palette]'))b.onclick=()=>run(async()=>{await change(d=>{d.palette=b.dataset.palette;});status('Brand palette applied to the current document.');});
$('#apply-brand').onclick=()=>run(async()=>{await change(d=>{d.font='serif';});status('Brand headline font applied.');});
$('#open-sample').onclick=()=>run(async()=>{const s=await window.tool.request('load');if(!s.saved){status('Save a demo project first, or resume the recovery draft.');return;}doc=s.saved;saved=s.saved;render();page('editor');});
$('#recover').onclick=()=>run(async()=>{await load();page('editor');status('Recovered the current demo draft from this browser.');});
function quitPreview(){openDialog('Close Canvas?','Keep editing, discard the demo changes, or save before closing. A failed save keeps the preview open and preserves the recovery draft.');dialogActions(button('Keep editing',async()=>{await window.tool.request('quit',{action:'keep'});closeDialog();}),button('Discard demo changes',async()=>{await window.tool.request('quit',{action:'discard'});closeDialog();status('Close simulated. No application was exited.');}),button('Save and close',async()=>{try{await window.tool.request('quit',{action:'save',document:doc});saved=structuredClone(doc);render();closeDialog();status('Saved, then closed — simulated. No application was exited.');}catch(error){const p=node('p',error.message);p.setAttribute('role','alert');content.append(p);}},true));}
const scenarios=button('Prototype · scenarios',async()=>{const flags=await window.tool.request('scenario-state');openDialog('Preview scenarios','All native operations are simulated. These controls affect only demo state in this browser.');content.className='prototype-scenario';for(const [id,title] of [['denyStorage','Simulate folder access denied'],['failSave','Simulate a failed save']]){const label=node('label'),check=node('input');check.type='checkbox';check.checked=flags[id];check.setAttribute('aria-label',title);check.onchange=()=>run(async()=>{await window.tool.request('scenario',{id,enabled:check.checked});if(id==='denyStorage'&&check.checked){closeDialog();await setup.open();}});label.append(check,node('span',title));content.append(label);}dialogActions(button('Close',closeDialog),button('Simulate safe restart',()=>location.reload()),button('Preview Quit',()=>{closeDialog();quitPreview();}),button('Review first Open',async()=>{closeDialog();await setup.open();}));});scenarios.className='prototype-controls';document.body.append(scenarios);
page('create');render();selectLayer('image');
