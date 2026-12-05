const assert=require('node:assert/strict'),{readyNativeDesign:ready}=require('./backgrounds.cjs');
async function textEditingClipsJourney(page){
 for(const [absolute,inverted,group]of [[false,false,false],[true,false,false],[false,true,false],[true,true,true]]){
  await page.evaluate(async({absolute,inverted,group})=>{
   const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument());
   d.pages[0].objects=[{id:'clipped-entry',type:'textbox',originX:'center',originY:'center',left:130,top:70,width:220,fontFamily:'Inter',fontSize:28,fontWeight:400,text:'Canvas clipping',fill:'#102030',strokeWidth:0,canvasTextWarp:{warpStyle:'wave',bend:25},clipPath:{type:'rect',originX:'center',originY:'center',left:absolute?130:0,top:absolute?70:0,width:150,height:100,absolutePositioned:absolute,strokeWidth:0,clipPath:{type:'circle',originX:'center',originY:'center',left:absolute?130:5,top:absolute?70:0,radius:45,absolutePositioned:absolute,inverted,strokeWidth:0}}}];
   if(group){const child=d.pages[0].objects[0];child.left=0;child.top=0;d.pages[0].objects=[{id:'clip-owner',type:'group',originX:'center',originY:'center',left:130,top:70,objects:[child],clipPath:{type:'rect',originX:'center',originY:'center',left:0,top:0,width:180,height:90,strokeWidth:0}}];}
   await e.applyDocument(d,{label:'Nested editing clips'});
  },{absolute,inverted,group});await ready(page);
  await page.evaluate(()=>{const e=window.canvasDesign.engine();const c=e.activeView().canvas,find=items=>{for(const o of items){if(o.id==='clipped-entry')return o;const child=o.getObjects&&find(o.getObjects());if(child)return child;}};const o=find(c.getObjects());c.setActiveObject(o);o.enterEditing();});
  await page.waitForFunction(()=>{const s=window.canvasDesign.nativePreview();return s.phase==='ready'&&s.textEditing?.phase==='ready'&&s.textEditing.target==='clipped-entry'&&s.textEditing.token===s.textToken;});
  const proof=await page.evaluate(async()=>{
   const e=window.canvasDesign.engine(),c=e.activeView().canvas,o=c.getActiveObject(),s=window.canvasDesign.nativePreview(),g=await window.tool.request('design-text-geometry',{id:s.previewId,token:s.textToken,target:o.id}),r=c.getRetinaScaling(),v=c.viewportTransform;
   const make=()=>{const el=document.createElement('canvas');el.width=c.contextTop.canvas.width;el.height=c.contextTop.canvas.height;return el.getContext('2d');},ref=make(),mask=make(),base=v.map(x=>x*r),multiply=(a,b)=>[a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];
   o.selectAll();o.selectionColor='rgba(255,0,255,.5)';o.abortCursorAnimation();o._currentCursorOpacity=1;o.renderCursorOrSelection();
   ref.setTransform(...base);ref.fillStyle=o.selectionColor;ref.beginPath();for(const row of g.lines)for(const b of row.bands)if(b.visible){ref.moveTo(...b.path[0]);for(const p of b.path.slice(1))ref.lineTo(...p);ref.closePath();}ref.fill('nonzero');
   const root=o.clipPath,inner=root.clipPath,rootMatrix=root.absolutePositioned?root.calcOwnMatrix():multiply(o.calcTransformMatrix(),root.calcOwnMatrix()),innerMatrix=inner.absolutePositioned?inner.calcOwnMatrix():multiply(rootMatrix,inner.calcOwnMatrix());
   mask.setTransform(...multiply(base,rootMatrix));mask.fillRect(-root.width/2,-root.height/2,root.width,root.height);const circle=make();circle.setTransform(...multiply(base,innerMatrix));circle.beginPath();circle.arc(0,0,inner.radius,0,Math.PI*2);circle.fill();mask.setTransform(1,0,0,1,0,0);mask.globalCompositeOperation=inner.inverted?'destination-out':'destination-in';mask.drawImage(circle.canvas,0,0);ref.setTransform(1,0,0,1,0,0);ref.globalCompositeOperation='destination-in';ref.drawImage(mask.canvas,0,0);for(let owner=o.parent;owner;owner=owner.parent){if(!owner.clipPath)continue;const other=make(),clip=owner.clipPath,matrix=clip.absolutePositioned?clip.calcOwnMatrix():multiply(owner.calcTransformMatrix(),clip.calcOwnMatrix());other.setTransform(...multiply(base,matrix));other.fillRect(-clip.width/2,-clip.height/2,clip.width,clip.height);ref.drawImage(other.canvas,0,0);}
   const expected=ref.getImageData(0,0,ref.canvas.width,ref.canvas.height).data,actual=c.contextTop.getImageData(0,0,ref.canvas.width,ref.canvas.height).data;let ink=0,difference=0;for(let i=3;i<expected.length;i+=4){ink+=expected[i];difference+=Math.abs(expected[i]-actual[i]);}o.exitEditing();return {ink,error:difference/ink};
  });
  assert(proof.ink>100,'Exercise visible clipped selection pixels.');assert(proof.error<.02,'Clip native editing selection through nested masks: '+JSON.stringify({absolute,inverted,group,proof}));
 }
 console.log('Nested editing clips: relative, absolute, inverted and ancestor masks match independent selection coverage.');
}
module.exports={textEditingClipsJourney};
