export const photoOutputProfiles=[['srgb','sRGB'],['display-p3','Display P3'],['adobe-rgb-compat','Adobe RGB compatible'],['prophoto-compat','ProPhoto RGB compatible']];
export const photoOutputIntents=[['relative','Relative colorimetric'],['perceptual','Perceptual'],['saturation','Saturation'],['absolute','Absolute colorimetric']];
export const photoColorFormats=['psd','tiff','pcraft'];
export function photoOutputOptions(format,settings){
 if(settings===undefined)return null;
 if(!photoColorFormats.includes(format))throw Error('Use PSD, TIFF or an editable native project for explicit output profile and depth choices.');
 if(!settings||typeof settings!=='object'||Array.isArray(settings)||Object.keys(settings).some(key=>!['profile','depth','intent','bpc'].includes(key)))throw Error('Choose explicit output profile, depth, intent and black point compensation values.');
 const value={profile:'srgb',depth:'preserve',intent:'relative',bpc:true,...settings};
 if(!photoOutputProfiles.some(([id])=>id===value.profile))throw Error('Choose a bundled RGB output profile.');
 if(!['preserve',8,16,32].includes(value.depth))throw Error('Choose the current depth or an 8, 16 or 32-bit output.');
 if(!photoOutputIntents.some(([id])=>id===value.intent))throw Error('Choose a supported output rendering intent.');
 if(typeof value.bpc!=='boolean')throw Error('Choose whether output conversion uses black point compensation.');
 return value;
}
