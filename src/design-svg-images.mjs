// Original, pixel-aligned sRGB image resources for the retained linear SVG compositor.
export function nativeSvgImage(node,budget){
 const refused=()=>{throw Error('Linear SVG images need an unchanged static 8-bit sRGB PNG, an integral crop and a pixel-aligned unit transform. Keep ICC, HDR, edited, filtered or resampled image sources in native PNG until their vector ownership is connected.');};
 if(!node||node.kind!=='image'||typeof node.objectId!=='string'||!node.objectId||node.objectId.length>200||node.styles?.length||node.stroke||node.imageFilters?.length||node.imageCrop||!node.graph||Object.keys(node.graph).some(k=>!['source','crop'].includes(k)))refused();
 const source=node.graph.source;if(typeof source!=='string'||!/^data:image\/png;base64,[A-Za-z0-9+/]*={0,2}$/.test(source)||source.length>56*1024*1024)refused();
 let data;try{data=atob(source.slice('data:image/png;base64,'.length));}catch{refused();}
 if(data.length<45||data.length>40*1024*1024||[137,80,78,71,13,10,26,10].some((b,i)=>data.charCodeAt(i)!==b))refused();
 const u32=i=>(data.charCodeAt(i)*0x1000000+data.charCodeAt(i+1)*0x10000+data.charCodeAt(i+2)*256+data.charCodeAt(i+3));let width,height,offset=8,header=false,pixels=false,ended=false,chunks=0;
 while(offset<data.length){
  if(++chunks>10000||offset+12>data.length)refused();const length=u32(offset),kind=data.slice(offset+4,offset+8),body=offset+8;if(length>data.length-offset-12||!['IHDR','IDAT','IEND','sRGB'].includes(kind))refused();
  if(kind==='IHDR'){if(header||offset!==8||length!==13)refused();header=true;width=u32(body);height=u32(body+4);if(width<1||height<1||width>4096||height>4096||width*height>16000000||data.charCodeAt(body+8)!==8||![2,6].includes(data.charCodeAt(body+9))||[10,11,12].some(i=>data.charCodeAt(body+i)!==0))refused();}
  else if(!header)refused();else if(kind==='IDAT')pixels=true;else if(kind==='sRGB'){if(pixels||length!==1||data.charCodeAt(body)>3)refused();}else if(kind==='IEND'){if(length||!pixels||offset+12!==data.length)refused();ended=true;}
  offset+=length+12;
 }
 if(!ended)refused();const crop=node.graph.crop||{x:0,y:0,w:width,h:height};if(Object.keys(crop).some(k=>!['x','y','w','h'].includes(k))||!['x','y','w','h'].every(k=>Number.isSafeInteger(crop[k]))||crop.x<0||crop.y<0||crop.w<1||crop.h<1||crop.x+crop.w>width||crop.y+crop.h>height)refused();
 const m=node.matrix;if(!Array.isArray(m)||m.length!==6||m.some(v=>!Number.isFinite(v)||Math.abs(v)>1000000)||m[0]!==1||m[1]!==0||m[2]!==0||m[3]!==1||!Number.isSafeInteger(m[4]-crop.w/2)||!Number.isSafeInteger(m[5]-crop.h/2)||!Number.isFinite(node.opacity)||node.opacity<0||node.opacity>1)refused();
 if(!budget||!Number.isSafeInteger(budget.imagePixels??0)||!Number.isSafeInteger(budget.imageBytes??0)||(budget.imagePixels??0)<0||(budget.imageBytes??0)<0||(budget.imagePixels??0)+width*height>64000000||(budget.imageBytes??0)+source.length>64*1024*1024)throw Error('Keep retained SVG image sources below 64 MP and 64 MiB cumulatively; split the page or choose PNG.');
 const markup='<g opacity="'+node.opacity+'" transform="matrix('+m.join(' ')+')"><svg x="'+(-crop.w/2)+'" y="'+(-crop.h/2)+'" width="'+crop.w+'" height="'+crop.h+'" viewBox="'+crop.x+' '+crop.y+' '+crop.w+' '+crop.h+'" overflow="hidden"><image x="0" y="0" width="'+width+'" height="'+height+'" preserveAspectRatio="none" href="'+source+'"/></svg></g>';
 budget.imagePixels=(budget.imagePixels??0)+width*height;budget.imageBytes=(budget.imageBytes??0)+source.length;return {markup,width,height,source};
}
