const {coverageBinding}=require('../photo-coverage-binding.mjs');
const {number}=require('./paint.cjs');
function smartSelection(input){
 if(!input||!['quick','object','magnetic','wand','range','grow','similar','subject','sky','type'].includes(input.kind))throw Error('Choose a listed native geometric, color, subject or sky selection.');
 const settings=input.settings||{},mode=input.mode||'replace';if(!['replace','add','subtract','intersect'].includes(mode))throw Error('Choose a listed selection combination.');
 const flag=(key,fallback)=>{const value=settings[key]??fallback;if(typeof value!=='boolean')throw Error('Choose an explicit '+key+' setting.');return value;};
 const points=input.points||[];if(!Array.isArray(points)||points.length<(input.kind==='magnetic'?3:['quick','object','wand'].includes(input.kind)?1:0)||points.length>10000)throw Error('Use valid selection points, up to ten thousand.');
 if(input.kind==='wand'&&points.length!==1)throw Error('Click one point for a Magic Wand selection.');
 const coords=points.map(p=>[number(p.x,undefined,-100000,100000,'selection X'),number(p.y,undefined,-100000,100000,'selection Y')]);
 const result={kind:input.kind,mode,points:coords,feather:number(settings.feather,0,0,250,'selection feather'),sampleAll:input.kind==='magnetic'||flag('sampleAll',false),existingSource:input.existingSource,existingCoverageSource:input.existingCoverageSource,target:input.target};
 if(input.kind==='type'){if(!(input.target?.kind==='vector'&&typeof input.target.id==='string'&&input.target.id||input.target?.kind==='native'&&Number.isSafeInteger(input.target.id)))throw Error('Choose an editable text layer for Type Mask.');Object.assign(result,{command:'type.createSelection',sampleAll:true,params:{operation:'new'}});}
 if(input.kind==='quick')Object.assign(result,{command:'select.quick',params:{size:number(settings.size,24,1,2000,'selection brush size'),enhanceEdge:flag('enhanceEdge',false)}});
 if(input.kind==='object')Object.assign(result,{command:'select.object',params:{}});
 if(input.kind==='magnetic')Object.assign(result,{command:'select.magneticLasso',params:{width:number(settings.width,10,1,256,'magnetic detection width'),contrast:number(settings.edgeContrast,10,1,100,'magnetic edge contrast'),antiAlias:flag('antiAlias',true),trace:true,close:'magnetic'}});
 if(input.kind==='wand')Object.assign(result,{command:'select.magicWand',params:{tolerance:number(settings.tolerance,32,0,255,'selection tolerance'),contiguous:flag('contiguous',true),antiAlias:flag('antiAlias',true)}});
 if(['grow','similar'].includes(input.kind)){if(mode!=='replace')throw Error('Grow and Similar update the existing mask directly. Use Replace mode.');if(!coverageBinding({source:input.existingSource,coverageSource:input.existingCoverageSource}))throw Error('Retain a selection before growing or matching its pixels.');Object.assign(result,{command:'select.'+input.kind,seedSelection:true,params:{tolerance:number(settings.tolerance,32,0,255,'selection tolerance')}});}
 if(input.kind==='range'){const select={'sampled colors':'sampledColors',reds:'reds',yellows:'yellows',greens:'greens',cyans:'cyans',blues:'blues',magentas:'magentas',highlights:'highlights',midtones:'midtones',shadows:'shadows','skin tones':'skinTones','out of gamut':'outOfGamut'}[settings.sample??'sampled colors'];if(typeof select!=='string')throw Error('Choose a listed color range.');const color=settings.paintColor??'#243d2d';if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color))throw Error('Choose an RGB sample color.');Object.assign(result,{command:'select.colorRange',params:{select,color,fuzziness:number(settings.fuzziness,40,0,['highlights','midtones','shadows'].includes(select)?100:200,'color-range fuzziness'),invert:flag('invert',false)}});if(select==='sampledColors'&&flag('pointSample',false)){result.points=[[number(settings.sampleX,undefined,-100000,100000,'sample X'),number(settings.sampleY,undefined,-100000,100000,'sample Y')]];delete result.params.color;}}
 if(input.kind==='subject')Object.assign(result,{command:'select.subject',params:{}});
 if(input.kind==='sky')Object.assign(result,{command:'select.sky',params:{threshold:number(settings.threshold,50,0,100,'sky threshold'),softness:number(settings.softness,50,0,100,'sky softness')}});
 return result;
}
module.exports={smartSelection};
