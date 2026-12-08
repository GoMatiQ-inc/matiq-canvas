function perspectiveSettings(settings,{origin=[0,0]}={}){
 const planes=settings.planes;if(!Array.isArray(planes)||!planes.length||planes.length>16)throw Error('Draw 1–16 Perspective Warp planes before applying.');
 const shifted=planes.map(plane=>Object.fromEntries(['src','dst'].map(key=>{const points=plane?.[key];if(!Array.isArray(points)||points.length!==4)throw Error('Keep four source and destination corners for each Perspective Warp plane.');return [key,points.map(p=>{if(!Array.isArray(p)||p.length!==2||p.some(v=>typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1048574))throw Error('Keep finite Perspective Warp corners within ±1048574 pixels.');return p.map((v,i)=>v-origin[i]);})];})));
 const interpolation=settings.interpolation??'bicubic';if(!['nearest','bilinear','bicubic'].includes(interpolation))throw Error('Choose a native Perspective Warp interpolation.');
 const straighten=settings.straighten===true?'vertical':settings.straighten===false?'none':settings.straighten??'none';if(!['none','horizontal','vertical','auto'].includes(straighten))throw Error('Choose a supported Perspective Warp straighten mode.');
 return {planes:shifted,interpolation,...(straighten!=='none'?{straighten}:{})};
}
module.exports={perspectiveSettings};
