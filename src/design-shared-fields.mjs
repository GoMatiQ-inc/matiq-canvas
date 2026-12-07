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
export function linearSvgLayers(parts,frame,budget,modes){
 if(!Array.isArray(parts)||!parts.length||parts.length>1000||parts.some(p=>typeof p!=='string'||!p))throw Error('Restore complete ordered SVG appearance paints before exporting.');
 const blendModes=['source-over','normal','multiply','screen','overlay','darken','lighten','difference','exclusion','color-dodge','color-burn','hard-light','soft-light','hue','saturation','color','luminosity'];if(modes!==undefined&&(!Array.isArray(modes)||modes.length!==parts.length||modes.some(mode=>!blendModes.includes(mode))))throw Error('Choose proven SVG source-over or blend modes for every ordered paint.');
 const {x=0,y=0,width,height}=frame||{};
 if(![x,y,width,height].every(Number.isSafeInteger)||Math.abs(x)>1000000||Math.abs(y)>1000000||width<1||height<1||width>4096||height>4096)throw Error('Keep SVG appearance filters within bounded native frame coordinates.');
 const work=width*height*(2*parts.length+2+(modes?parts.length-1:0));if(!budget||!Number.isSafeInteger(budget.work)||budget.work<0||budget.work+work>64000000)throw Error('Keep SVG appearance filters below 64 million cumulative pixel passes; split the page or choose PNG.');
 let bytes=parts.length*512+1024;for(const part of parts){if(part.length>64*1024*1024-bytes)throw Error('Keep cumulative SVG appearance markup below 64 MiB.');bytes+=new TextEncoder().encode(part).byteLength;}if(!Number.isSafeInteger(budget.bytes??0)||(budget.bytes??0)<0||(budget.bytes??0)+bytes>64*1024*1024)throw Error('Keep cumulative SVG appearance markup below 64 MiB.');
 budget.work+=work;budget.bytes=(budget.bytes??0)+bytes;
 const id='appearance-'+crypto.randomUUID(),box=' x="'+x+'" y="'+y+'" width="'+width+'" height="'+height+'"';
 const definitions=parts.map((body,i)=>'<g id="'+id+'-'+i+'" transform="translate('+(-x)+' '+(-y)+')"><rect'+box+' fill="none" stroke="none"/>'+body+'</g>').join(''),images=parts.map((_,i)=>'<feImage href="#'+id+'-'+i+'"'+box+' result="paint'+i+'"/>').join(''),merge=modes?parts.slice(1).map((_,i)=>'<feBlend in="paint'+(i+1)+'" in2="'+(i?'blend'+i:'paint0')+'" mode="'+(modes[i+1]==='source-over'?'normal':modes[i+1])+'" result="blend'+(i+1)+'"/>').join(''):'<feMerge>'+parts.map((_,i)=>'<feMergeNode in="paint'+i+'"/>').join('')+'</feMerge>';
 return '<defs>'+definitions+'<filter id="'+id+'" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse"'+box+' color-interpolation-filters="linearRGB">'+images+merge+'</filter></defs><rect'+box+' filter="url(#'+id+')"/>';
}
