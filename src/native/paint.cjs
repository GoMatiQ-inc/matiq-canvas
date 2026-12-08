const {historyMaskLayerKey}=require('../photo-history-mask.mjs');
const {brushPresetNames,nativeBrushPreset,brushPresetOverrides}=require('../photo-brush-presets.mjs');
const {patternTile}=require('./pattern-tile.cjs');
const {componentIndex,componentPaintTools}=require('../photo-channels.mjs');
const {blendModes,maskPaintTools}=require('../photo-tools.mjs');
const {nativeColor}=require('./color.cjs');
function number(value,fallback,min,max,label){const v=value??fallback;if(!Number.isFinite(v)||v<min||v>max)throw Error('Use '+label+' between '+min+' and '+max+'.');return v;}
function bucketSettings(s={}){
 const n=(key,fallback,min,max)=>number(s[key],fallback,min,max,'bucket '+key),flag=(key,fallback)=>{if(s[key]!==undefined&&typeof s[key]!=='boolean')throw Error('Choose an explicit bucket '+key+' setting.');return s[key]??fallback;};
 const contents=s.contents??'foreground',mode=s.mode??'normal',pattern={checker:'Checkerboard',stripes:'Diagonal Lines',dots:'Dots',custom:'__canvas_custom__'}[s.pattern??'checker'];if(!['foreground','pattern'].includes(contents)||typeof pattern!=='string')throw Error('Choose a listed foreground or pattern fill.');if(![...blendModes,'clear'].includes(mode))throw Error('Choose a listed bucket blend mode.');
 if(contents==='pattern'&&s.pattern==='custom')patternTile(s.patternSource);
 return {contents,pattern,mode,opacity:n('opacity',100,1,100),scale:n('scale',100,1,1000),angle:n('angle',0,-180,180),tolerance:n('tolerance',32,0,255),contiguous:flag('contiguous',true),antiAlias:flag('antiAlias',true),sampleAllLayers:flag('sampleAll',false),feather:n('feather',0,0,250)};
}
function nativeStroke(stroke,options={}){
 const component=componentIndex(stroke.component),tool=stroke.variant||stroke.tool||'brush';
 if(component!==null&&!componentPaintTools.includes(tool))throw Error('Choose Brush, Pencil, Eraser, Blur, Sharpen, Smudge, Dodge, Burn or Sponge for component painting. Select RGB composite before using this tool.');
 const operation=pixelStroke(stroke,component!==null?{...options,colors:nativeColor}:options);if(component!==null)operation.params.target={color:component};return operation;
}
function pixelStroke(stroke,{depth=32,colors=nativeColor,brushAssets,historyTarget='pixels'}={}){
 if(stroke.target!==undefined&&stroke.target!=='pixels')throw Error('Restore this pixel stroke on its pixel target; put mask strokes in their layer mask history.');
 const s=stroke.settings||{},savedBrush=stroke.brush||{},preset=savedBrush.preset||'Soft round',asset=savedBrush.asset;
 if(asset!==undefined&&(typeof asset!=='string'||!/^[a-f0-9]{64}$/.test(asset)||preset!=='asset:'+asset||!(brushAssets instanceof Map)||brushAssets.get(asset)!=='Canvas Brush '+asset))throw Error('Restore and register the exact retained PNG brush tip before painting.');
 const nativePreset=asset===undefined?nativeBrushPreset(preset):brushAssets.get(asset),b=nativePreset?brushPresetOverrides({...savedBrush,preset}):savedBrush,tool=stroke.variant||stroke.tool||'brush';
 const n=(key,fallback,min,max)=>number(s[key],fallback,min,max,key),pct=(key,fallback=0)=>n(key,fallback,0,100)/100;
 for(const key of ['Texture','Dual brush'])if(savedBrush[key]!==undefined&&typeof savedBrush[key]!=='boolean')throw Error('Choose an explicit Brush studio '+key+' setting.');
 if((savedBrush.Texture||savedBrush['Dual brush'])&&!['brush','pencil','erase','mixerBrush','colorReplacement','historyBrush','patternStamp','clone','heal'].includes(tool))throw Error('Choose a brush-driven tool for Texture or Dual brush; this native command does not consume Brush studio settings.');
 if(nativePreset&&!['brush','pencil','erase','mixerBrush','colorReplacement',...(asset===undefined?['historyBrush','patternStamp','clone','heal']:[])].includes(tool))throw Error((asset===undefined?preset:'This imported PNG tip')+' uses its retained native preset with supported brush tools. Choose a basic brush for this tool.');
 if(!Array.isArray(stroke.points)||!stroke.points.length||stroke.points.length>10000)throw Error('Keep each native stroke between one and ten thousand points.');
 if(stroke.sampleSource&&(!['clone','heal','spotHeal','remove','patch','contentAwareMove'].includes(tool)||typeof stroke.sampleSource.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(stroke.sampleSource.id)))throw Error('Choose a retained native retouch source.');
 if(['patch','contentAwareMove'].includes(tool)){
  if(stroke.points.length!==2||!stroke.selectionSource&&!stroke.coverageSource)throw Error('Select a region, then drag it from its starting point to its destination.');
  if(!stroke.sampleSource)throw Error('Capture a retained native region source before replaying this drag.');
  const first=stroke.points[0],last=stroke.points[1],offset=['x','y'].map(key=>Math.round(number(last[key],undefined,-100000,100000,'drag '+key)-number(first[key],undefined,-100000,100000,'drag '+key)));
  if(offset.every(value=>value===0))throw Error('Drag the selected region at least one pixel.');
  const sample=s.sample||'current and below';if(!['current layer','current and below','all layers'].includes(sample))throw Error('Choose a supported region sampling scope.');
  const structure=n('structure',4,1,7),color=n('color',0,0,10);if(!Number.isInteger(structure)||!Number.isInteger(color))throw Error('Use whole-number structure and color adaptation levels.');
  if(tool==='patch'){const method=s.method||'content aware',mode=s.mode||'source';if(!['normal','content aware'].includes(method)||!['source','destination'].includes(mode))throw Error('Choose a listed Patch method and mode.');if(method==='normal'&&sample!=='current layer')throw Error('Normal Patch samples the current layer. Choose Current layer or switch to Content aware.');return {command:'paint.patch',params:{offset,mode,contentAware:method==='content aware',structure,color,sampleAllLayers:sample!=='current layer',target:'pixels'}};}
  const mode=s.mode||'move';if(!['move','extend'].includes(mode))throw Error('Choose Move or Extend.');const scaleX=n('scaleX',100,-10000,10000),scaleY=n('scaleY',100,-10000,10000);if(Math.abs(scaleX)<1||Math.abs(scaleY)<1)throw Error('Use a drop width and height of at least 1%, or negative values to flip.');return {command:'paint.contentAwareMove',params:{offset,mode,structure,color,scaleX,scaleY,rotate:n('rotate',0,-360,360),sampleAllLayers:sample!=='current layer',target:'pixels'}};
 }
 if(tool==='redEye'){if(stroke.points.length!==1)throw Error('Click one pupil per retained Red Eye correction.');const p=stroke.points[0];return {command:'paint.redEye',params:{x:number(p.x,undefined,-100000,100000,'pupil X'),y:number(p.y,undefined,-100000,100000,'pupil Y'),pupilSize:n('pupilSize',50,1,100),darken:n('darken',50,0,100),target:'pixels'}};}
 if(['paintBucket','magicEraser'].includes(tool)){const options=bucketSettings(s);if(stroke.points.length!==1||s.regionPrepared!==true||!stroke.selectionSource&&!stroke.coverageSource)throw Error('Prepare the native bucket region before retaining this fill.');const point=stroke.points[0];if(tool==='magicEraser')return {command:'paint.magicEraser',backgroundColor:colors(s.backgroundColor||'#ffffff',depth),params:{x:number(point.x,undefined,-100000,100000,'eraser X'),y:number(point.y,undefined,-100000,100000,'eraser Y'),opacity:number(stroke.opacity,options.opacity,1,100,'eraser opacity'),tolerance:255,contiguous:false,antiAlias:false,sampleAllLayers:false}};return {command:'paint.bucket',params:{contents:options.contents,pattern:options.pattern,mode:options.mode,scale:options.scale,angle:options.angle,x:number(point.x,undefined,-100000,100000,'bucket X'),y:number(point.y,undefined,-100000,100000,'bucket Y'),opacity:number(stroke.opacity,options.opacity,1,100,'bucket opacity'),color:colors(stroke.color||'#243d2d',depth),target:'pixels',tolerance:255,contiguous:false,antiAlias:false,sampleAllLayers:false}};}
 const curve={linear:[[0,0],[1,1]],soft:[[0,0],[.5,.75],[1,1]],firm:[[0,0],[.5,.25],[1,1]]}[b.pressure||'linear'];if(!curve)throw Error('Choose a supported brush pressure response.');
 const points=stroke.points.map(p=>[number(p.x,undefined,-100000,100000,'stroke X'),number(p.y,undefined,-100000,100000,'stroke Y'),s.pressure?number(p.pressure,1,0,1,'pen pressure'):1,number(p.tiltX,0,-90,90,'pen tilt'),number(p.tiltY,0,-90,90,'pen tilt'),number(p.rotation,0,0,360,'pen rotation'),number(p.timeMs,0,0,1e12,'stroke time')]);
 const size=number(stroke.size,s.size??24,.5,2000,'brush size'),opacity=number(stroke.opacity,s.opacity??100,0,100,'stroke opacity')/100,color=colors(stroke.color||'#243d2d',depth);
 const jitter=key=>number(b[key],0,0,100,key)/100,dynamic=(key,control='off')=>({jitter:jitter(key),control,curve});
 if(asset===undefined&&!brushPresetNames.includes(preset))throw Error('Choose an exact listed brush preset. The retained Watercolor/Texture name needs a precise choice before Apply.');
 const requestedTip=s.tip||'round',tip=asset!==undefined&&requestedTip==='texture'?'round':requestedTip;if(!['round','square'].includes(tip))throw Error('Import and qualify the textured brush tip before native Apply.');
 if(nativePreset&&tip!=='round')throw Error('The selected preset retains its native bristle tip or texture. Choose a basic preset before replacing its tip with a square.');
 const brush={size,opacity,hardness:pct('hardness',80),flow:pct('flow',100),spacing:n('spacing',20,1,1000)/100,spacingEnabled:true,pressureSize:!!s.pressure,pressureOpacity:false,tip:tip==='square'?{sampled:{width:2,height:2,data:[1,1,1,1]}}:'round',shapeDynamics:{enabled:!!b['Shape dynamics']||!!s.pressure||!!b.tilt||!!b.rotation,size:dynamic('Size jitter',s.pressure?'penPressure':'off'),angle:dynamic('Angle jitter',b.rotation?'rotation':'off'),roundness:dynamic('Roundness jitter',b.tilt?'penTilt':'off'),brushProjection:!!b.tilt,tiltScale:b.tilt?1:0},scattering:{enabled:!!b.Scattering,scatter:dynamic('Scatter distance'),bothAxes:true,count:number(b.count,1,1,16,'scatter count')},colorDynamics:{enabled:!!b['Color dynamics'],hueJitter:jitter('Hue jitter'),saturationJitter:jitter('Saturation jitter')},transfer:{enabled:!!b.Transfer,opacity:dynamic('Opacity jitter'),flow:dynamic('Flow jitter')},wetEdges:!!b['Wet edges'],buildUp:!!b['Build-up'],smoothing:{enabled:!!b.Smoothing||!!s.smoothing,amount:pct('smoothing')},seed:0};
 // These are the pinned engine's procedural Paper texture and round secondary-tip defaults.
 if(nativePreset&&(Object.hasOwn(b,'Texture')||Object.hasOwn(b,'Texture depth')))brush.texture={...(Object.hasOwn(b,'Texture')?{enabled:b.Texture}:{}),...(Object.hasOwn(b,'Texture depth')?{depth:number(b['Texture depth'],undefined,0,100,'Texture depth')/100}:{})};
 else if(b.Texture)brush.texture={enabled:true,pattern:{procedural:{style:'paper',size:128,seed:1}},invert:false,scale:1,brightness:0,contrast:0,eachTip:false,mode:'multiply',depth:number(b['Texture depth'],0,0,100,'Texture depth')/100};
 else if(b.Texture===false)brush.texture={enabled:false};
 if(b['Dual brush'])brush.dualBrush={enabled:true,mode:'multiply',tip:'round',size:20,hardness:1,roundness:1,angle:0,spacing:.25,scatter:0,bothAxes:false,count:1,flip:false};
 else if(b['Dual brush']===false)brush.dualBrush={enabled:false};
 if(nativePreset){
  delete brush.tip;
  for(const key of ['hardness','flow','spacing'])if(!Object.hasOwn(s,key))delete brush[key];
  const recorded=keys=>keys.some(key=>Object.hasOwn(b,key));
  for(const [section,key,jitterKey]of [['shapeDynamics','size','Size jitter'],['shapeDynamics','angle','Angle jitter'],['shapeDynamics','roundness','Roundness jitter'],['scattering','scatter','Scatter distance'],['transfer','opacity','Opacity jitter'],['transfer','flow','Flow jitter']]){
   const value=brush[section]?.[key];if(!value)continue;
   if(!Object.hasOwn(b,jitterKey))delete value.jitter;
   if(!Object.hasOwn(b,'pressure'))delete value.curve;
   if(!(section==='shapeDynamics'&&(key==='size'&&s.pressure||key==='angle'&&b.rotation||key==='roundness'&&b.tilt)))delete value.control;
   if(!Object.keys(value).length)delete brush[section][key];
  }
  for(const [section,flag]of [['shapeDynamics','Shape dynamics'],['scattering','Scattering'],['colorDynamics','Color dynamics'],['transfer','Transfer']])if(!Object.hasOwn(b,flag)&&!(section==='shapeDynamics'&&(s.pressure||b.tilt||b.rotation)))delete brush[section].enabled;
  if(!Object.hasOwn(b,'tilt')){delete brush.shapeDynamics.brushProjection;delete brush.shapeDynamics.tiltScale;}
  delete brush.scattering.bothAxes;if(!Object.hasOwn(b,'count'))delete brush.scattering.count;
  if(!Object.hasOwn(b,'Hue jitter'))delete brush.colorDynamics.hueJitter;if(!Object.hasOwn(b,'Saturation jitter'))delete brush.colorDynamics.saturationJitter;
  if(!recorded(['Shape dynamics','Size jitter','Angle jitter','Roundness jitter','tilt','rotation','pressure'])&&!Object.hasOwn(s,'pressure'))delete brush.shapeDynamics;
  if(!recorded(['Scattering','Scatter distance','count','pressure']))delete brush.scattering;
  if(!recorded(['Color dynamics','Hue jitter','Saturation jitter']))delete brush.colorDynamics;
  if(!recorded(['Transfer','Opacity jitter','Flow jitter','pressure']))delete brush.transfer;
  if(!Object.hasOwn(b,'Wet edges'))delete brush.wetEdges;
  if(!Object.hasOwn(b,'Build-up'))delete brush.buildUp;
  if(!Object.hasOwn(b,'Smoothing'))delete brush.smoothing.enabled;
  if(!Object.hasOwn(s,'smoothing'))delete brush.smoothing.amount;
  if(!Object.keys(brush.smoothing).length)delete brush.smoothing;
  if(!Object.hasOwn(s,'pressure')){delete brush.pressureSize;delete brush.pressureOpacity;}
 }
 const params={points,size,opacity,flow:brush.flow,hardness:brush.hardness,spacing:brush.spacing,smoothing:pct('smoothing'),color,target:'pixels',seed:0,brush,...(nativePreset&&!Object.hasOwn(s,'smoothing')?{smoothing:undefined}:{}),...(nativePreset?{preset:nativePreset}:{})};
 if(['brush','pencil','erase'].includes(tool))return {command:tool==='pencil'?'paint.pencil':'paint.stroke',params:{...params,erase:tool==='erase'}};
 if(tool==='mixerBrush')return {command:'paint.mixerBrush',params:{points,size,brush,color,...(nativePreset?{preset:nativePreset}:{}),wet:n('wet',50,0,100),load:n('load',50,0,100),mix:n('mix',50,0,100),flow:n('flow',100,0,100),cleanAfterStroke:s.clean??true,seed:0}};
 if(tool==='colorReplacement'&&s.sampleAll)throw Error('Color replacement currently targets only the selected native pixel layer. Turn off Sample all layers.');
 if(tool==='colorReplacement')return {command:'paint.colorReplacement',params:{points,size,brush,color,...(nativePreset?{preset:nativePreset}:{}),tolerance:Math.max(1,n('tolerance',32,0,255)/255*100),limits:s.contiguous===false?'discontiguous':'contiguous',seed:0}};
 if(['historyBrush','artHistoryBrush'].includes(tool)){
  const ref=stroke.historySource;if(!ref||!['original','snapshot'].includes(ref.kind)||ref.kind==='snapshot'&&(typeof ref.id!=='string'||!/^[-a-zA-Z0-9_]{1,100}$/.test(ref.id)))throw Error('Choose a retained original or snapshot history source before painting.');
  const layer=ref.layer??(ref.kind==='original'?'base':null);if(historyTarget==='mask'?!historyMaskLayerKey(layer):typeof layer!=='string'||!/^(base|native:[0-9]+|pixel:[-a-zA-Z0-9_]{1,100})$/.test(layer))throw Error('Choose a pixel layer retained by this history source.');
  if(opacity===0)throw Error('History strokes require opacity above zero; disable the stroke instead.');
  if(b.tilt||b.rotation||b['Color dynamics'])throw Error('History painting does not support pen tilt/rotation or foreground color dynamics. Use pressure, shape, scatter and transfer dynamics.');
  const params={points,size,hardness:n('hardness',80,0,100),opacity:opacity*100,flow:n('flow',100,1,100),spacing:n('spacing',20,1,1000),smoothing:n('smoothing',0,0,100),target:'pixels',brush,mode:s.mode??'normal'};
  if(!blendModes.includes(params.mode))throw Error('Choose a listed history blend mode.');
  if(tool==='historyBrush')return {command:'paint.historyBrush',historySource:{...ref,layer},params,...(nativePreset?{brushState:brush,brushPreset:nativePreset}:{})};
  if(depth!==8)throw Error('Art History requires an explicit 8-bit working depth. Choose Image → Image color and depth; the original remains retained.');
  if(tip!=='round'||s.pressure||s.smoothing||Object.entries(b).some(([k,v])=>v===true||typeof v==='number'&&v!==(k==='count'?1:0)||k==='pressure'&&v!=='linear'))throw Error('Art History uses its style, size, hardness, flow and opacity instead of Brush studio dynamics. Restore those brush settings.');
  const style={'tight short':'tightShort','tight medium':'tightMedium','tight long':'tightLong','loose medium':'looseMedium','loose long':'looseLong',dab:'dab','tight curl':'tightCurl','loose curl':'looseCurl'}[s.style??'tight short'];if(typeof style!=='string'||params.mode!=='normal')throw Error('Choose a listed Art History style and Normal mode.');
  return {command:'paint.artHistoryBrush',historySource:{...ref,layer},params:{points,size,hardness:params.hardness,opacity:params.opacity,flow:params.flow,target:'pixels',mode:'normal',style,area:n('area',50,0,100),tolerance:n('tolerance',0,0,100)}};
 }
 if(tool==='backgroundEraser'){
  const sampling={'continuous':'continuous',once:'once','background swatch':'backgroundSwatch'}[s.sampling??'continuous'],limits={contiguous:'contiguous',discontiguous:'discontiguous','find edges':'findEdges'}[s.limits??'contiguous'];if(typeof sampling!=='string'||typeof limits!=='string')throw Error('Choose a listed background eraser sampling and limits option.');
  if(s.sampleAll)throw Error('Background eraser targets the selected pixel layer; choose Magic eraser to sample all layers.');
  if(s.protectForeground!==undefined&&typeof s.protectForeground!=='boolean')throw Error('Choose an explicit Protect foreground setting.');
  return {command:'paint.backgroundEraser',selectionOpacity:opacity,backgroundColor:colors(s.backgroundColor||'#ffffff',depth),params:{...params,sampling,limits,tolerance:n('tolerance',50,1,100),protectForegroundColor:s.protectForeground??false}};
 }
 if(tool==='patternStamp'){
  if(s.pattern==='custom')patternTile(s.patternSource);
  if(opacity===0)throw Error('Pattern stamps require opacity above zero. Disable the stroke instead of changing its opacity.');
  const pattern={checker:'Checkerboard',stripes:'Diagonal Lines',dots:'Dots',custom:'__canvas_custom__'}[s.pattern??'checker'],mode=s.mode??'normal',flag=(key,fallback)=>{if(s[key]!==undefined&&typeof s[key]!=='boolean')throw Error('Choose an explicit pattern '+key+' setting.');return s[key]??fallback;},aligned=flag('aligned',true),impressionist=flag('impressionist',false);
  if(typeof pattern!=='string'||![...blendModes,'behind'].includes(mode))throw Error('Choose a listed pattern and stamp blend mode.');
  if(impressionist&&mode==='behind')throw Error('Choose Normal or another blend mode for Impressionist; the native engine does not combine it with Behind.');
  if(b.tilt||b.rotation||b['Color dynamics'])throw Error('Pattern stamping does not support pen tilt/rotation or foreground color dynamics. Use pressure, shape, scatter and transfer dynamics.');
  return {command:'paint.patternStamp',brushState:brush,...(nativePreset?{brushPreset:nativePreset}:{}),params:{points,size,hardness:n('hardness',80,0,100),opacity:opacity*100,flow:n('flow',100,1,100),spacing:n('spacing',20,1,1000),smoothing:n('smoothing',0,0,100),target:'pixels',seed:0,pattern,mode,scale:n('scale',100,1,1000),angle:n('angle',0,-180,180),aligned,impressionist}};
 }
 const command={clone:'cloneStamp',heal:'healingBrush',spotHeal:'spotHealing',remove:'remove',dodge:'dodge',burn:'burn',sponge:'sponge',blur:'blur',sharpen:'sharpen',smudge:'smudge'}[tool];if(!command)throw Error('The '+tool+' native painting tool is not connected; its stroke remains retained.');
 const sampledBrush=['clone','heal'].includes(tool),pressureBrush=['blur','sharpen','smudge','dodge','burn','sponge'].includes(tool);
 if(pressureBrush&&s.pressure!==undefined&&typeof s.pressure!=='boolean')throw Error('Choose an explicit Pen pressure setting for this tool.');
 if(sampledBrush){if(b.tilt||b.rotation||b['Color dynamics'])throw Error('Clone and Healing use recorded pressure and brush coverage. Turn off pen tilt, rotation and foreground color dynamics before painting from their source.');}
 else if(Object.entries(b).some(([key,value])=>value===true&&key!=='Smoothing')||tip!=='round'||s.pressure&&!pressureBrush||b.pressure&&b.pressure!=='linear')throw Error('This retouch/tonal command requires a round brush without Brush studio dynamics. Keep its settings retained and choose the basic brush.');
 if(opacity===0)throw Error('Retouch tools require opacity above zero. Disable the stroke instead of silently changing its opacity.');
 const retouch={points,size,hardness:n('hardness',80,0,100),opacity:opacity*100,flow:n('flow',100,1,100),spacing:n('spacing',20,1,1000),smoothing:n('smoothing',0,0,100),target:'pixels'};
 if(['clone','heal'].includes(tool)){if(!stroke.source)throw Error('Alt-click a source point before native cloning or healing.');retouch.source=[number(stroke.source.x,undefined,-100000,100000,'source X'),number(stroke.source.y,undefined,-100000,100000,'source Y')];retouch.aligned=s.aligned??true;retouch.sampleLayer={'current layer':'current','current and below':'currentAndBelow','all layers':'all'}[s.sample||'current and below'];if(!retouch.sampleLayer)throw Error('Choose a supported sampling layer.');}
 if(['spotHeal','remove'].includes(tool)){retouch.sampleAllLayers=s.sample!=='current layer';if(tool==='spotHeal')retouch.type={'content aware':'contentAware',proximity:'proximityMatch',texture:'createTexture'}[s.method||'content aware'];if((s.structure??4)!==4||(s.color??0)!==0)throw Error('Structure/color adaptation is not supported by this native stroke command. Restore its default settings.');}
 if(tool==='remove'){if(s.closeLoops!==undefined&&typeof s.closeLoops!=='boolean')throw Error('Choose an explicit Remove enclosed areas loop setting.');retouch.closeLoops=s.closeLoops??true;}
 if(['dodge','burn'].includes(tool)){retouch.range=s.range||'midtones';if(!['shadows','midtones','highlights'].includes(retouch.range))throw Error('Choose a supported tonal range.');retouch.exposure=n('exposure',50,1,100);retouch.protectTones=s.protectTones??true;}
 if(tool==='sponge'){retouch.mode=s.mode||'desaturate';retouch.vibrance=s.vibrance??true;}
 if(['blur','sharpen','smudge'].includes(tool))retouch.strength=n('strength',50,1,100);
 if(tool==='smudge')retouch.fingerPainting=s.fingerPainting??false;
 return {command:'paint.'+command,params:retouch,...(sampledBrush||pressureBrush&&s.pressure?{brushState:brush,...(nativePreset?{brushPreset:nativePreset}:{})}:{})};
}
function nativeAlphaStroke(stroke,{depth=32,channel,brushAssets}={}){
 if(!Number.isSafeInteger(channel)||channel<0||stroke.component!==undefined||stroke.target!==undefined&&stroke.target!=='pixels'||!['brush','pencil','erase'].includes(stroke.variant||stroke.tool||'brush'))throw Error('Paint a saved alpha channel with Brush, Pencil or Eraser on its own channel target.');
 if(stroke.coverageColor!==undefined&&stroke.coverageColor!=='scalar')throw Error('Restore this alpha stroke with its retained scalar coverage color.');
 const operation=nativeStroke(stroke,{depth,brushAssets});if(stroke.coverageColor==='scalar')operation.params.color=nativeColor(stroke.color||'#243d2d',8);operation.params.target={channel};return operation;
}
function nativeMaskStroke(stroke,{brushAssets}={}){
 if(stroke?.component!==undefined)throw Error('Paint layer masks with their mask target; color components apply to pixels.');
 if(!stroke||!Array.isArray(stroke.points)||!stroke.points.length||stroke.points.length>10000||stroke.points.some(p=>!Number.isFinite(p.x)||!Number.isFinite(p.y)))throw Error('Retain between one and ten thousand finite mask stroke points.');
 if(stroke.target!==undefined&&stroke.target!=='mask')throw Error('Restore a mask stroke with its retained mask target.');
 const tool=stroke.variant||stroke.tool||'brush';if(stroke.target===undefined&&!['brush','pencil','erase'].includes(tool))throw Error('Restore an explicit mask target before replaying this tool. Omitted-target legacy masks retain only their original black Brush, Pencil or Eraser strokes.');
 if(stroke.target==='mask'){
 if(!maskPaintTools.includes(tool))throw Error('Use Brush, Pencil, Eraser, Blur, Sharpen, Smudge, Dodge, Burn, Pattern Stamp or History Brush on this layer mask. Sponge changes colour saturation, not grayscale mask coverage; source-dependent mask tools remain retained.');
  const operation=nativeStroke({...stroke,target:undefined},{depth:8,brushAssets,historyTarget:'mask'});
  if(tool==='patternStamp'&&['behind','hue','saturation'].includes(operation.params.mode))throw Error('Choose a scalar mask Pattern Stamp blend mode: Behind, Hue and Saturation do not change grayscale coverage.');
  if(tool==='historyBrush'&&['hue','saturation','color'].includes(operation.params.mode))throw Error('Choose a scalar mask History Brush blend mode; Hue, Saturation and Color require colour channels.');
  if(!['brush','pencil','erase'].includes(tool)){operation.brushState||=nativeStroke({...stroke,target:undefined,tool:'brush',variant:'brush'},{depth:8,brushAssets}).params.brush;if(tool==='smudge'&&stroke.settings?.fingerPainting)operation.maskForeground=nativeColor(stroke.color||'#243d2d',8);}
  operation.params.target='mask';return operation;
 }
 const settings=stroke.settings||{};return {command:'paint.stroke',params:{target:'mask',points:stroke.points.map(p=>settings.pressure?[p.x,p.y,number(p.pressure,1,0,1,'mask pressure'),number(p.tiltX,0,-90,90,'mask tilt'),number(p.tiltY,0,-90,90,'mask tilt')]:[p.x,p.y]),size:number(stroke.size,24,.5,2000,'mask brush size'),hardness:number(settings.hardness,100,0,100,'mask hardness')/100,opacity:number(stroke.opacity,100,0,100,'mask opacity')/100,flow:number(settings.flow,100,0,100,'mask flow')/100,spacing:number(settings.spacing,20,1,1000,'mask spacing')/100,color:'#000000',seed:0}};
}
module.exports={nativeStroke,nativeMaskStroke,nativeAlphaStroke,number,bucketSettings};
