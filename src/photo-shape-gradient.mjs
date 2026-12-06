const keys=['stops','opacityStops','midpoints','style','angle','scale','offset','reverse','dither','align'];
const finite=(n,min,max,label)=>{if(typeof n!=='number'||!Number.isFinite(n)||n<min||n>max)throw Error('Set shape gradient '+label+' between '+min+' and '+max+'.');};
export function shapeGradient(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(key=>!keys.includes(key)))throw Error('Choose supported shape gradient fields.');
 const g=structuredClone(value),list=(values,min,max,label)=>{if(!Array.isArray(values)||values.length<min||values.length>max)throw Error('Use '+min+' to '+max+' shape gradient '+label+'.');};
 list(g.stops,2,1024,'color stops');let previous=-1;
 for(const stop of g.stops){if(!Array.isArray(stop)||stop.length!==2||typeof stop[1]!=='string'||!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(stop[1]))throw Error('Give each shape gradient stop a position and hexadecimal color.');finite(stop[0],0,1,'stop position');if(stop[0]<previous)throw Error('Keep shape gradient color stops in position order.');previous=stop[0];}
 list(g.opacityStops,0,1024,'opacity stops');if(g.opacityStops.length===1)throw Error('Use zero or at least two shape gradient opacity stops.');previous=-1;
 for(const stop of g.opacityStops){if(!Array.isArray(stop)||stop.length!==2)throw Error('Give each shape opacity stop a position and opacity.');finite(stop[0],0,1,'opacity position');finite(stop[1],0,100,'opacity');if(stop[0]<previous)throw Error('Keep shape gradient opacity stops in position order.');previous=stop[0];}
 list(g.midpoints,0,1023,'midpoints');if(g.midpoints.length&&g.midpoints.length!==g.stops.length-1)throw Error('Set one midpoint per adjacent color pair, or clear midpoints for defaults.');for(const n of g.midpoints)finite(n,.05,.95,'midpoint');
 if(!['linear','radial','angle','reflected','diamond'].includes(g.style))throw Error('Choose a listed shape gradient style.');finite(g.angle,-360,360,'angle');finite(g.scale,1,1000,'scale');
 if(!Array.isArray(g.offset)||g.offset.length!==2)throw Error('Set shape gradient offset as X and Y percentages.');for(const n of g.offset)finite(n,-1000,1000,'offset');
 for(const key of ['reverse','dither','align'])if(typeof g[key]!=='boolean')throw Error('Choose an explicit shape gradient '+key+'.');
 return g;
}
export function shapeGradientDraft(paint){
 const g=paint?.gradient||{stops:[[0,'#243d2d'],[1,'#ffffff']]};
 return {gradientMode:'custom stops',stops:g.stops.map(([t,c])=>[t,c.slice(0,7),c.length===9?parseInt(c.slice(7),16)/255*100:100]),opacityStops:(g.opacityStops||[]).map(([t,a])=>[t,a*100]),midpoints:(g.midpoints||[]).map(n=>n*100).join(' '),style:g.style||'linear',angle:g.angle??90,scale:g.scale??100,offsetX:(g.offset?.[0]??0)*100,offsetY:(g.offset?.[1]??0)*100,reverse:g.reverse??false,dither:g.dither??false,align:g.align??true};
}
export function shapeGradientPaint(draft){
 const stops=draft.stops.map(([t,c,a])=>{finite(a,0,100,'color opacity');if(typeof c!=='string'||!/^#[0-9a-f]{6}$/i.test(c))throw Error('Choose a hexadecimal shape gradient color.');return [t,c+(a===100?'':Math.round(a/100*255).toString(16).padStart(2,'0'))];});
 const midpoints=String(draft.midpoints).trim()?String(draft.midpoints).trim().split(/[ ,]+/).map(n=>Number(n)/100):[];
 return {gradient:shapeGradient({stops,opacityStops:draft.opacityStops,midpoints,style:draft.style,angle:draft.angle,scale:draft.scale,offset:[draft.offsetX/100,draft.offsetY/100],reverse:draft.reverse,dither:draft.dither,align:draft.align})};
}
