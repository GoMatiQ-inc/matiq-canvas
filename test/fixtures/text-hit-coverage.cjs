const assert=require('node:assert/strict'),{decode}=require('fast-png'),{readyNativeDesign:ready}=require('./backgrounds.cjs');
async function textHitCoverageJourney(page){
 const original=await page.evaluate(()=>structuredClone(window.canvasDesign.getDocument()));
 for(const kind of ['plain-clip','warp-clip','group-clip','mixed-group']){
  const id=kind.includes('group')?'hit-group':'hit-text';
  await page.evaluate(async kind=>{
   const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument()),clip={type:'rect',originX:'left',originY:'top',left:0,top:0,width:145,height:140,absolutePositioned:true,fill:'#000000',strokeWidth:0},text={id:'hit-text',type:'i-text',originX:'center',originY:'center',left:130,top:70,text:'OOOO',fontFamily:'Inter',fontSize:58,fill:'#008000',strokeWidth:0,...(kind==='plain-clip'?{}:{canvasTextWarp:{warpStyle:'arc',bend:75}})};
   if(kind.includes('group')){text.left=0;text.top=0;d.pages[0].objects=[{id:'hit-group',type:'group',originX:'center',originY:'center',left:130,top:70,width:220,height:120,objects:[text,...(kind==='mixed-group'?[{id:'hit-sibling',type:'rect',originX:'center',originY:'center',left:90,top:25,width:22,height:20,fill:'#008000',strokeWidth:0}]:[])],...(kind==='group-clip'?{clipPath:clip}:{})}];}
   else d.pages[0].objects=[{...text,clipPath:clip}];
   d.pages[0].background={type:'solid',color:'#00000000'};await e.applyDocument(d,{label:'Native hit coverage '+kind});e.setTool('select');e.select([]);
  },kind);await ready(page);
  const frame=decode(Buffer.from((await page.evaluate(()=>window.canvasDesign.nativePreview().source)).split(',')[1],'base64'));
  const proof=await page.evaluate(({id,width,height,alpha})=>{
   const c=window.canvasDesign.engine().activeView().canvas,o=window.canvasDesign.engine().activeView().getById(id);let ink,empty,painted=0,clear=0;
   for(let y=2;y<height-2;y++)for(let x=2;x<width-2;x++){const p={x:x+.5,y:y+.5},a=alpha[y*width+x],hit=c._checkTarget(o,p);if(a>2){if(!hit)throw Error('Visible native pixel is not selectable at '+x+','+y);painted++;ink??=p;}if(!a){if(hit)throw Error('Transparent native pixel remains selectable at '+x+','+y);clear++;if(c._pointIsInObjectSelectionArea(o,p))empty??=p;}}
   const r=c.upperCanvasEl.getBoundingClientRect(),m=c.viewportTransform,screen=p=>({x:r.x+m[0]*p.x+m[2]*p.y+m[4],y:r.y+m[1]*p.x+m[3]*p.y+m[5]});
   return {painted,clear,ink:ink&&screen(ink),empty:empty&&screen(empty),emptyMarquee:empty?c.collectObjects({left:empty.x-.25,top:empty.y-.25,width:.5,height:.5}).map(o=>o.id):null};
  },{id,width:frame.width,height:frame.height,alpha:Array.from(frame.data.filter((_,i)=>i%4===3))});
  assert(proof.painted>100&&proof.clear>100);assert(proof.empty,'Exercise a transparent point inside the original logical selection area.');assert.deepEqual(proof.emptyMarquee,[]);
  await page.mouse.click(proof.empty.x,proof.empty.y);assert.equal(await page.evaluate(()=>window.canvasDesign.engine().activeView().canvas.getActiveObject()?.id),undefined,'Clicking clipped-away text or a counter must not select the original logical box.');
  await page.mouse.click(proof.ink.x,proof.ink.y);assert.equal(await page.evaluate(()=>window.canvasDesign.engine().activeView().canvas.getActiveObject()?.id),id,'Click visible native coverage through the real canvas.');
 }
 await page.evaluate(d=>window.canvasDesign.engine().applyDocument(d,{label:'Restore hit coverage fixture'}),original);await ready(page);
 console.log('Native hit coverage UI: plain/warped own clips, ancestor clips, mixed groups, glyph counters, exact alpha inclusion/exclusion, real clicks and empty marquee regions passed.');
}
module.exports={textHitCoverageJourney};
