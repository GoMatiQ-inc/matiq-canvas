const limits={brightness:[-1,1],contrast:[-1,1],saturation:[-1,1],hue:[-1,1],blur:[0,.25],vignette:[0,1],grayscale:[0,1],sepia:[0,1]};
export function validateDesignFilters(filters){
 if(!Array.isArray(filters)||filters.length>32)throw Error('Keep at most 32 native design image filters.');
 for(const f of filters){const range=limits[f?.type];if(!range||!Number.isFinite(f.value)||f.value<range[0]||f.value>range[1]||['grayscale','sepia'].includes(f?.type)&&![0,1].includes(f.value))throw Error('Restore a supported design filter and its bounded numeric amount.');}
}
export function designImageFilters(filters){
 const result=filters.map(f=>{const entry={Brightness:['brightness','brightness'],Contrast:['contrast','contrast'],Saturation:['saturation','saturation'],HueRotation:['hue','rotation'],Blur:['blur','blur'],Vignette:['vignette','amount'],Grayscale:['grayscale'],Sepia:['sepia']}[f.type];if(!entry||f.type==='Grayscale'&&f.mode!=='average')throw Error('Restore a connected native design image filter.');return {type:entry[0],value:entry[1]?f[entry[1]]:1};});
 validateDesignFilters(result);return result;
}
