export function contourCurve(value){
 if(!value||!Array.isArray(value.points)||value.points.length<2||value.points.length>16)throw Error('Keep two to sixteen custom contour points for PSD compatibility.');
 const name=value.name??'Custom';if(typeof name!=='string'||!name.trim()||name.length>80||/[\x00-\x1f]/.test(name))throw Error('Use a contour name of 1–80 visible characters.');
 const points=value.points.map(p=>{if(!Array.isArray(p)||p.length!==2||p.some(v=>!Number.isFinite(v)||v<0||v>1))throw Error('Set contour input and output between 0 and 100 percent.');return [...p];});
 if(points.some((p,i)=>i&&p[0]-points[i-1][0]<.00001))throw Error('Keep contour inputs increasing and at least 0.001 percent apart.');
 const corners=value.corners??points.map(()=>false);if(!Array.isArray(corners)||corners.length!==points.length||corners.some(v=>typeof v!=='boolean'))throw Error('Choose a smooth or corner setting for every contour point.');
 return {name:name.trim(),points,corners:[...corners]};
}
export const identityContour=()=>({name:'Custom',points:[[0,0],[1,1]],corners:[false,false]});
