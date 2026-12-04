// Native previews are sRGB; the retained checkpoint still owns its working profile.
export function importedColorSettings({workingProfile,depth}){
 const profile=({'srgb':'sRGB','display-p3':'Display P3','adobe-rgb-compat':'Adobe RGB','prophoto-compat':'ProPhoto RGB'})[workingProfile]||'sRGB';
 if(depth===32&&profile==='sRGB')return null;
 return {model:'RGB',profile,depth:depth===32?'32-bit float':depth+'-bit'};
}
