const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to qualify native editable text.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-type-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{const data=new Uint8Array(160*100*4).fill(255),source='data:image/png;base64,'+Buffer.from(encode({width:160,height:100,data,channels:4})).toString('base64');await run({root,engine,store,renderer,source});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
const text={type:'text',name:'Editable type',x:8,y:8,w:140,h:60,size:24,font:'Source Serif 4',text:'Canvas',color:'#225588'};
test('Bundled native type renders the chosen font/color and stays editable in checkpoints and PSD',{timeout:30000},()=>fixture(async({renderer,source,engine,store})=>{
 for(const font of ['Source Serif 4','Source Sans 3','Inter','JetBrains Mono']){
  const graph={source,vectorLayers:[{...text,font}]},result=await renderer.render({id:'type-'+font,graph}),png=decode(Buffer.from(result.base64,'base64'));
  let colored=0;for(let i=0;i<png.data.length;i+=4)if([34,85,136].every((v,j)=>Math.abs(v-png.data[i+j])<=1))colored++;assert(colored>10,font+' must render the chosen sRGB color, not silently substitute or omit text.');
  const record=await store.read('graphs',result.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});const info=await engine.request('doc.inspect'),layer=info.layers.find(l=>l.name===text.name);assert(layer,'Keep editable native type in the layer tree.');const details=await engine.request('engine.execute',{command:'type.info',params:{layer:layer.id}});assert.equal(details.text,'Canvas');assert(JSON.stringify(details).includes(font));assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);
  const output=path.join(path.dirname(record.checkpoint),'editable-type.psd'),saved=await engine.request('doc.save',{path:output,format:'psd'});assert.deepEqual(saved.warnings||[],[]);await engine.request('doc.close');await engine.request('doc.open',{path:output});const reopened=await engine.request('doc.inspect');const restored=reopened.layers.find(l=>l.name===text.name);assert.equal((await engine.request('engine.execute',{command:'type.info',params:{layer:restored.id}})).text,'Canvas');await engine.request('doc.close');
 }
}));
test('Native font loading rejects escaped paths, malformed fonts and unqualified family substitution',{timeout:10000},()=>fixture(async({root,engine,renderer,source})=>{
 await assert.rejects(engine.request('canvas.registerFont',{path:path.resolve(__dirname,'../../vendor/designcraft/assets/fonts/Inter-Regular.ttf')}),/inside the tool data/);
 const invalid=path.join(root,'invalid.ttf');await fs.writeFile(invalid,'not a font');await assert.rejects(engine.request('canvas.registerFont',{path:invalid}),/could not be decoded/);
 await assert.rejects(renderer.render({id:'missing-font',graph:{source,vectorLayers:[{...text,font:'Unqualified missing font'}]}}),/Other local fonts/);
 assert.equal((await renderer.render({id:'recovery-after-font-failure',graph:{source,vectorLayers:[{...text,font:'Inter'}]}})).width,160);
}));

test('Photo paragraphs validate layout, alignment, reading direction and spacing before native work',()=>{
 const {nativeVector}=require('../../src/native/vectors.cjs'),layer={...text,textLayout:'paragraph',align:'justifyAll',direction:'rtl',lineHeight:1.4,tracking:150},operation=nativeVector(layer);
 assert.deepEqual(operation.params.box,[0,0,140,60]);assert.equal(operation.params.align,'justifyAll');assert.equal(operation.params.direction,'rtl');assert.equal(operation.params.tracking,150);assert.equal(operation.leading,24*1.4);assert.deepEqual(operation.transform,[1,0,-0,1,8,8]);
 for(const patch of [{textLayout:'invalid'},{align:'invalid'},{direction:'invalid'},{lineHeight:0},{tracking:Infinity},{textLayout:'point',align:'justifyAll'}])assert.throws(()=>nativeVector({...layer,...patch}),/layout|align|direction|line height|tracking|paragraph/);
 const point=nativeVector({...text,align:'center'});assert.equal(point.transform[4],text.x+text.w/2);assert.equal(point.transform[5],text.y+text.size);
});
test('Photo paragraphs retain justified boxes, reading direction and physical line spacing through native and PSD reopening',{timeout:20000},()=>fixture(async({renderer,source,engine,store})=>{
 const vector={...text,id:'paragraph',text:'Canvas type\nLocal lines',size:16,x:8,y:4,w:144,h:88,textLayout:'paragraph',align:'justifyAll',direction:'rtl',lineHeight:1.4,tracking:150},graph={source,vectorLayers:[vector]},before=structuredClone(graph),result=await renderer.render({id:'paragraph-layout',graph});assert.deepEqual(graph,before);
 const record=await store.read('graphs',result.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});let native=(await engine.request('doc.inspect')).layers.find(l=>l.name===text.name),details=await engine.request('engine.execute',{command:'type.info',params:{layer:native.id}});
 const verify=info=>{assert.equal(info.shape.Box.width,144);assert.equal(info.shape.Box.height,88);assert.equal(info.paragraphs[0].style.align,'JustifyAll');assert.equal(info.paragraphs[0].style.direction,'Rtl');assert.equal(info.runs[0].style.tracking,150);assert(Math.abs(info.runs[0].style.leading_pt-22.4)<.001);assert(info.lines.length>=2);assert(info.lines.every(l=>Math.abs(l.x1-l.x0-144)<.1),'Justify each complete line across the retained paragraph width.');assert(Math.abs(info.lines[1].baseline-info.lines[0].baseline-22.4)<.01);};
 verify(details);assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);const output=path.join(path.dirname(record.checkpoint),'paragraph.psd');await engine.request('doc.save',{path:output,format:'psd'});await engine.request('doc.close');await engine.request('doc.open',{path:output});native=(await engine.request('doc.inspect')).layers.find(l=>l.name===text.name);details=await engine.request('engine.execute',{command:'type.info',params:{layer:native.id}});verify(details);await engine.request('doc.close');
}));
test('Photo paragraphs combine editable type warp with vector masks and layer styles through PSD',{timeout:20000},()=>fixture(async({renderer,source,engine,store})=>{
 const vector={...text,id:'paragraph-warp',text:'Canvas type\nLocal lines',size:16,x:8,y:4,w:144,h:88,textLayout:'paragraph',align:'justifyAll',direction:'rtl',lineHeight:1.4,tracking:75,transforms:[{settings:{transform:'warp',warpStyle:'arc',bend:35,hDistort:10,vDistort:-5,preserve:true}}],vectorMasks:[{after:0,mask:{outline:{points:[{x:0,y:0},{x:160,y:0},{x:160,y:60},{x:0,y:60}]},linked:true}}]},graph={source,vectorLayers:[vector],operations:[{label:'Layer styles',target:{kind:'vector',id:vector.id},settings:{effect:'stroke',size:1,opacity:60,paintColor:'#ff8800'}}]},result=await renderer.render({id:'paragraph-warp-mask',graph}),record=await store.read('graphs',result.nativeProject.id);
 for(const file of [record.checkpoint,path.join(path.dirname(record.checkpoint),'paragraph-warp.psd')]){if(file.endsWith('.psd')){await engine.request('doc.open',{path:record.checkpoint});await engine.request('doc.save',{path:file,format:'psd'});await engine.request('doc.close');}await engine.request('doc.open',{path:file});const flatten=layers=>layers.flatMap(l=>[l,...flatten(l.children||[])]),native=flatten((await engine.request('doc.inspect')).layers).find(l=>l.kind==='Type'&&l.name===text.name);assert(native,'Retain editable type instead of baking the warped paragraph.');const details=await engine.request('engine.execute',{command:'type.info',params:{layer:native.id}});assert.equal(details.shape.Box.width,144);assert.equal(details.warp.style,'warpArc');assert.equal(details.warp.value,35);assert.equal(details.paragraphs[0].style.align,'JustifyAll');assert.equal(details.paragraphs[0].style.direction,'Rtl');assert((await engine.request('engine.execute',{command:'layer.vectorMask.info',params:{layer:native.id}})).path);await engine.request('doc.close');}
}));
test('Photo paragraph alignment variants and neutral-text reading direction reach actual native layout',{timeout:25000},()=>fixture(async({renderer,source,engine,store})=>{
 const vector={...text,id:'aligned-paragraph',text:'Canvas local text wraps across several useful native lines',size:14,w:144,h:88,textLayout:'paragraph',lineHeight:1.3,tracking:20},enums={left:'Left',center:'Center',right:'Right',justify:'JustifyLeft',justifyCenter:'JustifyCenter',justifyRight:'JustifyRight',justifyAll:'JustifyAll'};
 for(const direction of ['ltr','rtl'])for(const [align,name]of Object.entries(enums)){const result=await renderer.render({id:'paragraph-alignment-'+align,graph:{source,vectorLayers:[{...vector,align,direction}]}}),record=await store.read('graphs',result.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});const layer=(await engine.request('doc.inspect')).layers.find(l=>l.kind==='Type'),info=await engine.request('engine.execute',{command:'type.info',params:{layer:layer.id}});assert.equal(info.paragraphs[0].style.align,name);assert(info.lines.length>=2);const last=info.lines.at(-1);if(align==='left'||align==='justify')assert(Math.abs(last.x0)<.1,'Align the final line left with '+direction+' reading direction: '+JSON.stringify(last));if(align==='right'||align==='justifyRight'||align==='justifyAll')assert(Math.abs(last.x1-144)<.1,'Align the final line right with '+direction+' '+align+': '+JSON.stringify(last));if(align==='center'||align==='justifyCenter')assert(Math.abs(last.x0-(144-last.x1))<.1);if(align.startsWith('justify'))assert(info.lines.slice(0,-1).every(l=>Math.abs(l.x1-l.x0-144)<.1),'Measure justified native line extents: '+JSON.stringify({align,lines:info.lines}));await engine.request('doc.close');}
 const frames=[];for(const direction of ['auto','ltr','rtl']){const result=await renderer.render({id:'paragraph-reading-'+direction,graph:{source,vectorLayers:[{...vector,text:'123 - 45',align:'left',direction}]}});frames.push(result.base64);}assert.equal(frames[0],frames[1]);assert.notEqual(frames[1],frames[2],'Explicit RTL must reorder neutral/number runs rather than only retain a flag.');
}));
test('Bent divided glyph fills preserve shaped coverage and complementary alpha',{timeout:60000},()=>fixture(async({engine,root})=>{
 const font=path.join(root,'caret.ttf');await fs.copyFile(path.resolve(__dirname,'../fixtures/fonts/DejaVuSans.ttf'),font);await engine.request('canvas.registerFont',{path:font,alias:'CaretFixture'});
 await engine.request('doc.new',{width:180,height:120,mode:'rgb',depth:32,background:'transparent'});const execute=(command,params={})=>engine.request('engine.execute',{command,params});
 for(const sample of [{text:'fi',direction:'ltr'},{text:'لا',direction:'rtl',fauxBold:true}]){const type=await execute('type.create',{...sample,font:'CaretFixture',size:68,x:0,y:0,color:[1,1,1,1]});const transform=[1,0,0,1,20,82];
 for(const style of ['arc','arcLower','arcUpper','arch','bulge','shellLower','shellUpper','flag','wave','fish','rise','fisheye','inflate','squeeze','twist'])for(const bend of [-100,-35,35,100]){await execute('type.warpText',{layer:type.layer,style,bend});
 const result=await engine.request('canvas.designGlyphFills',{layer:type.layer,matrix:transform,ranges:[{start:0,end:1},{start:1,end:2}]});assert(result.deformed?.length>=2,'Divide one original bent ligature instead of reshaping its characters.');assert(result.reference);
 const render=async ids=>{const keep=new Set(ids);for(const row of (await engine.request('doc.inspect')).layers)await execute('layer.setProps',{layer:row.id,visible:keep.has(row.id)});return decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64')).data;};
 const whole=await render([result.reference]),parts=[];for(const part of result.deformed){const coverage=(await execute('layer.duplicate',{layer:part.layer,inPlace:true})).layer;await execute('layer.setProps',{layer:part.layer,visible:true});await engine.request('canvas.designGradient',{layer:part.layer,gradient:{kind:'linear',matrix:[1,0,0,1,0,0],coords:[0,0,1,0],stops:[[0,...(part.range?[0,1,0,.6]:[1,0,0,.6])]]}});parts.push({layer:part.layer,coverage});}
 const merged=await engine.request('canvas.mergeGlyphPaints',{reference:result.reference,parts}),actual=await render([merged.layer]);let changed=0;
 for(let i=3;i<whole.length;i+=4){assert(Math.abs(actual[i]-whole[i]*.6)<=1,'Retain shared bent contour coverage '+style+' '+bend+' at '+Math.floor(i/4)+' actual '+actual[i]+' expected '+whole[i]*.6);if(whole[i])changed++;}if(Math.abs(bend)<100)assert(changed>100);
 }}
}));
test('Bent divided strokes expand whole contours before caret cuts and preserve dashes without false caps',{timeout:90000},()=>fixture(async({engine,root})=>{
 const font=path.join(root,'stroke-caret.ttf');await fs.copyFile(path.resolve(__dirname,'../fixtures/fonts/DejaVuSans.ttf'),font);await engine.request('canvas.registerFont',{path:font,alias:'StrokeCaretFixture'});
 const execute=(command,params={})=>engine.request('engine.execute',{command,params}),transform=[1.1,.1,-.15,.9,25,88];
 const render=async ids=>{const keep=new Set(ids);for(const row of (await engine.request('doc.inspect')).layers)await execute('layer.setProps',{layer:row.id,visible:keep.has(row.id)});return decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64')).data;};
 for(const sample of [{text:'fi',direction:'ltr'},{text:'لا',direction:'rtl'}]){
  for(const uniform of [false,true])for(const style of ['arc','arcLower','arcUpper','arch','bulge','shellLower','shellUpper','flag','wave','fish','rise','fisheye','inflate','squeeze','twist'])for(const bend of [-100,-35,35,100]){
   const document=await engine.request('doc.new',{width:180,height:130,mode:'rgb',depth:32,background:'transparent'}),type=await execute('type.create',{...sample,font:'StrokeCaretFixture',size:55,x:0,y:0,color:[1,1,1,1]});
   await execute('type.warpText',{layer:type.layer,style,bend});
   const split=await engine.request('canvas.designGlyphStrokes',{layer:type.layer,matrix:transform,ranges:[{start:0,end:1},{start:1,end:2}]});assert(split.partitions.length);assert(split.deform);
   const whole=await engine.request('canvas.designGlyphStrokes',{layer:type.layer,matrix:transform,ranges:[{start:0,end:2}]});assert(whole.deform);
   const dashed=style==='flag'||style==='wave',stroke={width:dashed?5:3,color:[1,1,1,1],join:'round',cap:'round',dashes:dashed?[2,1]:[],dashOffset:dashed?-.5:0};
   const expand=async(layer,band)=>{await execute('shape.edit',{layer,fill:null,stroke});await engine.request('canvas.designStroke',{layer,matrix:transform,uniform,deform:whole.deform,...(band?{band}:{})});await execute('layer.setProps',{layer,visible:true});};
   await expand(whole.layers[0]);const reference=await render([whole.layers[0]]),parts=[];
   for(const partition of split.partitions)for(const [index,part]of partition.parts.entries()){
    const layer=index===partition.parts.length-1?partition.layer:(await execute('layer.duplicate',{layer:partition.layer,inPlace:true})).layer;await expand(layer,part.band);const coverage=(await execute('layer.duplicate',{layer,inPlace:true})).layer;
    await engine.request('canvas.designGradient',{layer,gradient:{kind:'linear',matrix:[1,0,0,1,0,0],coords:[0,0,1,0],stops:[[0,...(part.range?[0,1,0,.6]:[1,0,0,.6])]]}});parts.push({layer,coverage});
   }
   const merged=await engine.request('canvas.mergeGlyphPaints',{stroke:true,parts}),actual=await render([merged.layer]);let ink=0,red=0,green=0;
   for(let i=0;i<reference.length;i+=4){assert(Math.abs(actual[i+3]-reference[i+3]*.6)<=2,'Preserve full stroke alpha '+sample.text+' '+style+' '+bend+' uniform '+uniform+' pixel '+i/4+': '+actual[i+3]+' vs '+reference[i+3]*.6);if(actual[i+3]>30){ink++;if(actual[i]>actual[i+1])red++;if(actual[i+1]>actual[i])green++;}}
   if(Math.abs(bend)<100)assert(ink>80&&red>10&&green>10,'Paint both logical caret regions.');assert.equal((await execute('type.info',{layer:type.layer})).text,sample.text);await engine.request('doc.close',{index:document.index??document.document});
  }
 }
}));
test('Outline conversion retains visible faux-bold and oblique glyph geometry through native reopening',{timeout:20000},()=>fixture(async({engine,root})=>{
 const font=path.join(root,'outline-fixture.ttf');await fs.copyFile(path.resolve(__dirname,'../fixtures/fonts/DejaVuSans.ttf'),font);await engine.request('canvas.registerFont',{path:font,alias:'OutlineFixture'});
 const execute=(command,params={})=>engine.request('engine.execute',{command,params}),render=async()=>decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64')).data,area=data=>data.reduce((sum,v,i)=>sum+(i%4===3?v/255:0),0);
 for(const sample of [{text:'IO fi',direction:'ltr'},{text:'لا',direction:'rtl'}])for(const style of [{weight:400},{weight:400,fauxBold:true},{weight:400,fauxBold:true,fauxItalic:true},{weight:700}]){
  const doc=await engine.request('doc.new',{width:220,height:120,mode:'rgb',depth:32,background:'transparent'}),type=await execute('type.create',{...sample,...style,font:'OutlineFixture',size:55,x:30,y:90,color:[1,1,1,1]});await execute('type.edit',{layer:type.layer,antialias:'smooth'});const before=await render();assert(area(before)>100);
  await execute('type.convertToShape',{layer:type.layer});const converted=await render(),ratio=area(converted)/area(before);assert(Math.abs(ratio-1)<.005,'Keep visible glyph ink on outline conversion '+JSON.stringify({...sample,...style})+': area ratio '+ratio);
  const file=path.join(root,'outline.pcraft');await engine.request('doc.save',{path:file,format:'pcraft'});await engine.request('doc.close',{index:doc.index??doc.document});const reopened=await engine.request('doc.open',{path:file});assert((await engine.request('doc.inspect')).layers.some(l=>l.kind==='Shape'));assert.deepEqual(await render(),converted,'Retain converted vector contours through native reopening.');await engine.request('doc.close',{index:reopened.index});
 }
}));

test('Bent outline conversion retains curved edges and counters through native reopening',{timeout:90000},()=>fixture(async({engine,root})=>{
 const font=path.join(root,'bent-outline.ttf');await fs.copyFile(path.resolve(__dirname,'../fixtures/fonts/DejaVuSans.ttf'),font);await engine.request('canvas.registerFont',{path:font,alias:'BentOutlineFixture'});const execute=(command,params={})=>engine.request('engine.execute',{command,params}),render=async()=>decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64')).data;
 for(const sample of [{text:'OO fi',direction:'ltr'},{text:'لا',direction:'rtl',fauxBold:true,fauxItalic:true}])for(const style of ['arc','arcLower','arcUpper','arch','bulge','shellLower','shellUpper','flag','wave','fish','rise','fisheye','inflate','squeeze','twist'])for(const bend of [-100,-35,35,100]){
  const doc=await engine.request('doc.new',{width:300,height:200,mode:'rgb',depth:32,background:'transparent'}),type=await execute('type.create',{...sample,font:'BentOutlineFixture',size:55,x:0,y:0,color:[0,.2,0,.6]});await execute('type.edit',{layer:type.layer,antialias:'smooth',transform:[1.1,.15,-.1,.9,100,110]});await execute('type.warpText',{layer:type.layer,style,bend});const before=await render();await execute('type.createWorkPath',{layer:type.layer});const work=(await execute('path.info',{name:'work'})).path;await execute('type.convertToShape',{layer:type.layer});assert.deepEqual((await execute('shape.info',{layer:type.layer})).path,work,'Use identical native work-path and converted-shape geometry.');const after=await render();let ink=0,error=0;for(let i=3;i<before.length;i+=4){ink+=before[i];error+=Math.abs(before[i]-after[i]);}assert(ink>1000);assert(error/ink<.01,'Keep bent glyph edges/counters '+sample.text+' '+style+' '+bend+': alpha error '+error/ink);
  const file=path.join(root,'bent-outline.pcraft');await engine.request('doc.save',{path:file,format:'pcraft'});await engine.request('doc.close',{index:doc.document});const opened=await engine.request('doc.open',{path:file});assert.deepEqual(await render(),after,'Retain deformed contours through native reopening.');if(style==='shellLower'&&bend===-100||style==='wave'&&bend===35){const psd=path.join(root,'bent-outline.psd'),saved=await engine.request('doc.save',{path:psd,format:'psd'});assert.deepEqual(saved.warnings||[],[]);await engine.request('doc.close',{index:opened.index});const restored=await engine.request('doc.open',{path:psd});assert((await engine.request('doc.inspect')).layers.some(l=>l.kind==='Shape'),'Keep joined contours as editable PSD vectors.');const result=await render();let difference=0;for(let i=3;i<result.length;i+=4)difference+=Math.abs(result[i]-after[i]);assert(difference/ink<.01,'Retain folded contour coverage through PSD vector reopening.');await engine.request('doc.close',{index:restored.index});}else await engine.request('doc.close',{index:opened.index});
 }
}));

test('Native caret queries follow preset deformation and retain affine document coordinates',{timeout:30000},()=>fixture(async({engine})=>{
 const execute=(command,params={})=>engine.request('engine.execute',{command,params});
 await engine.request('doc.new',{width:400,height:300,mode:'rgb',depth:32,background:'transparent'});
 const {layer}=await execute('type.create',{text:'Canvas',font:'Inter',size:48,x:0,y:0});
 const matrix=[1.1,.2,-.15,.9,80,130];
 await execute('type.edit',{layer,transform:matrix});
 const flat=await execute('type.caret',{layer,index:1});
 for(const style of ['arc','arcLower','arcUpper','arch','bulge','shellLower','shellUpper','flag','wave','fish','rise','fisheye','inflate','squeeze','twist']){
  await execute('type.warpText',{layer,style,bend:65});
  const curved=await execute('type.caret',{layer,index:1});
  assert.notDeepEqual(curved.segment,flat.segment,'Map native caret through '+style+' before the document transform.');
  assert(curved.path.length>2,'Return sampled native caret curvature for '+style);
  assert.deepEqual(curved.path[0],curved.segment[0]);assert.deepEqual(curved.path.at(-1),curved.segment[1]);
  assert(curved.path.every(p=>p.length===2&&p.every(Number.isFinite)));
  await execute('type.edit',{layer,transform:[1,0,0,1,0,0]});
  const local=await execute('type.caret',{layer,index:1});
  for(let i=0;i<curved.path.length;i++){
   const [x,y]=local.path[i],expected=[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]];
   expected.forEach((v,j)=>assert(Math.abs(v-curved.path[i][j])<.0001,'Apply document transform after native deformation.'));
  }
  await execute('type.edit',{layer,transform:matrix});
 }
 await execute('type.warpText',{layer,style:'none'});
 const restored=await execute('type.caret',{layer,index:1});
 assert.deepEqual(restored.segment,flat.segment);assert.deepEqual(restored.path,restored.segment);
}));

test('Native named-layer hit testing resolves deformed caret paths instead of flat coordinates',{timeout:30000},()=>fixture(async({engine,root})=>{
 const font=path.join(root,'hit-caret.ttf');await fs.copyFile(path.resolve(__dirname,'../fixtures/fonts/DejaVuSans.ttf'),font);await engine.request('canvas.registerFont',{path:font,alias:'DeformedHitFixture'});
 const execute=(command,params={})=>engine.request('engine.execute',{command,params});
 const styles=['arc','arcLower','arcUpper','arch','bulge','shellLower','shellUpper','flag','wave','fish','rise','fisheye','inflate','squeeze','twist'];
 for(const sample of [{text:'Canvas',direction:'ltr'},{text:'אבגד',direction:'rtl'},{text:'A\nBC',direction:'ltr'},{text:'A\n\nBC',direction:'ltr'},{text:'',direction:'ltr'},{text:'Canvas',direction:'ltr',vertical:true},{text:'A B C',direction:'ltr',box:[0,0,300,400],align:'justifyAll'},{text:'fi',direction:'ltr'},{text:'لا',direction:'rtl'},{text:'a\u0301b',direction:'ltr',stops:[0,2,3]},{text:'א\u05b7ב',direction:'rtl',stops:[0,2,3]}]){
  await engine.request('doc.new',{width:600,height:400,mode:'rgb',depth:32,background:'transparent'});
  const {layer}=await execute('type.create',{...sample,font:'DeformedHitFixture',size:48,x:0,y:0});
  if(sample.vertical)await execute('type.orientation.vertical',{layer});
  await execute('type.edit',{layer,transform:[1.1,.2,-.15,.9,180,180]});
  for(const style of styles)for(const bend of [-45,45]){
   await execute('type.warpText',{layer,style,bend});
   for(const index of sample.stops??Array.from({length:Array.from(sample.text).length+1},(_,i)=>i)){
    const caret=await execute('type.caret',{layer,index}),point=caret.path[Math.floor(caret.path.length/2)];
    const hit=await execute('type.hitTest',{layer,x:point[0],y:point[1]});
    assert.equal(hit.index,index,sample.text+' '+style+' '+bend+' caret '+index+' resolves on its deformed path.');
    assert.equal(hit.line,caret.line);
   }
  }
  await execute('type.warpText',{layer,style:'none'});
  for(const index of sample.stops??Array.from({length:Array.from(sample.text).length+1},(_,i)=>i)){
   const caret=await execute('type.caret',{layer,index}),a=caret.segment[0],b=caret.segment[1],hit=await execute('type.hitTest',{layer,x:(a[0]+b[0])/2,y:(a[1]+b[1])/2});
   assert.equal(hit.index,index,'Keep ordinary affine hit testing after warp removal.');
  }
 }
}));

test('Native path-text hits retain a visible boundary at a negative path start',{timeout:10000},()=>fixture(async({engine})=>{
 const execute=(command,params={})=>engine.request('engine.execute',{command,params});
 await engine.request('doc.new',{width:400,height:300,mode:'rgb',depth:32,background:'transparent'});
 const shape=await execute('shape.create',{kind:'path',path:{subpaths:[{closed:false,knots:[{anchor:[150,60]},{anchor:[150,240]}]}]},fill:null});
 const {layer}=await execute('type.create',{text:'Canvas',font:'Inter',size:48,x:0,y:0});
 await execute('type.attachToPath',{layer,shape:shape.layer,start:-45});
 const caret=await execute('type.caret',{layer,index:1}),point=caret.path[Math.floor(caret.path.length/2)];
 const hit=await execute('type.hitTest',{layer,x:point[0],y:point[1]});
 assert.equal(hit.index,1,'Resolve the visible boundary on the path instead of using its old horizontal position.');
 for(const flip of [false,true]){
  await execute('type.edit',{layer,transform:[1,0,0,1,0,0]});
  await execute('type.attachToPath',{layer,shape:shape.layer,start:0,flip});
  await execute('type.edit',{layer,transform:[1.1,.15,-.2,.9,10,15]});
  for(let index=0;index<=6;index++){
   const c=await execute('type.caret',{layer,index}),p=c.path[Math.floor(c.path.length/2)],h=await execute('type.hitTest',{layer,x:p[0],y:p[1]});
   assert.equal(h.index,index,'Retain curved path caret placement with side '+flip+' at '+index);
  }
 }

}));

test('Read-only native text geometry accepts the exact retained paint pose and paragraph warp bounds',{timeout:10000},()=>fixture(async({engine})=>{
 const execute=(command,params={})=>engine.request('engine.execute',{command,params});
 await engine.request('doc.new',{width:500,height:300,mode:'rgb',depth:32,background:'transparent'});
 const {layer}=await execute('type.create',{text:'Canvas',font:'Inter',size:48,x:0,y:0});await execute('type.warpText',{layer,style:'arc',bend:45});
 const before=await execute('type.caret',{layer,index:2}),matrix=[1.1,.2,-.15,.9,180,140],posed=await execute('type.caret',{layer,index:2,matrix});
 before.path.forEach(([x,y],i)=>{const expected=[matrix[0]*x+matrix[2]*y+matrix[4],matrix[1]*x+matrix[3]*y+matrix[5]];expected.forEach((v,j)=>assert(Math.abs(v-posed.path[i][j])<1e-5,'Use retained paint pose without editing the native layer.'));});
 const warpBounds=[-50,-100,400,150],shared=await execute('type.caret',{layer,index:2,matrix,warpBounds});assert.notDeepEqual(shared.path,posed.path,'Use shared paragraph bounds for native deformation.');
 const point=shared.path[Math.floor(shared.path.length/2)],hit=await execute('type.hitTest',{layer,x:point[0],y:point[1],matrix,warpBounds});assert.equal(hit.index,2);assert(hit.distanceSquared<1e-10,'Return the winning document-space distance for retained line/flow comparisons.');
 assert.deepEqual(await execute('type.caret',{layer,index:2}),before,'Never mutate document geometry during retained queries.');
 for(const bad of [{matrix:[1,0,0,1,NaN,0]},{matrix:[1,2]},{warpBounds:[1,2,0,4]},{warpBounds:[0,0,Infinity,4]}])await assert.rejects(execute('type.caret',{layer,index:2,...bad}),/matrix|bounds/i);
}));

test('Native editing geometry batches shaped caret paths and selection bands with exact query parity',{timeout:30000},()=>fixture(async({engine,root})=>{
 const font=path.join(root,'geometry.ttf');await fs.copyFile(path.resolve(__dirname,'../fixtures/fonts/DejaVuSans.ttf'),font);await engine.request('canvas.registerFont',{path:font,alias:'GeometryFixture'});
 const execute=(command,params={})=>engine.request('engine.execute',{command,params});
 const styles=['arc','arcLower','arcUpper','arch','bulge','shellLower','shellUpper','flag','wave','fish','rise','fisheye','inflate','squeeze','twist'];
 for(const sample of [{text:'fi á\nBC',direction:'ltr'},{text:'لا א\u05b7ב',direction:'rtl'},{text:'Vertical',vertical:true},{text:'one two three four',box:[0,0,85,300],align:'justifyAll'},{text:''}]){
  await engine.request('doc.new',{width:600,height:400,mode:'rgb',depth:32,background:'transparent'});
  const {layer}=await execute('type.create',{...sample,font:'GeometryFixture',size:36,x:0,y:0});if(sample.vertical)await execute('type.orientation.vertical',{layer});
  for(const style of styles){
   await execute('type.warpText',{layer,style,bend:45});
   const params={layer,matrix:[1.1,.2,-.15,.9,180,160]},geometry=await execute('type.geometry',params);
   assert.equal(geometry.indexUnit,'unicodeScalar');assert(geometry.carets.length);
   for(const caret of geometry.carets){const one=await execute('type.caret',{...params,index:caret.index});assert.equal(caret.line,one.line);assert.deepEqual(caret.path,one.path,'Batch and individual native caret paths must agree: '+sample.text+' '+style);}
   for(const band of geometry.bands){assert(band.start<band.end);assert(band.path.length>=5);assert.deepEqual(band.path[0],band.path.at(-1));assert(band.path.flat().every(Number.isFinite));assert.equal(typeof band.visible,'boolean');assert.equal(band.edges.length,4);assert(band.edges.every(i=>Number.isInteger(i)&&i>=0&&i<band.path.length));}
   assert.equal(geometry.bands.length>0,!!sample.text);
  }
 }
}));

test('Native selection geometry retains reversed advances from negative tracking',{timeout:10000},()=>fixture(async({engine})=>{
 const execute=(command,params={})=>engine.request('engine.execute',{command,params});await engine.request('doc.new',{width:300,height:180,mode:'rgb',depth:32,background:'transparent'});
 const {layer}=await execute('type.create',{text:'AB',font:'Inter',size:36,tracking:-1000,x:140,y:100}),geometry=await execute('type.geometry',{layer});
 assert.equal(geometry.bands.length,2,'Negative advances still have selectable glyph bands.');
 for(const band of geometry.bands){const p=band.path;let area=0;for(let i=0;i<p.length-1;i++)area+=p[i][0]*p[i+1][1]-p[i+1][0]*p[i][1];assert(area>0,'Keep every selection band in the same orientation before non-zero union.');}
}));
