const {nativeVector}=require('./vectors.cjs');
const {validateNativePath}=require('../photo-path-data.mjs');
function outlinePath(input,{minimum=3,closed=true}={}){
 if(!input||typeof input!=='object')throw Error('Use a retained path with 3–10000 finite anchors before making a selection.');
 if(input.nativePath){if(input.points!==undefined)throw Error('Retain one native path representation.');return validateNativePath(input.nativePath);}
 if(!Array.isArray(input.points)||input.points.length<minimum||input.points.length>10000||input.points.some(p=>!p||!Number.isFinite(p.x)||!Number.isFinite(p.y)))throw Error('Use a retained path with 3–10000 finite anchors before making a selection.');
 if(input.curved!==undefined&&typeof input.curved!=='boolean')throw Error('Choose an explicit curved-path state.');
 return validateNativePath(nativeVector({type:'path',points:input.points,curved:input.curved??input.points.some(p=>p.smooth),closed,fill:'none'}).params.path);
}
module.exports={outlinePath,validateNativePath};
