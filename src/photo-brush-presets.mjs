// UI-visible defaults of the attributed, pinned native brush presets; sampled tips stay native.
const base={'Shape dynamics':false,Scattering:false,Texture:false,'Dual brush':false,'Color dynamics':false,Transfer:false,'Wet edges':false,'Build-up':false,Smoothing:false,pressure:'linear',tilt:false,rotation:false,'Size jitter':0,'Angle jitter':0,'Roundness jitter':0,'Scatter distance':0,'Hue jitter':0,'Saturation jitter':0,'Opacity jitter':0,'Flow jitter':0,'Texture depth':0,count:1};
const named={
 'Dry bristle':{native:'Dry Bristle',fields:{'Shape dynamics':true,Transfer:true,'Texture depth':100}},
 'Watercolor Wet Edges':{native:'Watercolor Wet Edges',fields:{Texture:true,'Texture depth':35,'Wet edges':true}},
 'Watercolor Wash':{native:'Watercolor Wash',fields:{Texture:true,'Texture depth':25,'Wet edges':true,'Shape dynamics':true,Transfer:true,'Flow jitter':20}},
 'Canvas Texture':{native:'Canvas Texture',fields:{Texture:true,'Texture depth':70}},
};
export const brushPresetNames=Object.freeze(['Soft round','Hard round','Pencil',...Object.keys(named)]);
export function nativeBrushPreset(name){return named[name]?.native||null;}
export function brushPresetDefaults(name){
 if(typeof name==='string'&&/^asset:[a-f0-9]{64}$/.test(name))return {...base,preset:name,asset:name.slice(6)};
 if(!brushPresetNames.includes(name))throw Error('Choose an exact listed brush preset before saving. Watercolor and Texture legacy labels need a precise choice.');
 return {...base,...(named[name]?{Smoothing:true,'Texture depth':100}:{}),...named[name]?.fields,preset:name};
}
export function brushPresetOverrides(value){
 const defaults=brushPresetDefaults(value.preset);
 return Object.fromEntries(Object.entries(value).filter(([key,v])=>key==='preset'||!Object.is(v,defaults[key])));
}
export function brushPreferencesForTool(tool,prefs){
 return ['patch','contentAwareMove','redEye','paintBucket','magicEraser'].includes(tool)?{}:structuredClone(prefs||{});
}
