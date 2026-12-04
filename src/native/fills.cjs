const {number}=require('./paint.cjs'),{nativeColor}=require('./color.cjs');
function nativeGradient(operation,{depth=32,colors=nativeColor}={}){
 const settings=operation.settings||{},points=operation.geometry?.points;
 if(!Array.isArray(points)||points.length<2)throw Error('Drag a gradient from its starting point to its end before applying it.');
 const point=p=>[number(p.x,undefined,-100000,100000,'gradient X'),number(p.y,undefined,-100000,100000,'gradient Y')],from=point(points[0]),to=point(points.at(-1));
 if(from[0]===to[0]&&from[1]===to[1])throw Error('Use different gradient start and end points.');
 const style=settings.style||'linear';if(!['linear','radial','angle','reflected','diamond'].includes(style))throw Error('Choose a supported gradient style.');
 return {command:'paint.gradient',params:{from,to,style,colors:[colors(settings.paintColor||'#243d2d',depth),colors(settings.endColor||'#ffffff',depth)],reverse:!!settings.reverse,dither:settings.dither??true,opacity:100,target:'pixels'},opacity:number(operation.opacity,100,0,100,'gradient layer opacity')/100};
}
module.exports={nativeGradient};
