import {layerStyleFields} from './photo-style-fields.mjs';
export const blendModes=['normal','multiply','screen','overlay','darken','lighten','color-dodge','color-burn','hard-light','soft-light','difference','exclusion','hue','saturation','color','luminosity'];
export const maskPaintTools=Object.freeze(['brush','pencil','erase','blur','sharpen','smudge','dodge','burn','patternStamp','historyBrush']);
import {warpStyles} from './photo-transform.mjs';
// Tool families follow the inspected PhotoCraft tool registry; Canvas owns the UI and simulation.
export const toolGroups = [
 ['Move','V',[['move','Move','move'],['artboard','Artboard','region']]],
 ['Marquee','M',[['marquee','Rectangular selection','select'],['ellipseMarquee','Elliptical marquee','select'],['rowMarquee','Single row marquee','select'],['columnMarquee','Single column marquee','select']]],
 ['Lasso','L',[['lasso','Lasso selection','select'],['polygonLasso','Polygonal lasso','polygon'],['magneticLasso','Magnetic lasso','polygon']]],
 ['Smart selection','W',[['objectSelection','Object selection','select'],['quickSelection','Quick selection','select'],['magicWand','Magic wand','point']]],
 ['Crop and slices','C',[['crop','Crop','crop'],['perspectiveCrop','Perspective crop','region'],['slice','Slice','region'],['sliceSelect','Slice select','point']]],
 ['Frame','K',[['frame','Frame','region']]],
 ['Sample and measure','I',[['eyedropper','Eyedropper','sample'],['colorSampler','Color sampler','sample'],['ruler','Ruler','region'],['note','Note','point'],['count','Count','point']]],
 ['Retouch','J',[['spotHeal','Spot healing brush','nativeStroke'],['remove','Remove','nativeStroke'],['heal','Healing brush','stroke'],['patch','Patch','region'],['contentAwareMove','Content-aware move','region'],['redEye','Red eye','nativeStroke']]],
 ['Paint','B',[['brush','Brush','stroke'],['pencil','Pencil','stroke'],['colorReplacement','Color replacement','stroke'],['mixerBrush','Mixer brush','stroke']]],
 ['Stamp','S',[['clone','Clone stamp','stroke'],['patternStamp','Pattern stamp','nativeStroke']]],
 ['History brush','Y',[['historyBrush','History brush','nativeStroke'],['artHistoryBrush','Art history brush','nativeStroke']]],
 ['Eraser','E',[['erase','Eraser / mask','stroke'],['backgroundEraser','Background eraser','nativeStroke'],['magicEraser','Magic eraser','point']]],
 ['Fill','G',[['gradient','Gradient','region'],['paintBucket','Paint bucket','point']]],
 ['Blur and smudge','R',[['blur','Blur','nativeStroke'],['sharpen','Sharpen','nativeStroke'],['smudge','Smudge','nativeStroke']]],
 ['Dodge and burn','O',[['dodge','Dodge','nativeStroke'],['burn','Burn','nativeStroke'],['sponge','Sponge','nativeStroke']]],
 ['Pen','P',[['pen','Pen / path','path'],['freeformPen','Freeform pen','nativeStroke'],['curvaturePen','Curvature pen','path'],['addAnchor','Add anchor point','point'],['deleteAnchor','Delete anchor point','point'],['convertPoint','Convert point','point']]],
 ['Type','T',[['text','Text','text'],['verticalType','Vertical type','text'],['typeMask','Horizontal type mask','text'],['verticalTypeMask','Vertical type mask','text']]],
 ['Path selection','A',[['pathSelection','Path selection','point'],['directSelection','Direct selection','point']]],
 ['Shape','U',[['rect','Rectangle','shape'],['ellipse','Ellipse','shape'],['triangle','Triangle','shape'],['polygon','Polygon','shape'],['star','Star','shape'],['line','Line','shape'],['customShape','Custom shape','shape']]],
 ['Hand','H',[['hand','Hand / pan','pan'],['rotateView','Rotate view','region']]],
 ['Zoom','Z',[['zoom','Zoom','zoom']]],
];
export const photoTools = toolGroups.flatMap(([group,key,items])=>items.map(([id,label,gesture])=>({id,label,gesture,group,key})));
export const photoTool = id=>photoTools.find(t=>t.id===id)||photoTools[0];
const number=(id,label,value,min,max)=>({id,label,value,min,max,type:'number'});
const choice=(id,label,value,values)=>({id,label,value,type:'select',values});
const flag=(id,label,value=false)=>({id,label,value,type:'checkbox'});
export function toolFields(id){
 const t=photoTool(id),fields=[];
 if(id!=='redEye'&&['stroke','nativeStroke'].includes(t.gesture))fields.push(number('size','Brush size',24,1,2000),number('hardness','Hardness',80,0,100),number('flow','Flow',100,1,100),number('spacing','Spacing',20,1,1000),number('opacity','Tool opacity',100,1,100),number('smoothing','Smoothing',0,0,100),flag('pressure','Pen pressure'),choice('tip','Brush tip','round',['round','square','textured']));
 if(['select','polygon'].includes(t.gesture)||id==='magicWand')fields.push(choice('selectionMode','Selection operation','replace',['replace','add','subtract','intersect']),number('feather','Feather',0,0,250),flag('antiAlias','Anti-alias',true));
 if(['magicWand','magicEraser','paintBucket','colorReplacement'].includes(id))fields.push(number('tolerance','Tolerance',32,0,255),flag('contiguous','Contiguous',true),flag('sampleAll','Sample all layers'));
 if(id==='magneticLasso')fields.push(number('width','Detection width',10,1,256),number('edgeContrast','Edge contrast',10,1,100));
 if(id==='quickSelection')fields.push(number('size','Selection brush size',24,1,2000),flag('sampleAll','Sample all layers'),flag('enhanceEdge','Enhance edge'));
 if(id==='objectSelection')fields.push(flag('sampleAll','Sample all layers'));
 if(id==='redEye')fields.push(number('pupilSize','Pupil size',50,1,100),number('darken','Darken amount',50,0,100));
 if(['clone','heal','spotHeal','remove'].includes(id))fields.push(choice('sample','Sample','current and below',['current layer','current and below','all layers']));
 if(['clone','heal'].includes(id))fields.push(flag('aligned','Aligned',true));
 if(id==='spotHeal')fields.push(choice('method','Retouch method','content aware',['content aware','proximity','texture']));
 if(id==='remove')fields.push(flag('closeLoops','Remove enclosed areas',true));
 if(['patch','contentAwareMove'].includes(id)){if(id==='patch')fields.push(choice('method','Patch method','content aware',['normal','content aware']),choice('mode','Patch mode','source',['source','destination']));else fields.push(choice('mode','Move mode','move',['move','extend']),number('scaleX','Drop width (%)',100,-10000,10000),number('scaleY','Drop height (%)',100,-10000,10000),number('rotate','Drop rotation',0,-360,360));fields.push(choice('sample','Sample','current and below',['current layer','current and below','all layers']),number('structure','Structure',4,1,7),number('color','Color adaptation',0,0,10));}
 if(['dodge','burn'].includes(id))fields.push(choice('range','Tonal range','midtones',['shadows','midtones','highlights']),number('exposure','Tool exposure',50,1,100),flag('protectTones','Protect tones',true));
 if(id==='sponge')fields.push(choice('mode','Sponge mode','desaturate',['desaturate','saturate']),flag('vibrance','Vibrance',true));
 if(['blur','sharpen','smudge'].includes(id))fields.push(number('strength','Strength',50,1,100));
 if(id==='smudge')fields.push(flag('fingerPainting','Finger painting'));
 if(id==='mixerBrush')fields.push(number('wet','Wet',50,0,100),number('load','Load',50,0,100),number('mix','Mix',50,0,100),flag('clean','Clean after stroke',true));
 if(['historyBrush','artHistoryBrush'].includes(id))fields.push(choice('source','History source','saved original',['saved original','latest snapshot']));
 if(id==='historyBrush')fields.push(choice('mode','History blend mode','normal',blendModes));
 if(id==='artHistoryBrush')fields.push(choice('style','History style','tight short',['tight short','tight medium','tight long','loose medium','loose long','dab','tight curl','loose curl']),number('area','History area',50,0,100),number('tolerance','History tolerance',0,0,100));
 if(id==='patternStamp'||id==='paintBucket')fields.push(choice('pattern','Pattern','checker',['checker','stripes','dots','custom']));
 if(id==='patternStamp')fields.push(number('scale','Pattern scale (%)',100,1,1000),number('angle','Pattern angle',0,-180,180),choice('mode','Stamp mode','normal',[...blendModes,'behind']),flag('aligned','Aligned',true),flag('impressionist','Impressionist'));
 if(id==='paintBucket')fields.push(choice('contents','Fill with','foreground',['foreground','pattern']),number('opacity','Tool opacity',100,1,100),choice('mode','Fill mode','normal',[...blendModes,'clear']),number('feather','Feather',0,0,250),flag('antiAlias','Anti-alias',true),number('scale','Pattern scale (%)',100,1,1000),number('angle','Pattern angle',0,-180,180));
 if(id==='magicEraser')fields.push(number('feather','Feather',0,0,250),flag('antiAlias','Anti-alias',true),number('opacity','Tool opacity',100,1,100),{id:'backgroundColor',label:'Background swatch',type:'color',value:'#ffffff'});
 if(id==='backgroundEraser')fields.push(number('tolerance','Tolerance (%)',50,1,100),choice('sampling','Sampling','continuous',['continuous','once','background swatch']),choice('limits','Limits','contiguous',['contiguous','discontiguous','find edges']),flag('protectForeground','Protect foreground'),{id:'backgroundColor',label:'Background swatch',type:'color',value:'#ffffff'});
 if(id==='gradient')fields.push(choice('style','Gradient style','linear',['linear','radial','angle','reflected','diamond']),flag('reverse','Reverse'),flag('dither','Dither',true));
 if(['crop','perspectiveCrop','artboard','frame','slice'].includes(id))fields.push(choice('ratio','Aspect ratio','free',['free','1:1','4:5','9:16','16:9']),flag('deletePixels','Delete cropped pixels'),number('resolution','Resolution',300,1,1200));
 if(t.gesture==='shape')fields.push(number('sides','Polygon sides',5,3,64),number('starInset','Star inset',50,1,99),number('radius','Corner radius',0,0,500),choice('mode','Shape mode','shape',['shape','path','pixels']));
 if(t.gesture==='path'||['addAnchor','deleteAnchor','convertPoint','directSelection'].includes(id))fields.push(choice('mode','Path mode','path',['path','shape']),flag('rubberBand','Rubber band',true));
 if(t.gesture==='text')fields.push(choice('orientation','Text orientation',id.startsWith('vertical')?'vertical':'horizontal',['horizontal','vertical']),choice('antiAlias','Text anti-alias','sharp',['none','sharp','crisp','strong','smooth']));
 if(['eyedropper','colorSampler'].includes(id))fields.push(choice('sampleSize','Sample size','point',['point','3 × 3','5 × 5','11 × 11','31 × 31']),choice('sample','Sample','all layers',['current layer','all layers']));
 if(id==='zoom')fields.push(flag('scrubby','Scrubby zoom',true));
 return fields;
}
export const adjustmentKinds=['Exposure','Brightness','Contrast','Levels','Curves','Saturation','Hue / saturation','White balance','Black & white','Color balance','Vibrance','Channel mixer','Gradient map','Photo filter','Selective color','Color lookup','Invert','Posterize','Threshold','Shadows / highlights','Gaussian blur','Sharpen','Local contrast','RAW develop'];
const adjustmentWorkflows={'RAW develop':'RAW develop','White balance':'White balance','Shadows / highlights':'Shadows / highlights','Gaussian blur':'Gaussian blur','Sharpen':'Unsharp mask','Local contrast':'Local contrast'};
export function adjustmentWorkflow(kind){return Object.hasOwn(adjustmentWorkflows,kind)?adjustmentWorkflows[kind]:null;}
export const filterFamilies={
 Tone:['White balance','Local contrast','Shadows / highlights'],
 Blur:['Gaussian blur','Motion blur','Radial blur','Surface blur','Lens blur','Average'],
 Sharpen:['Unsharp mask','Smart sharpen','High pass'],
 Noise:['Add noise','Reduce noise','Dust and scratches','Median'],
 Distort:['Liquify','Lens correction','Perspective warp','Displace','Ripple','Wave','Twirl'],
 Texture:['Emboss','Find edges','Oil paint','Mosaic','Halftone'],
};
export const workflowFields={
 'White balance':[number('temperature','Temperature adjustment',0,-100,100),number('tint','Tint adjustment',0,-100,100),flag('useSelection','Use selection as filter mask')],
 'Local contrast':[number('amount','Clarity',0,-100,100),flag('useSelection','Use selection as filter mask')],
 'Shadows / highlights':[number('shadows','Shadows amount',35,0,100),number('highlights','Highlights amount',0,0,100),number('radius','Tonal radius',30,0,250),flag('useSelection','Use selection as filter mask')],

 'Image size and resampling':[number('width','Output pixel width',500,1,120000),number('height','Output pixel height',650,1,120000),choice('method','Resampling','bicubic',['nearest','bilinear','bicubic','Lanczos','Real-ESRGAN'])],
 'Select and mask':[number('radius','Edge radius',2,0,100),number('smooth','Smooth',0,0,100),number('feather','Feather',0,0,100),number('contrast','Edge contrast',0,0,100),number('shift','Shift edge',0,-100,100),flag('decontaminate','Decontaminate colors'),choice('output','Output','layer mask',['selection','layer mask','new layer with mask'])],
 'Color range':[choice('sample','Sampled range','sampled colors',['sampled colors','reds','greens','blues','highlights','midtones','shadows']),number('fuzziness','Fuzziness',40,0,200),flag('invert','Invert selection')],
 'RAW develop':[number('exposure','Develop exposure',0,-5,5),number('temperature','Temperature',5500,2000,50000),number('tint','Tint',0,-150,150),number('highlights','Highlights',0,-100,100),number('shadows','Shadows',0,-100,100),number('whites','Whites',0,-100,100),number('blacks','Blacks',0,-100,100),choice('demosaic','Demosaic','RCD',['RCD','AMaZE','AHD']),choice('lens','Lens corrections','embedded profile',['embedded profile','manual','none']),number('denoise','Luminance denoise',0,0,100),
  ...['contrast','texture','clarity','dehaze','vibrance','saturation'].map(id=>number(id,'Develop '+id,0,-100,100)),
  ...[['curveHighlights','Curve highlights'],['curveLights','Curve lights'],['curveDarks','Curve darks'],['curveShadows','Curve shadows']].map(([id,label])=>number(id,label,0,-100,100)),
  number('sharpenAmount','Develop sharpening',0,0,150),number('sharpenRadius','Sharpening radius',1,.5,3),number('sharpenDetail','Sharpening detail',25,0,100),number('sharpenMasking','Sharpening masking',0,0,100),
  number('noiseLuminanceDetail','Luminance detail',50,0,100),number('noiseColor','Color denoise',0,0,100),number('noiseColorDetail','Color detail',50,0,100),
  number('grainAmount','Grain amount',0,0,100),number('grainSize','Grain size',25,0,100),number('grainRoughness','Grain roughness',50,0,100),
  number('vignetteAmount','Post-crop vignette',0,-100,100),number('vignetteMidpoint','Post-crop midpoint',50,0,100),number('vignetteRoundness','Post-crop roundness',0,-100,100),number('vignetteFeather','Post-crop feather',50,0,100),number('vignetteHighlights','Protect highlights',0,0,100),choice('vignetteStyle','Vignette style','highlightPriority',['highlightPriority','colorPriority','paintOverlay']),flag('useSelection','Use selection as filter mask')],
 'Layer styles':layerStyleFields(),
 'Transform and warp':[choice('transform','Transform','free transform',['free transform','perspective','distort','warp','puppet warp']),choice('interpolation','Interpolation','bicubic',['nearest','bilinear','bicubic']),number('angle','Rotation',0,-180,180),number('scaleX','Horizontal scale (%)',100,.1,1000),number('scaleY','Vertical scale (%)',100,.1,1000),number('dx','Horizontal movement',0,-100000,100000),number('dy','Vertical movement',0,-100000,100000),flag('flipX','Flip horizontally'),flag('flipY','Flip vertically'),choice('reference','Transform origin','center',['center','top left','top','top right','left','right','bottom left','bottom','bottom right']),number('perspectiveX','Horizontal perspective (%)',0,-80,80),number('perspectiveY','Vertical perspective (%)',0,-80,80),...[[ 'tlX','Top left X (%)',0],['tlY','Top left Y (%)',0],['trX','Top right X (%)',100],['trY','Top right Y (%)',0],['brX','Bottom right X (%)',100],['brY','Bottom right Y (%)',100],['blX','Bottom left X (%)',0],['blY','Bottom left Y (%)',100]].map(([id,label,value])=>number(id,label,value,-1000,1000)),choice('warpStyle','Warp style','arc',warpStyles),number('bend','Warp bend',0,-100,100),number('hDistort','Horizontal warp distortion',0,-100,100),number('vDistort','Vertical warp distortion',0,-100,100),flag('vertical','Vertical warp'),number('cylinderTopDepth','Cylinder top depth (%)',25,1,100),number('cylinderBottomDepth','Cylinder bottom depth (%)',25,1,100),number('cylinderWrap','Cylinder wrap (%)',50,0,100),choice('puppetMode','Puppet mode','normal',['rigid','normal','distort']),choice('puppetDensity','Mesh density','normal',['fewer','normal','more']),number('puppetExpansion','Mesh expansion (px)',2,-200,200),flag('preserve','Preserve original',true)],
 'Image color and depth':[choice('model','Color model','RGB',['RGB','Grayscale','CMYK','Lab']),choice('depth','Bit depth','32-bit float',['8-bit','16-bit','32-bit float']),choice('profile','Working profile','sRGB',['sRGB','Display P3','Adobe RGB','ProPhoto RGB','custom ICC']),choice('intent','Rendering intent','relative colorimetric',['perceptual','relative colorimetric','saturation','absolute colorimetric']),flag('bpc','Black point compensation',true),flag('proof','Soft proof (coated CMYK)')],
 'Smart object':[choice('action','Smart object action','edit contents',['edit contents','replace contents','convert to smart object','new smart object via copy','reset transforms','embed contents','relink local source','refresh local source']),flag('linked','Link to local source')],
};

export function filterFields(name){if(['White balance','Local contrast','Shadows / highlights'].includes(name))return workflowFields[name];
 const amount=number('amount','Amount',50,0,500),radius=number('radius','Radius',4,.1,1000),angle=number('angle','Angle',0,-180,180);
 const byName={
 'Gaussian blur':[radius], 'Motion blur':[angle,number('distance','Distance',20,1,2000)], 'Radial blur':[amount,choice('method','Method','spin',['spin','zoom']),choice('quality','Quality','best',['draft','good','best'])], 'Surface blur':[radius,number('threshold','Threshold',15,0,255)], 'Lens blur':[number('radius','Radius',4,0,100),choice('iris','Iris','hexagon',['triangle','square','pentagon','hexagon','heptagon','octagon']),number('curvature','Blade curvature',0,0,100),number('rotation','Iris rotation',0,0,360),number('brightness','Highlight brightness',0,0,100),number('threshold','Highlight threshold',255,0,255),number('noise','Noise amount',0,0,100),choice('distribution','Noise distribution','uniform',['uniform','gaussian']),flag('monochromatic','Monochromatic noise'),choice('depth','Depth source','none',['none','transparency','channel','layerMask']),number('focal','Focal distance',0,0,255),flag('invert','Invert depth')],Average:[],
 'Unsharp mask':[amount,radius,number('threshold','Threshold',0,0,255)], 'Smart sharpen':[number('amount','Amount',50,1,500),number('radius','Radius',4,.1,64),number('reduceNoise','Reduce noise',10,0,100),choice('remove','Remove blur','gaussian blur',['gaussian blur','lens blur','lens deblur','motion deblur']),number('iterations','Restoration iterations',12,1,32),number('damping','Iteration damping (%)',0,0,100),number('deblurAngle','Blur direction',0,-180,180)], 'High pass':[radius],
 'Add noise':[amount,choice('distribution','Distribution','gaussian',['uniform','gaussian']),flag('monochromatic','Monochromatic')], 'Reduce noise':[number('strength','Strength',5,0,10),number('details','Preserve details',50,0,100),number('colorNoise','Reduce color noise',25,0,100)], 'Dust and scratches':[radius,number('threshold','Threshold',0,0,255)],Median:[radius],
 Liquify:[number('size','Brush size',100,1,2000),number('pressure','Brush pressure',50,0,100),number('density','Brush density',50,0,100),number('rate','Brush rate',80,0,100),choice('mode','Liquify tool','forward warp',['forward warp','reconstruct','smooth','twirl','counterclockwise twirl','pucker','bloat','push left','freeze mask','thaw mask'])],
 'Lens correction':[number('distortion','Remove distortion',0,-100,100),number('redCyan','Red / cyan fringe',0,-100,100),number('blueYellow','Blue / yellow fringe',0,-100,100),number('vignette','Vignette',0,-100,100),number('midpoint','Vignette midpoint',50,0,100),number('vertical','Vertical perspective',0,-100,100),number('horizontal','Horizontal perspective',0,-100,100),number('angle','Correction rotation',0,-180,180),number('scale','Manual scale (%)',100,50,150),flag('autoScale','Auto scale to remove empty edges'),choice('edge','Empty edges','transparency',['transparency','edgeExtension','black','white'])],
 'Perspective warp':[choice('interpolation','Interpolation','bicubic',['nearest','bilinear','bicubic']),choice('straighten','Straighten','none',['none','horizontal','vertical','auto'])],Displace:[number('horizontal','Horizontal scale',10,-999,999),number('vertical','Vertical scale',10,-999,999),choice('fit','Map fit','stretch',['stretch','tile']),choice('edges','Edges','repeat',['repeat','wrap'])],Ripple:[amount,choice('size','Ripple size','medium',['small','medium','large'])],Wave:[number('generators','Generators',5,1,999),number('wavelength','Wavelength',120,1,999),number('amplitude','Amplitude',35,1,999),choice('type','Wave type','sine',['sine','triangle','square'])],Twirl:[angle],
 Emboss:[angle,number('height','Height',3,1,100),amount],'Find edges':[], 'Oil paint':[number('stylization','Stylization',5,.1,10),number('cleanliness','Cleanliness',5,.1,10),number('scale','Scale',1,.1,10),flag('lighting','Lighting',true)],Mosaic:[number('cell','Cell size',12,2,200)],Halftone:[number('radius','Pattern size',4,1,12),number('contrast','Pattern contrast',5,0,50),choice('pattern','Pattern','dot',['dot','line','circle']),{id:'foreground',label:'Pattern foreground',type:'color',value:'#000000'},{id:'background',label:'Pattern background',type:'color',value:'#ffffff'}],
 };
 return [...(byName[name]||[amount,radius]),flag('useSelection','Use selection as filter mask',false)];
}
export function adjustmentFields(kind){
 const signed=(id,label)=>number(id,label,0,-100,100);
 return ({
 'Hue / saturation':[number('lightness','HSL lightness',0,-100,100),flag('colorize','Colorize')],
 Levels:[number('outBlack','Output black point',0,0,255),number('outWhite','Output white point',255,0,255)],
 Exposure:[number('offset','Exposure offset',0,-.5,.5),number('gamma','Exposure gamma',1,.01,9.99)],
 'Channel mixer':[choice('output','Output channel','red',['red','green','blue']),number('red','Red contribution',100,-200,200),number('green','Green contribution',0,-200,200),number('blue','Blue contribution',0,-200,200),signed('constant','Constant'),flag('monochrome','Monochrome')],
 'Gradient map':[choice('gradient','Gradient preset','black to white',['black to white','warm sunset','cool shadows','custom']),flag('reverse','Reverse'),flag('dither','Dither',true)],
 'Photo filter':[choice('filter','Warming or cooling','warming',['warming','cooling','sepia','custom']),number('density','Density',25,0,100),flag('luminance','Preserve luminosity',true)],
 'Selective color':[choice('colors','Colors','reds',['reds','yellows','greens','cyans','blues','magentas','whites','neutrals','blacks']),signed('cyan','Cyan'),signed('magenta','Magenta'),signed('yellow','Yellow'),signed('black','Black'),choice('method','Method','relative',['relative','absolute'])],
 'Color lookup':[choice('lut','Lookup table','neutral',['neutral','warm film','cool film','high contrast','custom local file']),number('intensity','LUT intensity',100,0,100),choice('interpolation','LUT interpolation','trilinear',['trilinear','tetrahedral']),flag('dither','LUT dither')],
 'Black & white':Object.entries({Red:40,Yellow:60,Green:40,Cyan:60,Blue:20,Magenta:80}).map(([label,value])=>number(label.toLowerCase(),label,value,-200,300)),
 'Color balance':[choice('range','Tone range','midtones',['shadows','midtones','highlights']),signed('cyanRed','Cyan / red'),signed('magentaGreen','Magenta / green'),signed('yellowBlue','Yellow / blue'),flag('luminance','Preserve luminosity',true)],
 Posterize:[number('levels','Levels',4,2,255)],Threshold:[number('threshold','Threshold',128,1,255)],
 'Shadows / highlights':[number('shadows','Shadows amount',35,0,100),number('highlights','Highlights amount',0,0,100),number('radius','Tonal radius',30,0,250)],
 'RAW develop':workflowFields['RAW develop'],
 })[kind]||[];
}
