export function shapePattern(value){
 const keys=['pattern','id','scale','angle','link','phase','source'];if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))throw Error('Choose supported retained shape pattern fields.');
 if(typeof value.pattern!=='string'||!value.pattern.length||value.pattern.length>1024||typeof value.id!=='string'||value.id.length>1024)throw Error('Restore the retained pattern name and identity.');
 if(Object.hasOwn(value,'source')&&(typeof value.source!=='string'||value.source.length>12*1024*1024||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value.source)||value.id!==''))throw Error('Choose a local embedded PNG tile without a conflicting retained identity.');
 const number=(n,min,max,label)=>{if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Set pattern '+label+' between '+min+' and '+max+'.');};number(value.scale,1,1000,'scale');number(value.angle,-180,180,'angle');
 if(typeof value.link!=='boolean')throw Error('Choose whether the pattern links to its layer.');if(!Array.isArray(value.phase)||value.phase.length!==2)throw Error('Set retained pattern phase as X and Y offsets.');for(const n of value.phase)number(n,-10000000,10000000,'phase');
 return structuredClone(value);
}
