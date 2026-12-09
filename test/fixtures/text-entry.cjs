const {reopenEditor}=require('./reopen-editor.cjs');
const {warpClipsJourney}=require('./warp-clips.cjs');
const {emptyVectorJourney}=require('./empty-vector.cjs');
const {warpGradientsJourney}=require('./warp-gradients.cjs');
const {warpPdfJourney}=require('./warp-pdf.cjs');
const {patternVectorJourney}=require('./pattern-vector.cjs');
const {warpVectorJourney}=require('./warp-vector.cjs');
const {textHitCoverageJourney}=require('./text-hit-coverage.cjs');
const {warpRasterJourney}=require('./warp-raster.cjs');
const {pathAffinityJourney}=require('./path-affinity.cjs');
const {textEditingClipsJourney}=require('./text-editing-clips.cjs');
const {warpEditingJourney,enterNativeTextAtPixel,assertNativeEditingPixels}=require('./warp-editing.cjs');
const assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),{decode}=require('fast-png'),{readyNativeDesign:ready}=require('./backgrounds.cjs');
async function startTextEntryDesign(page,navigation){
 await page.evaluate(async()=>{await window.canvasDesktop.photo.save();await window.canvasDesign.create('Text entry proof',260,140);});await page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Text entry proof'&&window.canvasDesign.engine()?.activeView());await navigation.getByRole('button',{name:'Editor',exact:true}).click();
}
async function textEntryJourney(page,{folder,navigation=page,chooseFile,nativeTransport,part}){
 await startTextEntryDesign(page,navigation);
 if (part === 'geometry' || part === 'linked-and-print') {
  await warpVectorJourney(page,{folder,chooseFile,nativeTransport,navigation,defaultGroup:part});
  return;
 }
 if (part !== 'editing') {
 if(process.env.CANVAS_UI_VECTOR_CLIPS_ONLY==='1'){await warpClipsJourney(page,{folder,navigation,maskWarpOnly:process.env.CANVAS_UI_MASK_WARP_ONLY==='1',decorationsOnly:process.env.CANVAS_UI_DECORATED_MASKS_ONLY==='1',imageOnly:process.env.CANVAS_UI_IMAGE_VECTOR_MASKS_ONLY==='1'});return;}
 if(process.env.CANVAS_UI_EMPTY_VECTOR_ONLY==='1'){await emptyVectorJourney(page,{folder,navigation});return;}
 if(process.env.CANVAS_UI_GRADIENT_ONLY==='1'){await warpGradientsJourney(page,{folder});return;}
 if(process.env.CANVAS_UI_PDF_ONLY==='1'){await warpPdfJourney(page,{folder});return;}
 if(process.env.CANVAS_UI_PATTERN_VECTOR_ONLY==='1'){await patternVectorJourney(page,{folder,navigation,nativeTransport});return;}
 if(process.env.CANVAS_UI_VECTOR_ONLY==='1'){await warpVectorJourney(page,{folder,chooseFile,nativeTransport,syntheticOnly:process.env.CANVAS_UI_SYNTHETIC_VECTOR_ONLY==='1',decoratedOnly:process.env.CANVAS_UI_DECORATED_VECTOR_ONLY==='1',characterOnly:process.env.CANVAS_UI_CHARACTER_VECTOR_ONLY==='1',rangeOnly:process.env.CANVAS_UI_RANGE_VECTOR_ONLY==='1',partitionOnly:process.env.CANVAS_UI_PARTITION_VECTOR_ONLY==='1',pdfOnly:process.env.CANVAS_UI_PDF_PARTITION_ONLY==='1',rangedDecoratedOnly:process.env.CANVAS_UI_RANGED_DECORATION_VECTOR_ONLY==='1',strokePaintOnly:process.env.CANVAS_UI_CHARACTER_STROKE_VECTOR_ONLY==='1',strokeFaults:process.env.CANVAS_UI_CHARACTER_STROKE_VECTOR_ONLY==='1',dividedStrokeOnly:process.env.CANVAS_UI_DIVIDED_STROKE_VECTOR_ONLY==='1',backgroundOnly:process.env.CANVAS_UI_BACKGROUND_VECTOR_ONLY==='1',characterBackgroundOnly:process.env.CANVAS_UI_CHARACTER_BACKGROUND_VECTOR_ONLY==='1',shadowOnly:process.env.CANVAS_UI_SHADOW_VECTOR_ONLY==='1',navigation});return;}
 await warpVectorJourney(page,{folder,chooseFile,nativeTransport,navigation});
 }
 await patternVectorJourney(page,{folder,navigation,nativeTransport});
 await emptyVectorJourney(page,{folder,navigation});
 await warpClipsJourney(page,{folder,navigation});
 await warpGradientsJourney(page,{folder});
 await warpPdfJourney(page,{folder});
 await warpRasterJourney(page,{folder});
 await textHitCoverageJourney(page);
 if(process.env.CANVAS_UI_RASTER_ONLY==='1')return;
 for(const [initial,curve,composition,reenter=false,warp]of [['Placeholder',0,false],['Curved placeholder',-180,false],['A',0,false],['A',-180,true],['A',180,false,true],['Warped placeholder',0,false,false,{warpStyle:'arc',bend:45}],['A',0,true,false,{warpStyle:'wave',bend:-35}],['A',0,false,true,{warpStyle:'twist',bend:25,vertical:true}]]){
  await page.evaluate(async({initial,curve,warp})=>{const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument());d.pages[0].objects=[{id:'entry-target',type:'textbox',originX:'left',originY:'top',left:15,top:25,width:230,fontFamily:'Inter',fontSize:24,fontWeight:400,text:initial,fill:'#102030',strokeWidth:0,...(curve?{curveAmount:curve}:{}),...(warp?{canvasTextWarp:warp}:{})}];e.applyDocument(d,{label:'Immediate text input proof'});},{initial,curve,warp});await page.waitForFunction(({initial,curve})=>{const t=window.canvasDesign.engine().activeView()?.getById('entry-target');return t?.text===initial&&(t.curveAmount||0)===curve&&!t.isEditing;},{initial,curve});await ready(page);
  if(curve&&initial.length>1){const frame=decode(Buffer.from((await page.evaluate(()=>window.canvasDesign.nativePreview().source)).split(',')[1],'base64'));await enterNativeTextAtPixel(page,'entry-target',frame);await assertNativeEditingPixels(page,'entry-target');await page.evaluate(()=>window.canvasDesign.engine().activeView().canvas.getActiveObject().exitEditing());await ready(page);}
  const before=await page.evaluate(()=>window.canvasDesign.nativePreview().revision),savedWarp=await page.evaluate(()=>JSON.stringify(window.canvasDesign.getDocument().pages[0].objects[0].canvasTextWarp||null));
  await page.evaluate(({composition,reenter})=>{const e=window.canvasDesign.engine();e.arrange.selectLayer('entry-target');const t=e.activeView().canvas.getActiveObject();t.enterEditing();if(reenter){t.exitEditing();t.enterEditing();}t.selectAll();const input=t.hiddenTextarea;if(composition){t.selectionStart=t.selectionEnd=1;input.setSelectionRange(1,1);input.dispatchEvent(new CompositionEvent('compositionstart',{data:'',bubbles:true}));}else{input.value='A';input.setSelectionRange(1,1);input.dispatchEvent(new InputEvent('input',{inputType:'insertText',data:'A',bubbles:true}));}},{composition,reenter});
  await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));
  assert.deepEqual(await page.evaluate(()=>{const t=window.canvasDesign.engine().activeView().canvas.getActiveObject();return [t.text,t.selectionStart,t.selectionEnd];}),['A',1,1],'Deferred select-all must not reselect a character after input begins.');
  if(composition)await page.evaluate(()=>{const input=window.canvasDesign.engine().activeView().canvas.getActiveObject().hiddenTextarea;input.value='A';input.setSelectionRange(1,1);input.dispatchEvent(new InputEvent('input',{inputType:'insertText',data:'A',bubbles:true,isComposing:true}));input.dispatchEvent(new CompositionEvent('compositionend',{data:'A',bubbles:true}));});
  await page.keyboard.type('rc text edited');await page.waitForFunction(before=>{const t=window.canvasDesign.engine().activeView().canvas.getActiveObject(),s=window.canvasDesign.nativePreview();return t?.isEditing&&t.text==='Arc text edited'&&s.phase==='ready'&&s.revision>before&&JSON.parse(s.key)[2].objects.find(o=>o.id==='entry-target')?.text===t.text;},before);assert.equal(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].curveAmount||0),curve,'Keep curve metadata while editing native deformed text.');if(warp){assert.equal(await page.evaluate(()=>JSON.stringify(window.canvasDesign.getDocument().pages[0].objects[0].canvasTextWarp)),savedWarp);assert.equal(await page.evaluate(()=>JSON.stringify(JSON.parse(window.canvasDesign.nativePreview().key)[2].objects.find(o=>o.id==='entry-target').canvasTextWarp)),savedWarp);}await page.evaluate(()=>window.canvasDesign.engine().activeView().canvas.getActiveObject().exitEditing());await ready(page);
  assert.equal(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].text),'Arc text edited');assert.equal(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].curveAmount||0),curve);
 }
 await page.evaluate(()=>{const e=window.canvasDesign.engine();e.arrange.selectLayer('entry-target');const t=e.activeView().canvas.getActiveObject();t.enterEditing();t.selectionStart=t.selectionEnd=3;t.hiddenTextarea.setSelectionRange(3,3);});await page.evaluate(()=>new Promise(resolve=>setTimeout(resolve,0)));assert.deepEqual(await page.evaluate(()=>{const t=window.canvasDesign.engine().activeView().canvas.getActiveObject();return [t.selectionStart,t.selectionEnd];}),[0,15],'Keep deferred whole-placeholder selection when no input has begun.');await page.evaluate(()=>window.canvasDesign.engine().activeView().canvas.getActiveObject().exitEditing());await ready(page);
 await page.evaluate(()=>window.canvasDesign.save());await ready(page);const preview=decode(Buffer.from((await page.evaluate(()=>window.canvasDesign.nativePreview().source)).split(',')[1],'base64')),files=await page.evaluate(()=>window.canvasDesign.export('png'));assert.deepEqual(decode(await fs.readFile(path.join(folder,files[0].filename))).data,preview.data);await reopenEditor(page,navigation,()=>page.waitForFunction(()=>window.canvasDesign?.getTitle()==='Text entry proof'&&window.canvasDesign.engine()?.activeView()));await ready(page);assert.equal(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].text),'Arc text edited');
 console.log('Text entry UI: deterministic input before deferred selection, curved/straight/preset-warped text, identical-value input, composition events, native preview, curve preservation, PNG and saved reopening passed.');

 for(const [text,indices,warp]of [['',[0]],['',[0],{warpStyle:'arc',bend:45}],['\nA\n',[0,3]],['A\n\nB',[2]]]){
  await page.evaluate(async({text,warp})=>{const e=window.canvasDesign.engine(),d=structuredClone(e.getDocument());d.pages[0].objects=[{id:'blank-entry',type:'textbox',originX:'left',originY:'top',left:15,top:20,width:220,fontFamily:'Inter',fontSize:24,fontWeight:400,text,fill:'#102030',strokeWidth:0,...(warp?{canvasTextWarp:warp}:{})}];await e.applyDocument(d,{label:'Blank insertion lines'});},{text,warp});
  await page.waitForFunction(text=>{const t=window.canvasDesign.engine().activeView()?.getById('blank-entry');return t?.text===text&&!t.isEditing;},text);await ready(page);
  await page.evaluate(()=>{const e=window.canvasDesign.engine();e.arrange.selectLayer('blank-entry');e.activeView().canvas.getActiveObject().enterEditing();});
  await page.waitForFunction(()=>{const s=window.canvasDesign.nativePreview();return s.phase==='ready'&&s.textEditing?.phase==='ready'&&s.textEditing.target==='blank-entry'&&s.textEditing.token===s.textToken;});
  for(const index of indices){
   const proof=await page.evaluate(index=>{const e=window.canvasDesign.engine(),c=e.activeView().canvas,t=c.getActiveObject();t.selectionStart=t.selectionEnd=index;t._updateTextarea();t.abortCursorAnimation();t._currentCursorOpacity=1;t.renderCursorOrSelection();const image=c.contextTop.getImageData(0,0,c.contextTop.canvas.width,c.contextTop.canvas.height);let pixels=0;for(let i=3;i<image.data.length;i+=4)if(image.data[i])pixels++;t.updateTextareaPosition();return {pixels,left:t.hiddenTextarea.style.left,top:t.hiddenTextarea.style.top};},index);
   assert(proof.pixels>10,'Render a visible native insertion cursor on each blank line: '+JSON.stringify({text,index,proof}));assert(Number.isFinite(parseFloat(proof.left))&&Number.isFinite(parseFloat(proof.top)),'Anchor input to the blank native line.');
  }
  await page.keyboard.type('Z');const expected=text.slice(0,indices.at(-1))+'Z'+text.slice(indices.at(-1));await page.waitForFunction(expected=>window.canvasDesign.engine().activeView().canvas.getActiveObject().text===expected,expected);await ready(page);
  await page.evaluate(()=>window.canvasDesign.save());assert.equal(await page.evaluate(()=>window.canvasDesign.getDocument().pages[0].objects[0].text),expected);
  await page.evaluate(()=>window.canvasDesign.engine().activeView().canvas.getActiveObject().exitEditing());await ready(page);
  const image=decode(Buffer.from((await page.evaluate(()=>window.canvasDesign.nativePreview().source)).split(',')[1],'base64')),output=await page.evaluate(()=>window.canvasDesign.export('png'));assert.deepEqual(decode(await fs.readFile(path.join(folder,output[0].filename))).data,image.data,'Blank-line edits retain preview/export parity.');
 }
 console.log('Blank text UI: empty straight/warped objects and leading/interior/trailing blank lines retain visible caret, IME anchor, input, save and PNG parity.');
 await textEditingClipsJourney(page,{folder});
 await pathAffinityJourney(page,{folder,navigation});
 await warpEditingJourney(page,{folder,navigation});
}
module.exports={startTextEntryDesign,textEntryJourney};
