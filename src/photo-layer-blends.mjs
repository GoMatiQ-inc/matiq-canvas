// Photoshop layer modes provided by the pinned native compositor.
export const photoLayerBlendModes=[
 ['normal','Normal'],['dissolve','Dissolve'],['darken','Darken'],['multiply','Multiply'],
 ['colorBurn','Color burn'],['linearBurn','Linear burn'],['darkerColor','Darker color'],
 ['lighten','Lighten'],['screen','Screen'],['colorDodge','Color dodge'],['linearDodge','Linear dodge'],['lighterColor','Lighter color'],
 ['overlay','Overlay'],['softLight','Soft light'],['hardLight','Hard light'],['vividLight','Vivid light'],['linearLight','Linear light'],['pinLight','Pin light'],['hardMix','Hard mix'],
 ['difference','Difference'],['exclusion','Exclusion'],['subtract','Subtract'],['divide','Divide'],
 ['hue','Hue'],['saturation','Saturation'],['color','Color'],['luminosity','Luminosity']
];
export function photoLayerBlend(value='normal',{group=false}={}){
 if(!photoLayerBlendModes.some(([id])=>id===value)&&!(group&&value==='passThrough'))throw Error('Choose a supported layer blend mode'+(group?' or Pass Through.':'.'));
 return value;
}
export function photoLayerBlendOptions(current,{group=false}={}){
 const choices=group?[['passThrough','Pass Through'],...photoLayerBlendModes]:photoLayerBlendModes;
 return current&&!choices.some(([id])=>id===current)?[[current,current==='retained'?'Retained source mode':'Retained '+current],...choices]:choices;
}
