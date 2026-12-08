// Standard Canvas blend operations supported by the pinned native compositor.
// Keep backend validation and renderer controls on this same packaged contract.
export const designBlendModes=[
 ['source-over','normal','Normal'],['multiply','multiply','Multiply'],['screen','screen','Screen'],['overlay','overlay','Overlay'],
 ['darken','darken','Darken'],['lighten','lighten','Lighten'],['difference','difference','Difference'],['exclusion','exclusion','Exclusion'],
 ['color-dodge','colorDodge','Color dodge'],['color-burn','colorBurn','Color burn'],['hard-light','hardLight','Hard light'],['soft-light','softLight','Soft light'],
 ['hue','hue','Hue'],['saturation','saturation','Saturation'],['color','color','Color'],['luminosity','luminosity','Luminosity']
];
export const designBlendNative=Object.fromEntries(designBlendModes.map(([canvas,native])=>[canvas,native]));
export const nativeDesignBlendModes=designBlendModes.map(([,native])=>native);
