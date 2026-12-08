import {embeddedDataBlob} from './local-bytes.mjs';
import sourceSans from '../node_modules/@matiq-solutions/shell/assets/source-sans.woff2?url';
import sourceSerif from '../node_modules/@matiq-solutions/shell/assets/source-serif.woff2?url';
import type {EditorAdapter} from '@/types/adapter';
import {bridge,userFonts} from './local-adapter';
import {exportFormats} from '@/editor/engine/export/registry';
import {serverPdfFile} from '@/editor/engine/export/formats';
import {foldedSheet,imposePages} from '@/editor/engine/export/imposition';
async function bytesBase64(blob:Blob){const bytes=new Uint8Array(await blob.arrayBuffer());let value='';for(let i=0;i<bytes.length;i+=32768)value+=String.fromCharCode(...bytes.subarray(i,i+32768));return btoa(value);}
function preparePages(input:any){
 const sizes=input.sizes||input.svgPages.map(()=>({width:input.width,height:input.height}));
 const parse=(source:string)=>{const doc=new DOMParser().parseFromString(source,'image/svg+xml');if(doc.querySelector('parsererror'))throw Error('The page SVG could not be prepared. Preserve the design before retrying.');return doc.documentElement as unknown as SVGSVGElement;};
 let pages=input.svgPages.map((source:string,index:number)=>({svg:parse(source),size:sizes[index]}));
 if(input.imposition){
  if(input.bleedMm||input.cropMarks)throw Error('Folded sheets cannot use bleed or crop marks at this paper size.');
  const size=sizes[0];if(sizes.some((s:any)=>s.width!==size.width||s.height!==size.height))throw Error('Folded sheets require equal page sizes.');
  const sheet=foldedSheet(size.width,size.height),sides=input.imposition.sides||'both';
  pages=imposePages(pages.length,input.imposition.layout,input.imposition.signaturePages,input.imposition.binding).filter(side=>sides==='both'||side.side===sides).map(side=>{
   const outer=parse('<svg xmlns="http://www.w3.org/2000/svg"/>');outer.setAttribute('width',String(sheet.width));outer.setAttribute('height',String(sheet.height));outer.setAttribute('viewBox','0 0 '+sheet.width+' '+sheet.height);
   const paper=document.createElementNS('http://www.w3.org/2000/svg','rect');for(const [key,value]of Object.entries({width:sheet.width,height:sheet.height,fill:'#ffffff'}))paper.setAttribute(key,String(value));outer.appendChild(paper);
   for(const [position,index]of [side.left,side.right].entries()){
    if(index===null)continue;const svg=pages[index].svg.cloneNode(true) as SVGSVGElement,prefix='p'+index+'-';
    const ids=new Map(Array.from(svg.querySelectorAll('[id]')).map(node=>[node.id,prefix+node.id]));
    for(const node of [svg,...Array.from(svg.querySelectorAll('*'))]){
     if(node.id)node.id=ids.get(node.id)||prefix+node.id;
     for(const attribute of Array.from(node.attributes)){let value=attribute.value;for(const [before,after]of ids){value=value.replaceAll('url(#'+before+')','url(#'+after+')');if(value==='#'+before)value='#'+after;}node.setAttributeNS(attribute.namespaceURI,attribute.name,value);}
    }
    svg.setAttribute('x',String(sheet.x+position*size.width));svg.setAttribute('y',String(sheet.y));svg.setAttribute('width',String(size.width));svg.setAttribute('height',String(size.height));outer.appendChild(svg);
   }
   return {svg:outer,size:{width:sheet.width,height:sheet.height}};
  });
 }
 const links:any[][]=[];
 for(const {svg}of pages){
  const mount=document.createElement('div');mount.style.cssText='position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none';document.body.appendChild(mount);mount.appendChild(svg);const pageLinks=[];
  try{
   const root=svg.getScreenCTM();if(!root)throw Error('The print page geometry is unavailable.');
   for(const anchor of Array.from(svg.querySelectorAll<SVGAElement>('a'))){
    const url=anchor.getAttribute('href')||anchor.getAttributeNS('http://www.w3.org/1999/xlink','href')||'';
    if(!/^(https?:|mailto:)/i.test(url)||/\s/.test(url))throw Error('Choose an ordinary web or email link before exporting.');
    const bbox=anchor.getBBox(),matrix=anchor.getScreenCTM();if(!matrix)throw Error('The print link geometry is unavailable.');
    const transform=root.inverse().multiply(matrix),points=[[bbox.x,bbox.y],[bbox.x+bbox.width,bbox.y],[bbox.x,bbox.y+bbox.height],[bbox.x+bbox.width,bbox.y+bbox.height]].map(([x,y])=>new DOMPoint(x,y).matrixTransform(transform));
    pageLinks.push({url,x:Math.min(...points.map(p=>p.x)),y:Math.min(...points.map(p=>p.y)),width:Math.max(...points.map(p=>p.x))-Math.min(...points.map(p=>p.x)),height:Math.max(...points.map(p=>p.y))-Math.min(...points.map(p=>p.y))});
    anchor.replaceWith(...Array.from(anchor.childNodes));
   }
  }finally{svg.remove();mount.remove();}
  links.push(pageLinks);
 }
 return {svgPages:pages.map(({svg})=>new XMLSerializer().serializeToString(svg)),sizes:pages.map(({size})=>size),links};
}

export async function configureNativePrint(adapter:EditorAdapter){
 if((await bridge.request('context')).simulated)return;
 adapter.exportPdf=async input=>{
  input.signal?.throwIfAborted();
  const id=crypto.randomUUID();
  let cancelError:Error|undefined,cancellation=Promise.resolve();
  const cancel=()=>{cancellation=bridge.request('print-cancel',{id}).then(()=>{},(error:Error)=>{cancelError=error;});};
  input.signal?.addEventListener('abort',cancel,{once:true});
  try{
   const fonts=[],ownedFonts=await userFonts();
   for(const font of input.fonts||[]){
    input.signal?.throwIfAborted();
    const url=new URL(font.url,location.href);
    if(url.protocol!=='data:'&&!url.href.startsWith(new URL('./design-dist/assets/',location.href).href))throw Error('Print fonts must be embedded or bundled locally. Restore the local font before exporting.');
    let blob:Blob;
    if(url.protocol==='data:')blob=embeddedDataBlob(font.url,8*1024*1024,'print font');
    else{const response=await fetch(url,{signal:input.signal});if(!response.ok)throw Error('The exact print font is missing: '+font.family+'. Restore it before exporting.');blob=await response.blob();}
    if(blob.size>8*1024*1024)throw Error('Each print font must be below eight MiB.');
    fonts.push({family:font.family,weight:font.weight,style:font.style,alias:([["Source Sans 3",sourceSans],["Source Serif 4",sourceSerif]].some(([family,file])=>font.family===family&&url.href===new URL(file,location.href).href))||ownedFonts.some(owned=>owned.family===font.family&&owned.variants.some(variant=>variant.url===font.url)),base64:await bytesBase64(blob)});
   }
   input.signal?.throwIfAborted();
   input.onUploadProgress?.(1);
   const prepared=preparePages(input);
   const result=await bridge.request('print',{id,input:{...prepared,...(input.analyticGradient?{analyticGradient:true}:{}),...(input.analyticOverlap?{analyticOverlap:true}:{}),bleedMm:input.bleedMm||0,cropMarks:!!input.cropMarks,imposition:null,title:input.title,standard:input.standard||'pdf',fonts}});
   input.signal?.throwIfAborted();
   const bytes=Uint8Array.from(atob(result.base64),c=>c.charCodeAt(0));return new Blob([bytes],{type:'application/pdf'});
  }catch(error){if(input.signal?.aborted)throw new DOMException('Print export canceled. Your design remains open.','AbortError');throw error;}finally{input.signal?.removeEventListener('abort',cancel);await cancellation;if(cancelError)throw Error('Print cancellation needs recovery. Keep Canvas open and retry Cancel: '+cancelError.message);}
 };
 exportFormats.register({id:'pdfx4',label:'PDF/X-4',description:'Embedded fonts and CMYK output intent for print.',extension:'pdf',mime:'application/pdf',order:26,controls:{print:true},run:ctx=>serverPdfFile(ctx,'pdfx4')});
}
