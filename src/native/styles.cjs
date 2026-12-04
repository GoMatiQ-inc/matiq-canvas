const {number}=require('./paint.cjs'),{nativeColor}=require('./color.cjs');
function nativeStyle(operation,{depth=32,colors=nativeColor}={}){
 if(operation.target?.kind==='adjustment')throw Error('Choose a pixel, text, shape or other drawable layer for this style. Adjustment layers have no drawable pixels in this workflow.');
 const s=operation.settings||{},kind={'drop shadow':'dropShadow','inner shadow':'innerShadow','outer glow':'outerGlow','inner glow':'innerGlow','bevel and emboss':'bevelEmboss','stroke':'stroke','color overlay':'colorOverlay','gradient overlay':'gradientOverlay','pattern overlay':'patternOverlay'}[s.effect||'drop shadow'];
 if(!kind)throw Error('Choose a supported layer style.');
 const n=(key,fallback,min,max)=>number(s[key],fallback,min,max,'style '+key),opacity=n('opacity',75,0,100)*number(operation.opacity,100,0,100,'operation opacity')/100;
 const params={add:false,opacity},size=n('size',12,0,250),angle=n('angle',120,-180,180),distance=n('distance',8,0,500),color=colors(s.paintColor||'#243d2d',depth);
 if(['dropShadow','innerShadow','outerGlow','innerGlow','stroke','colorOverlay'].includes(kind))params.color=color;
 if(['dropShadow','innerShadow','outerGlow','innerGlow','stroke','bevelEmboss'].includes(kind))params.size=size;
 if(['dropShadow','innerShadow'].includes(kind))Object.assign(params,{angle,distance,useGlobalLight:false});
 if(kind==='bevelEmboss')Object.assign(params,{angle,useGlobalLight:false,highlightOpacity:opacity,shadowOpacity:opacity});
 if(kind==='gradientOverlay')Object.assign(params,{angle,from:color,to:colors('#ffffff',depth)});
 if(kind==='patternOverlay')params.angle=angle;
 return {command:'layer.layerStyle.'+kind,params};
}
module.exports={nativeStyle};
