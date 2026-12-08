const {fileDocumentOwner,confirmFileDocument,closeFileDocument}=require('./files.cjs');
async function placeDesignSource(entry,file){
 const previous=await entry.engine.request('session.list'),target=previous.documents[previous.active],owner=fileDocumentOwner(entry.engine,previous);let source,primary;
 if(!target||typeof target.identity!=='string')throw Error('Retain the exact active Design page before placing its owned Photo source.');
 try{
  source=await openDesignCheckpoint(entry,file);await confirmFileDocument(entry.engine,owner,source);
  const active=await entry.engine.request('canvas.activateOwnedDocument',{index:target.index,identity:target.identity,expectedActiveIdentity:source.identity});
  if(active.documents?.[active.active]?.identity!==target.identity)throw Error('Keep the original Design target active before placing its owned Photo source.');
  const placed=await entry.engine.request('canvas.placeOwnedPhotoSource',{source:{index:source.index,identity:source.identity},target:{index:target.index,identity:target.identity}});
  return {source,placed};
 }catch(error){primary=error;throw error;}
 finally{if(!await entry.jobs.skipNativeCleanup())await closeFileDocument(entry.engine,owner,primary);}
}
const {PhotoGraphJobs}=require('./photo-graph-jobs.cjs');
const {ScratchPhotoEngine}=require('./owned-scratch-photo.cjs');
const {withDeferredSourceOpen}=require('./deferred-source-open.cjs');
const {withGeneratedSources}=require('./generated-source-stage.cjs');
async function openDesignCheckpoint(entry,file){
 let opened;await readRetainedCheckpoint(file,{root:entry.root,signal:entry.jobs.signal,onVerified:async stat=>{
  const identity={version:1,...Object.fromEntries(['dev','ino','size','mtimeNs','ctimeNs'].map(key=>[key,String(stat[key])]))};
  opened=await withDeferredSourceOpen({root:entry.root,engine:entry.engine,jobs:entry.jobs},{sourcePath:file,identity},value=>value);
 }});return opened;
}
function designCanceled(){const error=Error('Design PNG export canceled. Your design remains open.');error.name='AbortError';return error;}
const {NativeFonts}=require('./fonts.cjs');
const {projectNativeRefs}=require('../project-native-refs.mjs');
const {nativePhotoGraph}=require('../photo-native-source.mjs');
const {readSourceFile,readRetainedCheckpoint}=require('./source-file.cjs');
const SOURCE_CACHE_BYTES=64*1024*1024,SOURCE_CACHE_ENTRIES=32;
const {nativePathD,validateNativePath}=require('../photo-path-data.mjs');
const {nativeDesignBlendModes}=require('../design-blends.mjs');
const {validateDesignFilters}=require('../design-image-filters.mjs');
const {outputResample}=require('../photo-resample.mjs');
const {nativeTextWarpParams:textWarpParams}=require('../design-text-warp.mjs');
const fs=require('node:fs/promises'),path=require('node:path'),{createHash,randomUUID}=require('node:crypto');
const {writeAtomicFile,recoverAtomicCleanup}=require('./atomic-file.cjs'),{nativeColor}=require('./color.cjs'),{number}=require('./paint.cjs'),{validateGraph}=require('./graph.cjs');
const {decode}=require('fast-png');
const {renderOutput,renderImageField}=require('./raster-output.cjs');
const {nativeSvgPatternSource}=require('../design-svg-images.mjs');
const vectorPaint=fill=>fill?.kind==='pattern'?{kind:fill.kind,matrix:fill.matrix,repeat:fill.repeat,vectorTile:fill.vectorTile}:fill;
const paint=value=>value&&typeof value==='object'?'#ffffffff':value;
const kinds=['rect','ellipse','path','text','image'],blends=nativeDesignBlendModes;
function validateClip(clip,depth=0,budget={nodes:0},sourceCount=0){
 if(!clip||depth>16||++budget.nodes>1000)throw Error('Keep native clip trees within sixteen levels and one thousand nodes.');
 if(clip.source!==undefined){if(!Number.isInteger(clip.source)||clip.source<0||clip.source>=sourceCount||clip.children!==undefined||clip.subpaths!==undefined)throw Error('Choose an earlier bounded native text-mask source.');}
 else if(clip.children!==undefined){if(!Array.isArray(clip.children))throw Error('Supply a native clip child list.');for(const child of clip.children)validateClip(child,depth+1,budget,sourceCount);}else validateScene({width:1,height:1,background:null,fonts:[],objects:[{kind:'path',matrix:[1,0,0,1,0,0],opacity:1,fill:null,path:clip}]});
 if(clip.clip)validateClip(clip.clip,depth+1,budget,sourceCount);
}
function validateAppearance(node,sourceCount=0){
  if(node.clips!==undefined&&(!Array.isArray(node.clips)||node.clips.length>16))throw Error('Keep native object clips within sixteen masks.');
  for(const clip of node.clips||[])validateClip(clip,0,{nodes:0},sourceCount);
  if(node.styles!==undefined&&(!Array.isArray(node.styles)||node.styles.length>2||node.styles.some(s=>!['dropShadow','stroke'].includes(s.kind)||!Array.isArray(s.color)||s.color.length!==4||s.color.some(v=>!Number.isFinite(v)||v<0||v>1))))throw Error('Supply bounded connected design effects and valid RGBA colors.');
}
function patternKey(fill){return 'pattern-'+createHash('sha256').update(JSON.stringify(fill.graph)).digest('hex');}
function nodePaints(node){return [node.fill,node.stroke?.color,...(node.kind==='text'?(node.backgrounds||[]).map(b=>b.fill).concat(node.lines.flatMap(l=>(l.runs||[]).flatMap(r=>[r.fill,r.stroke?.color]))):[])];}
function validatePattern(fill){if(fill?.kind==='pattern'){validateGraph(fill.graph);if(fill.vectorTile!==undefined&&(typeof fill.vectorTile!=='string'||!/^[A-Za-z0-9_-]{1,80}$/.test(fill.vectorTile)))throw Error('Supply a bounded vector pattern identifier.');if(!['repeat','repeat-x','repeat-y','no-repeat'].includes(fill.repeat))throw Error('Choose a connected native pattern repeat mode.');}}
function validateStroke(stroke){if(stroke.dashes!==undefined&&(!Array.isArray(stroke.dashes)||stroke.dashes.length>32||stroke.dashes.some(n=>!Number.isFinite(n)||n<0||n>10000)||stroke.dashes.length&&!stroke.dashes.some(n=>n>0)))throw Error('Use at most 32 nonnegative dash lengths with a positive pattern length.');number(stroke.dashOffset,0,-100000,100000,'stroke dash phase');if(stroke.uniform!==undefined&&typeof stroke.uniform!=='boolean')throw Error('Choose an explicit native stroke scaling mode.');nativeColor(paint(stroke.color),32);number(stroke.width,0,0,2000,'design stroke width');}
function validateSynthesis(style){for(const key of ['fauxBold','fauxItalic'])if(style[key]!==undefined&&typeof style[key]!=='boolean')throw Error('Choose explicit native synthetic font flags.');}
function validateScene(scene){
 if(!scene||!Number.isInteger(scene.width)||!Number.isInteger(scene.height)||scene.width<1||scene.height<1||Math.max(scene.width,scene.height)>4096||scene.width*scene.height>16_000_000)throw Error('Export native PNG pages up to 4096 pixels per side and 16 megapixels.');
 if(scene.background!==null)nativeColor(scene.background,32);
 const masks=scene.masks||[];if(!Array.isArray(masks)||masks.length>1000||masks.some(node=>!['text','image'].includes(node?.kind)))throw Error('Supply bounded text or image mask sources.');
 if(!Array.isArray(scene.objects)||scene.objects.length+masks.length>1000)throw Error('Export at most 1000 native design objects per page.');
 if(!Array.isArray(scene.fonts)||scene.fonts.length>64)throw Error('Supply at most 64 exact local font faces per native page.');
 if(scene.groups!==undefined&&(!Array.isArray(scene.groups)||scene.groups.length>1000))throw Error('Supply at most one thousand bounded native groups.');
 const forest=scene.objects.map((_,i)=>({start:i,end:i+1,depth:0}));
 for(const group of scene.groups||[]){
  if(!group||!Number.isInteger(group.start)||!Number.isInteger(group.end)||group.start<0||group.end>scene.objects.length||group.end<=group.start||!blends.includes(group.blend||'normal'))throw Error('Supply ordered, nonempty native group ranges and a connected blend mode.');
  if(group.hitId!==undefined&&(typeof group.hitId!=='string'||!group.hitId.length||group.hitId.length>200))throw Error('Supply a bounded native group hit identity.');
  validateAppearance(group,masks.length);number(group.opacity,1,0,1,'group opacity');const members=forest.filter(n=>n.start>=group.start&&n.end<=group.end);
  if(!members.length||members[0].start!==group.start||members.at(-1).end!==group.end||forest.some(n=>n.start<group.end&&n.end>group.start&&!members.includes(n)))throw Error('Supply nested or disjoint native groups in child-before-parent order.');
  const depth=1+Math.max(...members.map(n=>n.depth));if(depth>32)throw Error('Keep native design group nesting within thirty-two levels.');const index=forest.indexOf(members[0]);forest.splice(index,members.length,{start:group.start,end:group.end,depth});
 }
 const textIds=new Set();
 const fonts=new Set();for(const font of scene.fonts){if(!font||typeof font.id!=='string'||font.id.length>200||fonts.has(font.id)||typeof font.family!=='string'||!font.family.trim()||font.family.length>120||typeof font.base64!=='string'||font.base64.length>12*1024*1024)throw Error('Supply unique exact local font faces below eight MiB.');fonts.add(font.id);}
 for(const [nodeIndex,node] of [...masks,...scene.objects].entries()){
  if(!node||!kinds.includes(node.kind)||!Array.isArray(node.matrix)||node.matrix.length!==6||node.matrix.some(v=>!Number.isFinite(v)||Math.abs(v)>1e6)||Math.abs(node.matrix[0]*node.matrix[3]-node.matrix[1]*node.matrix[2])<1e-12)throw Error('Export finite native design geometry with an invertible transform.');
  if(node.textId!==undefined){if(node.kind!=='text'||typeof node.textId!=='string'||!node.textId.length||node.textId.length>200||nodeIndex>=masks.length&&textIds.has(node.textId))throw Error('Supply a unique bounded native text identity.');if(nodeIndex>=masks.length)textIds.add(node.textId);}
  if(node.hitIds!==undefined&&(!Array.isArray(node.hitIds)||node.hitIds.length>65||node.hitIds.some(id=>typeof id!=='string'||!id.length||id.length>200)))throw Error('Supply bounded native design hit identities.');
  for(const fill of [node.fill,node.stroke?.color])validatePattern(fill);
  validateAppearance(node,Math.min(nodeIndex,masks.length));
  number(node.opacity,1,0,1,'object opacity');if(!blends.includes(node.blend||'normal'))throw Error('Choose a connected native design blend mode.');
  if(node.strokeFirst!==undefined&&typeof node.strokeFirst!=='boolean')throw Error('Choose an explicit native paint order.');
  if(node.kind==='image'){validateGraph(node.graph);if(node.imageFilters!==undefined)validateDesignFilters(node.imageFilters);if(node.imageCrop!==undefined){if(!node.imageFilters?.length)throw Error('Retain frame cropping after explicit design filters.');validateGraph({...node.graph,crop:node.imageCrop});}continue;}
  if(node.fill!==null)nativeColor(paint(node.fill),32);
  if(node.stroke)validateStroke(node.stroke);
  if(node.kind==='path'){
   if(!Array.isArray(node.path?.subpaths)||!node.path.subpaths.length||node.path.subpaths.length>1000)throw Error('Restore bounded native path subpaths.');
   let count=0;for(const sub of node.path.subpaths){if(typeof sub.closed!=='boolean'||!Array.isArray(sub.knots)||sub.knots.length<2)throw Error('Restore native path knots and closure.');count+=sub.knots.length;for(const knot of sub.knots)for(const key of ['anchor','in','out'])if(key==='anchor'||knot[key]!==undefined){if(!Array.isArray(knot[key])||knot[key].length!==2||knot[key].some(v=>!Number.isFinite(v)||Math.abs(v)>100000))throw Error('Restore finite native Bézier anchors and handles.');}}if(count>10000)throw Error('Export at most ten thousand native path knots.');
  }else if(node.kind==='text'){
   if(node.warp!==undefined){const p=textWarpParams(node.warp);if(node.curve&&p.style!=='none'&&(p.bend||p.horizontalDistortion||p.verticalDistortion))throw Error('Choose a preset warp or a text path for this native text object.');}
   validateSynthesis(node);
   if(!fonts.has(node.font)||!Array.isArray(node.lines)||node.lines.length>1000||node.lines.some(l=>typeof l.text!=='string'||l.text.length>100000||![l.x,l.y].every(Number.isFinite)))throw Error('Supply exact local fonts and bounded positioned text lines.');
   if(node.warp&&node.lines.reduce((n,l)=>n+[...l.text].length,0)>200000)throw Error('Keep paragraph warp below 200000 shaped characters per object.');
   if(node.curve){if(node.curve.path?.subpaths?.some(s=>s.knots?.length>4096)||node.curve.path?.subpaths?.length>64||node.lines.reduce((n,l)=>n+[...l.text].length,0)*node.curve.path?.subpaths?.length>200000)throw Error('Keep native path text within sixty-four subpaths, 4096 knots per subpath and 200000 total shaped characters.');validateScene({width:1,height:1,background:null,fonts:[],objects:[{kind:'path',matrix:[1,0,0,1,0,0],opacity:1,fill:null,path:node.curve.path}]});number(node.curve.start,0,-100000,100000,'type path offset');if(!['left','center','right'].includes(node.curve.align)||typeof node.curve.flip!=='boolean')throw Error('Choose an explicit native path alignment and side.');}
   for(const line of node.lines){if(line.direction!==undefined&&!['ltr','rtl','auto'].includes(line.direction))throw Error('Choose a native paragraph direction.');if(line.justifyWidth!==undefined)number(line.justifyWidth,undefined,.001,100000,'justified line width');}
   if(node.backgrounds!==undefined&&(!Array.isArray(node.backgrounds)||node.backgrounds.length>10000))throw Error('Keep native text background decorations within ten thousand rectangles.');
   for(const box of node.backgrounds||[]){if(box.line!==undefined&&(!Number.isInteger(box.line)||box.line<0||box.line>=node.lines.length)||box.start!==undefined&&(!Number.isInteger(box.start)||!Number.isInteger(box.end)||box.start<0||box.end<box.start||box.end>[...node.lines[box.line??0].text].length))throw Error('Keep text decoration ranges inside their native line.');if(box.decoration!==undefined&&(box.decoration!=='overline'||!Number.isInteger(box.start)))throw Error('Supply an overline with its exact native character range.');for(const key of ['x','y','width','height'])number(box[key],undefined,key==='width'||key==='height'?.001:-100000,100000,'text background '+key);nativeColor(paint(box.fill),32);validatePattern(box.fill);}
   for(const line of node.lines){if(line.runs!==undefined&&(!Array.isArray(line.runs)||line.runs.length>10000))throw Error('Keep native styled text runs bounded.');for(const run of line.runs||[]){validateSynthesis(run);if(!fonts.has(run.font)||!Number.isInteger(run.start)||!Number.isInteger(run.end)||run.start<0||run.end<run.start||run.end>[...line.text].length)throw Error('Supply exact local fonts and valid native character ranges.');if(run.stroke!==undefined&&run.stroke!==null){if(typeof run.stroke.color!=='string'&&!['linear','radial','pattern'].includes(run.stroke.color?.kind))throw Error('Choose a solid color, gradient or local pattern for a separate character stroke.');validateStroke(run.stroke);validatePattern(run.stroke.color);}if(Object.hasOwn(run,'fill')&&run.fill!==null){if(typeof run.fill!=='string'&&!['linear','radial','pattern'].includes(run.fill?.kind))throw Error('Choose a solid color, gradient or local pattern for a separate character fill.');nativeColor(paint(run.fill),32);validatePattern(run.fill);}nativeColor(run.color,32);number(run.size,undefined,.1,1296,'styled text size');number(run.weight,400,100,900,'styled text weight');number(run.baselineShift,0,-1296,1296,'styled text baseline');}}
   number(node.size,undefined,.1,1296,'native text size');number(node.weight,400,100,900,'native text weight');number(node.tracking,0,-1000,10000,'native text tracking');if(typeof node.italic!=='boolean')throw Error('Choose an explicit native text style.');
  }else{number(node.width,undefined,.001,100000,'shape width');number(node.height,undefined,.001,100000,'shape height');number(node.radius,0,0,Math.min(node.width,node.height)/2,'corner radius');}
 }
 for(const node of masks)if(nodePaints(node).some(fill=>fill&&typeof fill==='object'))throw Error('Use solid glyph coverage for native text-mask sources.');
}
function clipSources(clip,layers){
 const resolved={...clip};if(clip.source!==undefined){const ids=layers?.get('mask-'+clip.source);if(!ids)throw Error('Render the text-mask source before clipping its design object.');delete resolved.source;resolved.children=ids.map(layer=>({layer}));}
 if(clip.children)resolved.children=clip.children.map(child=>clipSources(child,layers));
 if(clip.clip)resolved.clip=clipSources(clip.clip,layers);return resolved;
}
async function vectorShadow(engine,layer,frame){
 let image;try{image=await engine.request('canvas.designShadow',{layer,bounds:frame});}catch(error){if(/unknown (method|command)|unsupported method/i.test(error.message))throw Error('Update the native shadow worker before SVG export, or choose PNG.',{cause:error});throw error;}
 if(image.mime!=='image/png'||typeof image.empty!=='boolean'||['x','y','width','height'].some(k=>!Number.isSafeInteger(image[k]))||image.width<1||image.height<1||image.x<frame.x||image.y<frame.y||image.x+image.width>frame.x+frame.width||image.y+image.height>frame.y+frame.height||typeof image.base64!=='string'||!image.base64.length||!/^[A-Za-z0-9+/]*={0,2}$/.test(image.base64))throw Error('Restore bounded native shadow pixels before SVG export.');
 const png=Buffer.from(image.base64,'base64');if(png.length<24||png.subarray(0,8).toString('hex')!=='89504e470d0a1a0a'||png.readUInt32BE(16)!==image.width||png.readUInt32BE(20)!==image.height)throw Error('Restore matching native shadow PNG dimensions before SVG export.');
 return image;
}
async function decorate(execute,layers,node,maskLayers){
 if(!layers.length)return layers;const styles=node.styles||[],clips=node.clips||[];if(!styles.length&&!clips.length&&layers.length===1)return layers;
 for(const layer of layers)await execute('layer.setProps',{layer,opacity:1,blend:'normal'});
 for(let i=0;i<layers.length;i++)await execute('layer.select',{layer:layers[i],mode:i?'add':'replace'});
 let group=(await execute('layer.groupLayers',{name:'Design appearance',mode:'normal',opacity:100})).layer;
 for(let i=0;i<clips.length;i++){if(i)group=(await execute('layer.groupLayers',{layer:group,name:'Design clip',mode:'normal',opacity:100})).layer;if(clips[i].children||clips[i].clip||clips[i].source!==undefined)await execute('canvas.designClip',{layer:group,clip:clipSources(clips[i],maskLayers)});else await execute('layer.vectorMask.add',{layer:group,path:clips[i]});}
 for(const style of styles){if(!['dropShadow','stroke'].includes(style.kind))throw Error('Choose a connected design appearance effect.');const params={layer:group,add:true,color:style.color.slice(0,3).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4),blend:'normal',opacity:100*(style.color[3]??1),size:number(style.size,0,0,250,'effect size')};if(style.kind==='stroke')Object.assign(params,{position:'outside',size:params.size/2});if(style.kind==='dropShadow')Object.assign(params,{angle:number(style.angle,0,-180,180,'shadow angle'),distance:number(style.distance,0,0,500,'shadow distance'),useGlobalLight:false,spread:0});await execute('layer.layerStyle.'+style.kind,params);}
 await execute('layer.setProps',{layer:group,opacity:node.opacity??1,blend:node.blend||'normal'});return [group];
}
function textStrokeRanges(node,line){
 if(!(line.runs||[]).some(run=>Object.hasOwn(run,'stroke')))return null;
 const ranges=[];let at=0;
 const add=(start,end,stroke)=>{if(end<=start||!(stroke?.width>0))return;const key=JSON.stringify(stroke),previous=ranges.at(-1);if(previous&&previous.end===start&&previous.key===key)previous.end=end;else ranges.push({start,end,stroke,key});};
 for(const run of line.runs||[]){if(run.start<at)throw Error('Keep character stroke runs ordered without overlap.');add(at,run.start,node.stroke);add(run.start,run.end,Object.hasOwn(run,'stroke')?run.stroke:node.stroke);at=run.end;}
 add(at,[...line.text].length,node.stroke);if(ranges.length>1000)throw Error('Keep styled glyph strokes within 1000 contiguous ranges per line.');return ranges;
}
function paintRangeGroups(items,kind){
 const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().filter(k=>value[k]!==undefined).map(k=>[k,canonical(value[k])])):value;
 const first=new Map();return items.map((item,i)=>{const stroke=kind==='stroke'?item.stroke:null,paint=stroke?stroke.color:item.fill,color=typeof paint==='string'?nativeColor(paint,32):paint,key=JSON.stringify(canonical(stroke?{width:stroke.width,uniform:!!stroke.uniform,cap:stroke.cap||'butt',join:stroke.join||'miter',miterLimit:stroke.miterLimit||4,dashes:stroke.dashes||[],dashOffset:stroke.dashOffset||0,color}:color));if(!first.has(key))first.set(key,i);return {start:item.start,end:item.end,group:first.get(key)};});
}
function characterPaints(node){return node?.kind==='text'&&node.lines.some(l=>(l.runs||[]).some(r=>r.fill!==undefined||(node.fill===null||typeof node.fill==='string')&&r.color!==(node.fill??'#00000000')));}
function textFillRanges(node,line,force=false){
 if(!force&&new Set((line.runs||[]).map(run=>run.color)).size<2&&!((node.backgrounds||[]).some(b=>b.decoration==='overline')||node.underline||node.strikethrough||(line.runs||[]).some(run=>Object.hasOwn(run,'fill')||run.underline||run.strikethrough)))return null;
 const ranges=[];let at=0;
 const add=(start,end,fill)=>{if(end<=start||fill===null)return;const key=JSON.stringify(fill),previous=ranges.at(-1);if(previous&&previous.end===start&&previous.key===key)previous.end=end;else ranges.push({start,end,fill,key});};
 for(const run of line.runs||[]){if(run.start<at)throw Error('Keep character fill runs ordered without overlap.');add(at,run.start,node.fill);add(run.start,run.end,Object.hasOwn(run,'fill')?run.fill:node.fill&&typeof node.fill==='object'?node.fill:run.color);at=run.end;}
 add(at,[...line.text].length,node.fill);if(ranges.length>1000)throw Error('Keep styled glyph fills within 1000 contiguous ranges per line.');return ranges;
}
// Rebuild shared paragraph-warp coverage on matrix changes; resampling it changes glyph pixels.
// Styled geometry may reuse whole-pixel translations; retain its linear transform and subpixel phase.
function structure(scene){return JSON.stringify({...scene,objects:scene.objects.map(({matrix,opacity,blend,...node})=>({...node,...(node.fill&&typeof node.fill==='object'||node.stroke?.color&&typeof node.stroke.color==='object'||node.stroke?.uniform||node.clips?.length||node.kind==='text'&&(node.warp&&node.lines.length>1||node.curve?.path.subpaths.length>1||node.underline||node.strikethrough||node.backgrounds?.some(b=>b.decoration)||node.stroke?.uniform||node.lines.some(l=>(l.runs||[]).some(r=>r.underline||r.strikethrough||Object.hasOwn(r,'fill')||Object.hasOwn(r,'stroke')||r.stroke?.uniform||r.stroke?.color&&typeof r.stroke.color==='object')))?{matrix}:node.styles?.length?{matrix:[...matrix.slice(0,4),matrix[4]-Math.floor(matrix[4]),matrix[5]-Math.floor(matrix[5])]}:{} )})),groups:(scene.groups||[]).map(({opacity,blend,...group})=>group)});}
function multiplyMatrix(m,n){return [m[0]*n[0]+m[2]*n[1],m[1]*n[0]+m[3]*n[1],m[0]*n[2]+m[2]*n[3],m[1]*n[2]+m[3]*n[3],m[0]*n[4]+m[2]*n[5]+m[4],m[1]*n[4]+m[3]*n[5]+m[5]];}
function poseDelta(next,old){
 const [a,b,c,d,e,f]=old,det=a*d-b*c;if(Math.abs(det)<1e-12)throw Error('Keep an invertible retained object transform.');
 return multiplyMatrix(next,[d/det,-b/det,-c/det,a/det,(c*f-d*e)/det,(b*e-a*f)/det]);
}
async function emptyImage(engine,layer){
 const bounds=(await engine.request('canvas.layerStates')).find(row=>row.id===layer)?.bounds;
 return Array.isArray(bounds)&&bounds.length===4&&[0,1,2,3].every(index=>bounds[index]===0);
}
function textMatrix(entry,row){const node=entry.scene.objects[row.object];return JSON.stringify(node.matrix)===JSON.stringify(row.baseMatrix)?row.transform:multiplyMatrix(poseDelta(node.matrix,row.baseMatrix),row.transform);}

class DesignRaster{
 constructor({binary,root,renderer,store}){this.binary=binary;this.root=root;this.renderer=renderer;this.photoRoot=renderer.root;this.store=store;this.active=new Map();this.retained=null;this.sourceCache=new Map();this.sourceCacheBytes=0;}
 get busy(){return this.active.size>0||!!this.retained?.releaseFailed;}
 get recovering(){return !!this.retained?.releaseFailed||[...this.active.values()].some(entry=>entry.settled);}
 get photoEngine(){return this.renderer.engine;}
 async cleanup(entry){if(entry.jobs.recovery)await entry.jobs.recover();await recoverAtomicCleanup(entry.failure);if(entry.engine.cleanupPending){const child=entry.engine.child,result=await entry.engine.request('canvas.recoverWorkspaceCleanup',{});if(entry.engine.child!==child||result?.clean!==true||entry.engine.cleanupPending)throw Error('Preserve the exact owned design worker until native output cleanup is confirmed.');}await entry.jobs.dispose();for(const record of entry.captured){await this.store.remove('history',record.id);await fs.rm(record.path,{force:true});}await fs.rm(entry.root,{recursive:true,force:true});this.active.delete(entry.id);}
 async sourceKey(graph){
  if(graph.localTypeFaces?.length)return null;
  const input=nativePhotoGraph(graph);delete input.nativeProject;
  const hash=createHash('sha256').update(JSON.stringify([this.photoEngine.renderMode,input])),seen=new Set();let bytes=0;
  for(const {kind,ref}of projectNativeRefs({canvasPhoto:{graph:input}})){
   const key=kind+':'+ref.id;if(seen.has(key))continue;seen.add(key);
   const record=await this.store.read(kind,ref.id);if(!record)return null;
   hash.update(JSON.stringify([key,record]));
   for(const file of [...new Set([record.original,record.checkpoint].filter(Boolean))]){
    let stat;try{stat=await fs.stat(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
    if(!stat.isFile()||stat.size>SOURCE_CACHE_BYTES-bytes)return null;bytes+=stat.size;
    const data=await readSourceFile(file,{expectedSourceHash:file===record.original?record.sourceHash:record.checkpointHash,signal:this.renderer.jobs?.signal});if(data.size!==stat.size)return null;hash.update(data.sourceHash);
   }
  }
  return hash.digest('hex');
 }
 rememberSource(key,bytes){
  const old=this.sourceCache.get(key);if(old)this.sourceCacheBytes-=old.length;
  this.sourceCache.delete(key);
  while(this.sourceCache.size>=SOURCE_CACHE_ENTRIES||this.sourceCacheBytes+bytes.length>SOURCE_CACHE_BYTES){
   const oldest=this.sourceCache.keys().next().value;if(oldest===undefined)break;
   this.sourceCacheBytes-=this.sourceCache.get(oldest).length;this.sourceCache.delete(oldest);
  }
  if(bytes.length<=SOURCE_CACHE_BYTES){this.sourceCache.set(key,bytes);this.sourceCacheBytes+=bytes.length;}
 }
 async closePreview(id,{keepSources=false}={}){
  const entry=this.retained;if(!entry||id!==undefined&&entry.id!==id){if(!entry&&!keepSources){this.sourceCache.clear();this.sourceCacheBytes=0;}return {closed:false};}
  if(this.active.has(entry.id))throw Error('Cancel and finish the active native preview before closing it.');
  try{await this.cleanup(entry);this.retained=null;if(!keepSources){this.sourceCache.clear();this.sourceCacheBytes=0;}return {closed:true};}catch(error){entry.releaseFailed=true;throw Error('Native preview cleanup needs recovery. Keep Canvas open and retry closing its preview: '+error.message);}
 }
 async dispose(){if(this.active.size)throw Error('Finish native design rendering before closing Canvas.');await this.closePreview();}
 async textGeometry(args){const {entry}=this.textSource(args);try{return await entry.jobs.within(()=>this.textGeometryOwned(args));}catch(error){if(entry.jobs.native!==entry.engine||entry.jobs.recovery){entry.failure=error;try{await this.closePreview(entry.id);}catch(cleanup){throw new AggregateError([error,cleanup],'Native preview query and cleanup failed. Keep the design open and retry cleanup.');}}throw error;}}
 async textGeometryOwned({id,token,target}){
  const {entry,rows}=this.textSource({id,token,target});this.active.set(entry.id,entry);entry.settled=false;
  try{
   const lines=[];let points=0;
   for(const row of rows){
    const geometry=await entry.engine.request('engine.execute',{command:'type.geometry',params:{layer:row.layer,matrix:textMatrix(entry,row),...(row.warpBounds?{warpBounds:row.warpBounds}:{})}});
    if(geometry.indexUnit!=='unicodeScalar'||!Array.isArray(geometry.carets)||!Array.isArray(geometry.bands))throw Error('Restore the native editing geometry response before drawing text selections.');
    points+=[...geometry.carets,...geometry.bands].reduce((n,item)=>n+item.path.length,0);if(points>1_000_000)throw Error('Keep editing geometry below one million sampled points; split the text into smaller objects.');
    lines.push({line:row.line,carets:geometry.carets,bands:geometry.bands});
   }
   const index=rows[0].object,clips=[...(entry.scene.objects[index].clips||[])];for(const group of entry.scene.groups||[])if(group.start<=index&&index<group.end)clips.push(...(group.clips||[]));
   const clipMask=clips.length?await entry.engine.request('canvas.designClipMask',{layer:rows[0].layer,clips:clips.map(clip=>clipSources(clip,entry.layers))}):undefined;
   if(entry.canceled||this.retained!==entry||entry.result.textToken!==token)throw Error('The native text preview changed. Request its current editing geometry again.');
   return {token,target,indexUnit:'unicodeScalar',lines,...(clipMask?{clipMask}:{})};
  }finally{entry.settled=true;this.active.delete(entry.id);}
 }
 textSource({id,token,target}){
  const entry=this.retained;if(this.busy||!entry||entry.id!==id||entry.canceled||entry.result.textToken!==token)throw Error('Wait for the current native text preview before placing its cursor.');
  const rows=entry.textRows.get(target);if(typeof target!=='string'||!rows?.length)throw Error('Choose a current native text identity before placing its cursor.');
  return {entry,rows};
 }
 async hitText(args){const {entry}=this.textSource(args);try{return await entry.jobs.within(()=>this.hitTextOwned(args));}catch(error){if(entry.jobs.native!==entry.engine||entry.jobs.recovery){entry.failure=error;try{await this.closePreview(entry.id);}catch(cleanup){throw new AggregateError([error,cleanup],'Native preview query and cleanup failed. Keep the design open and retry cleanup.');}}throw error;}}
 async hitTextOwned({id,token,target,x,y}){
  number(x,NaN,-1e6,1e6,'native text pointer X');number(y,NaN,-1e6,1e6,'native text pointer Y');
  const {entry,rows}=this.textSource({id,token,target});
  this.active.set(entry.id,entry);entry.settled=false;
  try{
   let best;
   for(const row of rows){
    const matrix=textMatrix(entry,row);
    const hit=await entry.engine.request('engine.execute',{command:'type.hitTest',params:{layer:row.layer,x,y,matrix,...(row.warpBounds?{warpBounds:row.warpBounds}:{})}});
    if(!Number.isInteger(hit.index)||!Number.isFinite(hit.distanceSquared)||hit.distanceSquared<0)throw Error('Restore native text cursor geometry before placing the cursor.');
    if(!best||hit.distanceSquared<best.distanceSquared)best={index:hit.index,line:row.line,distanceSquared:hit.distanceSquared};
   }
   if(entry.canceled||this.retained!==entry||entry.result.textToken!==token)throw Error('The native text preview changed. Click the current text again.');
   return {...best,token,target};
  }finally{entry.settled=true;this.active.delete(entry.id);}
 }
 async hitBounds(entry,scene,indices){
  const targets=indices?indices.map(i=>[i,[i]]):scene.objects.flatMap((node,i)=>node.hitIds?.length?[[i,node.hitIds]]:[]);if(!targets.length)return [];
  const grouped=new Map();for(const [i,ids]of targets)for(const id of ids){if(!grouped.has(id))grouped.set(id,new Set());for(const layer of entry.layers.get(i)||[])grouped.get(id).add(layer);}
  if(grouped.size>2000)throw Error('Keep native design hit groups within two thousand identities.');
  for(const [i,group]of (scene.groups||[]).entries())if(!indices&&group.hitId&&grouped.has(group.hitId))grouped.set(group.hitId,new Set([entry.groups[i]]));
  const requests=[...grouped].filter(([,layers])=>layers.size),regions=await entry.engine.request('canvas.designHitRegions',{targets:requests.map(([,layers])=>({layers:[...layers]}))});
  if(!Array.isArray(regions)||regions.length!==requests.length||regions.some(row=>!Array.isArray(row.spans)))throw Error('Restore native hit coverage before selecting deformed text.');
  return regions.map((row,i)=>({...row,...(indices?{source:requests[i][0]}:{id:requests[i][0]})}));
 }
 async pose(entry,scene){try{return await entry.jobs.within(()=>this.poseOwned(entry,scene));}catch(failure){try{await this.closePreview(entry.id);}catch(error){throw new AggregateError([failure,error],'Native preview processing and cleanup failed. Keep the design open and retry cleanup.');}throw failure;}}
 async poseOwned(entry,scene){
  this.active.set(entry.id,entry);entry.settled=false;entry.canceled=false;entry.cancelError=null;entry.engine.renderMode=this.photoEngine.renderMode;
  try{
   for(let i=0;i<scene.objects.length;i++){
    if(entry.canceled)throw entry.cancelError||designCanceled();const before=entry.scene.objects[i],node=scene.objects[i],changed=JSON.stringify(node.matrix)!==JSON.stringify(before.matrix);
    for(const layer of entry.layers.get(i)||[]){if(changed&&(node.kind!=='image'||!await emptyImage(entry.engine,layer)))await entry.engine.request('engine.execute',{command:'edit.transform',params:{layer,matrix:poseDelta(node.matrix,before.matrix)}});if(node.opacity!==before.opacity||node.blend!==before.blend)await entry.engine.request('engine.execute',{command:'layer.setProps',params:{layer,opacity:node.opacity??1,blend:node.blend||'normal'}});}
   }
   for(let i=0;i<(scene.groups||[]).length;i++){const node=scene.groups[i],before=entry.scene.groups[i];if(node.opacity!==before.opacity||node.blend!==before.blend)await entry.engine.request('engine.execute',{command:'layer.setProps',params:{layer:entry.groups[i],opacity:node.opacity??1,blend:node.blend||'normal'}});}
   if(entry.canceled)throw entry.cancelError||designCanceled();const result={...await renderOutput(entry.engine,entry.root,{maxSide:4096},()=>{if(entry.canceled)throw entry.cancelError||designCanceled();}),compositor:'linear-f32',hitBounds:await this.hitBounds(entry,scene),textToken:randomUUID(),textTargets:[...entry.textRows.keys()],retained:{update:'pose',document:entry.document}};if(entry.canceled)throw entry.cancelError||designCanceled();entry.scene=structuredClone(scene);entry.result=result;this.renderInfo=result.rendering;return result;
  }catch(error){entry.failure=error;throw error;}finally{entry.settled=true;this.active.delete(entry.id);}
 }
 async cancel(id){if(id===undefined){if(this.retained?.releaseFailed)await this.closePreview();for(const entry of this.active.values())if(entry.settled)await this.cleanup(entry);return {canceled:false};}const entry=this.active.get(id);if(!entry)return {canceled:false};entry.canceled=true;entry.cancelError=designCanceled();if(entry.settled){await this.cleanup(entry);return {canceled:true};}if(entry.jobs.active)await entry.jobs.cancel(entry.jobs.active.token);else await entry.engine.abort(entry.cancelError);return {canceled:true};}
 async render(id,scene,{retain=false,matte,jpeg,avif,outlineTargets,coverageTargets,maskSources,maskFrame,shadowFrame,shadowObjects,shadowGroups,paintTargets,imageSources,imagePlacementSources,patternFields,patternFrame,vectorSources,linkHitSources}={}){
  if(outlineTargets!==undefined&&(retain||!Array.isArray(outlineTargets)||outlineTargets.length>2000||new Set(outlineTargets).size!==outlineTargets.length||outlineTargets.some(id=>typeof id!=='string'||!id.length||id.length>200)))throw Error('Choose bounded SVG text identities for a non-retained export.');
  if(avif!==undefined&&(retain||jpeg!==undefined))throw Error('Use AVIF encoding only for non-retained exports with one encoder.');
  if(jpeg!==undefined&&(retain||matte!=='white'))throw Error('Use JPEG encoding only for white-matted non-retained exports.');
  if(matte!==undefined&&(matte!=='white'||retain))throw Error('Use a white matte only for a non-retained raster export.');
  if(maskSources!==undefined){
   if(retain||!Array.isArray(maskSources)||!maskSources.length||maskSources.length>1000||new Set(maskSources).size!==maskSources.length||maskSources.some(i=>!Number.isInteger(i)||i<0||scene?.masks?.[i]?.kind!=='image')||!scene.objects?.length)throw Error('Request current image-mask indices only for a non-retained export.');
   if(!maskFrame||['x','y','width','height'].some(k=>!Number.isSafeInteger(maskFrame[k]))||Math.abs(maskFrame.x)>1e6||Math.abs(maskFrame.y)>1e6||maskFrame.width<1||maskFrame.height<1||maskFrame.width>4096||maskFrame.height>4096||maskFrame.width*maskFrame.height>16_000_000||Math.abs(maskFrame.x+maskFrame.width)>1e6||Math.abs(maskFrame.y+maskFrame.height)>1e6||maskSources.length*maskFrame.width*maskFrame.height>64_000_000)throw Error('Keep image-mask frames within 4096 pixels per side, 16 MP each and 64 MP per page; reduce page size or bleed.');
  }
  if(imageSources!==undefined&&(retain||!Array.isArray(imageSources)||!imageSources.length||imageSources.length>64||new Set(imageSources).size!==imageSources.length||imageSources.some(i=>!Number.isInteger(i)||i<0||scene?.objects?.[i]?.kind!=='image')))throw Error('Request at most sixty-four unique current image indices for a non-retained export.');
  if(imagePlacementSources!==undefined&&(!Array.isArray(imagePlacementSources)||!imagePlacementSources.length||imagePlacementSources.length>64||new Set(imagePlacementSources).size!==imagePlacementSources.length||imagePlacementSources.some(i=>!Number.isInteger(i)||!imageSources?.includes(i))||imagePlacementSources.length*scene.width*scene.height>64_000_000))throw Error('Request bounded placed-image fields only for sampled image source indices and at most 64 MP per page.');
  if(coverageTargets!==undefined&&(!Array.isArray(coverageTargets)||coverageTargets.length>2000||new Set(coverageTargets).size!==coverageTargets.length||coverageTargets.some(id=>!outlineTargets?.includes(id)||paintTargets?.includes(id))))throw Error('Choose existing single-paint SVG targets for native coverage contours.');
  if(paintTargets!==undefined&&(!Array.isArray(paintTargets)||!paintTargets.length||paintTargets.length>1000||paintTargets.some(id=>typeof id!=='string'||!outlineTargets?.includes(id))))throw Error('Choose existing vector text targets before reading SVG paint fields.');
  if(shadowObjects!==undefined&&(retain||!shadowFrame||!Array.isArray(shadowObjects)||!shadowObjects.length||shadowObjects.length>64||new Set(shadowObjects).size!==shadowObjects.length||shadowObjects.some(i=>!Number.isInteger(i)||i<0||!scene?.objects?.[i]||scene.objects[i].styles?.length!==1||scene.objects[i].styles[0].kind!=='dropShadow')))throw Error('Request at most sixty-four current object indices with one owned native drop shadow.');
  if(shadowGroups!==undefined&&(retain||!shadowFrame||!Array.isArray(shadowGroups)||!shadowGroups.length||shadowGroups.length>64||new Set(shadowGroups).size!==shadowGroups.length||shadowGroups.some(i=>{const g=scene?.groups?.[i];return !Number.isInteger(i)||i<0||!g||g.styles?.length!==1||g.styles[0].kind!=='dropShadow'||scene.objects.slice(g.start,g.end).some(n=>n.styles?.length)||scene.groups.some((child,j)=>j!==i&&child.start>=g.start&&child.end<=g.end&&child.styles?.length);})))throw Error('Request at most sixty-four current groups with one owned drop shadow and no nested effects.');
  if(shadowFrame!==undefined){
   const count=(scene?.objects?.filter(n=>outlineTargets?.includes(n.textId)&&n.styles?.length).length||0)+(shadowObjects?.length||0)+(shadowGroups?.length||0);
   if(!count||count>64||retain||['x','y','width','height'].some(k=>!Number.isSafeInteger(shadowFrame[k]))||Math.abs(shadowFrame.x)>1e6||Math.abs(shadowFrame.y)>1e6||shadowFrame.width<1||shadowFrame.height<1||shadowFrame.width>4096||shadowFrame.height>4096||shadowFrame.width*shadowFrame.height>16_000_000||Math.abs(shadowFrame.x+shadowFrame.width)>1e6||Math.abs(shadowFrame.y+shadowFrame.height)>1e6||count*shadowFrame.width*shadowFrame.height>64_000_000)throw Error('Keep owned vector shadow frames within 4096 pixels per side, 16 MP each and 64 MP per page.');
  }
  const patternWindow=patternFrame??{x:0,y:0,width:scene?.width,height:scene?.height};
  if(patternFrame!==undefined&&(!patternFields?.length||retain||Object.keys(patternFrame||{}).some(k=>!['x','y','width','height'].includes(k))||['x','y','width','height'].some(k=>!Number.isSafeInteger(patternFrame?.[k]))||Math.abs(patternFrame.x)>1e6||Math.abs(patternFrame.y)>1e6||patternFrame.width<1||patternFrame.height<1||patternFrame.width>4096||patternFrame.height>4096||patternFrame.width*patternFrame.height>16_000_000||Math.abs(patternFrame.x+patternFrame.width)>1e6||Math.abs(patternFrame.y+patternFrame.height)>1e6))throw Error('Keep pattern sampling windows within exact integral source bounds, 4096 pixels per side and sixteen MP.');
  if(patternFields!==undefined&&(retain||!Array.isArray(patternFields)||!patternFields.length||patternFields.length>64||new Set(patternFields).size!==patternFields.length||patternFields.some(id=>typeof id!=='string'||!/^[-A-Za-z0-9_]{1,80}$/.test(id))||(patternFields.length*patternWindow.width*patternWindow.height+(imagePlacementSources?.length||0)*scene.width*scene.height)>64_000_000))throw Error('Request at most sixty-four declared pattern color fields within the shared 64 MP page-field budget.');
  if(vectorSources!==undefined&&(retain||!Array.isArray(vectorSources)||!vectorSources.length||vectorSources.length>1000||new Set(vectorSources).size!==vectorSources.length||vectorSources.some(i=>!Number.isSafeInteger(i)||i<0||!['rect','ellipse','path'].includes(scene?.objects?.[i]?.kind))))throw Error('Request bounded current vector object indices before reading native fill and stroke geometry.');
  if(linkHitSources!==undefined&&(retain||!Array.isArray(linkHitSources)||!linkHitSources.length||linkHitSources.length>2000||new Set(linkHitSources).size!==linkHitSources.length||linkHitSources.some(i=>!Number.isSafeInteger(i)||i<0||!scene?.objects?.[i])||(linkHitSources.length+1)*scene.width*scene.height>64_000_000))throw Error('Request bounded current SVG hit geometry indices within the existing 64 MP sampling budget.');
  if(typeof id!=='string'||!/^[0-9a-f-]{36}$/.test(id))throw Error('Start native design export with a new job ID.');if(this.busy)throw Error('Finish or cancel the current design PNG export.');
  validateScene(scene);if(Buffer.byteLength(JSON.stringify(scene))>64*1024*1024)throw Error('Export a native design page below 64 MiB of embedded sources.');
  if(linkHitSources&&([...scene.objects,...(scene.groups||[])].some(n=>n.styles?.length||n.blend&&n.blend!=='normal'||n.opacity!==undefined&&n.opacity!==0&&n.opacity!==1)||scene.objects.some(n=>nodePaints(n).some(p=>p!==null&&p!==undefined&&p!=='#ffffffff')||(n.lines||[]).some(l=>(l.runs||[]).some(r=>r.color!==undefined&&!['#ffffffff','#00000000'].includes(r.color))))))throw Error('Sample SVG hit sources only from effect-free, opaque-white original geometry with unchanged clipping resources.');
  const patternFieldPaints=new Map();for(const node of scene.objects)for(const fill of nodePaints(node))if(fill?.kind==='pattern'&&patternFields?.includes(fill.vectorTile)){
   nativeSvgPatternSource(fill);const previous=patternFieldPaints.get(fill.vectorTile),key=value=>JSON.stringify({matrix:value.matrix,repeat:value.repeat,graph:value.graph});if(previous&&key(previous)!==key(fill))throw Error('Bind each pattern field to one exact retained source, repeat mode and world matrix.');patternFieldPaints.set(fill.vectorTile,fill);
  }if(patternFieldPaints.size!==(patternFields?.length||0))throw Error('Restore every requested pattern field on its declared current scene paint.');
  if(retain&&this.retained){
   const cached=this.retained;if(cached.id===id&&!cached.canceled&&structure(cached.scene)===structure(scene)){
    if(JSON.stringify(cached.scene)===JSON.stringify(scene)&&cached.engine.renderMode===this.photoEngine.renderMode)return {...cached.result,retained:{update:'hit',document:cached.document}};
    return this.pose(cached,scene);
   }await this.closePreview(undefined,{keepSources:true});
  }else if(this.retained?.id===id)throw Error('Use a distinct job ID for exports and retained previews.');
  const root=path.join(this.root,id),entry={id,root,captured:[],canceled:false,settled:false,engine:null};entry.jobs=new PhotoGraphJobs({createEngine:()=>new ScratchPhotoEngine({jobs:entry.jobs,binary:this.binary,root,label:'design',renderMode:this.photoEngine.renderMode})});entry.engine=entry.jobs.ensureEngine();entry.engine.renderMode=this.photoEngine.renderMode;this.active.set(id,entry);
  entry.layers=new Map();entry.textRows=new Map();const strokePaths=new Map(),strokePaints=new Map(),backgroundPaints=new Map();let strokeBytes=0,backgroundBytes=0,backgroundRows=0;const sourceCandidates=new Map();let candidateBytes=0,sourceHits=0,sourcePrepared=0;const captured=entry.captured,check=()=>{if(entry.canceled)throw entry.cancelError||designCanceled();},execute=(command,params={})=>command.startsWith('canvas.')?entry.engine.request(command,params):entry.engine.request('engine.execute',{command,params});
  const captureStroke=async(layer,node,fill,region)=>{
   if(!outlineTargets?.includes(node.textId))return;
   let result;try{result=await execute('canvas.designStrokeContours',{layer,...region});}catch(error){if(/unknown (method|command)|unsupported method/i.test(error.message))throw Error('Update the native stroke-union worker before vector export, or choose PNG.',{cause:error});throw error;}if(result.strokeUnionContours!==true||region?.band&&result.strokeClipContours!==true)throw Error('Update the native stroke-union worker before vector export, or choose PNG.');const shape=result.path;validateNativePath(shape);
   if(shape.inverted||shape.fillRule!=='nonzero'||shape.subpaths.some(s=>!s.closed||!['combine','join'].includes(s.op)))throw Error('Keep expanded vector strokes as closed, nonzero union contours before SVG/PDF export.');
   const paths=strokePaths.get(node.textId)||[],start=paths.length;if(!Array.isArray(result.unionPaths)||result.unionPaths.length>20000||result.unionPaths.some(d=>typeof d!=='string'||!/^[MLZ0-9eE+ .-]+$/.test(d)))throw Error('Restore complete native union contours before vector export.');for(const d of result.unionPaths){strokeBytes+=Buffer.byteLength(d);if(strokeBytes>16*1024*1024)throw Error('Keep expanded vector strokes below sixteen MiB; split the page before exporting.');paths.push(d);}strokePaths.set(node.textId,paths);if(paths.length>start&&node.lines.some(l=>(l.runs||[]).some(r=>Object.hasOwn(r,'stroke')))){const parts=strokePaints.get(node.textId)||[];parts.push({fill:vectorPaint(fill),indices:Array.from({length:paths.length-start},(_,i)=>start+i)});strokePaints.set(node.textId,parts);}
  };
  let result,failure;const imageFields=[],patternColorFields=[],vectorPaints=new Map(),sourceColors=new Map();let imageBytes=0,imagePixels=0;
  const sampleImageField=async(index,scale,space,fields=imageFields,metadata={},frame=scene)=>{
     const remaining=24*1024*1024-imageBytes;if(remaining<1)throw Error('Keep sampled image fields below 24 MiB and 64 MP per page; split the page or choose PNG.');
     const out=await renderImageField(entry.engine,entry.root,{maxBytes:remaining},check);check();
     if(space==='page'&&(out.width!==frame.width||out.height!==frame.height))throw Error('Restore the exact canonical placed-image page frame before SVG export.');
     if(out.x!==0||out.y!==0||out.mime!=='image/png'||out.profile!=='sRGB'||out.normalized!==true||!Number.isSafeInteger(out.width)||!Number.isSafeInteger(out.height)||out.width<1||out.height<1||out.width>4096||out.height>4096||out.width*out.height>16_000_000||typeof out.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(out.base64)||out.base64.length>32*1024*1024)throw Error('Restore the exact normalized native image field before SVG export, or choose PNG.');
     const range=out.normalizedRange;if(!range||!Array.isArray(range.min)||!Array.isArray(range.max)||range.min.length!==4||range.max.length!==4||range.min.some((v,i)=>!Number.isFinite(v)||!Number.isFinite(range.max[i])||v<0||range.max[i]>1||v>range.max[i]))throw Error('Preserve image HDR and color range until the native source can prove normalized RGBA samples before encoding.');
     const length=Buffer.byteLength(out.base64,'base64');if(length>remaining||imagePixels+out.width*out.height>64_000_000)throw Error('Keep sampled image fields below 24 MiB and 64 MP per page; split the page or choose PNG.');
     const bytes=Buffer.from(out.base64,'base64');if(bytes.length<33||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString('ascii',12,16)!=='IHDR'||bytes.readUInt32BE(16)!==out.width||bytes.readUInt32BE(20)!==out.height||bytes[24]!==8||bytes[25]!==6)throw Error('Restore exact full-size RGBA8 PNG image-field geometry before exporting.');
     imageBytes+=length;imagePixels+=out.width*out.height;fields.push({source:index,...out,...metadata,sourceScale:space==='page'?[1,1]:scale,...(space?{space}:{}),...(sourceColors.has(index)?{sourceColor:sourceColors.get(index)}:{})});
  };
  try{await entry.jobs.within(async()=>{
   await fs.mkdir(root,{recursive:true,mode:0o700});
   const nodes=[...(scene.masks||[]).map((node,index)=>['mask-'+index,node]),...scene.objects.entries()],nodeByKey=new Map(nodes),sources=new Map(),sourceScales=new Map(),previous=await this.photoEngine.request('session.list');
   const sourceFonts=new NativeFonts({engine:entry.engine,root,resources:this.renderer.fonts?.resources});
   const tileIds=new Map(),patternTiles=[];let tileBytes=0,tilePixels=0;
   if(outlineTargets)for(const [,node]of nodes)if(outlineTargets.includes(node.textId))for(const fill of nodePaints(node))if(fill?.kind==='pattern'&&fill.vectorTile&&!patternFieldPaints.has(fill.vectorTile)){const key=patternKey(fill);if(tileIds.has(fill.vectorTile)&&tileIds.get(fill.vectorTile)!==key)throw Error('Use a unique vector pattern identifier for each processed source.');tileIds.set(fill.vectorTile,key);if(tileIds.size>64)throw Error('Keep vector patterns within sixty-four source tiles per page.');}
   try{const assets=[],patterns=new Set();for(const [i,node]of nodes){if(node.kind==='image')assets.push([i,node.graph]);for(const fill of nodePaints(node))if(fill?.kind==='pattern'){const key=patternKey(fill);if(!patterns.has(key)){patterns.add(key);assets.push([key,fill.graph]);}}}for(const [index,graph]of assets){
    check();const sourceKey=retain||this.sourceCache.size?await this.sourceKey(graph):null,cached=sourceKey&&(sourceCandidates.get(sourceKey)||this.sourceCache.get(sourceKey)),file=path.join(root,'source-'+index+'.pcraft');
    if(cached){await writeAtomicFile(file,cached);sourceHits++;if(this.sourceCache.has(sourceKey)){this.sourceCache.delete(sourceKey);this.sourceCache.set(sourceKey,cached);}}
    else{
     const capture=await this.renderer.captureScene({id:'design:'+id+':'+index,graph}),owned={id:capture.id,path:path.join(this.photoRoot,'history',capture.id+'.pcraft')};captured.push(owned);const record=await this.store.read('history',capture.id);if(record?.checkpoint!==owned.path)throw Error('The Photo source checkpoint is missing; keep the design and retry.');
     const verified=await readRetainedCheckpoint(record.checkpoint,{root:this.photoRoot,expectedSourceHash:record.checkpointHash,signal:this.renderer.jobs?.signal}),stat={size:verified.size};
     await fs.copyFile(record.checkpoint,file);await readRetainedCheckpoint(file,{root,expectedSourceHash:verified.sourceHash,signal:this.renderer.jobs?.signal});sourcePrepared++;
     if(retain&&sourceKey&&sourceCandidates.size<SOURCE_CACHE_ENTRIES&&stat.size<=SOURCE_CACHE_BYTES-candidateBytes){const bytes=await fs.readFile(file);if(bytes.length<=SOURCE_CACHE_BYTES-candidateBytes){sourceCandidates.set(sourceKey,bytes);candidateBytes+=bytes.length;}}
    }
    check();
    await sourceFonts.prepareGraph(graph);
    const opened=await openDesignCheckpoint(entry,file);try{if(opened.warnings?.length)throw Error('Review Photo source warnings before design export: '+opened.warnings.join('; '));if(graph.crop){const c=graph.crop;await execute('image.crop',{x:Math.round(c.x),y:Math.round(c.y),width:Math.round(c.w),height:Math.round(c.h),deleteCroppedPixels:false});}const resize=outputResample(graph);if(resize){sourceScales.set(index,[Math.round(graph.crop?.w||opened.width)/resize.width,Math.round(graph.crop?.h||opened.height)/resize.height]);await this.renderer.resample(entry.engine,resize);}if(graph.nativeSource&&imageSources?.includes(index)){
     if(!imagePlacementSources?.includes(index))throw Error('Sample retained managed sources only through their canonical placed-image field.');
     const original=await this.store.read('imports',graph.nativeSource.id),color=await entry.engine.request('canvas.rgbWorkingProfile',{}),info=await entry.engine.request('doc.inspect');if(!original||original.sourceHash!==graph.nativeSource.sourceHash||!['srgb','display-p3','adobe-rgb-compat','prophoto-compat'].includes(original.workingProfile)||![8,16,32].includes(original.depth)||!['srgb','display-p3','adobe-rgb-compat','prophoto-compat'].includes(color.profile)||![8,16,32].includes(info.depth))throw Error('Keep unproved ICC/CMYK sources in native PNG until their exact managed source conversion is verified.');
     sourceColors.set(index,{kind:'native-source',sourceHash:graph.nativeSource.sourceHash,originalProfile:original.workingProfile,originalDepth:original.depth,profile:color.profile,depth:info.depth,conversion:'native-graph-and-freeze-linear-srgb-v1'});
    }await execute('canvas.freezePhotoSource',{});if(nodeByKey.get(index)?.imageFilters?.length)await execute('canvas.designImageFilters',{filters:nodeByKey.get(index).imageFilters});if(nodeByKey.get(index)?.imageCrop){const c=nodeByKey.get(index).imageCrop;await execute('image.crop',{x:Math.round(c.x),y:Math.round(c.y),width:Math.round(c.w),height:Math.round(c.h),deleteCroppedPixels:false});}const saved=await withGeneratedSources({root:entry.root,engine:entry.engine,jobs:entry.jobs},()=>entry.engine.request('doc.save',{path:file,format:'pcraft'}));if(saved.warnings?.length)throw Error('The design source requires review: '+saved.warnings.join('; '));if(imageSources?.includes(index)&&!imagePlacementSources?.includes(index)){
     await sampleImageField(index,sourceScales.get(index)||[1,1]);
    }if([...tileIds.values()].includes(index)){
     const out=await renderOutput(entry.engine,entry.root,{maxSide:4096},check),ids=[...tileIds].filter(([,key])=>key===index).map(([id])=>id);
     if(out.mime!=='image/png'||!Number.isInteger(out.width)||!Number.isInteger(out.height)||out.width<1||out.height<1||out.width>4096||out.height>4096||out.width*out.height>16_000_000||typeof out.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(out.base64))throw Error('Restore bounded native PNG pattern tiles before vector export.');
     tileBytes+=Buffer.byteLength(out.base64,'base64')*ids.length;tilePixels+=out.width*out.height*ids.length;if(tileBytes>32*1024*1024||tilePixels>64_000_000)throw Error('Keep vector pattern tiles below 32 MiB and 64 MP per page.');
     const png=decode(Buffer.from(out.base64,'base64'));if(png.width!==out.width||png.height!==out.height||png.depth!==8||![3,4].includes(png.channels))throw Error('Restore eight-bit native RGB or RGBA pattern tiles before vector export.');
     let alphaMin=255,alphaMax=png.channels===3?255:0;if(png.channels===4)for(let i=3;i<png.data.length;i+=4){alphaMin=Math.min(alphaMin,png.data[i]);alphaMax=Math.max(alphaMax,png.data[i]);}
     for(const id of ids)patternTiles.push({id,mime:out.mime,width:out.width,height:out.height,base64:out.base64,alphaMin,alphaMax});
    }}finally{await entry.engine.request('doc.close',{index:opened.index});}
    sources.set(index,file);
   }}finally{if(!(await this.renderer.jobs?.skipNativeCleanup())&&previous.active!==null&&previous.active!==undefined)await this.photoEngine.request('engine.execute',{command:'document.activate',params:{document:previous.active}});}
   for(const [source,pattern]of patternFieldPaints){
    check();let document;try{
     const before=await entry.engine.request('session.list'),opened=await entry.engine.request('doc.new',{width:patternWindow.width,height:patternWindow.height,mode:'rgb',depth:32,background:'transparent'});if(opened.document!==before.documents.length)throw Error('Append one export-owned pattern field without replacing another native document.');document=opened.document;
     const placed={...pattern,matrix:pattern.matrix.map((value,i)=>i===4?value-patternWindow.x:i===5?value-patternWindow.y:value)},shape=await execute('shape.create',{kind:'rect',rect:[0,0,patternWindow.width,patternWindow.height],fill:[1,1,1,1]});await execute('canvas.designPattern',{layer:shape.layer,pattern:placed,path:sources.get(patternKey(pattern))});await execute('canvas.freezePhotoSource');await sampleImageField(source,[1,1],'page',patternColorFields,{role:'pattern',matrix:[...pattern.matrix],repeat:pattern.repeat,...(patternFrame?{pageFrame:{...patternWindow}}:{})},patternWindow);
    }finally{if(document!==undefined)await entry.engine.request('doc.close',{index:document});}
   }
   const fonts=new Map();let fontBytes=0;for(const font of scene.fonts){check();const bytes=Buffer.from(font.base64,'base64');if(bytes.length>8*1024*1024)throw Error('Choose a native design font below eight MiB.');const file=path.join(root,createHash('sha256').update(bytes).digest('hex')+'.font');await writeAtomicFile(file,bytes);const alias='CanvasExport_'+createHash('sha256').update(font.id).update(bytes).digest('hex'),registered=await entry.engine.request('canvas.registerFont',{path:file,alias});if(!Number.isSafeInteger(registered.byteLength))throw Error('Restore the verified native font decoder before design export.');fontBytes+=registered.byteLength;if(fontBytes>64*1024*1024)throw Error('Export fewer font faces; expanded font data exceeds sixty-four MiB.');const family=registered.families.includes(alias)?alias:null;if(!family)throw Error('Restore the exact isolated font face before native export.');fonts.set(font.id,family);}
   // Design inputs are already linear RGB; encoded-RGB text gamma would apply a second color transform.
   await entry.engine.request('canvas.designLinearText',{});
   check();const page=await entry.engine.request('doc.new',{width:scene.width,height:scene.height,mode:'rgb',depth:32,background:'transparent'});
   if(scene.background!==null)await execute('edit.fill',{contents:'color',color:nativeColor(scene.background,32),opacity:100,mode:'normal'});
   for(const [index,node]of nodes){
    entry.layers.set(index,[]);check();const props={opacity:node.opacity??1,blend:node.blend||'normal'},matrix=node.matrix;
    if(node.kind==='image'){
     const {source,placed}=await placeDesignSource(entry,sources.get(index));
     const scale=sourceScales.get(index)||[1,1],transform=[matrix[0]*scale[0],matrix[1]*scale[0],matrix[2]*scale[1],matrix[3]*scale[1],matrix[4],matrix[5]];transform[4]-=transform[0]*source.width/2+transform[2]*source.height/2;transform[5]-=transform[1]*source.width/2+transform[3]*source.height/2;
     if(!await emptyImage(entry.engine,placed.layer))await execute('edit.transform',{layer:placed.layer,matrix:transform});
     if(imagePlacementSources?.includes(index)){
      const before=await entry.engine.request('session.list'),isolated=await entry.engine.request('doc.new',{width:scene.width,height:scene.height,mode:'rgb',depth:32,background:'transparent'});
      try{
       if(isolated.document!==before.documents.length)throw Error('Restore the append-only owned image-field document before export.');
       await execute('document.activate',{document:page.document});const copied=await execute('layer.copyToDocument',{document:isolated.document,layers:[placed.layer]});
       if(!Array.isArray(copied.layers)||copied.layers.length!==1||!Number.isSafeInteger(copied.layers[0]))throw Error('Restore the exact isolated placed image before source sampling.');
       await execute('document.activate',{document:isolated.document});await execute('layer.setProps',{layer:copied.layers[0],opacity:1,blend:'normal'});await execute('canvas.freezePhotoSource',{});await sampleImageField(index,[1,1],'page');
      }finally{await entry.engine.request('doc.close',{index:isolated.document});await execute('document.activate',{document:page.document});}
     }
     await execute('layer.setProps',{layer:placed.layer,...props});entry.layers.get(index).push(placed.layer);entry.layers.set(index,await decorate(execute,entry.layers.get(index),node,entry.layers));continue;
    }
    if(node.kind==='text'){
     const textLayers=[],backgroundLayers=[];let flow=null,flowShape;
     if(node.curve?.path.subpaths.length>1){flowShape=(await execute('shape.create',{kind:'path',path:node.curve.path,fill:null})).layer;await execute('layer.setProps',{layer:flowShape,visible:false});const measured=await execute('canvas.designPathInfo',{layer:flowShape});let before=0;flow=(node.curve.flip?measured.subpaths.reverse():measured.subpaths).map((segment,i,all)=>{const row={...segment,before,last:i===all.length-1};before+=segment.length;return row;});}
     const prepareLine=async(lineIndex,line,measureEmpty=false)=>{
      const positioned=[];for(const segment of flow||[null]){
      check();if(!line.text&&!measureEmpty)continue;
      const created=await execute('type.create',{text:line.text,font:fonts.get(node.font),size:node.size,weight:node.weight,italic:node.fauxItalic?false:node.italic,fauxBold:!!node.fauxBold,fauxItalic:!!node.fauxItalic,tracking:node.tracking||0,color:nativeColor(node.fill===null?'#00000000':paint(node.fill),32),underline:!!node.underline,strikethrough:!!node.strikethrough,direction:line.direction||'ltr',...(line.justifyWidth?{box:[0,0,line.justifyWidth,Math.max(node.size*10,200)],align:'justifyAll'}:{}),x:0,y:0}),transform=[...matrix],offset=[line.x,line.y];
      if(created.warnings?.length)throw Error('Review native design text warnings: '+created.warnings.join('; '));
      transform[4]+=matrix[0]*line.x+matrix[2]*line.y;transform[5]+=matrix[1]*line.x+matrix[3]*line.y;
      if(line.runs?.length)await execute('type.edit',{layer:created.layer,runs:line.runs.map(({stroke,fill,...run})=>({...run,font:fonts.get(run.font),italic:run.fauxItalic?false:run.italic,color:nativeColor(run.color,32)}))});
      if(node.warp)await execute('type.warpText',{layer:created.layer,...textWarpParams(node.warp)});
      if(node.curve){let shape=flowShape,start=node.curve.start;if(segment){const flat=await execute('canvas.designTextInfo',{layer:created.layer,aliases:[...new Set([fonts.get(node.font),...(line.runs||[]).map(r=>fonts.get(r.font))])]});if(flat.lines.length!==1)throw Error('Keep native flow text on its original positioned line.');start-=(flat.lines[0].x1-flat.lines[0].x0)*(node.curve.align==='right'?1:node.curve.align==='center'?.5:0)+segment.before;}else{shape=(await execute('shape.create',{kind:'path',path:node.curve.path,fill:null})).layer;await execute('layer.setProps',{layer:shape,visible:false});}await execute('type.attachToPath',{layer:created.layer,shape,subpath:segment?.subpath||0,start,flip:node.curve.flip});await execute('type.setStyle',{layer:created.layer,align:segment?'left':node.curve.align});if(segment)await execute('canvas.designFlowPath',{layer:created.layer,start,last:segment.last});transform.splice(0,6,...matrix);}
      const layout=await execute('canvas.designTextInfo',{layer:created.layer,aliases:[...new Set([fonts.get(node.font),...(line.runs||[]).map(r=>fonts.get(r.font))])]});
      if(!node.curve&&(line.direction==='rtl'||line.justifyWidth)){if(layout.lines.length!==1)throw Error('The native paragraph did not retain the editor line. Adjust the line width or font before exporting.');const baseline=layout.lines[0];offset[0]-=baseline.x0;offset[1]-=baseline.baseline;transform[4]-=matrix[0]*baseline.x0+matrix[2]*baseline.baseline;transform[5]-=matrix[1]*baseline.x0+matrix[3]*baseline.baseline;}
      positioned.push({created,transform,layout,segment,offset});
      }
      return positioned;
     };
     const params=node.warp?textWarpParams(node.warp):null,activeWarp=params&&params.style!=='none'&&(params.bend||params.horizontalDistortion||params.verticalDistortion),sharedWarp=activeWarp&&node.lines.length>1;
     let prepared;
     if(sharedWarp){
      prepared=[];const bounds=[Infinity,Infinity,-Infinity,-Infinity];
      for(const [i,line]of node.lines.entries()){
       const positioned=await prepareLine(i,line,true);prepared.push(positioned);
       for(const item of positioned){
        const b=item.layout.bounds;if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)||item.layout.caretMasks!==true)throw Error('Paragraph warp requires the current native outline-font pipeline. Keep the design open and choose an outline font or update Canvas.');
        const [x,y]=item.offset;
        bounds[0]=Math.min(bounds[0],b[0]+x);bounds[1]=Math.min(bounds[1],b[1]+y);bounds[2]=Math.max(bounds[2],b[2]+x);bounds[3]=Math.max(bounds[3],b[3]+y);
       }
      }
      for(const positioned of prepared)for(const item of positioned){const [x,y]=item.offset;item.warpBounds=[bounds[0]-x,bounds[1]-y,bounds[2]-x,bounds[3]-y];}
     }
     for(const [lineIndex,line]of node.lines.entries()){
      const positioned=prepared?.[lineIndex]||await prepareLine(lineIndex,line,retain||outlineTargets?.includes(node.textId));
      const flowLayers=flow?positioned.map(p=>p.created.layer):undefined;
      if(flow)for(const id of flowLayers)await execute('layer.setProps',{layer:id,visible:false});
      for(const {created,transform,layout,segment,warpBounds,offset}of positioned){
      const fills=textFillRanges(node,line,!!flow||!!sharedWarp),vectorRanges=outlineTargets?.includes(node.textId)?textFillRanges(node,line,true):null,vectorPaints=vectorRanges&&characterPaints(node)?vectorRanges:undefined;if(vectorPaints?.some(f=>typeof f.fill!=='string'&&!['linear','radial','pattern'].includes(f.fill?.kind)))throw Error('Use solid or linear/radial character fills for vector export until pattern range ownership is connected.');
      const overlines=(node.backgrounds||[]).filter(b=>b.decoration==='overline'&&(b.line??0)===lineIndex).map(b=>({start:b.start,end:b.end,y:b.y-line.y+(!node.curve&&(line.direction==='rtl'||line.justifyWidth)?layout.lines[0].baseline:0),height:b.height}));
      if((retain&&Number.isInteger(index)||outlineTargets?.includes(node.textId))&&node.textId){const rows=entry.textRows.get(node.textId)||[];rows.push({object:index,line:lineIndex,layer:created.layer,transform:[...transform],baseMatrix:[...matrix],overlines,...(vectorPaints?{vectorPaints}:{}),...(warpBounds?{warpBounds:[...warpBounds]}:{})});entry.textRows.set(node.textId,rows);}
      if(!line.text){await execute('layer.setProps',{layer:created.layer,visible:false});continue;}
      if(!flow||segment===flow[0]){
      const strokeLayers=[],ranges=textStrokeRanges(node,line)??(flow||node.warp?(node.stroke?[{start:0,end:[...line.text].length,stroke:node.stroke}]:[]):null),strokes=ranges===null?(node.stroke?[{stroke:node.stroke}]:[]):ranges;
      const shapedResult=ranges?.length?await entry.engine.request('canvas.designGlyphStrokes',{layer:created.layer,matrix:transform,ranges:paintRangeGroups(ranges,'stroke'),flowLayers,warpBounds}):{layers:[],partitions:[]},shaped=shapedResult.layers;
      if(shapedResult.partitions?.length){
       const contributions=[];
       const paintStroke=async(layer,item,region)=>{
        const stroke=item.stroke;await execute('shape.edit',{layer,fill:null,stroke:{width:stroke.width,color:nativeColor('#ffffffff',32),cap:stroke.cap||'butt',join:stroke.join||'miter',miterLimit:stroke.miterLimit||4,dashes:stroke.dashes||[],dashOffset:stroke.dashOffset||0}});
        await execute('canvas.designStroke',{layer,matrix:transform,uniform:!!stroke.uniform,deform:shapedResult.deform,...(shapedResult.deform?{band:region?.band}:{})});await captureStroke(layer,node,stroke.color,shapedResult.deform?undefined:region);const coverage=(await execute('layer.duplicate',{layer,inPlace:true})).layer;
        const fill=stroke.color,paint=typeof fill==='string'?{kind:'linear',matrix:[1,0,0,1,0,0],coords:[0,0,1,0],stops:[[0,...nativeColor(fill,8)]]}:fill;
        await execute(paint.kind==='pattern'?'canvas.designPattern':'canvas.designGradient',paint.kind==='pattern'?{layer,pattern:paint,path:sources.get(patternKey(paint))}:{layer,gradient:paint});contributions.push({layer,coverage,...(shapedResult.deform?{}:region)});
       };
       for(const [i,item]of strokes.entries())if(shaped[i]!==null)await paintStroke(shaped[i],item,{});
       for(const partition of shapedResult.partitions){for(const [i,part]of partition.parts.entries()){const layer=i===partition.parts.length-1?partition.layer:(await execute('layer.duplicate',{layer:partition.layer,inPlace:true})).layer;await paintStroke(layer,strokes[part.range],{matrix:partition.matrix,band:part.band});}}
       const merged=await execute('canvas.mergeGlyphPaints',{stroke:true,parts:contributions});await execute('layer.moveTo',{layer:merged.layer,target:created.layer,position:node.strokeFirst?'below':'above'});strokeLayers.push(merged.layer);
      }else{
      for(const [i,item]of strokes.entries()){let outline;if(ranges===null){outline=(await execute('layer.duplicate',{layer:created.layer,inPlace:true})).layer;await execute('type.convertToShape',{layer:outline});}else{outline=shaped[i];if(outline===null)continue;}const stroke=item.stroke;await execute('shape.edit',{layer:outline,fill:null,stroke:{width:stroke.width,color:nativeColor(paint(stroke.color),32),cap:stroke.cap||'butt',join:stroke.join||'miter',miterLimit:stroke.miterLimit||4,dashes:stroke.dashes||[],dashOffset:stroke.dashOffset||0}});await entry.engine.request('canvas.designStroke',{layer:outline,matrix:transform,uniform:!!stroke.uniform,deform:shapedResult.deform});await captureStroke(outline,node,stroke.color);const fill=stroke.color;if(fill&&typeof fill==='object')await entry.engine.request(fill.kind==='pattern'?'canvas.designPattern':'canvas.designGradient',fill.kind==='pattern'?{layer:outline,pattern:fill,path:sources.get(patternKey(fill))}:{layer:outline,gradient:fill});await execute('layer.moveTo',{layer:outline,target:created.layer,position:node.strokeFirst?'below':'above'});strokeLayers.push(outline);}
      }
      const fillLayers=[];
      if(fills!==null){
       const fillResult=fills.length?(await entry.engine.request('canvas.designGlyphFills',{layer:created.layer,matrix:transform,overlines,ranges:paintRangeGroups(fills,'fill'),flowLayers,warpBounds})):{layers:[],partitions:[]},paths=fillResult.layers;
       const paintFill=async(layer,item)=>{const gradient=typeof item.fill==='string'?{kind:'linear',matrix:[1,0,0,1,0,0],coords:[0,0,1,0],stops:[[0,...nativeColor(item.fill,8)]]}:item.fill;await entry.engine.request(gradient.kind==='pattern'?'canvas.designPattern':'canvas.designGradient',gradient.kind==='pattern'?{layer,pattern:gradient,path:sources.get(patternKey(gradient))}:{layer,gradient});};
       const contributions=[];const keepCoverage=async layer=>fillResult.reference?(await execute('layer.duplicate',{layer,inPlace:true})).layer:null;
       for(const [i,item]of fills.entries()){const layer=paths[i];if(layer===null)continue;const coverage=await keepCoverage(layer);await paintFill(layer,item);await execute('layer.moveTo',{layer,target:created.layer,position:'above'});fillLayers.push(layer);if(coverage)contributions.push({layer,coverage});}
       for(const part of fillResult.deformed||[]){const coverage=await keepCoverage(part.layer);await paintFill(part.layer,fills[part.range]);fillLayers.push(part.layer);contributions.push({layer:part.layer,coverage});}
       for(const partition of fillResult.partitions||[]){
        const coverage=await keepCoverage(partition.layer),parts=[];for(const [i,part]of partition.parts.entries()){const layer=i===partition.parts.length-1?partition.layer:(await execute('layer.duplicate',{layer:partition.layer,inPlace:true})).layer;await paintFill(layer,fills[part.range]);parts.push({layer,band:part.band});}
        const merged=await execute('canvas.mergeGlyphPaints',{matrix:partition.matrix,parts});fillLayers.push(merged.layer);contributions.push({layer:merged.layer,coverage});
       }
       if(fillResult.reference){const merged=await execute('canvas.mergeGlyphPaints',{reference:fillResult.reference,parts:contributions});fillLayers.splice(0,fillLayers.length,merged.layer);await execute('layer.moveTo',{layer:merged.layer,target:created.layer,position:'above'});}
       await execute('layer.setProps',{layer:created.layer,visible:false});
      }else{
       await execute('type.edit',{layer:created.layer,transform});
       await entry.engine.request('canvas.designTextInfo',{layer:created.layer,aliases:[...new Set([fonts.get(node.font),...(line.runs||[]).map(r=>fonts.get(r.font))])]});
       let filled=created.layer;
       if(node.fill&&typeof node.fill==='object'){filled=(await execute('layer.duplicate',{layer:created.layer,inPlace:true})).layer;await entry.engine.request(node.fill.kind==='pattern'?'canvas.designPattern':'canvas.designGradient',node.fill.kind==='pattern'?{layer:filled,pattern:node.fill,path:sources.get(patternKey(node.fill))}:{layer:filled,gradient:node.fill});await execute('layer.setProps',{layer:created.layer,visible:false});}
       fillLayers.push(filled);
      }
      if(!fillLayers.length&&!strokeLayers.length)fillLayers.push(created.layer);textLayers.push(...(node.strokeFirst?[...strokeLayers,...fillLayers]:[...fillLayers,...strokeLayers]));

      }
      const visual=[...layout.clusters].sort((a,b)=>a.x-b.x),advances=new Map(visual.map((c,i)=>[c,line.justifyWidth?Math.max(c.advance,(visual[i+1]?.x??layout.lines[0].x1)-c.x):c.advance]));
      for(const [source,box]of (node.backgrounds||[]).entries()){
       if(box.decoration||(box.line??0)!==lineIndex)continue;let vectorBackground;
       if(outlineTargets?.includes(node.textId)){vectorBackground={source,fill:vectorPaint(box.fill),paths:[]};backgroundBytes+=Buffer.byteLength(JSON.stringify(vectorBackground));if(++backgroundRows>10000||backgroundBytes>16*1024*1024)throw Error('Keep vector character backgrounds within ten thousand contributions and sixteen MiB; split the page.');const parts=backgroundPaints.get(node.textId)||[];parts.push(vectorBackground);backgroundPaints.set(node.textId,parts);}
       const advanced=node.curve||line.direction==='rtl'||line.justifyWidth,regions=advanced&&Number.isInteger(box.start)?layout.clusters.filter(c=>c.visible&&c.start<box.end&&c.end>box.start).map(c=>{const advance=advances.get(c),count=Math.max(1,c.end-c.start),a=Math.max(0,box.start-c.start)/count,b=Math.min(count,box.end-c.start)/count;return {x:node.curve?c.x+advance*(c.rtl?1-b:a):line.x+c.x-layout.lines[0].x0+advance*(c.rtl?1-b:a),y:node.curve?box.y-line.y:box.y,width:advance*(b-a),height:box.height,frame:node.curve?c.frame:null};}):[box];
       for(const r of regions){if(r.width<=0)continue;const f=r.frame||[1,0,0,1,0,0],m=matrix,t=[m[0]*f[0]+m[2]*f[1],m[1]*f[0]+m[3]*f[1],m[0]*f[2]+m[2]*f[3],m[1]*f[2]+m[3]*f[3],m[0]*f[4]+m[2]*f[5]+m[4],m[1]*f[4]+m[3]*f[5]+m[5]];t[4]+=t[0]*(r.x+r.width/2)+t[2]*(r.y+r.height/2);t[5]+=t[1]*(r.x+r.width/2)+t[3]*(r.y+r.height/2);const bg=await execute('shape.create',{kind:'rect',rect:[-r.width/2,-r.height/2,r.width,r.height],fill:nativeColor(paint(box.fill),32)});if(activeWarp){const bounds=warpBounds||layout.bounds;if(!Array.isArray(bounds)||bounds.length!==4||!bounds.every(Number.isFinite))throw Error('Restore current native text bounds before deforming character backgrounds.');await execute('shape.edit',{layer:bg.layer,transform:[1,0,0,1,r.x+r.width/2-offset[0],r.y+r.height/2-offset[1]]});await execute('edit.transform.warp',{layer:bg.layer,rect:[Math.floor(bounds[0]),Math.floor(bounds[1]),Math.ceil(bounds[2]),Math.ceil(bounds[3])],warp:{style:params.style,bend:params.bend,hDistort:params.horizontalDistortion,vDistort:params.verticalDistortion,vertical:params.orientation==='vertical',bounds}});await execute('shape.edit',{layer:bg.layer,transform});}else await execute('shape.edit',{layer:bg.layer,transform:t});if(vectorBackground){const shape=(await execute('shape.info',{layer:bg.layer})).path;validateNativePath(shape);if(shape.inverted||shape.fillRule!=='nonzero'||shape.subpaths.some(s=>!s.closed||!['combine','join'].includes(s.op)))throw Error('Restore closed nonzero character background contours before vector export.');const d=nativePathD(shape);backgroundBytes+=Buffer.byteLength(d);if(backgroundBytes>16*1024*1024)throw Error('Keep vector character background contours below sixteen MiB; split the page.');vectorBackground.paths.push(d);}if(box.fill&&typeof box.fill==='object')await entry.engine.request(box.fill.kind==='pattern'?'canvas.designPattern':'canvas.designGradient',box.fill.kind==='pattern'?{layer:bg.layer,pattern:box.fill,path:sources.get(patternKey(box.fill))}:{layer:bg.layer,gradient:box.fill});await execute('layer.moveTo',{layer:bg.layer,target:positioned[0].created.layer,position:'below'});backgroundLayers.push(bg.layer);}
      }
     }
     }
     const styled=await decorate(execute,textLayers,{...node,clips:[],opacity:1,blend:'normal'},entry.layers);entry.layers.set(index,await decorate(execute,[...backgroundLayers,...styled],{...node,styles:[]},entry.layers));for(const layer of entry.layers.get(index))await execute('layer.setProps',{layer,...props});continue;
    }
    const params={kind:node.kind==='rect'&&node.radius?'roundedRect':node.kind,fill:node.fill===null?null:nativeColor(paint(node.fill),32)};
    if(node.kind==='path')params.path=node.path;else{params.rect=[-node.width/2,-node.height/2,node.width,node.height];if(node.radius)params.radii=node.radius;}
    if(node.stroke)params.stroke={width:node.stroke.width,color:nativeColor(paint(node.stroke.color),32),cap:node.stroke.cap||'butt',join:node.stroke.join||'miter',miterLimit:node.stroke.miterLimit||4,dashes:node.stroke.dashes||[],dashOffset:node.stroke.dashOffset||0};
    const split=!!node.stroke||node.strokeFirst||node.fill&&typeof node.fill==='object'||node.stroke?.color&&typeof node.stroke.color==='object';
    const passes=split?[...(node.fill===null?[]:[{...params,stroke:undefined}]),...(params.stroke?[{...params,fill:null}]:[])]:[params];if(split&&node.strokeFirst)passes.reverse();
    for(const pass of passes){const created=await execute('shape.create',pass);if(pass.stroke)await entry.engine.request('canvas.designStroke',{layer:created.layer,matrix,uniform:!!node.stroke.uniform});else await execute('shape.edit',{layer:created.layer,transform:matrix});if(vectorSources?.includes(index)){
     let paths,fillRule='nonzero';if(pass.stroke){const row=await execute('canvas.designStrokeContours',{layer:created.layer});validateNativePath(row.path);if(row.path.inverted||row.path.fillRule!=='nonzero'||row.path.subpaths.some(s=>!s.closed||!['combine','join'].includes(s.op))||row.strokeUnionContours!==true||!Array.isArray(row.unionPaths)||row.unionPaths.length>20000||row.unionPaths.some(d=>typeof d!=='string'||!/^[MLZ0-9eE+ .-]*$/.test(d)))throw Error('Restore complete native union stroke contours before SVG paint export.');paths=row.unionPaths;}else{const row=await execute('shape.info',{layer:created.layer});validateNativePath(row.path);if(row.path.inverted||row.path.subpaths.some(s=>!['combine','join',undefined].includes(s.op)))throw Error('Keep unproved vector Boolean paint geometry in native PNG.');fillRule=row.path.fillRule||'nonzero';const d=nativePathD(row.path);paths=d?[d]:[];}
     for(const d of paths){strokeBytes+=Buffer.byteLength(d);if(strokeBytes>16*1024*1024)throw Error('Keep cumulative native vector paint contours below sixteen MiB.');}
     const parts=vectorPaints.get(index)||[];parts.push({paint:pass.stroke?'stroke':'fill',fillRule,paths});vectorPaints.set(index,parts);
    }const gradient=split?(pass.stroke?node.stroke.color:node.fill):null;if(gradient&&typeof gradient==='object')await entry.engine.request(gradient.kind==='pattern'?'canvas.designPattern':'canvas.designGradient',gradient.kind==='pattern'?{layer:created.layer,pattern:gradient,path:sources.get(patternKey(gradient))}:{layer:created.layer,gradient});await execute('layer.setProps',{layer:created.layer,...props});entry.layers.get(index).push(created.layer);}entry.layers.set(index,await decorate(execute,entry.layers.get(index),node,entry.layers));
   }
   for(let index=0;index<(scene.masks||[]).length;index++)for(const layer of entry.layers.get('mask-'+index))await execute('layer.setProps',{layer,visible:false});
   entry.groups=[];const forest=scene.objects.map((_,i)=>({start:i,end:i+1,layers:entry.layers.get(i)}));
   for(const group of scene.groups||[]){
    check();const members=forest.filter(n=>n.start>=group.start&&n.end<=group.end),layers=members.flatMap(n=>n.layers);
    if(!layers.length)throw Error('Retain visible native layers before grouping the design.');
    for(let i=0;i<layers.length;i++)await execute('layer.select',{layer:layers[i],mode:i?'add':'replace'});
    const created=await execute('layer.groupLayers',{name:'Design group',mode:group.blend||'normal',opacity:(group.opacity??1)*100});const decorated=await decorate(execute,[created.layer],group,entry.layers);entry.groups.push(decorated[0]);const index=forest.indexOf(members[0]);forest.splice(index,members.length,{start:group.start,end:group.end,layers:decorated});
   }
   check();result={...await renderOutput(entry.engine,entry.root,{maxSide:4096,matte,jpeg,avif},check),compositor:'linear-f32'};this.renderInfo=result.rendering;check();if(result.width!==scene.width||result.height!==scene.height)throw Error('The native design export dimensions changed; keep the design and retry.');
   let shadowBytes=0;
   if(outlineTargets){
    result.outlines=[];let bytes=0;
    for(const target of outlineTargets){const node=nodes.find(([,n])=>n.textId===target)?.[1],decorated=node&&(node.underline||node.strikethrough||node.lines.some(l=>(l.runs||[]).some(r=>r.underline||r.strikethrough)));const rows=entry.textRows.get(target);if(!rows?.length)throw Error('Restore the requested editable SVG text source.');const paths=[],referencePaths=[],fillParts=[],fieldRows=[],rich=characterPaints(node);
     for(const row of rows){let rowReference=[];if(row.vectorPaints){const original=await entry.engine.request('canvas.designTextOutlines',{layer:row.layer,matrix:row.transform,...(row.overlines?.length?{overlines:row.overlines}:{}),...(row.warpBounds?{warpBounds:row.warpBounds}:{})});if(original.space!=='document'||!Array.isArray(original.paths)||original.paths.some(d=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]*$/.test(d)))throw Error('Restore the original shared glyph contours before vector export.');rowReference=original.paths;referencePaths.push(...original.paths);bytes+=Buffer.byteLength(original.paths.join(''));if(bytes>16*1024*1024)throw Error('Keep shared glyph references below sixteen MiB; split the page.');}const out=await entry.engine.request('canvas.designTextOutlines',{layer:row.layer,matrix:row.transform,...(paintTargets?.includes(target)?{paintFields:true}:{}),...(coverageTargets?.includes(target)?{coverageContours:true}:{}),...(row.vectorPaints?{paintRanges:row.vectorPaints.map(({start,end})=>({start,end}))}:{}),...(row.overlines?.length?{overlines:row.overlines}:{}),...(row.warpBounds?{warpBounds:row.warpBounds}:{})});if(coverageTargets?.includes(target)&&out.coverageContours!==true)throw Error('Update the native worker before exporting exact text coverage contours.');if(row.overlines?.length&&out.overlineContours!==true)throw Error('Update the native overline worker before vector export, or choose PNG.');if(decorated&&out.paintContours!==true)throw Error('Update the native vector worker before exporting text decorations, or choose PNG.');if(rich&&(decorated||row.overlines?.length)&&out.rangedDecorationContours!==true)throw Error('Update the native character-decoration worker before vector export, or choose PNG.');if(out.space!=='document'||!Array.isArray(out.paths)||out.paths.some(d=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]*$/.test(d)))throw Error('Restore bounded native SVG path data before export.');if(rich){const offset=paths.length;if(row.vectorPaints){if(out.fillContours!==true||!Array.isArray(out.fills)||out.fills.length!==row.vectorPaints.length)throw Error('Update the native character-fill worker before vector export, or choose PNG.');const fillOffset=fillParts.length,seen=new Set();for(const [i,indices]of out.fills.entries()){if(!Array.isArray(indices)||new Set(indices).size!==indices.length||indices.some(n=>!Number.isInteger(n)||n<0||n>=out.paths.length||seen.has(n)))throw Error('Restore complete native character-fill path ownership before vector export.');for(const n of indices)seen.add(n);fillParts.push({fill:vectorPaint(row.vectorPaints[i].fill),indices:indices.map(n=>offset+n)});}if(seen.size!==out.paths.length)throw Error('Restore every native character-fill path before vector export.');if(paintTargets?.includes(target)){if(out.paintFieldContours!==true||!['caret','layers'].includes(out.paintFieldMode)||!Array.isArray(out.paintFields)||out.paintFields.length!==row.vectorPaints.length)throw Error('Update the native bounded SVG paint-field worker before exporting.');const ownership=paintRangeGroups(row.vectorPaints,'fill'),parts=new Map();for(const [i,item]of row.vectorPaints.entries()){const source=out.paintFieldMode==='caret'?out.paintFields[i]:out.fills[i].map(n=>out.paths[n]);if(!Array.isArray(source)||source.some(d=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]+$/.test(d)))throw Error('Restore complete bounded SVG paint fields before exporting.');const group=ownership[i].group;if(!parts.has(group))parts.set(group,{fill:vectorPaint(item.fill),paths:[],indices:[]});parts.get(group).paths.push(...source);parts.get(group).indices.push(fillOffset+i);}fieldRows.push({mode:out.paintFieldMode,reference:rowReference,parts:[...parts.values()]});}}else fillParts.push({fill:vectorPaint(node.fill),indices:out.paths.map((_,i)=>offset+i)});}paths.push(...out.paths);bytes+=Buffer.byteLength(out.paths.join(''));if(bytes>16*1024*1024)throw Error('Keep SVG glyph paths below sixteen MiB; split the page before exporting.');check();}
     const expanded=strokePaths.get(target)||[],characterStrokes=node.lines.some(l=>(l.runs||[]).some(r=>Object.hasOwn(r,'stroke'))),strokeParts=strokePaints.get(target)||[];if(characterStrokes){bytes+=Buffer.byteLength(JSON.stringify(strokeParts));if(bytes>16*1024*1024)throw Error('Keep character stroke paths and ownership below sixteen MiB; split the page.');}bytes+=Buffer.byteLength(expanded.join(''));if(bytes>16*1024*1024)throw Error('Keep SVG glyph and stroke paths below sixteen MiB; split the page before exporting.');if(rich){bytes+=Buffer.byteLength(JSON.stringify(fillParts));if(bytes>16*1024*1024)throw Error('Keep character-fill paths and ownership below sixteen MiB; split the page.');}if(paintTargets?.includes(target)){bytes+=Buffer.byteLength(JSON.stringify(fieldRows));if(bytes>16*1024*1024)throw Error('Keep glyphs, paint fields and references below sixteen MiB; split the page.');}const characterBackgrounds=(node.backgrounds||[]).some(b=>!b.decoration),backgroundParts=backgroundPaints.get(target)||[];if(characterBackgrounds){bytes+=Buffer.byteLength(JSON.stringify(backgroundParts));if(bytes>16*1024*1024)throw Error('Keep glyph, stroke and character background contours below sixteen MiB; split the page.');}let shadow;if(shadowFrame&&node.styles?.length){
      if(node.styles.length!==1||node.styles[0].kind!=='dropShadow')throw Error('Use one connected native drop shadow before vector export.');
      const layers=entry.layers.get(rows[0].object);if(layers?.length!==1)throw Error('Restore the owned native shadow layer before vector export.');
      shadow=await vectorShadow(entry.engine,layers[0],shadowFrame);
      shadowBytes+=Buffer.byteLength(shadow.base64,'base64');if(shadowBytes>32*1024*1024)throw Error('Keep native vector shadow images below 32 MiB per page.');check();
     }result.outlines.push({target,paths,strokePaths:expanded,...(shadow?{shadow}:{}),...(characterBackgrounds?{backgroundParts}:{}),...(characterStrokes?{strokeParts}:{}),...(rich?{fillParts,referencePaths,...(paintTargets?.includes(target)?{fieldRows}:{})}:{})});
    }
   }
   if(shadowObjects){result.shadows=[];for(const object of shadowObjects){const layers=entry.layers.get(object);if(layers?.length!==1)throw Error('Restore one retained appearance layer for the requested object shadow.');const image=await vectorShadow(entry.engine,layers[0],shadowFrame);shadowBytes+=Buffer.byteLength(image.base64,'base64');if(shadowBytes>32*1024*1024)throw Error('Keep native vector shadow images below 32 MiB per page.');check();result.shadows.push({object,...image});}}
   if(shadowGroups){result.groupShadows=[];for(const group of shadowGroups){const layer=entry.groups[group];if(!Number.isInteger(layer))throw Error('Restore the exact retained group appearance before sampling its shadow.');const image=await vectorShadow(entry.engine,layer,shadowFrame);shadowBytes+=Buffer.byteLength(image.base64,'base64');if(shadowBytes>32*1024*1024)throw Error('Keep native vector shadow images below 32 MiB per page.');check();result.groupShadows.push({group,...image});}}
   if(patternFields){if(patternColorFields.length!==patternFields.length)throw Error('Restore every requested normalized pattern color field.');result.patternFields=patternColorFields;}
   if(vectorSources){if(vectorPaints.size!==vectorSources.length)throw Error('Restore every requested native vector paint source.');result.vectorPaints=vectorSources.map(source=>({source,parts:vectorPaints.get(source)}));}
   if(imageSources){if(imageFields.length!==imageSources.length)throw Error('Restore every requested current image source before SVG export.');result.imageFields=imageFields;}
   if(tileIds.size)result.patternTiles=patternTiles;
   if(maskSources){result.alphaMasks=[];let bytes=0;const layer=entry.layers.get(0)?.[0];if(!layer)throw Error('Restore a visible design object before reading image masks.');
    for(const source of maskSources){const out=await entry.engine.request('canvas.designClipMask',{layer,clips:[clipSources({source},entry.layers)],bounds:maskFrame});check();
     if(out.mime!=='image/png'||out.x!==maskFrame.x||out.y!==maskFrame.y||out.width!==maskFrame.width||out.height!==maskFrame.height||typeof out.binary!=='boolean'||typeof out.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(out.base64))throw Error('Update the native image-mask worker before vector export, or choose PNG.');
     bytes+=Buffer.byteLength(out.base64,'base64');if(bytes>32*1024*1024)throw Error('Keep sampled image masks below 32 MiB per exported page; reduce page size or mask count.');result.alphaMasks.push({source,...out});
    }
   }
   if(linkHitSources)result.linkHitRegions=await this.hitBounds(entry,scene,linkHitSources);
   if(retain){result.textToken=randomUUID();result.textTargets=[...entry.textRows.keys()];result.hitBounds=await this.hitBounds(entry,scene);entry.document=page.document;entry.scene=structuredClone(scene);entry.result=result={...result,retained:{update:'build',document:page.document}};}else await entry.engine.request('doc.close',{index:page.document});
  });}catch(error){failure=error;entry.failure=error;}
  if(retain&&!failure){for(const [key,bytes]of sourceCandidates)this.rememberSource(key,bytes);result.retained.sources={hits:sourceHits,prepared:sourcePrepared,entries:this.sourceCache.size,bytes:this.sourceCacheBytes};this.active.delete(id);entry.settled=true;this.retained=entry;return result;}
  entry.settled=true;try{await this.cleanup(entry);}catch(error){throw new AggregateError([failure,error].filter(Boolean),'Design export cleanup needs recovery. Keep Canvas open and retry PNG export: '+error.message);}if(failure)throw failure;return result;
 }
}
module.exports={DesignRaster,validateScene};
