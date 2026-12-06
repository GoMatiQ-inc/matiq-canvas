const {rawColorArray,rawGrade,rawGradeKeys}=require('../photo-raw-color.mjs');
const {rawCurve,rawCurveKeys,rawSplits}=require('../photo-raw-curve.mjs');
const {perspectiveSettings}=require('./perspective.cjs');
const {displacementMap}=require('./displacement.cjs');
const {number}=require('./paint.cjs'),{nativeColor}=require('./color.cjs');
function nativeFilter(operation,{depth=32,colors=nativeColor,origin=[0,0],mapDocument,depthSnapshot}={}){
 const target=operation.target;if(target!==undefined&&(!target||!['base','pixel','vector','native'].includes(target.kind)||target.kind==='native'&&!Number.isSafeInteger(target.id)||['pixel','vector'].includes(target.kind)&&typeof target.id!=='string'))throw Error('Choose a retained drawable target layer or All layers for this smart filter.');
 const s=operation.settings||{},n=(key,fallback,min,max)=>number(s[key],fallback,min,max,key),choice=(key,fallback,values)=>{const value=s[key]??fallback;if(!values.includes(value))throw Error('Choose a supported '+operation.label+' '+key+'.');return value;};
 const flag=(key,fallback=false)=>{if(s[key]!==undefined&&typeof s[key]!=='boolean')throw Error('Choose an explicit '+operation.label+' '+key+' setting.');return s[key]??fallback;};
 let id,params={};
 switch(operation.label){
  case 'White balance':id='cameraRaw';params={temperature:n('temperature',0,-100,100),tint:n('tint',0,-100,100)};break;
  case 'Local contrast':id='cameraRaw';params={clarity:n('amount',0,-100,100)};break;
  case 'Shadows / highlights':params={shadowAmount:n('shadows',35,0,100),highlightAmount:n('highlights',0,0,100),shadowRadius:n('radius',30,0,250),highlightRadius:n('radius',30,0,250)};break;

  case 'Gaussian blur':id='blur.gaussianBlur';params={radius:n('radius',4,.1,1000)};break;
  case 'Motion blur':id='blur.motionBlur';params={angle:n('angle',0,-180,180),distance:n('distance',20,1,2000)};break;
  case 'Radial blur':id='blur.radialBlur';params={amount:n('amount',50,1,100),method:choice('method','spin',['spin','zoom']),quality:choice('quality','best',['draft','good','best'])};break;
  case 'Surface blur':id='blur.surfaceBlur';params={radius:n('radius',4,1,100),threshold:n('threshold',15,2,255)};break;
  case 'Lens blur':id='blur.lensBlur';params={radius:n('radius',4,0,100),shape:choice('iris','hexagon',['triangle','square','pentagon','hexagon','heptagon','octagon']),bladeCurvature:n('curvature',0,0,100),rotation:n('rotation',0,0,360),brightness:n('brightness',0,0,100),threshold:n('threshold',255,0,255),noise:n('noise',0,0,100),distribution:choice('distribution','uniform',['uniform','gaussian']),monochromatic:flag('monochromatic'),depthMap:choice('depth','none',['none','transparency','channel','layerMask']),focalDistance:n('focal',0,0,255),invert:flag('invert'),seed:0};if(params.depthMap==='channel'){if(typeof s.depthChannel!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(s.depthChannel))throw Error('Choose a retained alpha channel for Lens Blur depth.');params.depthChannel=s.depthChannel;}if(params.depthMap==='layerMask'&&!target)throw Error('Choose one retained layer with a pixel mask for Lens Blur depth.');if(['channel','layerMask'].includes(params.depthMap)){if(depthSnapshot){const rect=depthSnapshot.rect;if(!Array.isArray(rect)||rect.length!==4)throw Error('Restore the native Lens Blur depth snapshot.');params.__canvasLensDepth={...depthSnapshot,rect:[rect[0]-origin[0],rect[1]-origin[1],rect[2],rect[3]]};}}break;
  case 'Average':id='blur.average';break;
  case 'Unsharp mask':id='sharpen.unsharpMask';params={amount:n('amount',50,1,500),radius:n('radius',4,.1,1000),threshold:n('threshold',0,0,255)};break;
  case 'Smart sharpen':{if(s.remove==='motion blur')throw Error('Choose Motion deblur explicitly to replace the unsupported saved motion-blur choice; retained Gaussian and Lens legacy settings keep their original processing.');const mode=choice('remove','gaussian blur',['gaussian blur','lens blur','lens deblur','motion deblur']);id='sharpen.smartSharpen';if(mode.endsWith('deblur')){const iterations=n('iterations',12,1,32);if(!Number.isInteger(iterations))throw Error('Choose whole deblur iterations.');params={amount:n('amount',50,1,100),radius:n('radius',4,.1,32),canvasDeblur:{version:1,model:mode==='lens deblur'?'disk':'motion',iterations,damping:n('damping',0,0,100),...(mode==='motion deblur'?{angle:n('deblurAngle',0,-180,180)}:{})}};}else params={amount:n('amount',50,1,500),radius:n('radius',4,.1,64),reduceNoise:n('reduceNoise',10,0,100)};break;}
  case 'High pass':id='other.highPass';params={radius:n('radius',4,.1,1000)};break;
  case 'Add noise':id='noise.addNoise';params={amount:n('amount',50,.1,400),distribution:choice('distribution','gaussian',['uniform','gaussian']),monochromatic:!!s.monochromatic,seed:0};break;
  case 'Reduce noise':id='noise.reduceNoise';params={strength:n('strength',5,0,10),preserveDetails:n('details',50,0,100),reduceColorNoise:n('colorNoise',25,0,100)};break;
  case 'Dust and scratches':id='noise.dustAndScratches';params={radius:n('radius',4,1,500),threshold:n('threshold',0,0,255)};break;
  case 'Median':id='noise.median';params={radius:n('radius',4,1,500)};break;
  case 'Liquify':{
   const strokes=s.strokes,tools=['forwardWarp','reconstruct','smooth','twirlCw','twirlCcw','pucker','bloat','pushLeft','freeze','thaw'];
   if(!Array.isArray(strokes)||!strokes.length||strokes.length>64)throw Error('Record 1–64 Liquify strokes before applying.');
   let points=0,work=0;params.strokes=strokes.map(stroke=>{
    if(!stroke||!tools.includes(stroke.tool)||!Array.isArray(stroke.points)||!stroke.points.length)throw Error('Restore a supported Liquify tool and its stroke points.');
    const size=number(stroke.size,100,1,2000,'Liquify brush size');points+=stroke.points.length;
    if(points>8192||work>16000000)throw Error('Use fewer Liquify points or a smaller brush before applying.');
    const result={tool:stroke.tool,size,density:number(stroke.density,50,0,100,'Liquify density'),pressure:number(stroke.pressure,50,0,100,'Liquify pressure'),rate:number(stroke.rate,80,0,100,'Liquify rate'),points:stroke.points.map(p=>{
     if(!Array.isArray(p)||p.length!==4)throw Error('Restore Liquify points with coordinates, pressure and elapsed time.');
     return [number(p[0],NaN,-1000000,1000000,'Liquify X')-origin[0],number(p[1],NaN,-1000000,1000000,'Liquify Y')-origin[1],number(p[2],NaN,0,1,'Liquify pen pressure'),number(p[3],NaN,0,250,'Liquify elapsed time')];
    })};
    for(let i=0;i<result.points.length;i++){const p=result.points[i],previous=result.points[i-1]||p,distance=Math.hypot(p[0]-previous[0],p[1]-previous[1]);work+=size*size/16*Math.max(1,Math.ceil(distance/Math.max(.5,size*.025)),Math.ceil(p[3]*.03));if(work>16000000)throw Error('Use shorter Liquify strokes or a smaller brush before applying.');}
    return result;
   });id='liquify';params.meshSize=4;break;
  }
  case 'Lens correction':id='lensCorrection';params={profile:'none',distortion:n('distortion',0,-100,100),redCyan:n('redCyan',0,-100,100),blueYellow:n('blueYellow',0,-100,100),vignetteAmount:n('vignette',0,-100,100),vignetteMidpoint:n('midpoint',50,0,100),vertical:n('vertical',0,-100,100),horizontal:n('horizontal',0,-100,100),angle:n('angle',0,-180,180),scale:n('scale',100,50,150),autoScale:flag('autoScale'),edge:choice('edge','transparency',['transparency','edgeExtension','black','white'])};break;
  case 'Displace':displacementMap(s.mapSource);id='distort.displace';params={horizontal:n('horizontal',10,-999,999),vertical:n('vertical',10,-999,999),fit:choice('fit','stretch',['stretch','tile']),undefinedAreas:choice('edges','repeat',['repeat','wrap']),...(mapDocument===undefined?{}:{mapDocument})};break;
  case 'Perspective warp':params=perspectiveSettings(s,{origin});break;
  case 'Ripple':id='distort.ripple';params={amount:n('amount',50,-999,999),size:choice('size','medium',['small','medium','large'])};break;
  case 'Wave':id='distort.wave';params={generators:n('generators',5,1,999),wavelengthMin:1,wavelengthMax:n('wavelength',120,2,999),amplitudeMin:1,amplitudeMax:n('amplitude',35,2,999),type:choice('type','sine',['sine','triangle','square']),seed:0};break;
  case 'Twirl':id='distort.twirl';params={angle:n('angle',0,-180,180)};break;
  case 'Emboss':id='stylize.emboss';params={angle:n('angle',0,-180,180),height:n('height',3,1,100),amount:n('amount',50,1,500)};break;
  case 'Find edges':id='stylize.findEdges';break;
  case 'Oil paint':id='stylize.oilPaint';params={stylization:n('stylization',5,.1,10),cleanliness:n('cleanliness',5,.1,10),scale:n('scale',1,.1,10),lighting:s.lighting??true};break;
  case 'Halftone':id='gallery.halftonePattern';params={size:n('radius',4,1,12),contrast:n('contrast',5,0,50),patternType:choice('pattern','dot',['dot','line','circle']),foreground:colors(s.foreground||'#000000',depth),background:colors(s.background||'#ffffff',depth)};if(params.foreground[3]!==1||params.background[3]!==1)throw Error('Choose opaque Halftone palette colors; use filter opacity or its mask for transparency.');break;
  case 'Mosaic':id='pixelate.mosaic';params={cellSize:n('cell',12,2,200)};break;
  case 'RAW develop':id='cameraRaw';if(s.demosaic||s.lens)throw Error('RAW decoding options belong to the native import workflow; use the retained source with its verified decoder settings.');params={exposure:n('exposure',0,-5,5),temperature:n('temperature',0,-100,100),tint:n('tint',0,-100,100),highlights:n('highlights',0,-100,100),shadows:n('shadows',0,-100,100),whites:n('whites',0,-100,100),blacks:n('blacks',0,-100,100),noiseLuminance:n('denoise',0,0,100)};
   for(const key of ['contrast','texture','clarity','dehaze','vibrance','saturation'])params[key]=n(key,0,-100,100);
   for(const [key,fallback,min,max]of [['sharpenAmount',0,0,150],['sharpenRadius',1,.5,3],['sharpenDetail',25,0,100],['sharpenMasking',0,0,100],['noiseLuminanceDetail',50,0,100],['noiseColor',0,0,100],['noiseColorDetail',50,0,100],['grainAmount',0,0,100],['grainSize',25,0,100],['grainRoughness',50,0,100],['vignetteAmount',0,-100,100],['vignetteMidpoint',50,0,100],['vignetteRoundness',0,-100,100],['vignetteFeather',50,0,100],['vignetteHighlights',0,0,100]])params[key]=n(key,fallback,min,max);
   for(const key of ['curveHighlights','curveLights','curveDarks','curveShadows'])params[key]=n(key,0,-100,100);
   params.curveSplits=rawSplits(s.curveSplits);for(const key of rawCurveKeys)params[key]=rawCurve(s[key]);
   for(const key of ['hslHue','hslSat','hslLum'])params[key]=rawColorArray(s[key],8);
   for(const key of rawGradeKeys)params[key]=rawGrade(s[key]);params.gradeBlending=n('gradeBlending',50,0,100);params.gradeBalance=n('gradeBalance',0,-100,100);
   params.shadowTint=n('shadowTint',0,-100,100);for(const key of ['calibrationHue','calibrationSat'])params[key]=rawColorArray(s[key],3);
   params.vignetteStyle=choice('vignetteStyle','highlightPriority',['highlightPriority','colorPriority','paintOverlay']);params.seed=0;break;
  default:throw Error('The '+operation.label+' smart operation is not connected yet. Its exact settings remain retained.');
 }
 return {command:operation.label==='Perspective warp'?'edit.perspectiveWarp':operation.label==='Shadows / highlights'?'image.adjustments.shadowsHighlights':'filter.'+id,params:['Displace','RAW develop','White balance','Local contrast','Shadows / highlights'].includes(operation.label)?params:{...params,target:'pixels'},opacity:number(operation.opacity,100,0,100,'filter opacity')/100};
}
module.exports={nativeFilter};
