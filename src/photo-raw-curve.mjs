export const rawCurveKeys=['pointCurve','pointCurveRed','pointCurveGreen','pointCurveBlue'];
export function rawCurve(value=[]){
 if(!Array.isArray(value)||value.length===1||value.length>16)throw Error('Use an empty linear RAW curve or two to sixteen points.');
 const points=value.map(p=>{if(!Array.isArray(p)||p.length!==2||[p[0],p[1]].some(v=>!Number.isFinite(v)||v<0||v>255))throw Error('Set each RAW curve input and output between 0 and 255.');return [...p];});
 if(points.some((p,i)=>i&&p[0]-points[i-1][0]<1))throw Error('Keep RAW curve inputs increasing by at least one level.');
 return points;
}
export function rawSplits(value=[25,50,75]){
 if(!Array.isArray(value)||value.length!==3||[value[0],value[1],value[2]].some((v,i)=>!Number.isFinite(v)||v<0||v>100||i&&v<=value[i-1]))throw Error('Keep the three RAW curve splits increasing between 0 and 100 percent.');
 return [...value];
}
