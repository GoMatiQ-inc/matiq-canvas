const {number}=require('./paint.cjs'),{nativeColor}=require('./color.cjs');
function nativeFilter(operation,{depth=32,colors=nativeColor}={}){
 const target=operation.target;if(target!==undefined&&(!target||!['base','pixel','vector','native'].includes(target.kind)||target.kind==='native'&&!Number.isSafeInteger(target.id)||['pixel','vector'].includes(target.kind)&&typeof target.id!=='string'))throw Error('Choose a retained drawable target layer or All layers for this smart filter.');
 const s=operation.settings||{},n=(key,fallback,min,max)=>number(s[key],fallback,min,max,key),choice=(key,fallback,values)=>{const value=s[key]??fallback;if(!values.includes(value))throw Error('Choose a supported '+operation.label+' '+key+'.');return value;};
 const flag=(key,fallback=false)=>{if(s[key]!==undefined&&typeof s[key]!=='boolean')throw Error('Choose an explicit '+operation.label+' '+key+' setting.');return s[key]??fallback;};
 let id,params={};
 switch(operation.label){
  case 'Gaussian blur':id='blur.gaussianBlur';params={radius:n('radius',4,.1,1000)};break;
  case 'Motion blur':id='blur.motionBlur';params={angle:n('angle',0,-180,180),distance:n('distance',20,1,2000)};break;
  case 'Radial blur':id='blur.radialBlur';params={amount:n('amount',50,1,100),method:choice('method','spin',['spin','zoom']),quality:choice('quality','best',['draft','good','best'])};break;
  case 'Surface blur':id='blur.surfaceBlur';params={radius:n('radius',4,1,100),threshold:n('threshold',15,2,255)};break;
  case 'Lens blur':id='blur.lensBlur';params={radius:n('radius',4,0,100),shape:choice('iris','hexagon',['triangle','square','pentagon','hexagon','heptagon','octagon']),bladeCurvature:n('curvature',0,0,100),rotation:n('rotation',0,0,360),brightness:n('brightness',0,0,100),threshold:n('threshold',255,0,255),noise:n('noise',0,0,100),distribution:choice('distribution','uniform',['uniform','gaussian']),monochromatic:flag('monochromatic'),depthMap:choice('depth','none',['none','transparency']),focalDistance:n('focal',0,0,255),invert:flag('invert'),seed:0};break;
  case 'Average':id='blur.average';break;
  case 'Unsharp mask':id='sharpen.unsharpMask';params={amount:n('amount',50,1,500),radius:n('radius',4,.1,1000),threshold:n('threshold',0,0,255)};break;
  case 'Smart sharpen':if(s.remove&&s.remove!=='lens blur')throw Error('The pinned native Smart sharpen does not expose a blur-removal model. Choose its default lens blur setting.');id='sharpen.smartSharpen';params={amount:n('amount',50,1,500),radius:n('radius',4,.1,64),reduceNoise:n('reduceNoise',10,0,100)};break;
  case 'High pass':id='other.highPass';params={radius:n('radius',4,.1,1000)};break;
  case 'Add noise':id='noise.addNoise';params={amount:n('amount',50,.1,400),distribution:choice('distribution','gaussian',['uniform','gaussian']),monochromatic:!!s.monochromatic,seed:0};break;
  case 'Reduce noise':id='noise.reduceNoise';params={strength:n('strength',5,0,10),preserveDetails:n('details',50,0,100),reduceColorNoise:n('colorNoise',25,0,100)};break;
  case 'Dust and scratches':id='noise.dustAndScratches';params={radius:n('radius',4,1,500),threshold:n('threshold',0,0,255)};break;
  case 'Median':id='noise.median';params={radius:n('radius',4,1,500)};break;
  case 'Lens correction':id='lensCorrection';params={profile:'none',distortion:n('distortion',0,-100,100),vignetteAmount:n('vignette',0,-100,100),vertical:n('vertical',0,-100,100),horizontal:n('horizontal',0,-100,100),edge:'transparency'};break;
  case 'Ripple':id='distort.ripple';params={amount:n('amount',50,-999,999),size:choice('size','medium',['small','medium','large'])};break;
  case 'Wave':id='distort.wave';params={generators:n('generators',5,1,999),wavelengthMin:1,wavelengthMax:n('wavelength',120,2,999),amplitudeMin:1,amplitudeMax:n('amplitude',35,2,999),type:choice('type','sine',['sine','triangle','square']),seed:0};break;
  case 'Twirl':id='distort.twirl';params={angle:n('angle',0,-180,180)};break;
  case 'Emboss':id='stylize.emboss';params={angle:n('angle',0,-180,180),height:n('height',3,1,100),amount:n('amount',50,1,500)};break;
  case 'Find edges':id='stylize.findEdges';break;
  case 'Oil paint':id='stylize.oilPaint';params={stylization:n('stylization',5,.1,10),cleanliness:n('cleanliness',5,.1,10),scale:n('scale',1,.1,10),lighting:s.lighting??true};break;
  case 'Halftone':id='gallery.halftonePattern';params={size:n('radius',4,1,12),contrast:n('contrast',5,0,50),patternType:choice('pattern','dot',['dot','line','circle']),foreground:colors(s.foreground||'#000000',depth),background:colors(s.background||'#ffffff',depth)};if(params.foreground[3]!==1||params.background[3]!==1)throw Error('Choose opaque Halftone palette colors; use filter opacity or its mask for transparency.');break;
  case 'Mosaic':id='pixelate.mosaic';params={cellSize:n('cell',12,2,200)};break;
  case 'RAW develop':id='cameraRaw';if(s.demosaic||s.lens)throw Error('RAW decoding options belong to the native import workflow; use the retained source with its verified decoder settings.');params={exposure:n('exposure',0,-5,5),temperature:n('temperature',0,-100,100),tint:n('tint',0,-100,100),highlights:n('highlights',0,-100,100),shadows:n('shadows',0,-100,100),whites:n('whites',0,-100,100),blacks:n('blacks',0,-100,100),noiseLuminance:n('denoise',0,0,100)};break;
  default:throw Error('The '+operation.label+' smart operation is not connected yet. Its exact settings remain retained.');
 }
 return {command:'filter.'+id,params:{...params,target:'pixels'},opacity:number(operation.opacity,100,0,100,'filter opacity')/100};
}
module.exports={nativeFilter};
