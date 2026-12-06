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
