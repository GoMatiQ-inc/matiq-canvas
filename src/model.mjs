// Shared document state for the renderer prototype. Native rendering stays behind the desktop bridge.
export const uid = (prefix='node') => prefix+'-'+crypto.randomUUID().slice(0,8);
export const clone = value => structuredClone(value);
export const fonts = ['Source Serif 4','Source Sans 3','Georgia','Arial'];
export function object(type,props={}) {
  return {id:uid(),type,name:{text:'Text',image:'Image',shape:'Rectangle',path:'Pen path',group:'Group'}[type],x:120,y:140,w:360,h:180,rotation:0,opacity:100,blend:'normal',visible:true,locked:false,...props};
}
export function image(props={}) {return object('image',{name:'Product image',x:475,y:300,w:620,h:690,source:'assets/plant.svg',sourceName:'Original houseplant artwork',cutout:false,crop:null,adjustments:[],pixelLayers:[],mask:[],strokes:[],...props});}
export function makePage(kind='square') {
 const story=kind==='story',clay=kind==='clay';
 return {id:uid('page'),name:story?'Story':'Social post',width:1080,height:story?1920:1080,background:clay?'#e9c6af':'#dde6d5',objects:[object('text',{name:'Brand label',text:clay?'FORM / STUDIO':'FERN & FORM',x:80,y:80,w:660,h:50,font:'Source Sans 3',size:23,tracking:3,color:'#243d2d'}),image({y:story?630:280,h:story?1080:720,x:story?250:450,w:story?760:640,source:clay?'assets/vase.svg':'assets/plant.svg'}),object('text',{name:'Headline',text:clay?'Made\nto stay.':story?'Room\nto grow.':'Good things.\nSlowly grown.',x:80,y:story?205:200,w:850,h:story?460:260,font:'Source Serif 4',size:112,lineHeight:1.03,color:'#243d2d'}),object('text',{name:'Caption',text:'A little green goes a long way.',x:80,y:story?1740:990,w:820,h:44,font:'Source Sans 3',size:22,color:'#243d2d'}),object('text',{name:'Arrow',text:'↗',x:960,y:story?1740:980,w:65,h:65,font:'Source Sans 3',size:40,color:'#243d2d'})]};
}
export function documentFromTemplate(kind='green') {return {schema:2,id:uid('doc'),title:kind==='clay'?'Objects & stories':kind==='story'?'Room to grow':'Everyday green',brandId:kind==='clay'?'brand-form':'brand-fern',pages:[makePage(kind)],updatedAt:new Date().toISOString()};}
export function migrateDocument(old) {
 if(!old)return documentFromTemplate();if(old.schema===2)return clone(old);
 const doc=documentFromTemplate(old.image==='vase'?'clay':'green');doc.title=old.title||doc.title;
 const p=doc.pages[0],headline=p.objects.find(n=>n.name==='Headline'),img=p.objects.find(n=>n.type==='image');
 headline.text=old.headline||headline.text;headline.font=old.font==='sans'?'Source Sans 3':'Source Serif 4';
 p.background={green:'#dde6d5',clay:'#e9c6af',cream:'#f5f0e6'}[old.palette]||p.background;img.cutout=!!old.cutout;
 if(old.adjustment)img.adjustments.push({id:uid('adjust'),kind:'Exposure',value:old.exposure||0,enabled:true,opacity:100,mask:[]});
 if(old.format==='story'){p.height=1920;p.name='Story';}return doc;
}
export function initialLibrary() {return {brands:[{id:'brand-fern',name:'Fern & Form',description:'Thoughtfully grown. Simply made.',website:'fern.example',colors:[{name:'Fern',value:'#243d2d'},{name:'Sage',value:'#dde6d5'},{name:'Paper',value:'#f5f0e6'},{name:'Clay',value:'#ba7652'}],typography:{heading:{font:'Source Serif 4',size:112},body:{font:'Source Sans 3',size:24},caption:{font:'Source Sans 3',size:20}},logos:[{id:uid('logo'),name:'Fern wordmark',text:'FERN & FORM',variant:'Primary'}],assets:[{id:uid('asset'),name:'Houseplant',source:'assets/plant.svg',kind:'image'}],guidelines:'Use generous space, natural colors and clear type. Preserve logo proportions.'},{id:'brand-form',name:'Form Studio',description:'Objects with a little soul.',website:'form.example',colors:[{name:'Ink',value:'#503422'},{name:'Clay',value:'#e9c6af'},{name:'Cream',value:'#f5f0e6'}],typography:{heading:{font:'Source Serif 4',size:120},body:{font:'Source Sans 3',size:24},caption:{font:'Source Sans 3',size:20}},logos:[{id:uid('logo'),name:'Studio wordmark',text:'FORM / STUDIO',variant:'Primary'}],assets:[{id:uid('asset'),name:'Ceramic vase',source:'assets/vase.svg',kind:'image'}],guidelines:'Warm neutrals and restrained typography.'}],documents:[],templates:[],components:[],folders:['Personal','Brand projects'],assets:[]};}
export function descendants(page,ids) {const result=new Set(ids);let changed=true;while(changed){changed=false;for(const n of page.objects)if(n.parent&&result.has(n.parent)&&!result.has(n.id)){result.add(n.id);changed=true;}}return result;}
export function isLocked(page,node){let current=node;while(current){if(current.locked)return true;current=page.objects.find(n=>n.id===current.parent);}return false;}
export function moveObjects(page,ids,dx,dy){const selected=descendants(page,ids);for(const n of page.objects)if(selected.has(n.id)&&!isLocked(page,n)){n.x+=dx;n.y+=dy;}}
export function bounds(nodes){if(!nodes.length)return null;const x=Math.min(...nodes.map(n=>n.x)),y=Math.min(...nodes.map(n=>n.y));return {x,y,w:Math.max(...nodes.map(n=>n.x+n.w))-x,h:Math.max(...nodes.map(n=>n.y+n.h))-y};}
export function duplicateObjects(page,ids){const chosen=descendants(page,ids),mapping=new Map();for(const n of page.objects)if(chosen.has(n.id))mapping.set(n.id,uid());const added=page.objects.filter(n=>chosen.has(n.id)).map(n=>({...clone(n),id:mapping.get(n.id),parent:mapping.get(n.parent),name:n.name+' copy',x:n.x+24,y:n.y+24}));page.objects.push(...added);return added.filter(n=>!n.parent).map(n=>n.id);}
export function groupObjects(page,ids){const members=page.objects.filter(n=>ids.includes(n.id)&&!isLocked(page,n));if(members.length<2)return null;const g=object('group',{...bounds(members),name:'Group'});for(const n of members)n.parent=g.id;page.objects.push(g);return g.id;}
export function layoutGroup(page,group){
 if(!group.layout||group.layout.direction==='none')return;
 const children=page.objects.filter(n=>n.parent===group.id),padding=group.layout.padding??20,gap=group.layout.gap??16,row=group.layout.direction==='row';
 const main=Math.max(10,((row?group.w:group.h)-2*padding-gap*(children.length-1))/Math.max(1,children.length));
 for(const [i,n]of children.entries()){n.x=group.x+padding+(row?i*(main+gap):0);n.y=group.y+padding+(row?0:i*(main+gap));n.w=row?main:Math.max(10,group.w-2*padding);n.h=row?Math.max(10,group.h-2*padding):main;}
}
export function resizePage(page,width,height,reflow=true){
 const oldW=page.width,oldH=page.height;page.width=width;page.height=height;
 if(reflow)for(const n of page.objects){
  const horizontal=n.constraints?.horizontal||'scale',vertical=n.constraints?.vertical||'scale';
  if(horizontal==='scale'){n.x=n.x/oldW*width;n.w=n.w/oldW*width;if(n.type==='text')n.size*=width/oldW;}
  if(horizontal==='right')n.x+=width-oldW;if(horizontal==='center')n.x+=(width-oldW)/2;if(horizontal==='stretch')n.w=Math.max(10,n.w+width-oldW);
  if(vertical==='scale'){n.y=n.y/oldH*height;n.h=n.h/oldH*height;}
  if(vertical==='bottom')n.y+=height-oldH;if(vertical==='center')n.y+=(height-oldH)/2;if(vertical==='stretch')n.h=Math.max(10,n.h+height-oldH);
 }
 for(const n of page.objects.filter(n=>n.type==='group'))layoutGroup(page,n);
}
export function applyBrand(doc,brand){doc.brandId=brand.id;for(const page of doc.pages){page.background=brand.colors[1]?.value||page.background;for(const n of page.objects){if(n.type==='text'){n.font=(n.name==='Headline'?brand.typography.heading:brand.typography.body).font;n.color=brand.colors[0]?.value||n.color;if(n.name==='Brand label')n.text=brand.logos[0]?.text||brand.name.toUpperCase();}}}}
export function filterFor(node){
 let exposure=0,saturation=100,contrast=100,blur=0,gray=0,hue=0,warm=0;
 for(const a of node.adjustments||[])if(a.enabled){const f=(a.opacity??100)/100,v=a.value*f,settings=a.settings||{};
  if(a.kind==='Exposure')exposure+=v;
  if(a.kind==='Brightness')exposure+=v*.5;
  if(a.kind==='RAW develop'){exposure+=(settings.exposure||0)*100*f;warm+=Math.abs(settings.temperature||0)/150;contrast+=(settings.shadows||0)*.25*f;}
  if(a.kind==='Saturation')saturation+=v;
  if(a.kind==='Vibrance')saturation+=v*.6;
  if(a.kind==='Contrast')contrast+=v;
  if(a.kind==='Levels'){contrast+=(255/Math.max(1,(settings.white??255)-(settings.black??0))-1)*100*f+v;exposure+=((settings.gamma??1)-1)*80*f;}
  if(a.kind==='Curves'){const points=settings.points||[{x:0,y:255},{x:128,y:128},{x:255,y:0}];const mid=points[Math.floor(points.length/2)];exposure+=(128-mid.y)*f+v*.3;}
  if(a.kind==='Gaussian blur')blur+=Math.max(0,v)/10;
  if(a.kind==='Sharpen'||a.kind==='Local contrast')contrast+=v*.5;
  if(a.kind==='Black & white')gray+=f;
  if(a.kind==='Hue / saturation'){hue+=v;saturation+=(settings.saturation||0)*f;}
  if(a.kind==='White balance'){warm+=Math.abs(v)/150;hue+=(v<0?170:0)+(settings.tint||0)*f;}
  if(a.kind==='Color balance'){warm+=Math.abs(v)/180;hue+=(settings.blue||0)*f;}
 }
 return `brightness(${2**(exposure/100)}) saturate(${Math.max(0,saturation)}%) contrast(${Math.max(0,contrast)}%) blur(${blur}px) grayscale(${Math.min(1,gray)}) sepia(${Math.min(1,warm)}) hue-rotate(${hue}deg)`;
}

export function transformGroup(page,group,original,before){
 const ids=descendants(page,[group.id]),a=-(original.rotation||0)*Math.PI/180,b=(group.rotation||0)*Math.PI/180,sx=group.w/original.w,sy=group.h/original.h;
 for(const n of page.objects)if(n.id!==group.id&&ids.has(n.id)){
  const old=before.objects.find(o=>o.id===n.id);if(!old)continue;
  const dx=old.x+old.w/2-original.x-original.w/2,dy=old.y+old.h/2-original.y-original.h/2,lx=(dx*Math.cos(a)-dy*Math.sin(a))*sx,ly=(dx*Math.sin(a)+dy*Math.cos(a))*sy;
  n.w=old.w*sx;n.h=old.h*sy;n.x=group.x+group.w/2+lx*Math.cos(b)-ly*Math.sin(b)-n.w/2;n.y=group.y+group.h/2+lx*Math.sin(b)+ly*Math.cos(b)-n.h/2;
  n.rotation=(old.rotation||0)+(group.rotation||0)-(original.rotation||0);if(n.type==='text')n.size=old.size*sx;
 }
 if(group.layout?.direction&&group.layout.direction!=='none')layoutGroup(page,group);
}
