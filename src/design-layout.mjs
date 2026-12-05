// Operate on the editor's serialized document so resize and flow are one undoable change.
export function flowGroup(group){
 const layout=group.canvasLayout;if(!layout||layout.direction==='none'||!group.objects?.length)return;
 const horizontal=layout.direction==='row',main=horizontal?'width':'height',cross=horizontal?'height':'width',axis=horizontal?'left':'top',other=horizontal?'top':'left',gap=layout.gap??16,padding=layout.padding??20;
 const size=(n,key)=>(n[key]||0)*(n[key==='width'?'scaleX':'scaleY']??1),extent=group.objects.reduce((sum,n)=>sum+size(n,main),0)+gap*(group.objects.length-1)+padding*2,span=Math.max(...group.objects.map(n=>size(n,cross)))+padding*2;
 group[main]=extent;group[cross]=span;let cursor=-extent/2+padding;
 for(const n of group.objects){const length=size(n,main),breadth=size(n,cross);n[axis]=cursor+(n[horizontal?'originX':'originY']==='center'?length/2:0);n[other]=-span/2+padding+(layout.align==='center'?(span-padding*2-breadth)/2:layout.align==='end'?span-padding*2-breadth:0)+(n[horizontal?'originY':'originX']==='center'?breadth/2:0);cursor+=length+gap;}
}
export function applyResizeConstraints(before,resized){
 const next=structuredClone(resized);
 for(const [index,page]of next.pages.entries()){const old=before.pages[index],oldW=old.width||before.width,oldH=old.height||before.height,width=page.width||next.width,height=page.height||next.height;
  for(const n of page.objects){const original=old.objects.find(o=>o.id===n.id),c=original?.canvasConstraints;if(c){for(const [axis,position,extent,scale,delta]of [['horizontal','left','width','scaleX',width-oldW],['vertical','top','height','scaleY',height-oldH]]){const mode=c[axis]||'scale';if(mode==='scale')continue;n[position]=original[position]||0;n[extent]=original[extent];n[scale]=original[scale]??1;if(['right','bottom'].includes(mode))n[position]+=delta;if(mode==='center')n[position]+=delta/2;if(mode==='stretch')n[extent]=Math.max(1,(original[extent]||1)+delta/n[scale]);}}
   flowGroup(n);
  }
 }return next;
}
export function preserveOverrides(base,current,next){
 const result=structuredClone(next);
 for(const key of new Set([...Object.keys(base||{}),...Object.keys(current||{})])){if(['id','objects','canvasComponent'].includes(key))continue;if(JSON.stringify(current?.[key])!==JSON.stringify(base?.[key])){if(current?.[key]===undefined)delete result[key];else result[key]=structuredClone(current[key]);}}
 if(current?.objects&&base?.objects&&result.objects)result.objects=result.objects.map((n,i)=>current.objects[i]&&base.objects[i]?preserveOverrides(base.objects[i],current.objects[i],n):n);
 return result;
}
