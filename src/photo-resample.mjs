// Output pixels change independently of retained source coordinates and design placement.
export function resampleSettings(settings={}){
 const {width,height,method='bicubic'}=settings;
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>4096||height>4096||width*height>16_000_000)throw Error('Choose integer output dimensions up to 4096 pixels per side and 16 megapixels.');
 const methods={nearest:'nearest',bilinear:'bilinear',bicubic:'bicubic',Lanczos:'lanczos','Real-ESRGAN':'realesrgan'};
 if(typeof method!=='string'||!Object.hasOwn(methods,method))throw Error(method==='Real-ESRGAN'?'Real-ESRGAN processing is still being integrated. Choose a connected resampler; your original remains retained.':'Choose nearest, bilinear, bicubic or Lanczos resampling.');
 if(method==='Real-ESRGAN'&&(typeof settings.modelRevision!=='string'||!/^[-a-zA-Z0-9]{1,100}$/.test(settings.modelRevision)))throw Error('Review and explicitly choose the installed Real-ESRGAN revision in Local models.');
 return {width,height,resample:methods[method],...(method==='Real-ESRGAN'?{modelRevision:settings.modelRevision}:{})};
}
export function outputResample(graph){
 let output;for(const operation of graph.operations||[])if(operation.enabled!==false&&operation.label==='Image size and resampling')output=resampleSettings(operation.settings);
 return output;
}
