import {outputResample} from './photo-resample.mjs';
import {sourceReference} from './photo-pixel-smart.mjs';
// Original and range-verified native image resources for the retained linear SVG compositor.
function svgPngSource(source,derived=false){
 const refused=()=>{throw Error('Linear SVG images need an unchanged static 8-bit sRGB PNG, an integral crop and a pixel-aligned unit transform. Keep ICC, HDR, edited, filtered or resampled image sources in native PNG until their vector ownership is connected.');};
 if(typeof source!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/]*={0,2}$/.test(source)||source.length>(derived?32:56)*1024*1024+32)refused();
 let data;try{data=atob(source.slice('data:image/png;base64,'.length));}catch{refused();}
 if(data.length<45||data.length>(derived?24:40)*1024*1024||[137,80,78,71,13,10,26,10].some((b,i)=>data.charCodeAt(i)!==b))refused();
 const u32=i=>(data.charCodeAt(i)*0x1000000+data.charCodeAt(i+1)*0x10000+data.charCodeAt(i+2)*256+data.charCodeAt(i+3));let width,height,offset=8,header=false,pixels=false,ended=false,chunks=0,icc=false;
 while(offset<data.length){
  if(++chunks>10000||offset+12>data.length)refused();const length=u32(offset),kind=data.slice(offset+4,offset+8),body=offset+8;if(length>data.length-offset-12||!['IHDR','IDAT','IEND','sRGB',...(derived?['iCCP']:[])].includes(kind))refused();
  if(kind==='IHDR'){if(header||offset!==8||length!==13)refused();header=true;width=u32(body);height=u32(body+4);if(width<1||height<1||width>4096||height>4096||width*height>16000000||data.charCodeAt(body+8)!==8||![2,6].includes(data.charCodeAt(body+9))||[10,11,12].some(i=>data.charCodeAt(body+i)!==0))refused();}
  else if(!header)refused();else if(kind==='IDAT')pixels=true;else if(kind==='sRGB'){if(pixels||length!==1||data.charCodeAt(body)>3)refused();}else if(kind==='iCCP'){if(!derived||pixels||icc||length<4)refused();icc=true;}else if(kind==='IEND'){if(length||!pixels||offset+12!==data.length)refused();ended=true;}
  offset+=length+12;
 }
 if(!ended)refused();return {width,height};
}

function svgImage(node,budget,derived=false,checkedFrame){
 const refused=()=>{throw Error('Linear SVG images need an unchanged static 8-bit sRGB PNG, an integral crop and a pixel-aligned unit transform. Keep ICC, HDR, edited, filtered or resampled image sources in native PNG until their vector ownership is connected.');};
 if(!node||node.kind!=='image'||typeof node.objectId!=='string'||!node.objectId||node.objectId.length>200||node.styles?.length||node.stroke||node.imageFilters?.length||node.imageCrop||!node.graph||Object.keys(node.graph).some(k=>!['source','crop'].includes(k)))refused();
 const source=node.graph.source,{width,height}=checkedFrame??svgPngSource(source,derived);const crop=node.graph.crop||{x:0,y:0,w:width,h:height};if(Object.keys(crop).some(k=>!['x','y','w','h'].includes(k))||!['x','y','w','h'].every(k=>Number.isSafeInteger(crop[k]))||crop.x<0||crop.y<0||crop.w<1||crop.h<1||crop.x+crop.w>width||crop.y+crop.h>height)refused();
 const m=node.matrix;if(!Array.isArray(m)||m.length!==6||m.some(v=>!Number.isFinite(v)||Math.abs(v)>1000000)||m[0]!==1||m[1]!==0||m[2]!==0||m[3]!==1||!Number.isSafeInteger(m[4]-crop.w/2)||!Number.isSafeInteger(m[5]-crop.h/2)||!Number.isFinite(node.opacity)||node.opacity<0||node.opacity>1)refused();
 if(!budget||!Number.isSafeInteger(budget.imagePixels??0)||!Number.isSafeInteger(budget.imageBytes??0)||(budget.imagePixels??0)<0||(budget.imageBytes??0)<0||(budget.imagePixels??0)+width*height>64000000||(budget.imageBytes??0)+source.length>64*1024*1024)throw Error('Keep retained SVG image sources below 64 MP and 64 MiB cumulatively; split the page or choose PNG.');
 const markup='<g opacity="'+node.opacity+'" transform="matrix('+m.join(' ')+')"><svg x="'+(-crop.w/2)+'" y="'+(-crop.h/2)+'" width="'+crop.w+'" height="'+crop.h+'" viewBox="'+crop.x+' '+crop.y+' '+crop.w+' '+crop.h+'" overflow="hidden"><image x="0" y="0" width="'+width+'" height="'+height+'" preserveAspectRatio="none" href="'+source+'"/></svg></g>';
 budget.imagePixels=(budget.imagePixels??0)+width*height;budget.imageBytes=(budget.imageBytes??0)+source.length;return {markup,width,height,source};
}

export function nativeSvgImage(node,budget){return svgImage(node,budget);}

export function nativeSvgImageNeedsPlacement(node){
 if(node?.graph?.nativeSource){sourceReference(node.graph.nativeSource);return true;}
 const {width,height}=svgPngSource(node?.graph?.source),resize=outputResample(node.graph),crop=node.graph.crop||{x:0,y:0,w:width,h:height},final=node.imageCrop||{w:resize?.width||crop.w,h:resize?.height||crop.h},scale=resize?[Math.round(crop.w)/resize.width,Math.round(crop.h)/resize.height]:[1,1],m=node.matrix;
 if(!Array.isArray(m)||m.length!==6||m.some(v=>!Number.isFinite(v)))throw Error('Restore a finite retained image transform before SVG export.');
 return [m[0]*scale[0]-1,m[1]*scale[0],m[2]*scale[1],m[3]*scale[1]-1].some(v=>Math.abs(v)>1e-12)||!Number.isSafeInteger(m[4]-final.w/2)||!Number.isSafeInteger(m[5]-final.h/2);
}

// Original source/color admission stays separate from the native derived-image witness.
export function nativeSvgImageNeedsField(node){
 if(node?.graph?.nativeSource){sourceReference(node.graph.nativeSource);if(node.graph.operations!==undefined&&!Array.isArray(node.graph.operations))throw Error('Restore retained image operation records before SVG source sampling.');return true;}
 const needed=!!(nativeSvgImageNeedsPlacement(node)||node?.imageFilters?.length||node?.imageCrop||node?.graph&&Object.keys(node.graph).some(k=>!['source','crop'].includes(k)));
 if(!needed)return false;
 svgPngSource(node.graph.source);
 if(node.graph.operations!==undefined&&!Array.isArray(node.graph.operations))throw Error('Restore retained image operation records before SVG source sampling.');
 const color=(node.graph.operations||[]).filter(o=>o.enabled!==false&&o.label==='Image color and depth').at(-1)?.settings;
 if(color&&(color.model!=='RGB'||color.profile!=='sRGB'||color.proof))throw Error('Keep imported ICC/HDR and unproved working-profile sources in native PNG until their derived SVG color ownership is verified.');
 return true;
}

function normalizedSvgField(field,refused){
 if(!field||field.x!==0||field.y!==0||field.mime!=='image/png'||field.profile!=='sRGB'||field.normalized!==true||!Number.isSafeInteger(field.width)||!Number.isSafeInteger(field.height)||field.width<1||field.height<1||field.width>4096||field.height>4096||field.width*field.height>16000000)refused();
 const range=field.normalizedRange;if(!range||!Array.isArray(range.min)||!Array.isArray(range.max)||range.min.length!==4||range.max.length!==4||range.min.some((v,i)=>!Number.isFinite(v)||!Number.isFinite(range.max[i])||v<0||range.max[i]>1||v>range.max[i]))refused();
 if(!Array.isArray(field.sourceScale)||field.sourceScale.length!==2||field.sourceScale.some(v=>!Number.isFinite(v)||v<=0||v>1000000)||typeof field.base64!=='string'||!field.base64.length||field.base64.length>32*1024*1024||!/^[A-Za-z0-9+/]*={0,2}$/.test(field.base64))refused();
 const source='data:image/png;base64,'+field.base64,frame=svgPngSource(source,true);if(frame.width!==field.width||frame.height!==field.height)refused();
 return {source,frame};
}

export function nativeSvgImageField(node,field,index,budget,pageFrame){
 const refused=()=>{throw Error('Restore this export job\'s bounded, normalized linear-sRGB image field and exact source mapping before SVG export.');};
 if(!nativeSvgImageNeedsField(node)||node.styles?.length||node.stroke||!Number.isSafeInteger(index)||index<0||!field||field.source!==index||field.x!==0||field.y!==0||field.mime!=='image/png'||field.profile!=='sRGB'||field.normalized!==true||!Number.isSafeInteger(field.width)||!Number.isSafeInteger(field.height)||field.width<1||field.height<1||field.width>4096||field.height>4096||field.width*field.height>16000000)refused();
 if(node.graph.nativeSource){
  const ref=sourceReference(node.graph.nativeSource),color=field.sourceColor;
  if(field.space!=='page'||!color||color.kind!=='native-source'||color.sourceHash!==ref.sourceHash||!['srgb','display-p3','adobe-rgb-compat','prophoto-compat'].includes(color.profile)||![8,16,32].includes(color.depth)||!['srgb','display-p3','adobe-rgb-compat','prophoto-compat'].includes(color.originalProfile)||![8,16,32].includes(color.originalDepth)||color.conversion!=='native-graph-and-freeze-linear-srgb-v1')refused();
 }else if(field.sourceColor!==undefined)refused();
 const {source,frame}=normalizedSvgField(field,refused);
 if(!Array.isArray(node.matrix)||node.matrix.length!==6)refused();
 if(field.space==='page'){
  if(!nativeSvgImageNeedsPlacement(node)||!pageFrame||field.width!==pageFrame.width||field.height!==pageFrame.height||field.sourceScale.some(v=>v!==1))refused();
  return svgImage({...node,graph:{source},matrix:[1,0,0,1,field.width/2,field.height/2],imageFilters:undefined,imageCrop:undefined},budget,true,frame);
 }
 if(field.space!==undefined)refused();
 const m=[node.matrix[0]*field.sourceScale[0],node.matrix[1]*field.sourceScale[0],node.matrix[2]*field.sourceScale[1],node.matrix[3]*field.sourceScale[1],node.matrix[4],node.matrix[5]];
 const target=[1,0,0,1];for(let i=0;i<4;i++){if(!Number.isFinite(m[i])||Math.abs(m[i]-target[i])>1e-12)refused();m[i]=target[i];}
 return svgImage({...node,graph:{source},matrix:m,imageFilters:undefined,imageCrop:undefined},budget,true,frame);
}

// Native attestation is checked before lossless scalar-to-geometry conversion; no alpha threshold is applied.
export async function nativeSvgBinaryMask(field,index,frame,budget){
 const refused=()=>{throw Error('Linked SVG image masks require this job\'s exact binary native coverage and bounded original frame. Keep fractional or inverted masks in native PNG.');};
 if(!field||field.source!==index||!Number.isSafeInteger(index)||index<0||field.binary!==true||field.mime!=='image/png'||!frame||['x','y','width','height'].some(key=>!Number.isSafeInteger(frame[key])||field[key]!==frame[key])||Math.abs(frame.x)>1000000||Math.abs(frame.y)>1000000||Math.abs(frame.x+frame.width)>1000000||Math.abs(frame.y+frame.height)>1000000||typeof field.base64!=='string'||!field.base64.length||field.base64.length%4||field.base64.length>Math.ceil(32*1024*1024/3)*4||!/^[A-Za-z0-9+/]+={0,2}$/.test(field.base64))refused();
 const size=svgPngSource('data:image/png;base64,'+field.base64),pixels=size.width*size.height,bytes=field.base64.length*3/4-(field.base64.endsWith('==')?2:field.base64.endsWith('=')?1:0);
 if(size.width!==frame.width||size.height!==frame.height)refused();
 if(!budget||!Number.isSafeInteger(budget.work)||budget.work<0||budget.work+2*pixels>64000000||!Number.isSafeInteger(budget.contourPoints??0)||(budget.contourPoints??0)<0||!Number.isSafeInteger(budget.maskBytes??0)||(budget.maskBytes??0)<0||(budget.maskBytes??0)+bytes>32*1024*1024||!Number.isSafeInteger(budget.maskGeometryBytes??0)||(budget.maskGeometryBytes??0)<0)throw Error('Keep binary SVG mask geometry within the existing pixel, contour and encoded-byte budgets.');
 let bitmap,canvas;const segments=[];let points=0,length=0;
 try{
  bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(field.base64),c=>c.charCodeAt(0))],{type:'image/png'}));
  if(bitmap.width!==frame.width||bitmap.height!==frame.height)refused();
  canvas=document.createElement('canvas');canvas.width=frame.width;canvas.height=frame.height;const context=canvas.getContext('2d',{willReadFrequently:true});if(!context)throw Error('Restore the local SVG mask decoder before exporting linked image clipping.');context.drawImage(bitmap,0,0);
  for(let y=0;y<frame.height;y++){
   const row=context.getImageData(0,y,frame.width,1).data;let start=-1;
   for(let x=0;x<=frame.width;x++){
    const alpha=x<frame.width?row[x*4+3]:0;if(alpha!==0&&alpha!==255)refused();
    if(alpha===255&&start<0)start=x;
    if(alpha===0&&start>=0){
     points+=4;if((budget.contourPoints??0)+points>250000)throw Error('Keep binary SVG mask geometry within 250000 cumulative contour points; simplify the mask or choose PNG.');
     const x0=frame.x+start,x1=frame.x+x,y0=frame.y+y,y1=y0+1,segment='M'+x0+' '+y0+'L'+x1+' '+y0+'L'+x1+' '+y1+'L'+x0+' '+y1+'Z';length+=segment.length;
     if((budget.maskGeometryBytes??0)+length>16*1024*1024)throw Error('Keep binary SVG mask geometry below sixteen MiB; simplify the mask or choose PNG.');
     segments.push(segment);start=-1;
    }
   }
  }
  budget.work+=2*pixels;budget.contourPoints=(budget.contourPoints??0)+points;budget.maskBytes=(budget.maskBytes??0)+bytes;budget.maskGeometryBytes=(budget.maskGeometryBytes??0)+length;
  return segments.length?[segments.join('')]:[];
 }finally{bitmap?.close();if(canvas){canvas.width=0;canvas.height=0;}}
}


// Pattern color fields are tied to an unchanged, locally embedded sRGB tile, not a display preview.
export function nativeSvgPatternSource(fill){
 if(!fill||fill.kind!=='pattern'||!fill.graph||Object.keys(fill.graph).some(key=>key!=='source')||!Array.isArray(fill.matrix)||fill.matrix.length!==6||fill.matrix.some(v=>!Number.isFinite(v)||Math.abs(v)>1000000)||Math.abs(fill.matrix[0]*fill.matrix[3]-fill.matrix[1]*fill.matrix[2])<1e-12||!['repeat','repeat-x','repeat-y','no-repeat'].includes(fill.repeat))throw Error('Keep this unproved pattern source or transform in native PNG; SVG color fields need an unchanged local sRGB tile.');
 return svgPngSource(fill.graph.source);
}

export function nativeSvgPatternField(fill,field,budget,pageFrame){
 const refused=()=>{throw Error("Restore this export job's exact normalized pattern color field and original paint identity before SVG export.");};
 nativeSvgPatternSource(fill);
 if(!field||field.source!==fill.vectorTile||field.role!=='pattern'||field.space!=='page'||JSON.stringify(field.matrix)!==JSON.stringify(fill.matrix)||field.repeat!==fill.repeat||field.sourceColor!==undefined||!pageFrame||field.width!==pageFrame.width||field.height!==pageFrame.height||!Array.isArray(field.sourceScale)||field.sourceScale.length!==2||field.sourceScale.some(v=>v!==1))refused();
 const x=pageFrame.x??0,y=pageFrame.y??0;
 if(!Number.isSafeInteger(x)||!Number.isSafeInteger(y)||Math.abs(x)>1000000||Math.abs(y)>1000000||Math.abs(x+field.width)>1000000||Math.abs(y+field.height)>1000000)refused();
 if(field.pageFrame===undefined){if(x!==0||y!==0)refused();}
 else if(!field.pageFrame||Object.keys(field.pageFrame).some(k=>!['x','y','width','height'].includes(k))||field.pageFrame.x!==x||field.pageFrame.y!==y||field.pageFrame.width!==field.width||field.pageFrame.height!==field.height)refused();
 const {source,frame}=normalizedSvgField(field,refused);
 return svgImage({kind:'image',objectId:'pattern-'+fill.vectorTile,opacity:1,graph:{source},matrix:[1,0,0,1,x+field.width/2,y+field.height/2]},budget,true,frame);
}
