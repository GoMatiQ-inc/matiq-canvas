export function fontFamilyKey(name){
 const value=name.trim(),first=value[0],last=value.at(-1);
 return ((first==='"'||first==="'")&&first===last?value.slice(1,-1):value).toLowerCase();
}
export function selectDesignFontFamily(families,name){
 const key=fontFamilyKey(name),matches=families.filter(f=>fontFamilyKey(f.family)===key);
 if(matches.length<2)return matches[0];
 const signature=f=>JSON.stringify([!!f.is_variable,f.variants.map(v=>JSON.stringify([Number(v.weight),v.style,v.url])).sort()]);
 if(new Set(matches.map(signature)).size>1)throw Error('This font family has multiple local sources. Import the desired face under a unique family name before native export.');
 return matches[0];
}
// Match only retained faces from the explicitly selected local family.
// Style takes priority; weights follow CSS's special 400–500 search order.
export function selectDesignFontVariant(family,weight,style){
 const exact=family.variants.filter(v=>v.style===style),normal=family.variants.filter(v=>v.style==='normal'),pool=exact.length?exact:normal.length?normal:family.variants;
 const rank=v=>{const w=Number(v.weight),distance=Math.abs(w-weight);return [weight>=400&&weight<=500?w>=weight&&w<=500?0:w<weight?1:2:weight<400?w<=weight?0:1:w>=weight?0:1,distance];};
 const selected=family.is_variable?pool[0]:[...pool].sort((a,b)=>{const x=rank(a),y=rank(b);return x[0]-y[0]||x[1]-y[1];})[0];
 if(selected&&pool.some(v=>Number(v.weight)===Number(selected.weight)&&v.style===selected.style&&v.url!==selected.url))throw Error('This font style has multiple local files. Import the desired face under a unique family name before native export.');
 return selected;
}
