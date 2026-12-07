/** Identify the exact opaque backdrop and outer blend owned by analytic PDF source paints. */
export function analyticPdfSource(scene){
 if(!scene||!Array.isArray(scene.objects)||scene.objects.length<1||scene.objects.length>4||!/^#[0-9a-f]{6}ff$/i.test(scene.background||''))return;
 let priorAlpha=1;
 const index=scene.objects.length-1,node=scene.objects[index],groups=scene.groups||[],blend=n=>n.blend||'normal',owned=groups.filter(g=>g.start<=index&&index<g.end);
 if(groups.some(g=>g.styles?.length||g.backgroundFor||!['normal','multiply','screen'].includes(blend(g)))||owned.some(g=>g.start!==index||g.end!==index+1))return;
 // An inner blend cannot borrow the page backdrop through an isolating source ancestor.
 if(owned.length&&(blend(node)!=='normal'||owned.slice(0,-1).some(g=>blend(g)!=='normal'))||!['normal','multiply','screen'].includes(blend(node)))return;
 for(let i=0;i<index;i++){
  const prior=scene.objects[i],m=prior.matrix;
  if(!Number.isFinite(prior.opacity??1)||(prior.opacity??1)<0||(prior.opacity??1)>1||prior.kind!=='rect'||prior.radius||prior.stroke||prior.styles?.length||prior.clips?.length||prior.backgrounds?.length||blend(prior)!=='normal'||!/^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(prior.fill||'')||!Array.isArray(m)||m.length!==6||m.some(v=>!Number.isFinite(v))||m[1]!==0||m[2]!==0||m[0]<=0||m[3]<=0||!(prior.width>0)||!(prior.height>0))return;
  if(groups.some(g=>g.start<=i&&g.end>i&&(g.start!==i||g.end!==i+1||g.opacity!==1||blend(g)!=='normal'||g.clips?.length)))return;
  priorAlpha=Math.min(priorAlpha,(prior.opacity??1)*(prior.fill.length===9?parseInt(prior.fill.slice(-2),16)/255:1));
  const x0=m[4]-m[0]*prior.width/2,y0=m[5]-m[3]*prior.height/2,bounds=[Math.max(0,x0),Math.max(0,y0),Math.min(scene.width,x0+m[0]*prior.width),Math.min(scene.height,y0+m[3]*prior.height)];
  if(bounds.some(v=>!Number.isFinite(v)||Math.abs(v-Math.round(v))>1e-9)||bounds[2]<=bounds[0]||bounds[3]<=bounds[1])return;
 }
 return {node,index,overlap:index>0,priorAlpha};
}
