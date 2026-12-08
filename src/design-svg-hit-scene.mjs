import {validateNativePath} from './photo-path-data.mjs';
const white='#ffffffff';
const ownedPaint=paint=>paint===null||paint===undefined?paint:white;
const stroke=paint=>paint===undefined||paint===null?paint:{...paint,color:ownedPaint(paint.color)};
function shiftedClip(input,frame){
 const clip=structuredClone(input),move=p=>[p[0]-frame.x,p[1]-frame.y];
 if(clip.subpaths){validateNativePath(clip);for(const sub of clip.subpaths)sub.knots=sub.knots.map(k=>Array.isArray(k)?move(k):{...k,anchor:move(k.anchor),...(k.in?{in:move(k.in)}:{}),...(k.out?{out:move(k.out)}:{})});validateNativePath(clip);}
 if(clip.children)clip.children=clip.children.map(c=>shiftedClip(c,frame));
 if(clip.clip)clip.clip=shiftedClip(clip.clip,frame);
 return clip;
}
function shiftedNode(input,frame){
 const node=structuredClone(input);if(!Array.isArray(node.matrix)||node.matrix.length!==6||node.matrix.some(v=>!Number.isFinite(v)))throw Error('Restore the exact source transform before sampling SVG interactions.');
 node.matrix[4]-=frame.x;node.matrix[5]-=frame.y;
 if(node.matrix.some(v=>Math.abs(v)>1000000))throw Error('Keep SVG interaction transforms inside the existing native coordinate bounds.');
 node.clips=(node.clips||[]).map(c=>shiftedClip(c,frame));delete node.hitIds;return node;
}
export function nativeSvgHitScene(input,indices,frame,budget){
 if(!input||!Array.isArray(input.objects)||!Array.isArray(indices)||!indices.length||indices.length>2000||new Set(indices).size!==indices.length||indices.some(i=>!Number.isSafeInteger(i)||!input.objects[i]))throw Error('Choose unique current source objects before sampling SVG interaction geometry.');
 if(!frame||['x','y','width','height'].some(k=>!Number.isSafeInteger(frame[k]))||Math.abs(frame.x)>1000000||Math.abs(frame.y)>1000000||frame.width<1||frame.height<1||frame.width>4096||frame.height>4096||frame.width*frame.height>16000000||Math.abs(frame.x+frame.width)>1000000||Math.abs(frame.y+frame.height)>1000000)throw Error('Keep SVG interaction windows integral and inside the existing 4096-pixel bounds.');
 const work=(indices.length+1)*frame.width*frame.height;
 if(!budget||!Number.isSafeInteger(budget.work)||budget.work<0||budget.work+work>64000000)throw Error('Keep effects-free SVG interaction sampling within the existing 64 MP page budget.');
 const owners=indices.map(source=>{const node=input.objects[source],owner=node.svgHitOwner??node.objectId??node.textId,role=node.svgHitRole??'body';if(typeof owner!=='string'||!owner.length||owner.length>200||!['body','background'].includes(role))throw Error('Restore original object/background identities before sampling masked SVG links.');return {source,owner,role};});
 const objects=input.objects.map(original=>{
  const record={...original};delete record.graph;
  let source={...record,styles:[],opacity:original.visible===false||original.opacity===0?0:1,blend:'normal',fill:ownedPaint(original.fill),stroke:stroke(original.stroke),backgrounds:original.backgrounds?.map(b=>({...b,fill:ownedPaint(b.fill)})),lines:original.lines?.map(line=>({...line,runs:line.runs?.map(run=>({...run,...(Object.hasOwn(run,'fill')?{fill:ownedPaint(run.fill)}:{}),color:(Object.hasOwn(run,'fill')?run.fill!==null:original.fill!==null||run.color&&run.color!=='#00000000')?white:'#00000000',...(Object.hasOwn(run,'stroke')?{stroke:stroke(run.stroke)}:{})}))}))};
  if(original.kind==='image'){
   if(!original.svgHitShape||original.svgHitShape.kind!=='path')throw Error('Restore the original logical image crop geometry before sampling masked SVG links; a page-field rectangle is not the image.');
   source={...source,...original.svgHitShape,fill:white,stroke:undefined};delete source.imageFilters;delete source.imageCrop;
  }
  delete source.svgHitShape;return shiftedNode(source,frame);
 });
 const scene={...input,width:frame.width,height:frame.height,background:null,objects,masks:(input.masks||[]).map(mask=>shiftedNode(mask,frame)),groups:(input.groups||[]).map(group=>({...structuredClone(group),styles:[],opacity:group.visible===false||group.opacity===0?0:1,blend:'normal',clips:(group.clips||[]).map(c=>shiftedClip(c,frame))}))};
 budget.work+=work;return {scene,owners,indices:[...indices],frame:{...frame}};
}
export function nativeSvgHitRegions(rows,request,budget){
 if(!budget||!Number.isSafeInteger(budget.contourPoints??0)||(budget.contourPoints??0)<0||!Number.isSafeInteger(budget.maskGeometryBytes??0)||(budget.maskGeometryBytes??0)<0)throw Error('Restore the bounded SVG interaction contour budget.');
 if(!Array.isArray(rows)||rows.length!==request.owners.length)throw Error('Restore every current native SVG interaction source before export.');
 const seen=new Set(),parts=new Map();let points=0,bytes=0;
 for(const row of rows){
  const owner=request.owners.find(o=>o.source===row?.source);if(!owner||seen.has(row.source)||!Array.isArray(row.spans))throw Error('Restore unique native SVG interaction source mappings.');
  seen.add(row.source);if(row.bounds===null){if(row.spans.length)throw Error('Restore consistent empty native SVG interaction geometry.');}
  else if(!Array.isArray(row.bounds)||row.bounds.length!==4||row.bounds.some(v=>!Number.isSafeInteger(v))||row.bounds[0]<0||row.bounds[1]<0||row.bounds[2]>request.frame.width||row.bounds[3]>request.frame.height||row.bounds[0]>=row.bounds[2]||row.bounds[1]>=row.bounds[3])throw Error('Restore exact native SVG interaction bounds.');
  const paths=[];let lastY=-1,lastEnd=-1;
  for(const run of row.spans){
   if(!Array.isArray(run)||run.length!==3||run.some(v=>!Number.isSafeInteger(v))||!row.bounds||run[0]<row.bounds[1]||run[0]>=row.bounds[3]||run[1]<row.bounds[0]||run[2]>row.bounds[2]||run[1]>=run[2]||run[0]<lastY||run[0]===lastY&&run[1]<lastEnd)throw Error('Restore ordered finite native SVG interaction spans.');
   lastY=run[0];lastEnd=run[2];points+=4;if((budget.contourPoints??0)+points>250000)throw Error('Keep all SVG mask and interaction contours within 250000 points.');
   const x0=run[1]+request.frame.x,x1=run[2]+request.frame.x,y0=run[0]+request.frame.y,y1=y0+1,d='M'+x0+' '+y0+'H'+x1+'V'+y1+'H'+x0+'Z';bytes+=d.length+20;
   if((budget.maskGeometryBytes??0)+bytes>16*1024*1024)throw Error('Keep SVG mask and interaction geometry within sixteen MiB.');paths.push(d);
  }
  const key=JSON.stringify([owner.owner,owner.role]),old=parts.get(key)||{owner:owner.owner,role:owner.role,paths:[]};old.paths.push(...paths);parts.set(key,old);
 }
 budget.contourPoints=(budget.contourPoints??0)+points;budget.maskGeometryBytes=(budget.maskGeometryBytes??0)+bytes;
 const result=new Map();for(const {owner,role,paths}of parts.values()){const value=result.get(owner)||{clipped:true};value[role]=paths.length?'<path d="'+paths.join(' ')+'" fill="#000000"/>':'<g/>';result.set(owner,value);}return result;
}
export function hasNativeSvgMaskLinks(objects){
 const clipNeeds=(clip,depth=0,budget={nodes:0})=>{if(!clip)return false;if(depth>16||++budget.nodes>1000)throw Error('Keep SVG link clip trees within sixteen levels and one thousand nodes.');return !!(clip.inverted||['image','text','i-text','textbox'].includes(clip.type)||(clip.objects||[]).some(child=>clipNeeds(child,depth+1,budget))||clipNeeds(clip.clipPath,depth+1,budget));};
 const pending=(objects||[]).map(node=>({node,depth:0}));let count=0,linked=false,masked=false;
 while(pending.length){const {node,depth}=pending.pop();if(++count>10000||depth>64)throw Error('Keep SVG link ownership within ten thousand objects and sixty-four levels.');if(node.visible===false)continue;linked||=!!node.link?.url;masked||=clipNeeds(node.clipPath);if(linked&&masked)return true;if(Array.isArray(node.objects))pending.push(...node.objects.map(child=>({node:child,depth:depth+1})));}
 return false;
}

export function hasNativeSvgPhotoSources(objects){
 const pending=(objects||[]).map(node=>({node,depth:0}));let count=0;
 while(pending.length){const {node,depth}=pending.pop();if(++count>10000||depth>64)throw Error('Keep SVG source ownership within ten thousand objects and sixty-four levels.');if(node.visible===false||node.opacity===0)continue;if(node.type==='image'&&node.canvasPhoto?.graph)return true;if(Array.isArray(node.objects))pending.push(...node.objects.map(child=>({node:child,depth:depth+1})));}
 return false;
}
