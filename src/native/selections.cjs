const {number}=require('./paint.cjs');
function smartSelection(input){
 if(!input||!['quick','object','magnetic'].includes(input.kind))throw Error('Choose Quick, Object or Magnetic selection.');
 const settings=input.settings||{},mode=input.mode||'replace';if(!['replace','add','subtract','intersect'].includes(mode))throw Error('Choose a listed selection combination.');
 const flag=(key,fallback)=>{const value=settings[key]??fallback;if(typeof value!=='boolean')throw Error('Choose an explicit '+key+' setting.');return value;};
 const points=input.points;if(!Array.isArray(points)||points.length<(input.kind==='magnetic'?3:1)||points.length>10000)throw Error('Use valid selection points, up to ten thousand.');
 const coords=points.map(p=>[number(p.x,undefined,-100000,100000,'selection X'),number(p.y,undefined,-100000,100000,'selection Y')]);
 const result={kind:input.kind,mode,points:coords,feather:number(settings.feather,0,0,250,'selection feather'),sampleAll:input.kind==='magnetic'||flag('sampleAll',false),existingSource:input.existingSource,target:input.target};
 if(input.kind==='quick')Object.assign(result,{command:'select.quick',params:{size:number(settings.size,24,1,2000,'selection brush size'),enhanceEdge:flag('enhanceEdge',false)}});
 if(input.kind==='object')Object.assign(result,{command:'select.object',params:{}});
 if(input.kind==='magnetic')Object.assign(result,{command:'select.magneticLasso',params:{width:number(settings.width,10,1,256,'magnetic detection width'),contrast:number(settings.edgeContrast,10,1,100,'magnetic edge contrast'),antiAlias:flag('antiAlias',true),trace:true,close:'magnetic'}});
 return result;
}
module.exports={smartSelection};
