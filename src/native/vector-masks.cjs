const {outlinePath,validateNativePath}=require('./path-data.cjs'),{number}=require('./paint.cjs');
function vectorMaskParams(mask){
 if(!mask||typeof mask!=='object'||Array.isArray(mask))throw Error('Restore an editable vector mask or explicitly remove it.');
 for(const key of ['enabled','linked'])if(mask[key]!==undefined&&typeof mask[key]!=='boolean')throw Error('Choose an explicit vector mask '+key+' state.');
 if(mask.edit!==undefined&&typeof mask.edit!=='boolean')throw Error('Choose an explicit vector mask edit action.');
 const settings={enabled:mask.enabled??true,linked:mask.linked??true,density:number(mask.density,100,0,100,'vector mask density'),feather:number(mask.feather,0,0,1000,'vector mask feather')};
 if(mask.edit){if(mask.path||mask.outline||['enabled','linked','density','feather'].some(key=>mask[key]===undefined))throw Error('Choose all vector mask settings without replacing its path.');return {edit:true,...settings};}
 let path;
 try{if(mask.path&&mask.outline)throw Error('Restore one path representation.');path=mask.outline?outlinePath(mask.outline):validateNativePath(mask.path);}catch(error){throw Error('Correct the vector mask path: '+error.message);}
 return {path,...settings};
}
function validateVectorMaskActions(actions,maxAfter){
 if(actions===undefined)return;if(!Array.isArray(actions)||actions.length>4096)throw Error('Keep at most 4096 vector mask actions on a layer.');let last=0;
 for(const a of actions){if(!a||!Number.isInteger(a.after)||a.after<last||a.after>maxAfter)throw Error('Restore vector mask actions in their original transform order.');last=a.after;if(a.mask!==null)vectorMaskParams(a.mask);}
}
module.exports={vectorMaskParams,validateVectorMaskActions};
