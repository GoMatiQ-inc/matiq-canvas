const {nativeVector}=require('./vectors.cjs'),{number}=require('./paint.cjs');
function vectorMaskParams(mask){
 if(!mask||typeof mask!=='object'||Array.isArray(mask))throw Error('Restore an editable vector mask or explicitly remove it.');
 for(const key of ['enabled','linked'])if(mask[key]!==undefined&&typeof mask[key]!=='boolean')throw Error('Choose an explicit vector mask '+key+' state.');
 if(mask.edit!==undefined&&typeof mask.edit!=='boolean')throw Error('Choose an explicit vector mask edit action.');
 const settings={enabled:mask.enabled??true,linked:mask.linked??true,density:number(mask.density,100,0,100,'vector mask density'),feather:number(mask.feather,0,0,1000,'vector mask feather')};
 if(mask.edit){if(mask.path||mask.outline||['enabled','linked','density','feather'].some(key=>mask[key]===undefined))throw Error('Choose all vector mask settings without replacing its path.');return {edit:true,...settings};}
 let path=mask.path;
 if(mask.outline){const o=mask.outline;if(path||!Array.isArray(o.points)||o.points.length<3||o.points.length>10000||o.points.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))||o.curved!==undefined&&typeof o.curved!=='boolean')throw Error('Restore one vector mask outline with 3–10000 finite anchors.');path=nativeVector({type:'path',points:o.points,curved:o.curved??o.points.some(p=>p.smooth),closed:true,fill:'none'}).params.path;}
 if(!path||!Array.isArray(path.subpaths)||path.subpaths.length>10000)throw Error('Restore the vector mask Bézier subpaths.');
 let count=0;const point=p=>Array.isArray(p)&&p.length===2&&p.every(v=>Number.isFinite(v)&&Math.abs(v)<=1000000);
 for(const sub of path.subpaths){if(!sub||!Array.isArray(sub.knots)||(count+=sub.knots.length)>10000||sub.closed!==undefined&&typeof sub.closed!=='boolean'||sub.op!==undefined&&!['combine','subtract','intersect','exclude','join'].includes(sub.op))throw Error('Keep vector masks within 10000 valid knots and listed path operations.');for(const k of sub.knots){if(Array.isArray(k)){if(!point(k))throw Error('Use finite vector mask coordinates.');}else if(!k||!point(k.anchor)||['in','out'].some(key=>k[key]!==undefined&&!point(k[key]))||k.smooth!==undefined&&typeof k.smooth!=='boolean')throw Error('Use finite vector mask anchors and control handles.');}}
 if(path.fillRule!==undefined&&!['evenodd','nonzero'].includes(path.fillRule)||path.inverted!==undefined&&typeof path.inverted!=='boolean')throw Error('Choose an explicit vector mask fill rule and inversion state.');
 return {path,...settings};
}
function validateVectorMaskActions(actions,maxAfter){
 if(actions===undefined)return;if(!Array.isArray(actions)||actions.length>4096)throw Error('Keep at most 4096 vector mask actions on a layer.');let last=0;
 for(const a of actions){if(!a||!Number.isInteger(a.after)||a.after<last||a.after>maxAfter)throw Error('Restore vector mask actions in their original transform order.');last=a.after;if(a.mask!==null)vectorMaskParams(a.mask);}
}
module.exports={vectorMaskParams,validateVectorMaskActions};
