function nativeAdjustment(adjustment,{color:mapColor=(value=>value)}={}){
 const settings=adjustment.settings||{};
 if(typeof settings!=='object'||Array.isArray(settings))throw Error('Restore the adjustment settings before applying Photo.');
 const number=(value,fallback,low,high,label)=>{const result=value??fallback;if(!Number.isFinite(result)||result<low||result>high)throw Error('Use '+label+' between '+low+' and '+high+'.');return result;};
 const n=(key,fallback,low,high)=>number(settings[key],fallback,low,high,key);
 const choice=(key,fallback,options)=>{const result=settings[key]??fallback;if(!options.includes(result))throw Error('Choose a supported '+key+' value.');return result;};
 const flag=(key,fallback=false)=>{if(settings[key]!==undefined&&typeof settings[key]!=='boolean')throw Error('Choose an explicit '+key+' setting.');return settings[key]??fallback;};
 const color=value=>{if(typeof value!=='string'||!/^#[0-9a-f]{6}$/i.test(value))throw Error('Choose a six-digit RGB color.');return mapColor(value,adjustment.kind==='Photo filter'?'encoded':'native');};
 const value=(low,high)=>number(adjustment.value,0,low,high,adjustment.kind.toLowerCase()+' amount');
 let command,params={},opacity=number(adjustment.opacity,100,0,100,'adjustment opacity')/100;
 switch(adjustment.kind){
  case 'Exposure':command='exposure';params={exposure:value(-2000,2000)/100,offset:n('offset',0,-.5,.5),gamma:n('gamma',1,.01,9.99)};break;
  case 'Brightness':command='brightnessContrast';params={brightness:value(-150,150)};break;
  case 'Contrast':command='brightnessContrast';params={contrast:value(-50,100)};break;
  case 'Levels':{
   command='levels';const inBlack=n('black',0,0,253),inWhite=n('white',255,2,255);if(inBlack>=inWhite)throw Error('Keep the levels black point below its white point.');
   params={inBlack,inWhite,gamma:n('gamma',1,.01,9.99),outBlack:n('outBlack',0,0,255),outWhite:n('outWhite',255,0,255)};break;
  }
  case 'Curves':{
   command='curves';const curve=points=>{if(!Array.isArray(points)||points.length<2||points.length>19)throw Error('Use two to nineteen points per native curve.');const sorted=points.map(p=>[number(p.x,undefined,0,255,'curve input'),255-number(p.y,undefined,0,255,'curve output')]).sort((a,b)=>a[0]-b[0]);if(sorted.some((p,i)=>i&&p[0]<=sorted[i-1][0]))throw Error('Use distinct curve input positions.');return sorted;};
   params.points=curve(settings.points||[{x:0,y:255},{x:255,y:0}]);for(const channel of ['red','green','blue'])if(settings[channel])params[channel]=curve(settings[channel]);break;
  }
  case 'Saturation':command='hueSaturation';params={saturation:value(-100,100)};break;
  case 'Hue / saturation':command='hueSaturation';params={hue:flag('colorize')?value(0,360):value(-180,180),saturation:n('saturation',0,flag('colorize')?0:-100,100),lightness:n('lightness',0,-100,100),colorize:flag('colorize')};break;
  case 'Vibrance':command='vibrance';params={vibrance:value(-100,100)};break;
  case 'Black & white':command='blackWhite';for(const [key,fallback]of Object.entries({red:40,yellow:60,green:40,cyan:60,blue:20,magenta:80}))params[key+'s']=n(key,fallback,-200,300);break;
  case 'Color balance':command='colorBalance';params={[choice('range','midtones',['shadows','midtones','highlights'])]:[n('cyanRed',0,-100,100),n('magentaGreen',0,-100,100),n('yellowBlue',0,-100,100)],preserveLuminosity:flag('luminance',true)};break;
  case 'Channel mixer':command='channelMixer';params.monochrome=flag('monochrome');params[params.monochrome?'gray':choice('output','red',['red','green','blue'])]=[n('red',100,-200,200),n('green',0,-200,200),n('blue',0,-200,200),n('constant',0,-100,100)];break;
  case 'Gradient map':{
   command='gradientMap';const gradient=choice('gradient','black to white',['black to white','warm sunset','cool shadows','custom']);
   const presets={'black to white':[[0,'#000000'],[1,'#ffffff']],'warm sunset':[[0,'#1b1a3a'],[.5,'#ec965d'],[1,'#ffe7be']],'cool shadows':[[0,'#102d50'],[.5,'#72b9d0'],[1,'#edf6fb']]};
   const stops=gradient==='custom'?(settings.stops||[[0,'#000000'],[1,'#ffffff']]):presets[gradient];if(!Array.isArray(stops)||stops.length<2||stops.length>64)throw Error('Choose two to sixty-four custom gradient stops.');
   params={stops:stops.map(stop=>[number(stop[0],undefined,0,1,'gradient position'),color(stop[1])]).sort((a,b)=>a[0]-b[0]),reverse:flag('reverse'),dither:flag('dither',true)};break;
  }
  case 'Photo filter':command='photoFilter';params={density:n('density',25,0,100),preserveLuminosity:flag('luminance',true)};{const filter=choice('filter','warming',['warming','cooling','sepia','custom']);params.color=color(filter==='custom'?settings.color||'#ec8a00':{warming:'#ec8a00',cooling:'#006dff',sepia:'#ac7a33'}[filter]);}break;
  case 'Selective color':command='selectiveColor';params={method:choice('method','relative',['relative','absolute']),colors:choice('colors','reds',['reds','yellows','greens','cyans','blues','magentas','whites','neutrals','blacks'])};for(const key of ['cyan','magenta','yellow','black'])params[key]=n(key,0,-100,100);break;
  case 'Color lookup':if(settings.file||settings.data)throw Error('Custom LUT files require explicit local LUT import qualification; keep the source request retained.');command='colorLookup';params={lut:{neutral:'none','warm film':'warm','cool film':'cool','high contrast':'monoContrast'}[choice('lut','neutral',['neutral','warm film','cool film','high contrast'])]};opacity*=n('intensity',100,0,100)/100;break;
  case 'Invert':command='invert';break;
  case 'Posterize':command='posterize';params={levels:n('levels',4,2,255)};break;
  case 'Threshold':command='threshold';params={level:n('threshold',128,1,255)};break;
  default:throw Error('The '+adjustment.kind+' native adjustment is not qualified yet. Its settings remain retained.');
 }
 return {command:'layer.newAdjustmentLayer.'+command,params:{...params,opacity,name:adjustment.kind}};
}
module.exports={nativeAdjustment};
