import {nativeSvgPageBackground} from './design-svg-background.mjs';
import {nativeSvgHitScene,nativeSvgHitRegions,hasNativeSvgMaskLinks,hasNativeSvgPhotoSources} from './design-svg-hit-scene.mjs';
import {type SvgLinkHit} from '@/editor/engine/export/svgLinks';
import {analyticPdfSource} from './design-pdf-analytic.mjs';
import {nativePhotoGraph,nativeScenePayload} from './photo-native-source.mjs';
import {sharedGlyphFields,linearSvgLayers,nativeTextEdges} from './design-shared-fields.mjs';
import {nativePathD} from './photo-path-data.mjs';
import {normalizeTextWarp,hasTextWarp} from './design-text-warp.mjs';
import {selectDesignFontFamily,selectDesignFontVariant} from './design-font-variant.mjs';
import {designBlendNative} from './design-blends.mjs';
import {nativeSvgImage,nativeSvgImageNeedsField,nativeSvgImageNeedsPlacement,nativeSvgImageField,nativeSvgBinaryMask,nativeSvgPatternSource,nativeSvgPatternField} from './design-svg-images.mjs';
import {designImageFilters} from './design-image-filters.mjs';
import {designPaint,designDecorations,roundedRectPath,circlePath,UnsupportedDesign} from './design-paint';
import {buildBackground} from '@/editor/engine/objects/background';
import {buildFill} from '@/editor/engine/objects/fills';
import {outputResample} from './photo-resample.mjs';
import {primaryFamily} from '@/editor/engine/text/fontStack';
import {embeddedDataBlob} from './local-bytes.mjs';
import {Color,Gradient,Path,Rect,util} from 'fabric';
import {deserializeObjects,getExtraProps} from '@/editor/engine/serialization';
import {pageSize} from '@/editor/engine/docOps';
import {stillObjects} from '@/editor/engine/render';
import {pageMultiplier} from '@/editor/engine/export/formats';
import {exportFormats,exportFilename,pageFilename,type ExportContext,type ExportFormat} from '@/editor/engine/export/registry';
import {bridge,userFonts,resolveSrc} from './local-adapter';
const original=exportFormats.get('png')!;
const unsupported=(message:string):never=>{throw new UnsupportedDesign(message);};
const fontWeight=(value:any)=>value==='bold'?700:value==='normal'?400:Number(value)||400;
const color=(value:any)=>{if(value===null||value===''||value==='none')return null;if(typeof value!=='string')return unsupported('gradient or pattern fills');const c=new Color(value);if(c.isUnrecognised)return unsupported('unrecognized color '+value);return '#'+c.toHexa();};
async function localBytes(url:string,signal:AbortSignal,font=false){
 const target=new URL(url,location.href),bundled=new URL(font?'./design-dist/assets/':'./catalog/',location.href).href;
 if(!['data:','blob:'].includes(target.protocol)&&!target.href.startsWith(bundled))throw Error('Reimport this '+(font?'font':'image')+' from a local file before export.');
 let blob:Blob;
 if(target.protocol==='data:'){
  blob=embeddedDataBlob(url,(font?8:40)*1024*1024,font?'font':'image');
 }else{const response=await fetch(target,{signal});if(!response.ok)throw Error('Restore this missing local '+(font?'font':'image')+' before exporting.');blob=await response.blob();}
 if(blob.size>(font?8:40)*1024*1024)throw Error('Keep each native design '+(font?'font below eight':'image below forty')+' MiB.');return blob;
}
async function base64(blob:Blob){const bytes=new Uint8Array(await blob.arrayBuffer());let s='';for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(s);}
function pathData(o:any){
 const subpaths:any[]=[],offset=o.pathOffset||{x:0,y:0},xy=(x:number,y:number)=>[x-offset.x,y-offset.y];let sub:any=null,last:number[]|null=null;
 for(const segment of util.makePathSimpler(o.path)){
  const [command,...v]=segment as any;
  if(command==='M'){sub={closed:false,op:subpaths.length?'join':'combine',knots:[{anchor:xy(v[0],v[1])}]};subpaths.push(sub);last=sub.knots[0].anchor;}
  else if(!sub)unsupported('a path without its starting point');
  else if(command==='L'){last=xy(v[0],v[1]);sub.knots.push({anchor:last});}
  else if(command==='C'){sub.knots.at(-1).out=xy(v[0],v[1]);last=xy(v[4],v[5]);sub.knots.push({anchor:last,in:xy(v[2],v[3])});}
  else if(command==='Q'){const control=xy(v[0],v[1]),end=xy(v[2],v[3]);sub.knots.at(-1).out=last!.map((n,k)=>n+(control[k]-n)*2/3);sub.knots.push({anchor:end,in:end.map((n:number,k:number)=>n+(control[k]-n)*2/3)});last=end;}
  else if(command==='Z')sub.closed=true;
  else unsupported('path command '+command);
 }
 if(subpaths.some(s=>s.knots.length<2))unsupported('a path without enough measured knots');
 return {subpaths,fillRule:o.fillRule||'nonzero'};
}
async function prepare(ctx:ExportContext,page:any,size:any,scale:number,keepDisplaySources=false){
 hasTextWarp(page.objects);
 if(ctx.options.pngColors===256||ctx.options.optimize)unsupported('palette or optimized PNG output');
 const width=Math.round(size.width*scale),height=Math.round(size.height*scale);if(width>4096||height>4096||width*height>16_000_000)unsupported('pages beyond the current native size limits');
 const scene:any={width,height,background:ctx.options.transparent||page.background.type==='gradient'?null:page.background.type==='image'?'#ffffffff':color(page.background.color),objects:[],fonts:[],groups:[]},fontRows=new Map<string,any>(),allFonts=[...(await ctx.engine.adapter.services.fonts.list({page_size:100})).results,...await userFonts()];
 const textMeasure=document.createElement('canvas').getContext('2d')!;
 const objects=await deserializeObjects(stillObjects(structuredClone(page.objects)),ctx.engine.loadContext);
 let embedded=0;
 const fontFor=async(o:any)=>{
  const name=primaryFamily(o.fontFamily),weight=fontWeight(o.fontWeight),style=o.fontStyle==='italic'?'italic':'normal';
  const family=selectDesignFontFamily(allFonts,name);if(!family)unsupported('missing exact font '+o.fontFamily);
  const variant=selectDesignFontVariant(family,weight,style);if(!variant)unsupported('missing retained font face for '+o.fontFamily);
  const id=family.family+':'+variant.weight+':'+variant.style,selected={font:id,fauxBold:weight>=600&&(variant.weight_range?.[1]??(variant.variable===undefined&&family.is_variable?1000:Number(variant.weight)))<600,fauxItalic:style==='italic'&&variant.style!=='italic'};if(fontRows.has(id))return selected;
  const bytes=await localBytes(variant.url,ctx.signal,true),entry={id,family:name,base64:await base64(bytes)};embedded+=entry.base64.length;fontRows.set(id,entry);return selected;
 };
 const resolveClip=async(clip:any):Promise<any>=>{
  const result={...clip};
  if(clip.sourceObject){
   const copy=await clip.sourceObject.clone([...getExtraProps(),'path','pathStartOffset','pathSide','pathAlign']);
   try{
    copy.set({fill:'#ffffff',stroke:null,strokeWidth:0,opacity:1,visible:true,backgroundColor:'',textBackgroundColor:'',shadow:null});copy.effects=undefined;copy.clipPath=undefined;copy.calcTransformMatrix=()=>clip.sourceMatrix;
    copy.styles=Object.fromEntries(Object.entries(copy.styles||{}).map(([line,styles]:[string,any])=>[line,Object.fromEntries(Object.entries(styles).map(([at,style]:[string,any])=>[at,{...style,fill:'#ffffff',stroke:null,strokeWidth:0,textBackgroundColor:''}]))]));
    const start=scene.objects.length,groups=scene.groups.length;await visit(copy);const nodes=scene.objects.splice(start);scene.groups.splice(groups);
    if(nodes.length!==1||!['text','image'].includes(nodes[0].kind))throw Error('Prepare one retained text or image source for this clipping mask.');
    scene.masks||=[];result.source=scene.masks.length;scene.masks.push(nodes[0]);delete result.sourceObject;delete result.sourceMatrix;
   }finally{copy.dispose();}
  }
  if(clip.children){result.children=[];for(const child of clip.children)result.children.push(await resolveClip(child));}
  if(clip.clip)result.clip=await resolveClip(clip.clip);return result;
 };
 const visit=async(o:any,ancestors:string[]=[],ancestorClip=false)=>{
  const hitIds=typeof o.id==='string'&&o.id.length&&o.id.length<=200?[...ancestors,o.id]:ancestors;
  ctx.signal.throwIfAborted();if(o.visible===false||o.opacity===0||o.scaleX===0||o.scaleY===0)return;
  const blend=Object.hasOwn(designBlendNative,o.globalCompositeOperation||'source-over')?designBlendNative[o.globalCompositeOperation||'source-over']:undefined;if(!blend)unsupported('blend mode '+o.globalCompositeOperation);
  const start=scene.objects.length,decorations=designDecorations(o,scale,pathData,(sourceObject,sourceMatrix)=>({sourceObject,sourceMatrix}));for(let i=0;i<decorations.clips.length;i++)decorations.clips[i]=await resolveClip(decorations.clips[i]);let backgroundGroup:any;
  if(o.backgroundColor){
   const size=o._getNonTransformedDimensions();
   scene.objects.push({kind:'rect',width:size.x,height:size.y,matrix:o.calcTransformMatrix().map((v:number)=>v*scale),fill:color(o.backgroundColor),opacity:1,blend:'normal',styles:decorations.styles.filter(s=>s.kind==='dropShadow'),...(keepDisplaySources&&typeof o.id==='string'?{svgHitOwner:o.id,svgHitRole:o.getObjects?'background':'body'}:{})});
   decorations.styles=decorations.styles.filter(s=>s.kind!=='dropShadow');
   backgroundGroup={start,opacity:o.opacity??1,blend,...decorations,...(typeof o.id==='string'&&o.id.length>0&&o.id.length<=200?{hitId:o.id,backgroundFor:o.id}:{})};
  }
  if(o.getObjects){for(const child of o.getObjects())await visit(child,hitIds,ancestorClip||decorations.clips.length>0);if(scene.objects.length>start)scene.groups.push({start,end:scene.objects.length,opacity:o.opacity??1,blend,...decorations,...(typeof o.id==='string'?{hitId:o.id}:{}),...(backgroundGroup?.backgroundFor?{backgroundFor:backgroundGroup.backgroundFor}:{})});return;}
  const matrix=o.calcTransformMatrix().map((v:number)=>v*scale),node:any={matrix,opacity:o.opacity??1,blend,...decorations,...(typeof o.id==='string'?{objectId:o.id}:{})};
  if(ancestorClip||decorations.clips.length)node.hitIds=[...new Set(hitIds)];
  if(backgroundGroup)Object.assign(node,{opacity:1,blend:'normal',styles:[],clips:[]});
  let imageBorder:any,imageAppearance:any;
  node.strokeFirst=o.paintFirst==='stroke';if(o.stroke&&o.strokeWidth&&(!o.effects?.outline||'fontFamily' in o))node.stroke={width:o.strokeWidth,color:designPaint(o.stroke,o,scale,color),cap:o.strokeLineCap||'butt',join:o.strokeLineJoin||'miter',miterLimit:o.strokeMiterLimit||4};
  if(node.stroke){node.stroke.uniform=!!o.strokeUniform;node.stroke.dashes=o.strokeDashArray?.some((n:number)=>n!==0)?o.strokeDashArray.map((n:number)=>n/o.strokeWidth):[];node.stroke.dashOffset=(o.strokeDashOffset||0)/o.strokeWidth;if(node.stroke.uniform)node.stroke.width*=scale;}

  if(o.type==='image'){
   if(keepDisplaySources)node.svgHitShape={kind:'path',path:roundedRectPath(o.width,o.height,0,0),matrix:[...matrix]};
   if(node.stroke){
    imageBorder={kind:'path',path:roundedRectPath(o.width,o.height,0,0),matrix:[...matrix],opacity:1,blend:'normal',fill:null,stroke:node.stroke,...(keepDisplaySources&&typeof o.id==='string'?{svgHitOwner:o.id,svgHitRole:'body'}:{})};
    imageAppearance={opacity:node.opacity,blend:node.blend,styles:node.styles,clips:node.clips};
    Object.assign(node,{opacity:1,blend:'normal',styles:[],clips:[]});delete node.stroke;delete node.strokeFirst;
   }

   if(o.filters?.length)node.imageFilters=designImageFilters(o.filters);
   const photo=o.canvasPhoto;node.kind='image';
   if(photo?.graph?.nativeSource&&!keepDisplaySources)node.graph=nativePhotoGraph(photo.graph);
   else{const original=photo?.original||o,src=original.src||o.docSrc||o.getSrc(),resolved=await resolveSrc(src),blob=await localBytes(resolved,ctx.signal);if(!['image/png','image/jpeg','image/webp','image/bmp'].includes(blob.type))unsupported('image format '+blob.type);const source='data:'+blob.type+';base64,'+await base64(blob);node.graph=photo?{...structuredClone(photo.graph),source}:{source};}
   if(photo){const frameWidth=Math.round(photo.graph.crop?.w||photo.graph.nativeWidth),frameHeight=Math.round(photo.graph.crop?.h||photo.graph.nativeHeight),resized=outputResample(photo.graph),pixelWidth=resized?.width||frameWidth,pixelHeight=resized?.height||frameHeight;if(o.cropX||o.cropY||o.width!==pixelWidth||o.height!==pixelHeight){
     // Crop the retained float result in page coordinates; keep Photo's source graph editable.
     const w=o.width/2,h=o.height/2,knots=[[-w,-h],[w,-h],[w,h],[-w,h]].map(([x,y])=>({anchor:[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]]}));
     (node.clips||=[]).unshift({subpaths:[{closed:true,knots}]});
     const dx=(pixelWidth-o.width)/2-Math.max(0,o.cropX||0),dy=(pixelHeight-o.height)/2-Math.max(0,o.cropY||0);
     matrix[4]+=matrix[0]*dx+matrix[2]*dy;matrix[5]+=matrix[1]*dx+matrix[3]*dy;
    }matrix[0]*=pixelWidth/frameWidth;matrix[1]*=pixelWidth/frameWidth;matrix[2]*=pixelHeight/frameHeight;matrix[3]*=pixelHeight/frameHeight;}
   if(!photo){const natural=o.getOriginalSize();if(o.cropX||o.cropY||o.width!==natural.width||o.height!==natural.height){const crop={x:o.cropX||0,y:o.cropY||0,w:o.width,h:o.height};if(node.imageFilters?.length)node.imageCrop=crop;else node.graph.crop=crop;}}
   embedded+=JSON.stringify(node.graph).length;
  }else{
   node.fill=designPaint(o.fill,o,scale,color);
   if(node.fill===null&&!node.stroke&&!['text','i-text','textbox'].includes(o.type)){if(backgroundGroup)scene.groups.push({...backgroundGroup,end:scene.objects.length});return;}
   if(o.type==='rect'){if((o.rx??0)!==0||(o.ry??0)!==0)Object.assign(node,{kind:'path',path:roundedRectPath(o.width,o.height,o.rx??0,o.ry??0)});else Object.assign(node,{kind:'rect',width:o.width,height:o.height,radius:0});}
   else if(o.type==='circle'){const path=circlePath(o.radius,o.startAngle,o.endAngle,o.counterClockwise);if(!path){if(backgroundGroup)scene.groups.push({...backgroundGroup,end:scene.objects.length});return;}Object.assign(node,{kind:'path',path});}
   else if(o.type==='ellipse')Object.assign(node,{kind:'ellipse',width:o.width,height:o.height});
   else if(o.type==='path')Object.assign(node,{kind:'path',path:pathData(o)});
   else if(['polygon','polyline','triangle','line'].includes(o.type)){
    let points:any[],closed=o.type!=='line'&&o.type!=='polyline';
    if(o.type==='triangle')points=[[0,-o.height/2],[o.width/2,o.height/2],[-o.width/2,o.height/2]];
    else if(o.type==='line'){const l=o.calcLinePoints();points=[[l.x1,l.y1],[l.x2,l.y2]];}
    else points=o.points.map((p:any)=>[p.x-o.pathOffset.x,p.y-o.pathOffset.y]);
    if(o.type==='line')node.fill=null;Object.assign(node,{kind:'path',path:{subpaths:[{closed,knots:points.map(anchor=>({anchor}))}],fillRule:o.fillRule||'nonzero'}});
   }else if(['text','i-text','textbox'].includes(o.type)){
    if(!['normal','italic'].includes(o.fontStyle||'normal'))unsupported('synthetic text styles');
    node.kind='text';if(o.canvasTextWarp){node.warp=normalizeTextWarp(o.canvasTextWarp);if(node.warp.warpStyle!=='none'&&(node.warp.bend||node.warp.hDistort||node.warp.vDistort))node.hitIds=[...new Set(hitIds)];}node.backgrounds=[];if(o.path){const align=o.textAlign==='right'?'right':o.textAlign==='center'?'center':'left',length=o.path.segmentsInfo?.at(-1)?.length;if(!Number.isFinite(length))unsupported('path text without measured geometry');const path=pathData({...o.path,fill:null});node.hitIds=[...new Set(hitIds)];node.curve={path,start:(o.pathStartOffset||0)+length*(align==='right'?1:align==='center'?.5:0),flip:o.pathSide==='right',align};}if(typeof o.id==='string')node.textId=o.id;Object.assign(node,await fontFor(o));node.size=o.fontSize;node.weight=fontWeight(o.fontWeight);node.italic=o.fontStyle==='italic';node.tracking=o.charSpacing||0;node.underline=!!o.underline;node.strikethrough=!!o.linethrough;
    let top=-o.height/2;node.lines=o._textLines.map((line:string[],i:number)=>{const height=o.getHeightOfLine(i),justify=o.textAlign.includes('justify')&&(o.textAlign==='justify'||!o.isEndOfWrapping(i)&&i<o._textLines.length-1),paintedWidth=justify?o.width:o.getLineWidth(i),entry={text:line.join(''),x:o.direction==='rtl'?o.width/2+o._getLineLeftOffset(i)-paintedWidth:-o.width/2+o._getLineLeftOffset(i),y:top+height/o.lineHeight*(1-o._fontSizeFraction),direction:o.direction||'ltr',justifyWidth:justify?o.width:undefined};top+=height;return entry;});for(let i=0;i<node.lines.length;i++){const runs:any[]=[];let at=0,hasMixedFill=false;for(let j=0;j<o._textLines[i].length;j++){const text=o._textLines[i][j],style=o.getCompleteStyleDeclaration(i,j),end=at+[...text].length;let pathShift=0;if(o.path&&o.pathAlign&&o.pathAlign!=='baseline'){const measure=textMeasure;measure.font=o._getFontDeclaration(style);const metrics=measure.measureText(text),ascent=metrics.fontBoundingBoxAscent,descent=metrics.fontBoundingBoxDescent;if(!Number.isFinite(ascent)||!Number.isFinite(descent))unsupported('path baseline metrics unavailable for this local font');if(!['ascender','center','descender'].includes(o.pathAlign))unsupported('unknown path baseline alignment');pathShift=o.pathAlign==='ascender'?-ascent:o.pathAlign==='descender'?descent:-(ascent-descent)/2;}const bound=o.__charBounds[i][j],line=node.lines[i],fontSize=style.fontSize,box=(fill:any,y:number,h:number,decoration?:string)=>{if(bound.kernedWidth>0&&h>0){const paint=designPaint(fill,o,scale,color);node.backgrounds.push({line:i,start:at,end,x:line.x+bound.left,y:y-pathShift,width:bound.kernedWidth,height:h,fill:paint,...(decoration?{decoration}:{})});}};let characterStroke:any=undefined;if(style.stroke!==o.stroke||style.strokeWidth!==o.strokeWidth){characterStroke=null;if(style.stroke&&style.strokeWidth){characterStroke={width:style.strokeWidth*(o.strokeUniform?scale:1),color:designPaint(style.stroke,o,scale,color),uniform:!!o.strokeUniform,cap:o.strokeLineCap||'butt',join:o.strokeLineJoin||'miter',miterLimit:o.strokeMiterLimit||4,dashes:o.strokeDashArray?.some((n:number)=>n!==0)?o.strokeDashArray.map((n:number)=>n/style.strokeWidth):[],dashOffset:(o.strokeDashOffset||0)/style.strokeWidth};}}if(style.fill!==o.fill&&(o.fill&&typeof o.fill==='object'||style.fill&&typeof style.fill==='object'))hasMixedFill=true;
 if(style.textBackgroundColor||o.textBackgroundColor)box(style.textBackgroundColor||o.textBackgroundColor,line.y-o.getHeightOfLine(i)/o.lineHeight*(1-o._fontSizeFraction),o.getHeightOfLine(i)/o.lineHeight);
 if(style.overline||o.overline)box(style.fill,line.y-(style.deltaY||0)-fontSize*.88,fontSize/15,'overline');

 const run={start:at,end,fill:designPaint(style.fill,o,scale,color),...(await fontFor(style)),size:style.fontSize,weight:fontWeight(style.fontWeight),italic:style.fontStyle==='italic',color:typeof style.fill==='string'?(color(style.fill)||'#00000000'):style.fill==null?'#00000000':'#ffffff',underline:!!style.underline,strikethrough:!!style.linethrough,baselineShift:pathShift-(style.deltaY||0),...(characterStroke!==undefined?{stroke:characterStroke}:{})};const previous=runs.at(-1);if(previous&&JSON.stringify({...previous,start:0,end:0})===JSON.stringify({...run,start:0,end:0}))previous.end=end;else runs.push(run);at=end;}if(!hasMixedFill)for(const run of runs)delete (run as any).fill;node.lines[i].runs=runs;}

   }else unsupported('object type '+o.type);
  }
  for(const paint of [node.fill,node.stroke?.color,imageBorder?.stroke?.color,...(node.backgrounds||[]).map((b:any)=>b.fill),...(node.lines||[]).flatMap((l:any)=>(l.runs||[]).flatMap((r:any)=>[r.fill,r.stroke?.color]))])if(paint?.kind==='pattern'){const resolved=await resolveSrc(paint.source),blob=await localBytes(resolved,ctx.signal);if(!['image/png','image/jpeg','image/webp','image/bmp'].includes(blob.type))unsupported('pattern image format '+blob.type);paint.graph={source:'data:'+blob.type+';base64,'+await base64(blob)};delete paint.source;embedded+=JSON.stringify(paint.graph).length;}
  if(embedded>60*1024*1024)throw Error('Export fewer embedded sources per PNG page; this page exceeds sixty MiB.');
  if(imageBorder){const start=scene.objects.length;scene.objects.push(...(o.paintFirst==='stroke'?[imageBorder,node]:[node,imageBorder]));scene.groups.push({start,end:scene.objects.length,...imageAppearance});}else scene.objects.push(node);
  if(backgroundGroup)scene.groups.push({...backgroundGroup,end:scene.objects.length});
 };
 try{if(!ctx.options.transparent&&page.background.type==='image'){const resolved=await resolveSrc(page.background.src),blob=await localBytes(resolved,ctx.signal);if(!['image/png','image/jpeg','image/webp','image/bmp'].includes(blob.type))unsupported('background image format '+blob.type);const built=await buildBackground(page.background,size.width,size.height,async()=>resolved);(built.object as any).docSrc=page.background.src;objects.unshift(built.object);}if(!ctx.options.transparent&&page.background.type==='gradient'){const fill=buildFill({type:'gradient',kind:page.background.kind,angle:page.background.angle??90,stops:page.background.stops}),o={width:size.width,height:size.height,calcTransformMatrix:()=>[1,0,0,1,size.width/2,size.height/2]};scene.objects.push({kind:'rect',width:size.width,height:size.height,matrix:[scale,0,0,scale,size.width/2*scale,size.height/2*scale],opacity:1,fill:designPaint(fill,o,scale,color)});}for(const object of objects)await visit(object);scene.fonts=[...fontRows.values()];return scene;}finally{for(const object of objects)object.dispose();}
}
export async function prepareViewportScene(engine:any,document:any,page:any,signal:AbortSignal){
 return prepare({engine,document,signal,options:{transparent:false,pngColors:'full',optimize:false}} as ExportContext,page,pageSize(document,page),1);
}
function vectorGlyphPaint(paths:string[],fill:any,opacity:number,union=false,tiles=new Map<string,any>(),images=new Map<string,string>(),reservePatternUses?:(count:number)=>void,patternFields=new Map<string,string>(),fillRule='nonzero',fieldBudget?:{work?:number;patternMarkupBytes?:number}){
 const shapes=(union?[paths.join(' ')]:paths).map(d=>'<path d="'+d+'" clip-rule="'+fillRule+'"/>').join('');
 if(typeof fill==='string'){const [r,g,b,a]=new Color(fill).getSource();if(!union)return '<g fill="rgb('+[r,g,b].join(',')+')" opacity="'+a*opacity+'" fill-rule="nonzero">'+shapes+'</g>';fill={kind:'linear',coords:[0,0,1,0],matrix:[1,0,0,1,0,0],stops:[[0,r/255,g/255,b/255,a]]};}
 if(!paths.length)return '<g/>';
 const outline=new Path(paths.join(' '),{strokeWidth:0}),box=outline.getBoundingRect();outline.dispose();const bounds={x:box.left-1,y:box.top-1,width:box.width+2,height:box.height+2},rect=Object.entries(bounds).map(([k,v])=>k+'="'+v+'"').join(' ');
 if(fill.kind==='pattern'){
  if(patternFields.has(fill.vectorTile)){
   const prefix='canvas-pattern-field-'+crypto.randomUUID(),clip=prefix+'-clip',key='field:'+fill.vectorTile,existing=images.get(key),image=existing||prefix+'-image',bytes=(existing?0:patternFields.get(fill.vectorTile)!.length+image.length+13)+paths.reduce((n,d)=>n+d.length+1,0)+768;
   if(!fieldBudget||!Number.isSafeInteger(fieldBudget.patternMarkupBytes??0)||(fieldBudget.patternMarkupBytes??0)<0||(fieldBudget.patternMarkupBytes??0)+bytes>64*1024*1024)throw Error('Keep repeated SVG pattern field markup below sixty-four MiB; simplify the paint ranges or choose PNG.');
   fieldBudget.patternMarkupBytes=(fieldBudget.patternMarkupBytes??0)+bytes;if(!existing)images.set(key,image);const definition=existing?'':'<g id="'+image+'">'+patternFields.get(fill.vectorTile)+'</g>';
   return '<defs>'+definition+'<clipPath id="'+clip+'" clipPathUnits="userSpaceOnUse"><path d="'+paths.join(' ')+'" clip-rule="'+fillRule+'"/></clipPath></defs><g opacity="'+opacity+'" clip-path="url(#'+clip+')"><use href="#'+image+'"/></g>';
  }
  const tile=tiles.get(fill.vectorTile);if(!tile)throw Error('Restore the processed native pattern tile before vector export.');
  const prefix='canvas-pattern-'+crypto.randomUUID(),clip=prefix+'-clip',pattern=prefix+'-paint';let image=images.get(tile.id),definition='';
  if(!image){image=prefix+'-image';images.set(tile.id,image);definition='<image id="'+image+'" x="0" y="0" width="'+tile.width+'" height="'+tile.height+'" href="data:image/png;base64,'+tile.base64+'"/>';}
  const cell={x:0,y:0,width:tile.width,height:tile.height};
  // Explicit image placements avoid PDF tiling-cell seams without rasterizing the glyphs.
  if(reservePatternUses){
   if(tile.alphaMin!==255)throw Error('Print opaque pattern tiles until linear pattern transparency blending is connected. Choose PNG to retain this appearance.');
   const [a,b,c,d,e,f]=fill.matrix,det=a*d-b*c;if(Math.abs(det)<1e-12)throw Error('Keep an invertible pattern transform before vector export.');
   const corners=[bounds.x,bounds.x+bounds.width].flatMap(x=>[bounds.y,bounds.y+bounds.height].map(y=>[(d*(x-e)-c*(y-f))/det,(-b*(x-e)+a*(y-f))/det]));
   if(corners.flat().some(v=>!Number.isFinite(v)||Math.abs(v)>1e9))throw Error('Reduce the pattern transform or move it closer to the text before PDF export.');
   const ranges=[tile.width,tile.height].map((extent,index)=>{
    const values=corners.map(p=>p[index]),lo=Math.min(...values),hi=Math.max(...values),repeat=fill.repeat==='repeat'||fill.repeat===(index?'repeat-y':'repeat-x');
    return repeat?[Math.floor(lo/extent)-1,Math.ceil(hi/extent)+1]:hi<=0||lo>=extent?[0,0]:[0,1];
   });
   const count=(ranges[0][1]-ranges[0][0])*(ranges[1][1]-ranges[1][0]);reservePatternUses(count);
   const uses=[];if(count)for(let y=ranges[1][0];y<ranges[1][1];y++)for(let x=ranges[0][0];x<ranges[0][1];x++)uses.push('<use x="'+x*tile.width+'" y="'+y*tile.height+'" href="#'+image+'"/>');
   return '<defs>'+definition+'<clipPath id="'+clip+'" clipPathUnits="userSpaceOnUse"><path d="'+paths.join(' ')+'" clip-rule="nonzero"/></clipPath></defs><g opacity="'+opacity+'" clip-path="url(#'+clip+')"><g transform="matrix('+fill.matrix.join(' ')+')">'+uses.join('')+'</g></g>';
  }
  if(fill.repeat!=='repeat'){
   const [a,b,c,d,e,f]=fill.matrix,det=a*d-b*c;if(Math.abs(det)<1e-12)throw Error('Keep an invertible pattern transform before vector export.');
   const corners=[bounds.x,bounds.x+bounds.width].flatMap(x=>[bounds.y,bounds.y+bounds.height].map(y=>[(d*(x-e)-c*(y-f))/det,(-b*(x-e)+a*(y-f))/det]));
   for(const [axis,extent,index]of [['x','width',0],['y','height',1]] as const)if(fill.repeat==='no-repeat'||fill.repeat===(index?'repeat-x':'repeat-y')){
    const lo=Math.min(0,...corners.map(p=>p[index]))-tile[extent],hi=Math.max(tile[extent],...corners.map(p=>p[index]))+tile[extent];
    if(!Number.isFinite(lo)||!Number.isFinite(hi)||Math.max(Math.abs(lo),Math.abs(hi),hi-lo)>1e9)throw Error('Reduce the pattern transform or move it closer to the text before vector export, or choose PNG.');
    cell[axis]=lo;cell[extent]=hi-lo;
   }
  }
  return '<defs>'+definition+'<pattern id="'+pattern+'" patternUnits="userSpaceOnUse" patternContentUnits="userSpaceOnUse" x="'+cell.x+'" y="'+cell.y+'" width="'+cell.width+'" height="'+cell.height+'" patternTransform="matrix('+fill.matrix.join(' ')+')"><use x="'+(-cell.x)+'" y="'+(-cell.y)+'" href="#'+image+'"/></pattern><clipPath id="'+clip+'" clipPathUnits="userSpaceOnUse"><path d="'+paths.join(' ')+'" clip-rule="nonzero"/></clipPath></defs><g opacity="'+opacity+'" clip-path="url(#'+clip+')"><rect '+rect+' fill="url(#'+pattern+')"/></g>';
 }
 let stops=fill.stops.map((s:number[])=>[...s]).sort((a:number[],b:number[])=>a[0]-b[0]),coords:any;
 if(fill.kind==='linear'){const [x1,y1,x2,y2]=fill.coords;if((x2-x1)**2+(y2-y1)**2<=1e-20)throw Error('Choose a nondegenerate gradient before vector export, or use PNG.');coords={x1,y1,x2,y2};}
 else{let [x1,y1,x2,y2,r1,r2]=fill.coords;if(r1>r2){[x1,y1,x2,y2,r1,r2]=[x2,y2,x1,y1,r2,r1];stops=stops.reverse().map((s:number[])=>[1-s[0],...s.slice(1)]);}const dr=r2-r1;if(dr<=0||Math.hypot(x2-x1,y2-y1)>=dr)throw Error('Use nested radial circles with different radii before vector export, or choose PNG.');coords={x1:x1-r1/dr*(x2-x1),y1:y1-r1/dr*(y2-y1),x2,y2,r1:0,r2};if(r1){const shift=r1/r2;stops=stops.map((s:number[])=>[shift+(1-shift)*s[0],...s.slice(1)]);stops.unshift([0,...stops[0].slice(1)]);}}
 const prefix='canvas-vector-'+crypto.randomUUID(),clip=prefix+'-clip',mask=prefix+'-alpha',dummy=new Rect({width:0,height:0,strokeWidth:0});
 const make=(alpha:boolean)=>{const gradient=new Gradient({id:prefix+(alpha?'-opacity':'-color'),type:fill.kind,gradientUnits:'pixels',coords,gradientTransform:fill.matrix,colorStops:stops.map((s:number[])=>({offset:s[0],color:alpha?'rgba(255,255,255,'+s[4]+')':'rgb('+s.slice(1,4).map(v=>Math.round(v*255)).join(',')+')'}))} as any);return {id:'SVGID_'+gradient.id,markup:gradient.toSVG(dummy).replace('<'+fill.kind+'Gradient ','<'+fill.kind+'Gradient color-interpolation="sRGB" ')};};
 try{const color=make(false),uniform=stops.every((s:number[])=>s[4]===stops[0][4]),alpha=uniform?null:make(true),maskMarkup=alpha?alpha.markup+'<mask id="'+mask+'" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" '+rect+' style="mask-type:alpha"><rect '+rect+' fill="url(#'+alpha.id+')"/></mask>':'';
  const artwork=union?'<g clip-path="url(#'+clip+')"><rect '+rect+' fill="url(#'+color.id+')"/></g>':'<g fill="url(#'+color.id+')" fill-rule="nonzero">'+shapes+'</g>';
  return '<defs>'+color.markup+maskMarkup+(union?'<clipPath id="'+clip+'" clipPathUnits="userSpaceOnUse">'+shapes+'</clipPath>':'')+'</defs><g opacity="'+opacity*(uniform?stops[0][4]:1)+'"'+(alpha?' mask="url(#'+mask+')"':'')+'>'+artwork+'</g>';
 }finally{dummy.dispose();}
}
const geometricClip=(clip:any,masks:any[]=[]):boolean=>!!clip&&(clip.source!==undefined?!!masks[clip.source]:Array.isArray(clip.children)?clip.children.every((c:any)=>geometricClip(c,masks)):Array.isArray(clip.subpaths))&&(!clip.clip||geometricClip(clip.clip,masks));
type VectorClipSource=string[]|{x:number;y:number;width:number;height:number;base64:string};
function vectorClipWrapper(clips:any[],frame:{x:number;y:number;width:number;height:number},sources:Map<number,VectorClipSource>=new Map(),hitOnly=false,composeMask=false){
 const paths=(clip:any)=>clip.source===undefined?[nativePathD(clip)]:sources.get(clip.source) as string[];
 const needsMask=(clip:any):boolean=>!!clip.inverted||clip.source!==undefined&&(!hitOnly||!Array.isArray(sources.get(clip.source)))||!!clip.children?.some(needsMask)||!!clip.clip&&needsMask(clip.clip);
 if(hitOnly&&clips.some(needsMask))throw Error('Restore vector hyperlink geometry before exporting inverted or image-derived clipping masks.');
 if(clips.length && (composeMask || clips.some(needsMask))){
  let defs='';const bounds=Object.entries(frame).map(([k,v])=>k+'="'+v+'"').join(' '),rectangle=(fill:string,mask?:string)=>'<rect '+bounds+' fill="'+fill+'"'+(mask?' mask="url(#'+mask+')"':'')+'/>';
  const make=(clip:any):string=>{
   const children=clip.children?.map(make),nested=clip.clip?make(clip.clip):undefined,id='canvas-mask-'+crypto.randomUUID();
   const source=clip.source===undefined?undefined:sources.get(clip.source);
   let body=children?children.map((child:string)=>rectangle('#ffffff',child)).join(''):source&&!Array.isArray(source)?'<image x="'+source.x+'" y="'+source.y+'" width="'+source.width+'" height="'+source.height+'" preserveAspectRatio="none" href="data:image/png;base64,'+source.base64+'"/>':paths(clip).map(d=>'<path d="'+d+'" fill="#ffffff" fill-rule="'+(clip.fillRule||'nonzero')+'"/>').join('');
   if(nested)body='<g mask="url(#'+nested+')">'+body+'</g>';
   defs+='<mask id="'+id+'" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" '+bounds+' style="mask-type:alpha">'+body+'</mask>';
   if(!clip.inverted)return id;const inverse='canvas-mask-'+crypto.randomUUID();defs+='<mask id="'+inverse+'" maskUnits="userSpaceOnUse" maskContentUnits="userSpaceOnUse" '+bounds+' color-interpolation="sRGB" style="mask-type:luminance">'+rectangle('#ffffff')+rectangle('#000000',id)+'</mask>';return inverse;
  };
  const ids=clips.map(make);return {before:'<defs>'+defs+'</defs>'+ids.map(id=>'<g mask="url(#'+id+')">').join(''),after:'</g>'.repeat(ids.length)};
 }

 // Clip definitions contain geometry directly; nested intersections use references on that geometry.
 let defs='';
 const define=(clip:any,outer?:string):string=>{
  const id='canvas-clip-'+crypto.randomUUID();
  const geometry=(node:any,intersection?:string):string=>{
   const nested=node.clip?define(node.clip,intersection):intersection;
   if(node.children)return node.children.map((child:any)=>geometry(child,nested)).join('');
   return paths(node).map(d=>'<path d="'+d+'" clip-rule="'+(node.fillRule||'nonzero')+'"'+(nested?' clip-path="url(#'+nested+')"':'')+'/>').join('');
  };
  const shape=geometry(clip,outer);defs+='<clipPath id="'+id+'" clipPathUnits="userSpaceOnUse">'+shape+'</clipPath>';return id;
 };
 const ids=clips.map(clip=>define(clip));return {before:(defs?'<defs>'+defs+'</defs>':'')+ids.map(id=>'<g clip-path="url(#'+id+')">').join(''),after:'</g>'.repeat(ids.length)};
}
function hasNativePathPaints(objects:any[],depth=0,patterns=false):boolean{
 if(depth>64)throw Error('Keep native path-stroke groups within sixty-four levels.');
 return objects.some(o=>patterns&&['text','i-text','textbox'].includes(o.type)&&[o.fill,o.stroke,...(Array.isArray(o.styles)?o.styles.map((r:any)=>r.style):Object.values<any>(o.styles||{}).flatMap(line=>Object.values<any>(line||{}))).flatMap((style:any)=>[style?.fill,style?.stroke])].some(p=>p?.type==='pattern')||!!o.path&&['text','i-text','textbox'].includes(o.type)&&(!!o.shadow||!!o.backgroundColor||!!o.textBackgroundColor||Object.values<any>(o.styles||{}).some(line=>Object.values<any>(line||{}).some(style=>!!style?.textBackgroundColor))||Object.values<any>(o.styles||{}).some(line=>Object.values<any>(line||{}).some(style=>style.stroke!==undefined&&style.stroke!==(o.stroke??null)||style.strokeWidth!==undefined&&style.strokeWidth!==(o.strokeWidth??1))))||Array.isArray(o.objects)&&hasNativePathPaints(o.objects,depth+1,patterns));
}
async function analyticTextPdf(ctx:ExportContext,format:ExportFormat){
 if(format.extension!=='pdf'||!ctx.engine.adapter.exportPdf||ctx.pages.length!==1||ctx.options.transparent||ctx.options.bleedMm||ctx.options.cropMarks||ctx.options.imposition||!hasTextWarp(ctx.pages[0].page.objects))return;
 const {page}=ctx.pages[0],size=pageSize(ctx.document,page),scene=await prepare({...ctx,options:{...ctx.options,pngColors:'full',optimize:false}} as ExportContext,page,size,1,true),source=analyticPdfSource(scene),n=source?.node,fill=n?.fill;
 const clipSupported=(c:any):boolean=>!c.inverted&&c.source===undefined&&geometricClip(c)&&(!c.children||c.children.every(clipSupported))&&(!c.clip||clipSupported(c.clip));
 if(!source||n.kind!=='text'||!n.textId||n.curve||n.stroke||n.styles?.length||n.backgrounds?.length||n.underline||n.strikethrough||!['normal','multiply','screen'].includes(n.blend)||!['linear','radial'].includes(fill?.kind)||fill.stops?.length!==2||fill.stops[0][0]!==0||fill.stops[1][0]!==1||!fill.stops.some((s:number[])=>s[4]<1)&&n.opacity===1&&scene.groups.every((g:any)=>g.opacity===1&&g.blend==='normal')&&n.blend==='normal'&&source.priorAlpha===1||n.lines.some((l:any)=>(l.runs||[]).some((r:any)=>r.fill!==undefined||r.stroke!==undefined||r.underline||r.strikethrough))||[...(n.clips||[]),...scene.groups.flatMap((g:any)=>g.clips||[])].some(c=>!clipSupported(c))||scene.groups.some((g:any)=>!g.hitId||g.backgroundFor||g.styles?.length||!['normal','multiply','screen'].includes(g.blend||'normal')))return;
 if(fill.kind==='radial'&&(fill.coords[0]!==fill.coords[2]||fill.coords[1]!==fill.coords[3]||fill.coords[4]!==0||fill.coords[5]<=0))return;
 const id=crypto.randomUUID();ctx.signal.throwIfAborted();let cancellation=Promise.resolve(),cancelError:Error|undefined;const cancel=()=>{cancellation=bridge.request('design-cancel',{id}).catch((error:Error)=>{cancelError=error;});};ctx.signal.addEventListener('abort',cancel,{once:true});
 try{
  const result=await bridge.request('design-raster',{id,scene:nativeScenePayload(scene),outlineTargets:[n.textId]});ctx.signal.throwIfAborted();
  const rows=result.outlines,row=rows?.[0],paths=row?.referencePaths||row?.paths;
  if(!Array.isArray(rows)||rows.length!==1||row.target!==n.textId||!Array.isArray(paths)||!paths.length||paths.length>10000||paths.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]+$/.test(d))||paths.reduce((sum:number,d:string)=>sum+d.length,0)>16*1024*1024)throw Error('Restore the complete bounded native glyph boundaries before analytic gradient print.');
  const prefix='canvas-print-'+crypto.randomUUID(),tag=fill.kind==='radial'?'radialGradient':'linearGradient',c=fill.coords,coords=fill.kind==='radial'?{cx:c[2],cy:c[3],r:c[5],fx:c[0],fy:c[1]}:{x1:c[0],y1:c[1],x2:c[2],y2:c[3]},attrs=Object.entries(coords).map(([k,v])=>k+'="'+v+'"').join(' '),stops=fill.stops.map((s:number[])=>'<stop offset="'+s[0]+'" stop-color="rgb('+s.slice(1,4).map(v=>v*255).join(',')+')" stop-opacity="'+s[4]+'"/>').join(''),frame={x:0,y:0,width:size.width,height:size.height},ownClip=vectorClipWrapper(n.clips||[],frame,new Map());
  const markup='<defs><'+tag+' id="'+prefix+'-paint" gradientUnits="userSpaceOnUse" gradientTransform="matrix('+fill.matrix.join(' ')+')" '+attrs+'>'+stops+'</'+tag+'><clipPath id="'+prefix+'-glyphs" clipPathUnits="userSpaceOnUse"><path d="'+paths.join(' ')+'" clip-rule="nonzero"/></clipPath></defs><g opacity="'+n.opacity+'">'+ownClip.before+'<g clip-path="url(#'+prefix+'-glyphs)"><rect width="'+size.width+'" height="'+size.height+'" fill="url(#'+prefix+'-paint)"/></g>'+ownClip.after+'</g>';
  const groups=new Map<string,{before:string;after:string}>();for(const g of scene.groups)if(g.clips?.length)groups.set(g.hitId,vectorClipWrapper(g.clips,frame,new Map()));
  return await format.run({...ctx,nativePdfAnalytic:true,nativePdfOverlap:source.overlap,nativeTextPages:new Map([[page.id,new Map([[n.textId,markup]])]]),...(groups.size?{nativeGroupClipPages:new Map([[page.id,groups]])}:{})});
 }finally{ctx.signal.removeEventListener('abort',cancel);await cancellation;try{await bridge.request('design-cancel',{id});cancelError=undefined;}catch(error){cancelError=error as Error;}if(cancelError)throw Error('Analytic glyph export cleanup needs recovery. Keep Canvas open and retry Cancel: '+cancelError.message);}
}
async function nativeVector(ctx:ExportContext,format:ExportFormat){
 if(format.extension==='pdf'&&!ctx.engine.adapter.exportPdf)throw Error('Restore the local print worker before exporting warped text to PDF.');
 await bridge.request('design-cancel');
 const nativeLinkGeometryPages=new Map<string,ReadonlyMap<string,SvgLinkHit>>(),nativeImagePages=new Map<string,ReadonlyMap<string,string|{markup:string;shadow:string;opacity:number}>>(),nativePageComposers=new Map<string,(parts:readonly string[],blends:readonly string[],effects?:readonly any[])=>string>(),nativePageBackgrounds=new Map<string,string>(),nativeTextPages=new Map<string,ReadonlyMap<string,string|{markup:string;shadow:string;opacity:number}>>(),nativeGroupClipPages=new Map<string,ReadonlyMap<string,{before:string;after:string;hit?:{before:string;after:string;nativeOnly?:boolean};compose?:(parts:readonly string[],blends?:readonly string[],effects?:readonly any[])=>string|{markup:string;shadow:string;opacity:number}}>>();
 for(const [position,{page}]of ctx.pages.entries()){
  if(!hasTextWarp(page.objects)&&!hasNativePathPaints(page.objects,0,format.extension==='pdf')&&!(format.extension==='svg'&&(hasNativeSvgMaskLinks(page.objects)||hasNativeSvgPhotoSources(page.objects)||!ctx.options.transparent&&['gradient','image'].includes(page.background.type))))continue;
  const size=pageSize(ctx.document,page),scene=await prepare({...ctx,options:{...ctx.options,pngColors:'full',optimize:false}} as ExportContext,page,size,1,true);
  const maskLinkPage=format.extension==='svg'&&hasNativeSvgMaskLinks(page.objects),pageBlending=format.extension==='svg'&&(!ctx.options.transparent&&['gradient','image'].includes(page.background.type)||maskLinkPage||[...scene.objects,...scene.groups].some((n:any)=>n.blend&&n.blend!=='normal')||scene.objects.some((n:any)=>n.kind==='image')||scene.groups.some((g:any)=>g.styles?.length)||scene.objects.some((n:any)=>n.styles?.length)&&(scene.objects.length>1||typeof scene.background==='string'&&new Color(scene.background).getSource()[3]>0)),groupIds=new Set<string>();let linked=false;const pending:any[]=page.objects.map(node=>({node,ancestors:[],inherited:false}));let scanned=0;while(pending.length){if(++scanned>10000)throw Error('Keep vector blend ownership within ten thousand source objects.');const {node:o,ancestors,inherited}=pending.pop(),active=!!o.link?.url||inherited;if(ancestors.length>64)throw Error('Keep vector ownership within sixty-four group levels.');if(active)linked=true;if(Array.isArray(o.objects)){if(o.id)groupIds.add(o.id);pending.push(...o.objects.map((node:any)=>({node,ancestors:o.id?[...ancestors,o.id]:ancestors,inherited:active})));}}if(pageBlending&&!['solid','gradient','image'].includes(page.background.type))throw Error('Restore a supported normalized native page background before SVG composition.');if(pageBlending&&!ctx.options.transparent&&page.background.type==='image'){if(scene.objects[0]?.kind==='image')scene.objects[0].objectId='canvas-page-background-'+crypto.randomUUID();else if(scene.objects[0]?.kind!=='rect'||scene.objects[0]?.fill?.kind!=='pattern')throw Error('Restore the prepared page background image or tile before SVG composition.');}
  const bleed=(ctx.options.bleedMm||0)*96/25.4,clipFrame={x:-bleed,y:-bleed,width:size.width+2*bleed,height:size.height+2*bleed};
  const characterStrokes=(n:any)=>n.kind==='text'&&n.lines.some((l:any)=>(l.runs||[]).some((r:any)=>r.stroke!==undefined));
  // Patterned PDF text needs native contours; ordinary SVG retains its existing font route.
  const patternText=(n:any)=>[n.fill,n.stroke?.color,...n.lines.flatMap((l:any)=>(l.runs||[]).flatMap((r:any)=>[r.fill,r.stroke?.color]))].some(p=>p?.kind==='pattern');
  const nodes=scene.objects.filter((n:any)=>n.kind==='text'&&(maskLinkPage&&(n.clips?.length||scene.groups.some((g:any)=>g.start<=scene.objects.indexOf(n)&&scene.objects.indexOf(n)<g.end&&g.clips?.length))||format.extension==='pdf'&&patternText(n)||pageBlending&&[n.fill,n.stroke?.color,...n.lines.flatMap((l:any)=>(l.runs||[]).flatMap((r:any)=>[r.fill,r.stroke?.color])),...(n.backgrounds||[]).map((b:any)=>b.fill)].some((p:any)=>['pattern','linear','radial'].includes(p?.kind))||n.curve&&(n.styles?.length||characterStrokes(n)||(n.backgrounds||[]).some((b:any)=>!b.decoration)||scene.groups.some((g:any)=>g.backgroundFor===n.textId))||n.warp&&n.warp.warpStyle!=='none'&&(n.warp.bend||n.warp.hDistort||n.warp.vDistort)));
  for(const n of nodes)if(n.styles?.length)n.styles=n.styles.filter((style:any)=>style.kind!=='dropShadow'||style.color[3]!==0);
  const refused=(reason:string)=>{throw Error('Warped text SVG/PDF needs '+reason+'. Choose PNG for this appearance while vector support is completed.');};
  const characterPaints=(n:any)=>n.kind==='text'&&n.lines.some((l:any)=>(l.runs||[]).some((r:any)=>r.fill!==undefined||(n.fill===null||typeof n.fill==='string')&&r.color!==(n.fill??'#00000000')));
  const tiles=new Map<string,any>(),images=new Map<string,string>(),tileSources=new Map<string,string>(),patternSources=new Map<string,any>(),patternColorFields=new Map<string,string>(),patternFieldAlphas=new Map<string,number[]>();
  const vectorPaint=(p:any)=>typeof p==='string'||['linear','radial'].includes(p?.kind)||p?.kind==='pattern'&&['repeat','repeat-x','repeat-y','no-repeat'].includes(p.repeat)&&Array.isArray(p.matrix)&&p.matrix.length===6&&p.matrix.every(Number.isFinite);
  const alphas=(p:any):number[]=>typeof p==='string'?[new Color(p).getSource()[3]]:p.kind==='pattern'?(patternFieldAlphas.get(p.vectorTile)??(tiles.has(p.vectorTile)?[tiles.get(p.vectorTile).alphaMin/255,tiles.get(p.vectorTile).alphaMax/255]:[1])):p.stops.map((s:number[])=>s[4]);
  let patternUses=0;const glyphFieldBudget={work:0},nativeImages=new Map<string,string|{markup:string;shadow:string;opacity:number}>(),imageShadowRows:{node:any;index:number}[]=[],imageSourceRows:{node:any;index:number;placement?:boolean}[]=[];
  if(pageBlending)for(const node of scene.objects.filter((n:any)=>n.kind==='image')){
   if(nativeImages.has(node.objectId)||scene.objects.filter((n:any)=>n.objectId===node.objectId).length!==1)throw Error('Restore unique retained image identities before linear SVG export.');
   const ownShadow=node.styles?.length===1&&node.styles[0].kind==='dropShadow';if(ownShadow)imageShadowRows.push({node,index:scene.objects.indexOf(node)});
   const sourceNode=ownShadow?{...node,styles:[],opacity:1}:node;if(nativeSvgImageNeedsField(sourceNode)){if(imageSourceRows.length>=64)throw Error('Keep derived SVG image sources within sixty-four native fields per page.');imageSourceRows.push({node:sourceNode,index:scene.objects.indexOf(node),placement:nativeSvgImageNeedsPlacement(sourceNode)});}else nativeImages.set(node.objectId,nativeSvgImage(sourceNode,glyphFieldBudget).markup);
  }
  if(nativeImages.size||imageSourceRows.length)nativeImagePages.set(page.id,nativeImages);const ownedImageShadow=(n:any)=>imageShadowRows.some(row=>row.node===n);
  const reservePatternUses=format.extension==='pdf'?(count:number)=>{if(!Number.isSafeInteger(count)||count<0||patternUses+count>10000)throw Error('Keep repeated PDF pattern fills below 10000 tile placements per page. Enlarge the tile or choose PNG; the editable design remains retained.');patternUses+=count;}:undefined;
  const glyphPaint=(paths:string[],fill:any,opacity:number,union=false)=>vectorGlyphPaint(paths,fill,opacity,union,tiles,images,reservePatternUses,patternColorFields,'nonzero',glyphFieldBudget);
  const unsupportedBackgrounds=(n:any,allowCharacterPaints=false)=>n.backgrounds?.some((b:any)=>!b.decoration?(!allowCharacterPaints||!vectorPaint(b.fill)):b.decoration!=='overline'||(!allowCharacterPaints||!characterPaints(n))&&JSON.stringify(b.fill)!==JSON.stringify(n.fill));
  const sourceMasks=(scene.masks||[]).map((n:any,index:number)=>{
   if(!['text','image'].includes(n.kind)||n.styles?.length||unsupportedBackgrounds(n))return undefined;
   if(n.kind==='text')n.textId='canvas-export-mask-'+crypto.randomUUID();return {node:n,index};
  }),maskNodes=sourceMasks.filter((m:any)=>m?.node.kind==='text').map((m:any)=>m.node);
  const warpedMask=(clip:any):boolean=>clip.source!==undefined&&hasTextWarp([{canvasTextWarp:scene.masks[clip.source]?.warp||{warpStyle:'none'}}])||!!clip.children?.some(warpedMask)||!!clip.clip&&warpedMask(clip.clip);
  const warpedGroups=scene.groups.filter((g:any)=>g.clips?.some(warpedMask));
  for(const [i,n]of scene.objects.entries())if(n.kind==='text'&&!nodes.includes(n)&&(n.clips?.some(warpedMask)||warpedGroups.some((g:any)=>g.start<=i&&i<g.end)))nodes.push(n);
  const clippedGroups=scene.groups.filter((g:any)=>g.clips?.length&&(pageBlending||g.clips.some(warpedMask)||nodes.some((n:any)=>{const i=scene.objects.indexOf(n);return g.start<=i&&i<g.end;})));
  const clippedObjects=scene.objects.filter((n:any)=>!nodes.includes(n)&&(pageBlending?n.clips?.length:n.clips?.some(warpedMask)));
  const shadowGroupRows=format.extension==='svg'?scene.groups.map((group:any,index:number)=>({group,index})).filter(({group:g,index}:any)=>groupIds.has(g.hitId)&&g.styles?.length===1&&g.styles[0].kind==='dropShadow'&&!scene.objects.slice(g.start,g.end).some((n:any)=>n.styles?.length)&&!scene.groups.some((child:any,j:number)=>j!==index&&child.start>=g.start&&child.end<=g.end&&child.styles?.length)&&(pageBlending||nodes.some((n:any)=>{const i=scene.objects.indexOf(n);return g.start<=i&&i<g.end;}))):[],ownedGroupShadow=(g:any)=>shadowGroupRows.some((row:any)=>row.group===g);
  if(!nodes.length&&!pageBlending&&!maskNodes.some((n:any)=>n.warp&&hasTextWarp([{canvasTextWarp:n.warp}])))refused('a retained outline-font text object or clipping source');
  for(const n of clippedObjects)if(!n.objectId||n.styles?.length&&!ownedImageShadow(n)||n.clips.some((c:any)=>!geometricClip(c,sourceMasks)))refused('identified objects without effects or unsupported masks');
  for(const g of clippedGroups)if(!g.hitId||g.styles?.length&&!ownedGroupShadow(g)||!pageBlending&&g.blend&&g.blend!=='normal'||g.clips.some((c:any)=>!geometricClip(c,sourceMasks)))refused('ancestor groups without effects or unsupported masks');
  for(const n of nodes){const i=scene.objects.indexOf(n);if(!n.textId||n.fill!==null&&!vectorPaint(n.fill)||n.stroke?.width&&!vectorPaint(n.stroke.color)||n.styles?.length&&!(n.styles.length===1&&n.styles[0].kind==='dropShadow')||n.clips?.some((c:any)=>!geometricClip(c,sourceMasks))||unsupportedBackgrounds(n,true)||!pageBlending&&n.blend!=='normal'||n.lines.some((l:any)=>(l.runs||[]).some((r:any)=>r.fill!==undefined&&r.fill!==null&&!vectorPaint(r.fill)||r.stroke?.width&&!vectorPaint(r.stroke.color))))refused('supported solid, gradient or local pattern paints without effects or unsupported masks');if(scene.groups.some((g:any)=>g.start<=i&&i<g.end&&(!g.hitId||g.clips?.some((c:any)=>!geometricClip(c,sourceMasks))||g.styles?.length&&!ownedGroupShadow(g)||!pageBlending&&g.blend&&g.blend!=='normal')))refused('ancestor groups without effects, masks or object backgrounds');}
  const objectBackgrounds=new Map<string,{node:any;opacity:number;shadowObject?:number}>(),groupBackgrounds=new Map<string,{node:any;group:any;shadowObject?:number}>();
  for(const group of scene.groups.filter((g:any)=>g.backgroundFor&&(pageBlending||nodes.some((n:any)=>{const i=scene.objects.indexOf(n);return g.start<=i&&i<g.end;})))){
   const background=scene.objects[group.start],n=nodes.find((n:any)=>n.textId===group.backgroundFor),image=scene.objects.find((n:any)=>n.kind==='image'&&n.objectId===group.backgroundFor),shadow=background?.styles?.length===1&&background.styles[0].kind==='dropShadow';
   if(background?.kind!=='rect'||background.styles?.length&&!(format.extension==='svg'&&group.hitId&&shadow)||typeof background.fill!=='string'||format.extension==='pdf'&&alphas(background.fill).some(a=>a!==1))refused('opaque object backgrounds without shadows until linear background blending is connected');
   if(n){const index=scene.objects.indexOf(n);if(group.start!==index-1||group.end!==index+1)throw Error('Restore the original text background and shared appearance group before vector export.');objectBackgrounds.set(n.textId,{node:background,opacity:group.opacity,...(shadow?{shadowObject:group.start}:{})});}else if(image&&format.extension==='svg'){
    const index=scene.objects.indexOf(image);if(group.hitId!==image.objectId||group.start!==index-1||group.end!==index+1||group.styles?.length||image.styles?.length||image.clips?.length||image.opacity!==1||image.blend!=='normal')refused('one exact image background and isolated drawable source before linear vector blending');
    objectBackgrounds.set(image.objectId,{node:background,opacity:group.opacity,...(shadow?{shadowObject:group.start}:{})});
   }else if(format.extension==='svg'&&group.hitId&&groupIds.has(group.hitId)){for(let i=group.start+1;i<group.end;i++)if(!nodes.includes(scene.objects[i])&&(scene.objects[i].styles?.length||!pageBlending&&scene.objects[i].blend&&scene.objects[i].blend!=='normal'))refused('owned native sibling effects and blends before composing an ancestor background');groupBackgrounds.set(group.hitId,{node:background,group,...(shadow?{shadowObject:group.start}:{})});}
  }
  if(pageBlending)for(const image of scene.objects.filter((n:any)=>n.kind==='image'))if(scene.groups.some((g:any)=>g.backgroundFor===image.objectId)&&!objectBackgrounds.has(image.objectId))refused('separate image background ownership for linear vector blending');

  if(pageBlending){const ownedBackgrounds=[...objectBackgrounds.values(),...groupBackgrounds.values()].map(b=>b.node);for(const n of scene.objects){if(!nodes.includes(n)&&n.styles?.length&&!ownedBackgrounds.includes(n)&&!ownedImageShadow(n))refused('owned native sibling effects for linear vector blending');for(const paint of [n.fill,n.stroke?.color,...(n.lines||[]).flatMap((l:any)=>(l.runs||[]).flatMap((r:any)=>[r.fill,r.stroke?.color])),...(n.backgrounds||[]).map((b:any)=>b.fill)])if(paint?.kind==='pattern')nativeSvgPatternSource(paint);else if(['linear','radial'].includes(paint?.kind)&&!nodes.includes(n)){if(n.kind==='text')refused('native text gradient ownership for page blending');if(paint.kind==='linear'&&(paint.coords[2]-paint.coords[0])**2+(paint.coords[3]-paint.coords[1])**2<=1e-20)refused('nondegenerate linear paints for page blending');if(paint.kind==='radial'&&(paint.coords[4]!==0||paint.coords[0]!==paint.coords[2]||paint.coords[1]!==paint.coords[3]||!(paint.coords[5]>0)))refused('concentric zero-inner-radius radial paints for page blending');}}if(scene.groups.some((g:any)=>g.styles?.length&&!ownedGroupShadow(g)||!g.hitId))refused('owned group effects and identities for linear vector blending');}
  const paints=(n:any)=>[n.fill,n.stroke?.color,...(n.lines||[]).flatMap((l:any)=>(l.runs||[]).flatMap((r:any)=>[r.fill,r.stroke?.color])),...(n.backgrounds||[]).map((b:any)=>b.fill)];
  for(const n of pageBlending?scene.objects:nodes)for(const paint of paints(n))if(paint?.kind==='pattern'){
   const key=JSON.stringify(pageBlending?{graph:paint.graph,matrix:paint.matrix,repeat:paint.repeat}:paint.graph);
   if(pageBlending){let id=[...patternSources].find(([,value])=>JSON.stringify({graph:value.graph,matrix:value.matrix,repeat:value.repeat})===key)?.[0];if(!id){id='pattern-'+crypto.randomUUID();patternSources.set(id,paint);}paint.vectorTile=id;}
   else{if(!tileSources.has(key))tileSources.set(key,'tile-'+crypto.randomUUID());paint.vectorTile=tileSources.get(key);}
  }
  const vectorRows=pageBlending?scene.objects.map((node:any,index:number)=>({node,index})).filter(({node,index}:any)=>!(index===0&&!ctx.options.transparent&&page.background.type==='image'&&node.kind==='rect'&&node.fill?.kind==='pattern')&&['rect','ellipse','path'].includes(node.kind)&&paints(node).some((p:any)=>p?.kind==='pattern'||p===node.stroke?.color&&['linear','radial'].includes(p?.kind))):[];
  for(const {node}of vectorRows)if(!node.objectId||node.styles?.length||scene.groups.some((g:any)=>g.backgroundFor===node.objectId))refused('identified native vector paint geometry without unconnected object effects or backgrounds');

  if(format.extension==='pdf')for(const n of [...nodes,...clippedObjects]){const i=scene.objects.indexOf(n);if(n.opacity<1||[...(characterPaints(n)?[]:[n.fill]),...(characterStrokes(n)?[]:n.stroke?.width?[n.stroke.color]:[])].filter(Boolean).some(paint=>alphas(paint).some(a=>a<1))||scene.groups.some((g:any)=>g.start<=i&&i<g.end&&g.opacity<1))refused('opaque text and ancestor groups until print transparency blending is connected');}
  if(format.extension==='pdf'&&clippedGroups.some((g:any)=>g.opacity<1))refused('opaque ancestor groups until print transparency blending is connected');
  const neededSources=new Set<number>(),collect=(clip:any)=>{if(clip.source!==undefined)neededSources.add(clip.source);clip.children?.forEach(collect);if(clip.clip)collect(clip.clip);};
  for(const n of [...nodes,...clippedObjects,...clippedGroups])n.clips?.forEach(collect);
  const imageMasks=sourceMasks.filter((m:any)=>m?.node.kind==='image'&&neededSources.has(m.index)),maskFrame={x:Math.floor(clipFrame.x),y:Math.floor(clipFrame.y),width:Math.ceil(clipFrame.x+clipFrame.width)-Math.floor(clipFrame.x),height:Math.ceil(clipFrame.y+clipFrame.height)-Math.floor(clipFrame.y)};
  const shadowGroups=shadowGroupRows.map((row:any)=>row.index),shadowObjects=[...[...objectBackgrounds.values(),...groupBackgrounds.values()].flatMap(background=>background.shadowObject===undefined?[]:[background.shadowObject]),...imageShadowRows.map(row=>row.index)],shadows=nodes.filter((n:any)=>n.styles?.length);if(shadows.length+shadowObjects.length+shadowGroups.length>64||(shadows.length+shadowObjects.length+shadowGroups.length)*maskFrame.width*maskFrame.height>64_000_000)refused('at most sixty-four shadows and 64 MP of shadow sampling per page');
  if(format.extension==='pdf'&&shadows.length)refused('linear print shadow blending before PDF export');
  const coverageTargets = format.extension === 'svg'
    ? nodes.filter((n: any) => !characterPaints(n) && n.fill !== null
      && (objectBackgrounds.has(n.textId) || n.backgrounds?.some((entry: any) => !entry.decoration)))
      .map((n: any) => n.textId)
    : [];
  const paintTargets=format.extension==='pdf'||!bleed?nodes.filter((n:any)=>characterPaints(n)&&!n.curve).map((n:any)=>n.textId):[];
  const id=crypto.randomUUID();ctx.signal.throwIfAborted();let cancellation=Promise.resolve(),cancelError:Error|undefined;const cancel=()=>{cancellation=bridge.request('design-cancel',{id}).catch((error:Error)=>{cancelError=error;});};ctx.signal.addEventListener('abort',cancel,{once:true});
  try{
   const result=await bridge.request('design-raster',{id,scene:nativeScenePayload(scene),outlineTargets:[...nodes,...maskNodes].map((n:any)=>n.textId),...(patternSources.size?{patternFields:[...patternSources.keys()],patternFrame:maskFrame}:{}),...(vectorRows.length?{vectorSources:vectorRows.map((row:any)=>row.index)}:{}),...(paintTargets.length?{paintTargets}:{}),...(coverageTargets.length?{coverageTargets}:{}),...(imageMasks.length?{maskSources:imageMasks.map((m:any)=>m.index),maskFrame}:{}),...(imageSourceRows.length?{imageSources:imageSourceRows.map(row=>row.index),...(imageSourceRows.some(row=>row.placement)?{imagePlacementSources:imageSourceRows.filter(row=>row.placement).map(row=>row.index)}:{})}:{}),...(shadows.length||shadowObjects.length||shadowGroups.length?{shadowFrame:maskFrame}:{}),...(shadowObjects.length?{shadowObjects}:{}),...(shadowGroups.length?{shadowGroups}:{})});ctx.signal.throwIfAborted();
   if(!Array.isArray(result.outlines)||result.outlines.length!==nodes.length+maskNodes.length)throw Error('Update the native vector worker before exporting deformed text.');
   if(tileSources.size){
    if(!Array.isArray(result.patternTiles)||result.patternTiles.length!==tileSources.size)throw Error('Update native pattern tile sampling before vector export.');
    let bytes=0,pixels=0;for(const tile of result.patternTiles){
     if(![...tileSources.values()].includes(tile.id)||tiles.has(tile.id)||tile.mime!=='image/png'||!Number.isInteger(tile.width)||!Number.isInteger(tile.height)||tile.width<1||tile.height<1||tile.width>4096||tile.height>4096||tile.width*tile.height>16_000_000||typeof tile.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(tile.base64)||![tile.alphaMin,tile.alphaMax].every(a=>Number.isInteger(a)&&a>=0&&a<=255)||tile.alphaMin>tile.alphaMax)throw Error('Restore bounded native pattern tile data before vector export.');
     bytes+=tile.base64.length*.75;pixels+=tile.width*tile.height;if(bytes>32*1024*1024||pixels>64_000_000)throw Error('Keep vector pattern tiles below 32 MiB and 64 MP per page.');tiles.set(tile.id,tile);
    }
    if(format.extension==='pdf')for(const n of nodes)if([...(characterPaints(n)?[]:[n.fill]),...(characterStrokes(n)?[]:n.stroke?.width?[n.stroke.color]:[])].filter(Boolean).some(paint=>alphas(paint).some(a=>a<1)))refused('opaque pattern tiles until linear print transparency blending is connected');
   }
   if(patternSources.size){
    if(!Array.isArray(result.patternFields)||result.patternFields.length!==patternSources.size)throw Error('Restore every native pattern color field before SVG export.');
    const seen=new Set<string>();let bytes=(result.imageFields||[]).reduce((n:number,f:any)=>n+f.base64.length*3/4-(f.base64.endsWith('==')?2:f.base64.endsWith('=')?1:0),0);
    for(const field of result.patternFields){const paint=patternSources.get(field?.source);if(!paint||seen.has(field.source))throw Error('Restore exact unique native pattern field identities.');bytes+=field.base64?.length*3/4-(field.base64?.endsWith('==')?2:field.base64?.endsWith('=')?1:0);if(!Number.isFinite(bytes)||bytes>24*1024*1024)throw Error('Keep all normalized SVG paint and image fields below twenty-four MiB per page.');patternColorFields.set(field.source,nativeSvgPatternField(paint,field,glyphFieldBudget,maskFrame).markup);patternFieldAlphas.set(field.source,[field.normalizedRange.min[3],field.normalizedRange.max[3]]);seen.add(field.source);}
   }
   const sourcePaths=new Map<number,VectorClipSource>();for(const mask of sourceMasks)if(mask?.node.kind==='text'){const row=result.outlines.find((r:any)=>r.target===mask.node.textId);if(!row||!Array.isArray(row.paths)||row.paths.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]*$/.test(d)))throw Error('Restore native text mask contours before vector export.');sourcePaths.set(mask.index,row.paths);}
   const sourceHitPaths=new Map(sourcePaths),fractionalHitMasks=new Set<number>();
   if(imageMasks.length){
    if(!Array.isArray(result.alphaMasks)||result.alphaMasks.length!==imageMasks.length)throw Error('Update native image-mask sampling before vector export.');
    for(const mask of imageMasks){const row=result.alphaMasks.find((r:any)=>r.source===mask.index);if(!row||row.mime!=='image/png'||row.x!==maskFrame.x||row.y!==maskFrame.y||row.width!==maskFrame.width||row.height!==maskFrame.height||typeof row.binary!=='boolean'||typeof row.base64!=='string'||!/^[A-Za-z0-9+/]*={0,2}$/.test(row.base64))throw Error('Restore bounded native image-mask data before vector export.');if(format.extension==='pdf'&&!row.binary)refused('binary image masks until linear print transparency blending is connected');sourcePaths.set(mask.index,row);if(format.extension==='svg'&&linked){if(row.binary)sourceHitPaths.set(mask.index,await nativeSvgBinaryMask(row,mask.index,maskFrame,glyphFieldBudget));else fractionalHitMasks.add(mask.index);}}
   }
   const needsNativeHit=(clips:any[]):boolean=>clips.some((c:any)=>c.inverted||c.source!==undefined&&fractionalHitMasks.has(c.source)||c.children&&needsNativeHit(c.children)||c.clip&&needsNativeHit([c.clip]));
   const nativeHitSources=format.extension==='svg'&&linked?scene.objects.flatMap((n:any,i:number)=>needsNativeHit(n.clips||[])||scene.groups.some((g:any)=>g.start<=i&&i<g.end&&needsNativeHit(g.clips||[]))?[i]:[]):[];
   let nativeHitRecords=new Map<string,SvgLinkHit>();
   if(nativeHitSources.length){
    const hit=nativeSvgHitScene(scene,nativeHitSources,maskFrame,glyphFieldBudget),hitId=crypto.randomUUID();let pending=Promise.resolve(),cleanupError:Error|undefined;
    const cancelHit=()=>{pending=bridge.request('design-cancel',{id:hitId}).catch((error:Error)=>{cleanupError=error;});};ctx.signal.addEventListener('abort',cancelHit,{once:true});
    try{ctx.signal.throwIfAborted();const sampled=await bridge.request('design-raster',{id:hitId,scene:nativeScenePayload(hit.scene),linkHitSources:hit.indices});ctx.signal.throwIfAborted();nativeHitRecords=nativeSvgHitRegions(sampled.linkHitRegions,hit,glyphFieldBudget);}
    finally{ctx.signal.removeEventListener('abort',cancelHit);await pending;try{await bridge.request('design-cancel',{id:hitId});cleanupError=undefined;}catch(error){cleanupError=error as Error;}if(cleanupError)throw Error('SVG interaction cleanup needs recovery. Keep Canvas open and retry Cancel: '+cleanupError.message);}
   }
   const svgClip=(clips:any[],composeMask=false):{before:string;after:string;hit?:{before:string;after:string;nativeOnly?:boolean}}=>{const clip=vectorClipWrapper(clips,clipFrame,sourcePaths,false,composeMask);return format.extension==='svg'&&linked?{...clip,hit:needsNativeHit(clips)?{before:'',after:'',nativeOnly:true}:vectorClipWrapper(clips,clipFrame,sourceHitPaths,true)}:clip;};
   const nativeLinkGeometry=new Map<string,SvgLinkHit>(),nativeText=new Map<string,string|{markup:string;shadow:string;opacity:number}>();let backgroundRows=0,backgroundBytes=0,shadowBytes=0;
   if(imageSourceRows.length){if(!Array.isArray(result.imageFields)||result.imageFields.length!==imageSourceRows.length)throw Error('Restore every normalized native image source field before SVG export.');const seen=new Set<number>();let bytes=0;for(const field of result.imageFields){if(!field||typeof field!=='object')throw Error('Restore a complete native image field record before SVG export.');const row=imageSourceRows.find(row=>row.index===field.source);if(!row||seen.has(field.source))throw Error('Restore exact unique image field source indices for this SVG export.');if(row.placement&&field.space!=='page'||!row.placement&&field.space!==undefined)throw Error('Restore the requested native source or placed-image coordinate space before SVG export.');const image=nativeSvgImageField(row.node,field,row.index,glyphFieldBudget,scene);bytes+=field.base64.length*3/4-(field.base64.endsWith('==')?2:field.base64.endsWith('=')?1:0);if(bytes>24*1024*1024)throw Error('Keep normalized SVG image fields below twenty-four MiB of encoded PNG data per page.');nativeImages.set(row.node.objectId,image.markup);seen.add(field.source);}}
   if(vectorRows.length){
    if(!Array.isArray(result.vectorPaints)||result.vectorPaints.length!==vectorRows.length)throw Error('Restore every native vector fill and stroke source before SVG export.');
    const seen=new Set<number>();let bytes=0;
    for(const row of result.vectorPaints){const source=vectorRows.find((v:any)=>v.index===row?.source);if(!source||seen.has(row.source)||!Array.isArray(row.parts)||row.parts.length>2)throw Error('Restore exact vector paint source indices and painter order.');const n=source.node,expected=(n.strokeFirst?['stroke','fill']:['fill','stroke']).filter(p=>p==='stroke'?n.stroke?.width:n.fill!==null);if(JSON.stringify(row.parts.map((p:any)=>p.paint))!==JSON.stringify(expected))throw Error('Restore original vector fill/stroke painter order.');
     const parts=row.parts.map((part:any)=>{if(!['nonzero','evenodd'].includes(part.fillRule)||!Array.isArray(part.paths)||part.paths.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]*$/.test(d)))throw Error('Restore complete native vector paint contours.');bytes+=part.paths.reduce((n:number,d:string)=>n+d.length,0);if(bytes>16*1024*1024)throw Error('Keep native vector paint contours below sixteen MiB.');return vectorGlyphPaint(part.paths,part.paint==='stroke'?n.stroke.color:n.fill,1,true,tiles,images,undefined,patternColorFields,part.fillRule,glyphFieldBudget);});
     nativeImages.set(n.objectId,'<g opacity="'+n.opacity+'">'+(parts.length>1?linearSvgLayers(parts,maskFrame,glyphFieldBudget):parts.join(''))+'</g>');seen.add(row.source);
    }
    nativeImagePages.set(page.id,nativeImages);
   }
   const objectShadows=new Map<number,any>();if(shadowObjects.length){
    if(!Array.isArray(result.shadows)||result.shadows.length!==shadowObjects.length)throw Error('Update complete native object-shadow ownership before SVG export.');
    for(const image of result.shadows){if(!shadowObjects.includes(image.object)||objectShadows.has(image.object)||image.mime!=='image/png'||typeof image.empty!=='boolean'||['x','y','width','height'].some(k=>!Number.isSafeInteger(image[k]))||image.width<1||image.height<1||image.x<maskFrame.x||image.y<maskFrame.y||image.x+image.width>maskFrame.x+maskFrame.width||image.y+image.height>maskFrame.y+maskFrame.height||typeof image.base64!=='string'||!image.base64.length||!/^[A-Za-z0-9+/]*={0,2}$/.test(image.base64))throw Error('Restore bounded native object-shadow pixels and ownership before SVG export.');shadowBytes+=image.base64.length*.75;if(shadowBytes>32*1024*1024)throw Error('Keep native vector shadows below 32 MiB per page.');objectShadows.set(image.object,image);}
   }
   for(const node of scene.objects.filter((n:any)=>n.kind==='image')){
    const background=objectBackgrounds.get(node.objectId);if(!background)continue;const markup=nativeImages.get(node.objectId);if(typeof markup!=='string')throw Error('Restore the exact native image before composing its owned background.');
    const b=background.node,rgba=new Color(b.fill).getSource(),backdrop='<rect x="'+(-b.width/2)+'" y="'+(-b.height/2)+'" width="'+b.width+'" height="'+b.height+'" transform="matrix('+b.matrix.join(' ')+')" fill="rgb('+rgba.slice(0,3).join(',')+')" opacity="'+rgba[3]+'"/>',image=background.shadowObject===undefined?undefined:objectShadows.get(background.shadowObject);
    if(background.shadowObject!==undefined&&!image)throw Error('Restore the exact image-background shadow before SVG export.');
    const shadow=image&&!image.empty?'<image x="'+image.x+'" y="'+image.y+'" width="'+image.width+'" height="'+image.height+'" href="data:image/png;base64,'+image.base64+'"/>':'';
    nativeImages.set(node.objectId,'<g opacity="'+background.opacity+'">'+linearSvgLayers([shadow,backdrop,markup].filter(Boolean),maskFrame,glyphFieldBudget)+'</g>');
   }
   for(const {node,index}of imageShadowRows){const image=objectShadows.get(index),markup=nativeImages.get(node.objectId);if(!image||typeof markup!=='string')throw Error('Restore original image and native exterior-shadow ownership before SVG export.');const shadow=image.empty?'':'<image x="'+image.x+'" y="'+image.y+'" width="'+image.width+'" height="'+image.height+'" href="data:image/png;base64,'+image.base64+'" preserveAspectRatio="none"/>';nativeImages.set(node.objectId,{markup,shadow,opacity:node.opacity});}
   const groupShadowImages=new Map<number,any>();if(shadowGroups.length){if(!Array.isArray(result.groupShadows)||result.groupShadows.length!==shadowGroups.length)throw Error('Update complete native group-shadow ownership before SVG export.');for(const image of result.groupShadows){if(!shadowGroups.includes(image.group)||groupShadowImages.has(image.group)||image.mime!=='image/png'||typeof image.empty!=='boolean'||['x','y','width','height'].some(k=>!Number.isSafeInteger(image[k]))||image.width<1||image.height<1||image.x<maskFrame.x||image.y<maskFrame.y||image.x+image.width>maskFrame.x+maskFrame.width||image.y+image.height>maskFrame.y+maskFrame.height||typeof image.base64!=='string'||!image.base64.length||!/^[A-Za-z0-9+/]*={0,2}$/.test(image.base64))throw Error('Restore bounded native group-shadow pixels and exact ownership before SVG export.');shadowBytes+=image.base64.length*.75;if(shadowBytes>32*1024*1024)throw Error('Keep native vector shadows below 32 MiB per page.');groupShadowImages.set(image.group,image);}}
   for(const n of nodes){const row=result.outlines.find((r:any)=>r.target===n.textId);if(!row||!Array.isArray(row.paths)||row.paths.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]*$/.test(d)))throw Error('Restore native vector glyph paths before exporting.');let characterBackdrop='';const backgroundLayers:string[]=[],strokeLayers:string[]=[];const expectedBackgrounds=new Set<number>((n.backgrounds||[]).flatMap((b:any,i:number)=>b.decoration?[]:[i]));if(expectedBackgrounds.size){
    if(!Array.isArray(row.backgroundParts)||(backgroundRows+=row.backgroundParts.length)>10000)throw Error('Update bounded native character-background ownership before vector export.');
    const seen=new Set<number>();for(const part of row.backgroundParts){
     const paint=n.backgrounds[part.source]?.fill,expectedPaint=paint?.kind==='pattern'?{kind:paint.kind,matrix:paint.matrix,repeat:paint.repeat,vectorTile:paint.vectorTile}:paint;
     if(!Number.isInteger(part.source)||!expectedBackgrounds.has(part.source)||!vectorPaint(part.fill)||JSON.stringify(part.fill)!==JSON.stringify(expectedPaint)||!Array.isArray(part.paths)||part.paths.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]+$/.test(d)))throw Error('Restore complete native character-background paths and paint ownership before vector export.');
     seen.add(part.source);backgroundBytes+=part.paths.reduce((bytes:number,d:string)=>bytes+d.length,0);if(backgroundBytes>16*1024*1024)throw Error('Keep native character background contours below sixteen MiB; split the page.');
     if(!part.paths.length||alphas(part.fill).every(a=>a===0))continue;if(format.extension==='pdf'&&alphas(part.fill).some(a=>a<1))refused('opaque character backgrounds until linear print blending is connected');
     const contours = format.extension === 'svg' ? nativeTextEdges(part.paths, glyphFieldBudget) : part.paths;
     const layers = contours.map((d: string) => glyphPaint([d], part.fill, 1));
     backgroundLayers.push(...layers);
     characterBackdrop += layers.join('');
    }if(seen.size!==expectedBackgrounds.size)throw Error('Restore every native character background before vector export.');
   }
   const background=objectBackgrounds.get(n.textId);
   const hasTextBackdrop=expectedBackgrounds.size>0||!!background;
   let fill;if(characterPaints(n)){
     const usePaintFields = paintTargets.includes(n.textId) && row.paths.length > 0;
     if(!Array.isArray(row.fillParts)||!row.fillParts.length&&row.paths.length)throw Error('Update native character-fill ownership before vector export.');const used=new Set<number>();fill=row.fillParts.map((part:any)=>{if(!vectorPaint(part.fill)||!Array.isArray(part.indices)||new Set(part.indices).size!==part.indices.length||part.indices.some((i:any)=>!Number.isInteger(i)||i<0||i>=row.paths.length||used.has(i)))throw Error('Restore complete character-fill vector ownership before exporting.');for(const i of part.indices)used.add(i);if(!part.indices.length||alphas(part.fill).every(a=>a===0))return '';if(format.extension==='pdf'&&alphas(part.fill).some(a=>a<1))refused('opaque text and character paints until linear print transparency blending is connected');// Shared fields own the markup and its deduplicated paint resources.
     return usePaintFields ? '' : glyphPaint(part.indices.map((i:number)=>row.paths[i]),part.fill,1);}).join('');if(used.size!==row.paths.length)throw Error('Restore every native character-fill path before exporting.');if(usePaintFields){if(!Array.isArray(row.fieldRows)||!row.fieldRows.length||row.fieldRows.length>1000)throw Error('Restore complete character paint fields before SVG export.');const seenFields=new Set<number>();fill=row.fieldRows.map((field:any)=>{if(!['caret','layers'].includes(field.mode)||!Array.isArray(field.reference)||field.reference.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]+$/.test(d))||!Array.isArray(field.parts)||field.parts.length>1000)throw Error('Restore bounded SVG paint rows and original glyphs.');const parts=field.parts.map((part:any)=>{if(!vectorPaint(part.fill)||!Array.isArray(part.indices)||!part.indices.length||new Set(part.indices).size!==part.indices.length||part.indices.some((i:any)=>!Number.isInteger(i)||i<0||i>=row.fillParts.length||seenFields.has(i)||JSON.stringify(part.fill)!==JSON.stringify(row.fillParts[i].fill))||!Array.isArray(part.paths)||part.paths.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]+$/.test(d)))throw Error('Restore complete SVG field paint ownership.');if(!part.paths.length&&part.indices.some((i:number)=>row.fillParts[i].indices.length))throw Error('Restore visible SVG field geometry before exporting.');for(const i of part.indices)seenFields.add(i);if(field.mode==='layers'&&JSON.stringify(part.paths)!==JSON.stringify(part.indices.flatMap((i:number)=>row.fillParts[i].indices.map((n:number)=>row.paths[n]))))throw Error('Restore original whole-glyph layer contours before SVG export.');const contours=format.extension==='pdf'?part.indices.flatMap((i:number)=>row.fillParts[i].indices.map((n:number)=>row.paths[n])):part.paths;return contours.length&&!alphas(part.fill).every(a=>a===0)?glyphPaint(contours,part.fill,1,true):'';}).filter(Boolean);return format.extension==='pdf'?parts.reverse().join(''):parts.length?sharedGlyphFields(parts,field.reference,{width:scene.width,height:scene.height},glyphFieldBudget,field.mode):'';}).join('');if(seenFields.size!==row.fillParts.length)throw Error('Restore every SVG field paint contribution before exporting.');}if(format.extension==='pdf'&&row.paths.length){if(!Array.isArray(row.referencePaths)||!row.referencePaths.length||row.referencePaths.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]+$/.test(d)))throw Error('Restore complete original glyph boundaries before shared-paint PDF export.');const id='glyph-boundary-'+crypto.randomUUID();fill='<defs><clipPath id="'+id+'"><path d="'+row.referencePaths.join(' ')+'" clip-rule="nonzero"/></clipPath></defs><g clip-path="url(#'+id+')">'+fill+'</g>';}}else {
     fill = n.fill === null ? '' : glyphPaint(row.paths, n.fill, 1);
    }let stroke='';if(characterStrokes(n)){if(!Array.isArray(row.strokePaths)||!Array.isArray(row.strokeParts)||!row.strokeParts.length&&row.strokePaths.length)throw Error('Update native character-stroke ownership before vector export.');const used=new Set<number>();stroke=row.strokeParts.map((part:any)=>{if(!vectorPaint(part.fill)||!Array.isArray(part.indices)||new Set(part.indices).size!==part.indices.length||part.indices.some((i:any)=>!Number.isInteger(i)||i<0||i>=row.strokePaths.length||used.has(i))||part.indices.some((i:number)=>typeof row.strokePaths[i]!=='string'||!/^[MLQCZ0-9eE+ .-]*$/.test(row.strokePaths[i])))throw Error('Restore complete character-stroke vector ownership before exporting.');for(const i of part.indices)used.add(i);if(!part.indices.length||alphas(part.fill).every(a=>a===0))return '';if(format.extension==='pdf'&&alphas(part.fill).some(a=>a<1))refused('opaque text and character strokes until linear print blending is connected');const paint=glyphPaint(part.indices.map((i:number)=>row.strokePaths[i]),part.fill,1,true);strokeLayers.push(paint);return paint;}).join('');if(used.size!==row.strokePaths.length)throw Error('Restore every native character-stroke path before exporting.');}else if(n.stroke?.width){if(!Array.isArray(row.strokePaths)||row.paths.length&&!row.strokePaths.length||row.strokePaths.some((d:any)=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]*$/.test(d)))throw Error('Restore native expanded stroke contours before vector export.');stroke=glyphPaint(row.strokePaths,n.stroke.color,1,true);strokeLayers.push(stroke);}
    // Match native group coverage across the layered background and glyph paints.
    const ownClip=svgClip(n.clips||[],format.extension==='svg'&&hasTextBackdrop);let backdrop='';if(background){const b=background.node,rgba=new Color(b.fill).getSource(),rgb=rgba.slice(0,3);backdrop='<rect x="'+(-b.width/2)+'" y="'+(-b.height/2)+'" width="'+b.width+'" height="'+b.height+'" transform="matrix('+b.matrix.join(' ')+')" fill="rgb('+rgb.join(',')+')" opacity="'+rgba[3]+'"/>';}let backdropShadow='';if(background?.shadowObject!==undefined){const image=objectShadows.get(background.shadowObject);if(!image)throw Error('Restore the exact background shadow before SVG export.');if(!image.empty)backdropShadow='<image x="'+image.x+'" y="'+image.y+'" width="'+image.width+'" height="'+image.height+'" href="data:image/png;base64,'+image.base64+'" preserveAspectRatio="none"/>';}let shadow='',shadowLayer='',shadowImage:any;if(n.styles?.length){
     const image=row.shadow;if(!image||image.mime!=='image/png'||typeof image.empty!=='boolean'||['x','y','width','height'].some(k=>!Number.isSafeInteger(image[k]))||image.width<1||image.height<1||image.x<maskFrame.x||image.y<maskFrame.y||image.x+image.width>maskFrame.x+maskFrame.width||image.y+image.height>maskFrame.y+maskFrame.height||typeof image.base64!=='string'||!image.base64.length||!/^[A-Za-z0-9+/]*={0,2}$/.test(image.base64))throw Error('Update bounded native shadow pixels before SVG export.');
     shadowBytes+=image.base64.length*.75;if(shadowBytes>32*1024*1024)throw Error('Keep native vector shadows below 32 MiB per page.');
     if(!image.empty){
      shadowImage=image;const pixels=' x="'+image.x+'" y="'+image.y+'" width="'+image.width+'" height="'+image.height+'" href="data:image/png;base64,'+image.base64+'" preserveAspectRatio="none"';
      shadow='<image'+pixels+'/>';shadowLayer=shadow;
      if(characterBackdrop){const id='shadow-highlight-'+crypto.randomUUID();shadow='<defs><filter id="'+id+'" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="'+maskFrame.x+'" y="'+maskFrame.y+'" width="'+maskFrame.width+'" height="'+maskFrame.height+'" color-interpolation-filters="linearRGB"><feImage'+pixels+' result="shadow"/><feMerge><feMergeNode in="SourceGraphic"/><feMergeNode in="shadow"/></feMerge></filter></defs><g filter="url(#'+id+')">'+characterBackdrop+'</g>';characterBackdrop='';}
     }
    }const glyphs=n.strokeFirst?stroke+fill:fill+stroke;let painted=backdropShadow+backdrop+characterBackdrop+shadow+glyphs;
    if(format.extension==='svg'){const hitPaths=[...(n.fill!==null||characterPaints(n)?row.paths:[]),...(row.strokePaths||[])];const hitClip=ownClip.hit??ownClip;nativeLinkGeometry.set(n.textId,hitClip.before+backdrop+backgroundLayers.join('')+hitPaths.map((d:string)=>'<path d="'+d+'" fill="#000000"/>').join('')+hitClip.after);}
    const appearance=[backdropShadow,backdrop,...backgroundLayers,shadowLayer,...(n.strokeFirst?[...strokeLayers,fill]:[fill,...strokeLayers])].filter(Boolean);const fractionalAppearance=[n.fill,n.stroke?.color,...n.lines.flatMap((l:any)=>(l.runs||[]).flatMap((r:any)=>[r.fill,r.stroke?.color])),background?.node.fill,...(n.backgrounds||[]).map((b:any)=>b.fill)].filter(Boolean).some((p:any)=>alphas(p).some(a=>a<1));if(format.extension==='svg'&&appearance.length>1&&(fractionalAppearance||!!background)){painted=linearSvgLayers(appearance,maskFrame,glyphFieldBudget);}
    if(shadowImage&&scene.objects.length===1&&!scene.groups.length&&!bleed&&n.opacity===1&&!n.clips?.length&&!n.stroke?.width&&!characterPaints(n)&&!characterStrokes(n)&&!expectedBackgrounds.size&&typeof n.fill==='string'&&alphas(n.fill).every(a=>a===1)&&typeof scene.background==='string'&&alphas(scene.background).every(a=>a===1)){
     const image=shadowImage,id='shadow-page-'+crypto.randomUUID(),pageGlyphs=glyphPaint(nativeTextEdges(row.paths,glyphFieldBudget),n.fill,1);painted='<defs><filter id="'+id+'" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" x="0" y="0" width="'+size.width+'" height="'+size.height+'" color-interpolation-filters="linearRGB"><feFlood flood-color="'+scene.background+'" result="page"/><feImage x="'+image.x+'" y="'+image.y+'" width="'+image.width+'" height="'+image.height+'" href="data:image/png;base64,'+image.base64+'" preserveAspectRatio="none" result="shadow"/><feMerge><feMergeNode in="page"/><feMergeNode in="shadow"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><g filter="url(#'+id+')">'+pageGlyphs+'</g>';
    }
    // Native text clips/backgrounds create an outer appearance layer; its blend owns the
    // already-completed inner Normal shadow. Without that wrapper, the effect owns its backdrop.
    if(format.extension==='svg'&&n.styles?.length&&n.blend&&n.blend!=='normal'&&!n.clips?.length&&!background&&!backgroundLayers.length){

     const sourcePaints=(n.strokeFirst?[...strokeLayers,fill]:[fill,...strokeLayers]).filter(Boolean),source=sourcePaints.length>1?linearSvgLayers(sourcePaints,maskFrame,glyphFieldBudget):sourcePaints[0]||'<g/>';
     nativeText.set(n.textId,{markup:ownClip.before+source+ownClip.after,shadow:shadowLayer,opacity:n.opacity});
    }else nativeText.set(n.textId,ownClip.before+'<g opacity="'+n.opacity*(background?.opacity??1)+'">'+painted+'</g>'+ownClip.after);}
   const svgGroupClip = (group: any) => svgClip(group.clips || [], format.extension === 'svg'
     && (objectBackgrounds.has(group.backgroundFor) || groupBackgrounds.has(group.hitId)));
   const groupClips=new Map<string,{before:string;after:string;hit?:{before:string;after:string;nativeOnly?:boolean};compose?:(parts:readonly string[],blends?:readonly string[],effects?:readonly any[])=>string|{markup:string;shadow:string;opacity:number}}>();for(const g of clippedGroups)groupClips.set(g.hitId,svgGroupClip(g));for(const n of clippedObjects)groupClips.set(n.objectId,svgClip(n.clips));for(const [id,background]of groupBackgrounds){const b=background.node,rgba=new Color(b.fill).getSource(),backdrop='<rect x="'+(-b.width/2)+'" y="'+(-b.height/2)+'" width="'+b.width+'" height="'+b.height+'" transform="matrix('+b.matrix.join(' ')+')" fill="rgb('+rgba.slice(0,3).join(',')+')" opacity="'+rgba[3]+'"/>',image=background.shadowObject===undefined?undefined:objectShadows.get(background.shadowObject);if(background.shadowObject!==undefined&&!image)throw Error('Restore the exact ancestor background shadow before SVG export.');const shadow=image&&!image.empty?'<image x="'+image.x+'" y="'+image.y+'" width="'+image.width+'" height="'+image.height+'" href="data:image/png;base64,'+image.base64+'" preserveAspectRatio="none"/>':'',clip=svgGroupClip(background.group);groupClips.set(id,{...clip,compose:(parts:readonly string[],blends?:readonly string[],effects?:readonly any[])=>{const underlay=[shadow,backdrop].filter(Boolean);return '<g opacity="'+(background.group.opacity??1)+'">'+linearSvgLayers([...underlay,...parts],maskFrame,glyphFieldBudget,pageBlending?[...underlay.map(()=>'source-over'),...(blends||parts.map(()=>'source-over'))]:undefined,[...underlay.map(()=>undefined),...(effects||parts.map(()=>undefined))])+'</g>'; }});}if(pageBlending){for(const g of scene.groups.filter((g:any)=>groupIds.has(g.hitId)))if(!groupBackgrounds.has(g.hitId)&&!ownedGroupShadow(g)){const clip=svgGroupClip(g);groupClips.set(g.hitId,{...clip,compose:(parts:readonly string[],blends?:readonly string[],effects?:readonly any[])=>'<g opacity="'+(g.opacity??1)+'">'+linearSvgLayers([...parts],maskFrame,glyphFieldBudget,blends?[...blends]:parts.map(()=>'source-over'),effects)+'</g>'});}if(!ctx.options.transparent&&['gradient','image'].includes(page.background.type))nativePageBackgrounds.set(page.id,nativeSvgPageBackground(page.background.type,scene,size,glyphPaint,nativeImages,glyphFieldBudget));nativePageComposers.set(page.id,(parts,blends,effects)=>linearSvgLayers([...parts],maskFrame,glyphFieldBudget,[...blends],effects));}for(const {group:g,index}of shadowGroupRows){const image=groupShadowImages.get(index);if(!image)throw Error('Restore the exact group shadow before SVG export.');const shadow=image.empty?'':'<image x="'+image.x+'" y="'+image.y+'" width="'+image.width+'" height="'+image.height+'" href="data:image/png;base64,'+image.base64+'" preserveAspectRatio="none"/>',clip=svgGroupClip(g);groupClips.set(g.hitId,{before:'',after:'',hit:clip.hit??clip,compose:(parts:readonly string[],blends?:readonly string[],effects?:readonly any[])=>{const source=clip.before+linearSvgLayers([...parts],maskFrame,glyphFieldBudget,pageBlending?(blends?[...blends]:parts.map(()=>'source-over')):undefined,effects)+clip.after;return !g.blend||g.blend==='normal'?'<g opacity="'+(g.opacity??1)+'">'+linearSvgLayers([shadow,source].filter(Boolean),maskFrame,glyphFieldBudget)+'</g>':{markup:source,shadow,opacity:g.opacity??1};}});}if(groupClips.size)nativeGroupClipPages.set(page.id,groupClips);
   if(format.extension==='svg'){for(const [owner,geometry]of nativeHitRecords)nativeLinkGeometry.set(owner,geometry);nativeLinkGeometryPages.set(page.id,nativeLinkGeometry);}
   nativeTextPages.set(page.id,nativeText);ctx.onProgress((position+1)/ctx.pages.length*.4,'rendering');
  }catch(error){if(ctx.signal.aborted)throw new DOMException('Vector export canceled. Your design remains open.','AbortError');throw error;}finally{ctx.signal.removeEventListener('abort',cancel);await cancellation;try{await bridge.request('design-cancel',{id});cancelError=undefined;}catch(error){cancelError=error as Error;}if(cancelError)throw Error('Vector export cleanup needs recovery. Keep Canvas open and retry: '+cancelError.message);}
 }
 return format.run({...ctx,nativeLinkGeometryPages,nativeImagePages,nativePageComposers,nativePageBackgrounds,nativeTextPages,nativeGroupClipPages,onProgress:(fraction,stage)=>ctx.onProgress(.4+fraction*.6,stage)});
}
let configured=false;
export async function configureNativeDesign(){
 if(configured||(await bridge.request('context')).simulated)return;configured=true;
 async function raster(ctx:ExportContext,format:ExportFormat){
  await bridge.request('design-cancel');
  const files=[];
  for(const {page,index}of ctx.pages){
   const size=pageSize(ctx.document,page),scale=pageMultiplier(ctx.options,size);let scene;
   const renderCtx=format.id==='png'?ctx:{...ctx,options:{...ctx.options,pngColors:'full' as const,transparent:format.id==='jpg'?false:ctx.options.transparent}};
   const preview=async(reason:string)=>{if(format.id==='avif')throw Error('Local AVIF needs native support for '+reason+'. Simplify that content or choose another format.');if(format.id==='jpg'&&ctx.options.progressive)throw Error('Progressive JPEG needs native support for '+reason+'. Turn off Progressive or simplify that content and retry.');if(hasTextWarp(page.objects))throw Error('Keep warped text in full-color native PNG, JPG, WebP or AVIF. This page also needs support for '+reason+'; remove that option or object and retry.');const message='Full-precision '+format.label+' export is not yet connected for '+reason+'.';if(!ctx.onNote)throw Error(message+' Open Download to review this limitation before exporting.');ctx.onNote(message+' This page uses the existing preview renderer.');const completed=files.length,fallback=await format.run({...ctx,pages:[{page,index}],onProgress:(fraction,stage)=>ctx.onProgress((completed+fraction)/ctx.pages.length,stage)});for(const file of fallback){const extension=file.blob.type==='image/png'?'png':format.id;files.push({...file,filename:exportFilename(ctx,pageFilename(ctx.title,extension,index+1,ctx.pages.length,ctx.document.pages.length),extension,size,index)});}};
   try{scene=await prepare(renderCtx,page,size,scale);}catch(error){if(!(error instanceof UnsupportedDesign))throw error;await preview(error.message);continue;}
   ctx.signal.throwIfAborted();const id=crypto.randomUUID();let cancellation=Promise.resolve(),cancelError:Error|undefined;const cancel=()=>{cancellation=bridge.request('design-cancel',{id}).catch((error:Error)=>{cancelError=error;});};ctx.signal.addEventListener('abort',cancel,{once:true});
   try{
    ctx.onProgress(files.length/ctx.pages.length,'rendering');const result=await bridge.request('design-raster',{id,scene:nativeScenePayload(scene),...(format.id==='jpg'?{matte:'white',...(ctx.options.progressive?{jpeg:{quality:Math.round(ctx.options.quality*100),progressive:true,...(ctx.options.maxBytes?{maxBytes:ctx.options.maxBytes}:{})}}:{})}:{}),...(format.id==='avif'?{avif:{quality:Math.round(ctx.options.quality*100),...(ctx.options.maxBytes?{maxBytes:ctx.options.maxBytes}:{})}}:{})});ctx.signal.throwIfAborted();if(format.id==='avif'&&result.mime!=='image/avif')throw Error('The native encoder did not return AVIF. Keep the design open and update Canvas before retrying.');if(format.id==='jpg'&&ctx.options.progressive&&(result.mime!=='image/jpeg'||result.progressive!==true))throw Error('The native encoder did not return progressive JPEG. Keep the design open and update Canvas before retrying.');const bytes=Uint8Array.from(atob(result.base64),(c:string)=>c.charCodeAt(0));let blob=new Blob([bytes],{type:result.mime});
    if(format.id!=='png'&&result.mime==='image/png'){
     const image=await createImageBitmap(blob),canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
     try{canvas.getContext('2d')!.drawImage(image,0,0);ctx.signal.throwIfAborted();const {encodeRaster}=await import('@/editor/engine/export/encode'),encoded=await encodeRaster(canvas,format.id as 'jpg'|'webp',ctx.options,ctx.engine.adapter,ctx.signal);ctx.signal.throwIfAborted();if(encoded.format!==format.id)throw Error('The local encoder could not make '+format.label+'. Choose PNG or restore the desktop encoder.');if(encoded.note)ctx.onNote?.(encoded.note);blob=encoded.blob;}finally{image.close();canvas.width=canvas.height=0;}
    }
    files.push({blob,filename:exportFilename(ctx,pageFilename(ctx.title,format.id,index+1,ctx.pages.length,ctx.document.pages.length),format.id,size,index)});ctx.onProgress(files.length/ctx.pages.length);
   }catch(error){if(ctx.signal.aborted)throw new DOMException('Design raster export canceled. Your design remains open.','AbortError');if((error as Error).message.includes('This font glyph has no vector outline for a native character stroke.'))await preview('character strokes on a font without glyph outlines');else throw error;}finally{ctx.signal.removeEventListener('abort',cancel);await cancellation;try{await bridge.request('design-cancel',{id});cancelError=undefined;}catch(error){cancelError=error as Error;}if(cancelError)throw Error('Design export cleanup needs recovery. Keep Canvas open and retry raster export: '+cancelError.message);}
  }
  return files;
 }
 for(const format of exportFormats.list())if(format.id!=='png')exportFormats.register({...format,...(format.id==='avif'?{available:()=>true,description:'Local AVIF export with native compositing, quality and transparency.'}:{}),...(format.id==='jpg'?{controls:{...format.controls,progressive:true}}:{}),run:async ctx=>{
  if(format.extension==='pdf'&&ctx.engine.adapter.exportPdf&&ctx.pages.length===1&&!ctx.options.transparent&&!ctx.options.bleedMm&&!ctx.options.cropMarks&&!ctx.options.imposition&&!hasTextWarp(ctx.pages[0].page.objects)){
   let scene;try{scene=await prepare(ctx,ctx.pages[0].page,pageSize(ctx.document,ctx.pages[0].page),1);}catch(error){if(!(error instanceof UnsupportedDesign))throw error;}
   const source=analyticPdfSource(scene),node=source?.node,paint=node?.fill;
   if(source&&['rect','ellipse','path'].includes(node.kind)&&!node.stroke&&!node.styles?.length&&!node.backgrounds?.length&&['normal','multiply','screen'].includes(node.blend||'normal')&&['linear','radial'].includes(paint?.kind)&&paint.stops?.length===2&&paint.stops[0][0]===0&&paint.stops[1][0]===1&&(paint.stops.some((s:number[])=>s[4]<1)||node.opacity<1||node.blend!=='normal'||scene.groups.some((g:any)=>g.opacity<1||g.blend!=='normal')||source.priorAlpha<1)&&scene.groups.every((g:any)=>!g.styles?.length&&!g.background&&['normal','multiply','screen'].includes(g.blend||'normal')))return format.run({...ctx,nativePdfAnalytic:true,nativePdfOverlap:source.overlap});
  }
  if(format.extension==='pdf'){const files=await analyticTextPdf(ctx,format);if(files)return files;}
  if(['svg','pdf','pdf-server','pdfx4'].includes(format.id)&&ctx.pages.some(({page})=>hasTextWarp(page.objects)||hasNativePathPaints(page.objects,0,format.extension==='pdf')||format.extension==='svg'&&(hasNativeSvgMaskLinks(page.objects)||hasNativeSvgPhotoSources(page.objects)||!ctx.options.transparent&&['gradient','image'].includes(page.background.type))))return nativeVector(ctx,format);
  if(format.id==='avif'||(format.id==='jpg'&&ctx.options.progressive))return raster(ctx,format);
  if(ctx.pages.some(({page})=>hasTextWarp(page.objects))){
   if(format.id==='jpg'||format.id==='webp')return raster(ctx,format);
   throw Error('Warped text is currently available in PNG, JPG, WebP, AVIF and editable project backups. Remove the warp or choose a supported raster format before exporting '+format.label+'.');
  }
  return format.run(ctx);
 }});
 exportFormats.register({...original,description:'Local PNG export with linear float compositing for connected design content.',run:ctx=>raster(ctx,original)});
}
