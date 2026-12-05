const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{decode}=require('fast-png'),{readyNativeDesign:ready}=require('./backgrounds.cjs');
async function pathAffinityJourney(page,{folder,navigation=page}){
 await page.evaluate(()=>window.canvasDesign.create('Path caret proof',360,220));await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Path caret proof'&&window.canvasDesign.engine()?.activeView());await navigation.getByRole('button',{name:'Editor',exact:true}).click();
 let saved;
 for(const flip of [false,true]){
  await page.evaluate(async flip=>{const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument());d.pages[0].objects=[{id:'flow-entry',type:'i-text',originX:'center',originY:'center',left:180,top:100,text:'AVATAR fi Canvas',fontFamily:'Inter',fontSize:24,fontWeight:400,fill:'#102030',strokeWidth:0,pathSide:flip?'right':'left',pathAlign:'baseline',pathStartOffset:0,path:{type:'path',path:[['M',0,0],['L',90,0],['M',160,80],['L',300,80]],fill:null,strokeWidth:0}}];await e.applyDocument(d,{label:'Disconnected path caret affinity'});},flip);await ready(page);
  await page.evaluate(()=>{const e=window.canvasDesign.engine();e.arrange.selectLayer('flow-entry');e.activeView().canvas.getActiveObject().enterEditing();});
  await page.waitForFunction(()=>{const s=window.canvasDesign.nativePreview();return s.phase==='ready'&&s.textEditing?.phase==='ready'&&s.textEditing.target==='flow-entry'&&s.textEditing.token===s.textToken;});
  const chosen=await page.evaluate(async()=>{
   const e=window.canvasDesign.engine(),c=e.activeView().canvas,o=c.getActiveObject(),s=window.canvasDesign.nativePreview(),g=await window.tool.request('design-text-geometry',{id:s.previewId,token:s.textToken,target:o.id}),stops=[];
   for(const [source,row]of g.lines.entries()){const visible=new Set(row.bands.filter(b=>b.visible).flatMap(b=>[b.start,b.end]));for(const caret of row.carets)if(visible.has(caret.index))stops.push({...caret,source});}
   const last=stops.find(k=>k.source>0&&k.index>0&&k.index<o.text.length&&stops.some(first=>first.source===0&&first.index===k.index&&Math.hypot(first.path[0][0]-k.path[0][0],first.path[0][1]-k.path[0][1])>20));
   if(!last)throw Error('Exercise one character boundary on two disconnected native subpaths.');
   const p=last.path[Math.floor(last.path.length/2)],v=c.viewportTransform,b=c.upperCanvasEl.getBoundingClientRect();o.selectionStart=o.selectionEnd=0;o._updateTextarea();
   return {...last,x:b.left+(v[0]*p[0]+v[2]*p[1]+v[4])*b.width/c.getWidth(),y:b.top+(v[1]*p[0]+v[3]*p[1]+v[5])*b.height/c.getHeight()};
  });
  await page.mouse.click(chosen.x,chosen.y);
  const proof=await page.evaluate(chosen=>{
   const c=window.canvasDesign.engine().activeView().canvas,o=c.getActiveObject();o.abortCursorAnimation();o._currentCursorOpacity=1;o.renderCursorOrSelection();o.updateTextareaPosition();
   const el=document.createElement('canvas');el.width=c.contextTop.canvas.width;el.height=c.contextTop.canvas.height;const ctx=el.getContext('2d'),r=c.getRetinaScaling(),v=c.viewportTransform;ctx.setTransform(...v.map(n=>n*r));ctx.strokeStyle=o.cursorColor||'#111111';ctx.lineWidth=o.cursorWidth/Math.hypot(v[0],v[1]);ctx.beginPath();ctx.moveTo(...chosen.path[0]);for(const p of chosen.path.slice(1))ctx.lineTo(...p);ctx.stroke();const a=ctx.getImageData(0,0,el.width,el.height).data,b=c.contextTop.getImageData(0,0,el.width,el.height).data;let ink=0,diff=0;for(let i=3;i<a.length;i+=4){ink+=a[i];diff+=Math.abs(a[i]-b[i]);}return {index:o.selectionStart,end:o.selectionEnd,ink,error:diff/ink};
  },chosen);
  assert.equal(proof.index,chosen.index,'Resolve the clicked path boundary to its character.');assert.equal(proof.end,chosen.index);assert(proof.ink>20);assert(proof.error<.02,'Keep the caret on the clicked native subpath: '+JSON.stringify({flip,chosen:chosen.index,proof}));
  await page.keyboard.type('Z');saved='AVATAR fi Canvas'.slice(0,chosen.index)+'Z'+'AVATAR fi Canvas'.slice(chosen.index);await page.waitForFunction(saved=>window.canvasDesign.engine().activeView().canvas.getActiveObject().text===saved,saved);await ready(page);await page.evaluate(()=>window.canvasDesign.save());await page.evaluate(()=>window.canvasDesign.engine().activeView().canvas.getActiveObject().exitEditing());await ready(page);
  const preview=decode(Buffer.from((await page.evaluate(()=>window.canvasDesign.nativePreview().source)).split(',')[1],'base64')),files=await page.evaluate(()=>window.canvasDesign.export('png'));assert.deepEqual(decode(await fs.readFile(path.join(folder,files[0].filename))).data,preview.data);
 }
 await page.reload();await navigation.getByRole('button',{name:'Editor',exact:true}).click();await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Path caret proof'&&window.canvasDesign.engine()?.activeView());await ready(page);assert.equal(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].text),saved);assert.equal(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].path.path.filter(p=>p[0]==='M').length),2);
 console.log('Path affinity UI: shared boundary on disconnected subpaths, both travel directions, actual pointer caret pixels, typing, save, PNG and reopening passed.');
}
module.exports={pathAffinityJourney};
