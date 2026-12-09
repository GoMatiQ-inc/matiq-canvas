// Compose native caret regions or ordered glyph paints in linear light.
export function sharedGlyphFields(parts,reference,frame,budget,mode){
 if(!Array.isArray(parts)||parts.length<1||parts.length>1000||parts.some(p=>typeof p!=='string'||!p)||!Array.isArray(reference)||!reference.length||reference.some(d=>typeof d!=='string'||!/^[MLQCZ0-9eE+ .-]+$/.test(d)))throw Error('Restore complete SVG paint fields and original glyph contours before exporting.');
 if(!['caret','layers'].includes(mode))throw Error('Restore the native SVG paint composition mode.');
 if(!frame||['width','height'].some(k=>!Number.isSafeInteger(frame[k])||frame[k]<1||frame[k]>4096))throw Error('Keep SVG glyph fields within the native page bounds.');
 const work=frame.width*frame.height*(2*parts.length+4);if(!budget||!Number.isSafeInteger(budget.work)||budget.work<0||budget.work+work>64_000_000)throw Error('Keep SVG glyph fields below 64 million cumulative pixel passes; split the page or choose PNG.');
 budget.work+=work;
 const id='glyph-fields-'+crypto.randomUUID(),box=' x="0" y="0" width="'+frame.width+'" height="'+frame.height+'"',image=(name,result)=>'<feImage href="#'+name+'"'+box+' result="'+result+'"/>';
 let defs='<path id="'+id+'-reference" d="'+reference.join(' ')+'" fill="#ffffff" fill-rule="nonzero"/>',primitives='';
 for(const[i,body]of parts.entries()){defs+='<g id="'+id+'-'+i+'">'+body+'</g>';primitives+=image(id+'-'+i,'paint'+i);}
 if(mode==='caret'){let previous='paint0';for(let i=1;i<parts.length;i++){primitives+='<feComposite in="'+previous+'" in2="paint'+i+'" operator="arithmetic" k1="0" k2="1" k3="1" k4="0" result="sum'+i+'"/>';previous='sum'+i;}primitives+=image(id+'-reference','glyphs')+'<feComposite in="'+previous+'" in2="glyphs" operator="in"/>';}else primitives+='<feMerge>'+parts.map((_,i)=>'<feMergeNode in="paint'+(parts.length-1-i)+'"/>').join('')+'</feMerge>';
 return '<defs>'+defs+'<filter id="'+id+'" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse"'+box+' color-interpolation-filters="linearRGB">'+primitives+'</filter></defs><rect'+box+' filter="url(#'+id+')"/>';
}

// Keep ordered appearance paints separate until the SVG filter converts them to linear light.
// An unpainted frame preserves subpixel contour edges when Chromium bounds fragment images.
export function linearSvgLayers(parts,frame,budget,modes,effects){
 if(!Array.isArray(parts)||!parts.length||parts.length>1000||parts.some(p=>typeof p!=='string'||!p))throw Error('Restore complete ordered SVG appearance paints before exporting.');
 const blendModes=['source-over','normal','multiply','screen','overlay','darken','lighten','difference','exclusion','color-dodge','color-burn','hard-light','soft-light','hue','saturation','color','luminosity'];if(modes!==undefined&&(!Array.isArray(modes)||modes.length!==parts.length||modes.some(mode=>!blendModes.includes(mode))))throw Error('Choose proven SVG source-over or blend modes for every ordered paint.');
 if(effects!==undefined&&(!Array.isArray(effects)||effects.length!==parts.length||effects.some(e=>e!==undefined&&(!e||typeof e.shadow!=='string'||!Number.isFinite(e.opacity)||e.opacity<0||e.opacity>1))))throw Error('Restore exact SVG exterior shadow and shared layer opacity ownership.');
 const {x=0,y=0,width,height}=frame||{};
 if(![x,y,width,height].every(Number.isSafeInteger)||Math.abs(x)>1000000||Math.abs(y)>1000000||width<1||height<1||width>4096||height>4096)throw Error('Keep SVG appearance filters within bounded native frame coordinates.');
 const id='appearance-'+crypto.randomUUID(),textCoverage=id+'-text-coverage';
 let coverageFilters=0;
 // Bring partial live-text edge coverage closer to the native outline compositor.
 // The transfer keeps fully opaque and fully transparent coverage unchanged.
 const paintedParts=parts.map(body=>body.replace(/<text(?=[\s>])([^>]*?)>/g,(tag,attributes)=>{
  if(/\bfilter\s*=/.test(attributes))return tag;
  coverageFilters++;
  return '<text filter="url(#'+textCoverage+')"'+attributes+'>';
 }));
 const coverageDefinition=coverageFilters?'<filter id="'+textCoverage+'" color-interpolation-filters="sRGB"><feComponentTransfer><feFuncA type="table" tableValues="0 .30 .50 .70 1"/></feComponentTransfer></filter>':'';
 const work=width*height*(2*parts.length+2+(modes?parts.length-1:0)+6*(effects?.filter(Boolean).length||0)+coverageFilters);if(!budget||!Number.isSafeInteger(budget.work)||budget.work<0||budget.work+work>64000000)throw Error('Keep SVG appearance filters below 64 million cumulative pixel passes; split the page or choose PNG.');
 let bytes=parts.length*512+1024+1024*(effects?.filter(Boolean).length||0)+coverageDefinition.length;for(const part of [...paintedParts,...(effects||[]).filter(Boolean).map(e=>e.shadow)]){if(part.length>64*1024*1024-bytes)throw Error('Keep cumulative SVG appearance markup below 64 MiB.');bytes+=new TextEncoder().encode(part).byteLength;}if(!Number.isSafeInteger(budget.bytes??0)||(budget.bytes??0)<0||(budget.bytes??0)+bytes>64*1024*1024)throw Error('Keep cumulative SVG appearance markup below 64 MiB.');
 budget.work+=work;budget.bytes=(budget.bytes??0)+bytes;
 const box=' x="'+x+'" y="'+y+'" width="'+width+'" height="'+height+'"';
 let definitions=coverageDefinition+paintedParts.map((body,i)=>'<g id="'+id+'-'+i+'" transform="translate('+(-x)+' '+(-y)+')"><rect'+box+' fill="none" stroke="none"/>'+body+'</g>').join(''),images=parts.map((_,i)=>'<feImage href="#'+id+'-'+i+'"'+box+' result="paint'+i+'"/>').join(''),merge=modes?parts.slice(1).map((_,i)=>'<feBlend in="paint'+(i+1)+'" in2="'+(i?'blend'+i:'paint0')+'" mode="'+(modes[i+1]==='source-over'?'normal':modes[i+1])+'" result="blend'+(i+1)+'"/>').join(''):'<feMerge>'+parts.map((_,i)=>'<feMergeNode in="paint'+i+'"/>').join('')+'</feMerge>';
 if(effects?.some(Boolean)){
  merge='<feFlood flood-opacity="0" result="before0"/>';
  for(let i=0;i<parts.length;i++){
   const effect=effects[i],before='before'+i,next='before'+(i+1),mode=modes?.[i]&&modes[i]!=='source-over'?modes[i]:'normal';
   if(!effect){merge+='<feBlend in="paint'+i+'" in2="'+before+'" mode="'+mode+'" result="'+next+'"/>';continue;}
   const name=id+'-shadow'+i;
   definitions+='<g id="'+name+'" transform="translate('+(-x)+' '+(-y)+')"><rect'+box+' fill="none" stroke="none"/>'+effect.shadow+'</g>';
   images+='<feImage href="#'+name+'"'+box+' result="shadow'+i+'"/>';
   // Pinned compositor: the exterior owns its blend, content owns the layer blend,
   // and one opacity mixes the completed effect stack with its original backdrop.
   if(mode!=='normal')merge+='<feComposite in="shadow'+i+'" in2="paint'+i+'" operator="out" result="knocked'+i+'"/>';
   merge+='<feBlend in="'+(mode==='normal'?'shadow':'knocked')+i+'" in2="'+before+'" mode="normal" result="exterior'+i+'"/><feBlend in="paint'+i+'" in2="exterior'+i+'" mode="'+mode+'" result="complete'+i+'"/><feComposite in="complete'+i+'" in2="'+before+'" operator="arithmetic" k1="0" k2="'+effect.opacity+'" k3="'+(1-effect.opacity)+'" k4="0" result="'+next+'"/>';
  }
 }

 return '<defs>'+definitions+'<filter id="'+id+'" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse"'+box+' color-interpolation-filters="linearRGB">'+images+merge+'</filter></defs><rect'+box+' filter="url(#'+id+')"/>';
}

// Match the pinned PhotoCraft tessellation (0.03 output pixels, 1..100 uniform pieces)
// for SVG character backgrounds and native shadow filters.
export function nativeTextEdges(paths,budget){
 if(!Array.isArray(paths)||paths.length>10000||paths.some(d=>typeof d!=='string')||!budget||!Number.isSafeInteger(budget.contourPoints??0)||(budget.contourPoints??0)<0)throw Error('Restore bounded native glyph contours before matching text edges.');
 let points=budget.contourPoints??0,bytes=0;const result=[];
 for(const d of paths){
  bytes+=d.length;if(bytes>16*1024*1024)throw Error('Keep native text edge contours below sixteen MiB.');
  const pattern=/[MLQCZ]|[-+]?(?:\d*\.\d+|\d+\.?)(?:[eE][-+]?\d+)?/g;if(d.replace(pattern,'').trim())throw Error('Restore complete absolute native glyph path commands.');
  const tokens=d.matchAll(pattern),take=()=>tokens.next(),number=()=>{const token=take();if(token.done||/^[MLQCZ]$/.test(token.value[0]))throw Error('Restore complete native glyph curve coordinates.');const n=Number(token.value[0]);if(!Number.isFinite(n)||Math.abs(n)>1000000)throw Error('Keep native glyph curve coordinates finite and bounded.');return n;},point=()=>[number(),number()],out=[];
  let last=[0,0],start=last;
  const emit=(command,p)=>{if(++points>250000)throw Error('Keep native text edges within 250000 cumulative vector points.');out.push(command+p[0]+' '+p[1]);last=p;},pieces=(a,b,c)=>Math.max(1,Math.min(100,Math.ceil(Math.sqrt(.75*Math.hypot(a[0]-2*b[0]+c[0],a[1]-2*b[1]+c[1])/.03))));
  for(let token=take();!token.done;token=take()){
   const command=token.value[0];
   if(command==='M'||command==='L'){const p=point();emit(command,p);if(command==='M')start=p;}
   else if(command==='Q'||command==='C'){
    const a=last,b=point(),c=point(),end=command==='C'?point():c,n=command==='C'?Math.max(pieces(a,b,c),pieces(b,c,end)):pieces(a,b,c);
    for(let i=1;i<=n;i++){const t=i/n,m=1-t;emit('L',[0,1].map(k=>command==='C'?m*m*m*a[k]+3*m*m*t*b[k]+3*m*t*t*c[k]+t*t*t*end[k]:m*m*a[k]+2*m*t*b[k]+t*t*c[k]));}
   }else if(command==='Z'){out.push('Z');last=start;}else throw Error('Restore explicit native glyph path commands before matching text edges.');
  }
  result.push(out.join(' '));
 }
 const outputBytes=result.reduce((n,d)=>n+d.length,0);if(outputBytes>16*1024*1024)throw Error('Keep tessellated native text edges below sixteen MiB.');
 budget.contourPoints=points;return result;
}
