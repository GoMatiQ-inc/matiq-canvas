// Match only retained faces from the explicitly selected local family.
// Style takes priority; weights follow CSS's special 400–500 search order.
export function selectDesignFontVariant(family,weight,style){
 const exact=family.variants.filter(v=>v.style===style),normal=family.variants.filter(v=>v.style==='normal'),pool=exact.length?exact:normal.length?normal:family.variants;
 if(family.is_variable)return pool[0];
 const rank=v=>{const w=Number(v.weight),distance=Math.abs(w-weight);return [weight>=400&&weight<=500?w>=weight&&w<=500?0:w<weight?1:2:weight<400?w<=weight?0:1:w>=weight?0:1,distance];};
 return [...pool].sort((a,b)=>{const x=rank(a),y=rank(b);return x[0]-y[0]||x[1]-y[1];})[0];
}
