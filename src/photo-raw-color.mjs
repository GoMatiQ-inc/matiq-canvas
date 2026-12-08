export const rawColorBands=['Red','Orange','Yellow','Green','Aqua','Blue','Purple','Magenta'];
export const rawGradeKeys=['gradeShadows','gradeMidtones','gradeHighlights','gradeGlobal'];
export function rawColorArray(value,length){
 if(value===undefined)return Array(length).fill(0);
 if(!Array.isArray(value)||value.length!==length||Array.from({length},(_,i)=>value[i]).some(v=>!Number.isFinite(v)||v< -100||v>100))throw Error('Use '+length+' color adjustments between -100 and 100.');
 return [...value];
}
export function rawGrade(value={}){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!['hue','sat','lum'].includes(key)))throw Error('Choose grading hue, saturation and luminance.');
 const result={hue:value.hue===undefined?0:value.hue,sat:value.sat===undefined?0:value.sat,lum:value.lum===undefined?0:value.lum};
 for(const [key,min,max]of [['hue',0,360],['sat',0,100],['lum',-100,100]])if(!Number.isFinite(result[key])||result[key]<min||result[key]>max)throw Error('Use grading '+key+' between '+min+' and '+max+'.');
 result.hue%=360;return result;
}
