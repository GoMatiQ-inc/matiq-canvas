const {patternTile}=require('./pattern-tile.cjs');
const {contourCurve}=require('../photo-contour.mjs');
const contourPresets=require('./style-contours.json').presets;
const {styleContours}=require('../photo-style-fields.mjs'),{photoLayerBlendModes,photoLayerBlend}=require('../photo-layer-blends.mjs');
const {number}=require('./paint.cjs'),{nativeColor}=require('./color.cjs');
function nativeStyle(operation,{depth=32,colors=nativeColor,inspectPattern=patternTile}={}){
 if(operation.target?.kind==='adjustment')throw Error('Choose a pixel, text, shape or other drawable layer for this style. Adjustment layers have no drawable pixels in this workflow.');
 const s=operation.settings||{},kind={'drop shadow':'dropShadow','inner shadow':'innerShadow','outer glow':'outerGlow','inner glow':'innerGlow','bevel and emboss':'bevelEmboss','stroke':'stroke','color overlay':'colorOverlay','gradient overlay':'gradientOverlay','pattern overlay':'patternOverlay',satin:'satin'}[s.effect||'drop shadow'];
 if(!kind)throw Error('Choose a supported layer style.');
 const n=(key,fallback,min,max)=>number(s[key],fallback,min,max,'style '+key),opacity=n('opacity',75,0,100)*number(operation.opacity,100,0,100,'operation opacity')/100;
 const params={add:false,opacity},size=n('size',12,0,250),angle=n('angle',120,-180,180),distance=n('distance',8,0,500),color=colors(s.paintColor||'#243d2d',depth);
 if(['dropShadow','innerShadow','outerGlow','innerGlow','stroke','colorOverlay','satin'].includes(kind))params.color=color;
 if(['dropShadow','innerShadow','outerGlow','innerGlow','stroke','bevelEmboss','satin'].includes(kind))params.size=size;
 if(['dropShadow','innerShadow','satin'].includes(kind))Object.assign(params,{angle,distance,useGlobalLight:false});
 if(kind==='bevelEmboss')Object.assign(params,{angle,useGlobalLight:false,highlightOpacity:opacity,shadowOpacity:opacity});
 if(kind==='gradientOverlay')Object.assign(params,{angle,from:color,to:colors(s.toColor||'#ffffff',depth)});
 if(kind==='patternOverlay')params.angle=angle;
 const blend=value=>photoLayerBlend(photoLayerBlendModes.find(([,label])=>label===value)?.[0]||value),setNumber=(key,min,max)=>{if(s[key]!==undefined)params[key]=n(key,undefined,min,max);},setFlag=key=>{if(s[key]!==undefined){if(typeof s[key]!=='boolean')throw Error('Choose an explicit style '+key+'.');params[key]=s[key];}},setChoice=(key,values,out=key)=>{if(s[key]!==undefined){if(!values.includes(s[key]))throw Error('Choose a supported style '+key+'.');params[out]=s[key];}};
 if(kind!=='bevelEmboss'&&s.blend!==undefined)params.blend=blend(s.blend);
 if(['dropShadow','innerShadow','outerGlow','innerGlow','satin'].includes(kind)){setChoice('contour',[...styleContours,'Custom']);if(s.contour==='Custom')params.contour=contourCurve(s.contourCurve);else if(s.contour!==undefined&&s.contour!=='Linear')params.contour=structuredClone(contourPresets[s.contour]);setFlag('antiAlias');}
 if(['dropShadow','outerGlow'].includes(kind))setNumber('spread',0,100);if(['innerShadow','innerGlow'].includes(kind))setNumber('choke',0,100);
 if(['dropShadow','innerShadow','outerGlow','innerGlow'].includes(kind))setNumber('noise',0,100);
 if(kind==='dropShadow')setFlag('knocksOut');if(kind==='satin')setFlag('invert');
 if(['outerGlow','innerGlow'].includes(kind)){setChoice('technique',['softer','precise']);setNumber('range',1,100);if(kind==='innerGlow')setChoice('source',['edge','center']);}
 if(kind==='stroke'){setChoice('position',['outside','inside','center']);setFlag('overprint');}
 if(kind==='stroke')setChoice('strokeFill',['solid','gradient','pattern']);
 if(kind==='gradientOverlay'||kind==='stroke'&&s.strokeFill==='gradient'){setChoice('gradientStyle',['linear','radial','angle','reflected','diamond'],'style');setNumber('scale',10,150);setFlag('reverse');}
 if(kind==='gradientOverlay'||kind==='stroke'&&s.strokeFill==='gradient'){
  const mode=s.gradientMode??(s.stops?'custom stops':'two colors');if(!['two colors','custom stops'].includes(mode))throw Error('Choose two colors or custom stops for the effect gradient.');
  if(mode==='custom stops'){
   if(!Array.isArray(s.stops)||s.stops.length<2||s.stops.length>64)throw Error('Keep two to sixty-four effect color stops.');
   params.stops=s.stops.map(stop=>{if(!Array.isArray(stop)||stop.length!==2)throw Error('Give each effect color stop a position and color.');const paint=colors(stop[1],depth);if(paint[3]!==1)throw Error('Choose opaque effect stop colors; use opacity stops for transparency.');return [number(stop[0],undefined,0,1,'effect color stop position'),paint];}).sort((a,b)=>a[0]-b[0]);delete params.from;delete params.to;
   if(kind==='gradientOverlay')params.method='custom';
  }else if(kind==='stroke')Object.assign(params,{from:color,to:colors(s.toColor||'#ffffff',depth)});
  if(s.opacityStops!==undefined){if(!Array.isArray(s.opacityStops)||s.opacityStops.length===1||s.opacityStops.length>64)throw Error('Use zero or two to sixty-four effect opacity stops.');params.opacityStops=s.opacityStops.map(stop=>{if(!Array.isArray(stop)||stop.length!==2)throw Error('Give each effect opacity stop a position and opacity.');return [number(stop[0],undefined,0,1,'effect opacity stop position'),number(stop[1],undefined,0,100,'effect stop opacity')];}).sort((a,b)=>a[0]-b[0]);}
 }
 if(kind==='patternOverlay'||kind==='stroke'&&s.strokeFill==='pattern'){if(s.pattern!==undefined||kind==='stroke'){if(s.pattern==='custom')inspectPattern(s.patternSource);const pattern={checker:'Checkerboard',stripes:'Diagonal Lines',dots:'Dots',custom:'__canvas_custom__'}[s.pattern||'checker'];if(!pattern)throw Error('Choose a supported effect pattern.');params.pattern=pattern;}setNumber('scale',1,1000);setNumber('phaseX',-100000,100000);setNumber('phaseY',-100000,100000);setFlag('link');}
 if(kind==='bevelEmboss'&&s.texture!==undefined&&s.texture!=='none'){if(s.texture==='custom')inspectPattern(s.patternSource);const texture={checker:'Checkerboard',stripes:'Diagonal Lines',dots:'Dots',custom:'__canvas_custom__'}[s.texture];if(!texture)throw Error('Choose a supported bevel texture.');params.texture=texture;setNumber('textureScale',1,1000);setNumber('textureDepth',-1000,1000);setFlag('textureInvert');setFlag('textureLink');}
 if(kind==='bevelEmboss'&&s.bevelContourEnabled!==undefined){if(typeof s.bevelContourEnabled!=='boolean')throw Error('Choose an explicit bevel contour enabled state.');params.contour=s.bevelContourEnabled;if(s.bevelContourEnabled){const shape=s.bevelContour??'Linear';if(![...styleContours,'Custom'].includes(shape))throw Error('Choose a supported bevel contour.');params.contourName=shape==='Custom'?contourCurve(s.bevelContourCurve):shape==='Linear'?'Linear':structuredClone(contourPresets[shape]);if(s.bevelContourRange!==undefined&&s.bevelContourRange!==50||s.bevelContourAntiAlias!==undefined&&s.bevelContourAntiAlias!==false)throw Error('Bevel contour Range and anti-aliasing are not rendered by the current native compositor. Keep Range at 50 and anti-aliasing off; retain other requested values until their rendering is connected.');params.contourRange=50;params.contourAntiAlias=false;}}
 if(kind==='bevelEmboss'){
  setChoice('bevelStyle',['inner','outer','emboss','pillow','stroke'],'style');setChoice('technique',['smooth','chiselHard','chiselSoft']);setChoice('direction',['up','down']);setNumber('depth',0,1000);setNumber('soften',0,250);setNumber('altitude',0,90);setChoice('glossContour',[...styleContours,'Custom']);if(s.glossContour==='Custom')params.glossContour=contourCurve(s.glossContourCurve);else if(s.glossContour!==undefined&&s.glossContour!=='Linear')params.glossContour=structuredClone(contourPresets[s.glossContour]);setFlag('glossAntiAlias');
  for(const key of ['highlight','shadow']){if(s[key+'Color']!==undefined)params[key+'Color']=colors(s[key+'Color'],depth);if(s[key+'Blend']!==undefined)params[key+'Blend']=blend(s[key+'Blend']);if(s[key+'Opacity']!==undefined)params[key+'Opacity']=n(key+'Opacity',75,0,100)*number(operation.opacity,100,0,100,'operation opacity')/100;}
 }
 return {command:'layer.layerStyle.'+kind,params};
}
module.exports={nativeStyle};
