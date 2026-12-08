const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{createStore}=require('../../src/native/store.cjs'),{Refinement,refinementSettings}=require('../../src/native/refine.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to test actual Select and Mask outputs.');
const data=new Uint8Array(32*24*4);for(let i=0;i<data.length;i+=4)data.set([64,128,96,255],i);
const original=Buffer.from(encode({width:32,height:24,data,channels:4})),source='data:image/png;base64,'+original.toString('base64');
function selection(empty=false){const data=new Uint8Array(32*24*4);for(let y=6;y<19;y++)for(let x=7;x<26;x++)data.set([255,255,255,empty?0:255],(y*32+x)*4);return {width:32,height:24,source:'data:image/png;base64,'+Buffer.from(encode({width:32,height:24,data,channels:4})).toString('base64')};}
const graph=(depth=32)=>({source,nativeWidth:32,nativeHeight:24,pixelLayers:[{id:'paint',name:'Editable red',strokes:[{tool:'pencil',points:[{x:16,y:12}],size:20,color:'#ff0000',settings:{hardness:100}}]}],operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}},{label:'Gaussian blur',settings:{radius:1}}]});
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-refinement-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),files=new NativeFiles({engine,root,store}),refine=new Refinement({engine,root,store,renderer,files});try{await run({root,engine,store,renderer,files,refine});}finally{for(const token of [...refine.pending.keys()])await refine.finish(token,false);const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
test('Refinement settings reject invalid output, booleans and numeric bounds before native work',()=>{
 for(const settings of [{output:'flatten'},{output:'constructor'},{radius:NaN},{radius:101},{shift:-101},{sampleAll:'yes'},{decontaminate:1},{amount:101}])assert.throws(()=>refinementSettings(settings));
 assert.equal(refinementSettings({output:'new document with mask'}).output,'newDocumentWithMask');
});
test('All six actual refinement outputs retain raw pixels and filtered sampling at 8/16/float depth',{timeout:60000},()=>fixture(async({engine,store,refine})=>{
 for(const depth of [8,16,32])for(const output of ['selection','layer mask','new layer','new layer with mask','new document','new document with mask']){
  const result=await refine.prepare({id:'refine-'+depth,graph:graph(depth),target:{kind:'pixel',id:'paint'},selection:selection(),settings:{output,radius:2,smooth:2,feather:1}});assert.equal(result.output,refinementSettings({output}).output);
  if(output==='selection'){assert.equal(result.selection.empty,false);assert.equal(result.selection.width,32);assert.equal(result.selection.height,24);}
  else if(output.startsWith('new document')){assert.equal(result.imported.depth,depth);assert.equal(result.imported.width,32);assert.equal(result.imported.height,24);assert.equal(result.imported.layers.filter(l=>l.kind==='Pixel'||l.kind==='Background').length,1);assert.equal(result.imported.layers[0].hasMask,output.endsWith('mask'));}
  else{const record=await store.read('history',result.reference.id);assert.equal(record.depth,depth);assert.equal(record.sourceHash,createHash('sha256').update(original).digest('hex'));assert.equal(result.mask!==null,output==='layer mask'||output==='new layer with mask');if(result.preview){const data=decode(Buffer.from(result.preview.base64,'base64')).data;assert.deepEqual(Array.from(data.subarray((12*32+16)*4,(12*32+16)*4+4)),[255,0,0,255],'Copy raw target pixels instead of the filtered composite.');}}
  await refine.finish(result.token,false);assert.deepEqual(await store.list('history'),[]);assert.deepEqual(await store.list('imports'),[]);assert.deepEqual((await engine.request('session.list')).documents,[]);
 }
}));
test('Refinement crop coordinates survive native mask/layer outputs and create correctly sized new documents',{timeout:30000},()=>fixture(async({refine,store})=>{
 for(const output of ['selection','layer mask','new layer with mask','new document with mask']){
  const input=graph();input.crop={x:4,y:3,w:24,h:18};const result=await refine.prepare({id:'crop',graph:input,target:{kind:'pixel',id:'paint'},selection:selection(),settings:{output,radius:2}});
  if(result.imported){assert.equal(result.imported.width,24);assert.equal(result.imported.height,18);}
  else if(result.reference){const record=await store.read('history',result.reference.id);assert.equal(record.width,32);assert.equal(record.height,24);}
  else{assert.equal(result.selection.width,32);assert.equal(result.selection.height,24);assert.equal(result.selection.empty,false);const pixels=decode(Buffer.from(result.selection.base64,'base64')).data;assert(pixels[(12*32+16)*4+3]>0);assert.equal(pixels[3],0);}
  await refine.finish(result.token,false);
 }
}));
test('Explicitly empty refinement never falls back to an existing disabled layer mask',{timeout:30000},()=>fixture(async({refine})=>{
 for(const output of ['selection','layer mask','new layer with mask']){
  const input=graph();Object.assign(input.pixelLayers[0],{maskPresent:true,maskEnabled:false,mask:[{target:'mask',tool:'brush',points:[{x:16,y:12}],size:2,color:'#000000'}]});
  const result=await refine.prepare({id:'empty',graph:input,target:{kind:'pixel',id:'paint'},selection:selection(true),settings:{output,radius:2}});
  assert.equal((result.selection||result.mask.preview).empty,true);if(output==='layer mask')assert.equal(result.mask.enabled,false);await refine.finish(result.token,false);
 }
}));

test('Empty selections without an existing layer mask produce empty native outputs',{timeout:30000},()=>fixture(async({refine})=>{
 for(const output of ['selection','layer mask','new layer with mask','new document with mask']){
  const result=await refine.prepare({id:'empty-unmasked',graph:graph(),target:{kind:'pixel',id:'paint'},selection:selection(true),settings:{output,radius:2}});
  if(result.imported){const pixels=decode(Buffer.from(result.imported.preview.base64,'base64')).data;assert(pixels.every((value,index)=>index%4!==3||value===0));}
  else assert.equal((result.selection||result.mask.preview).empty,true);
  await refine.finish(result.token,false);
 }
}));

test('Refined masks and raw pixel references replay, paint, move, export and restore from portable native sources',{timeout:60000},()=>fixture(async({root,engine,store,renderer,refine})=>{
 const {NativeProjectArchive}=require('../../src/native/project-archive.cjs'),archive=new NativeProjectArchive({engine,root,store});
 for(const output of ['layer mask','new layer with mask']){
  const input=graph(),result=await refine.prepare({id:'replay',graph:input,target:{kind:'pixel',id:'paint'},selection:selection(),settings:{output,radius:2,feather:1}}),record=await store.read('history',result.reference.id),before=await fs.readFile(record.checkpoint),candidate=structuredClone(input),mask={kind:'native-mask',nativeMaskSource:result.reference};
  if(output==='layer mask')Object.assign(candidate.pixelLayers[0],{maskPresent:true,maskEnabled:result.mask.enabled,mask:[mask]});
  else{candidate.pixelLayers[0].visible=false;candidate.pixelLayers.push({id:'refined',name:'Refined editable pixels',nativeLayerSource:result.reference,maskPresent:true,maskEnabled:result.mask.enabled,mask:[mask],strokes:[]});}
  const applied=await renderer.render({id:'refined-candidate',graph:candidate});assert.equal(applied.width,32);assert.equal(applied.nativeProject.depth,32);
  const opened=await engine.request('doc.open',{path:record.checkpoint});const restoredScene=decode(Buffer.from((await engine.request('canvas.render',{maxSide:4096})).base64,'base64')).data;assert.deepEqual(Array.from(restoredScene.subarray(0,4)),[64,128,96,255],'Restore untouched scene visibility and opacity before retaining the result.');await engine.request('engine.execute',{command:'select.allLayers'});await engine.request('engine.execute',{command:'layer.groupLayers'});await engine.request('engine.execute',{command:'layer.smartObjects.convertToSmartObject'});const {nativeFilter}=require('../../src/native/smart.cjs'),filter=nativeFilter(input.operations[1]);await engine.request('engine.execute',{command:filter.command,params:filter.params});const expected=await engine.request('canvas.render',{maxSide:4096});await engine.request('doc.close',{index:opened.index});assert.equal(Buffer.compare(Buffer.from(decode(Buffer.from(applied.base64,'base64')).data),Buffer.from(decode(Buffer.from(expected.base64,'base64')).data)),0,'Apply existing global filters once, after restoring the raw refined target.');
  const pixel=candidate.pixelLayers.at(-1);pixel.strokes.push({tool:'pencil',points:[{x:16,y:12}],size:3,color:'#0000ff',settings:{hardness:100}});pixel.moves=[{after:pixel.strokes.length,afterMask:pixel.mask.length,dx:2,dy:1}];pixel.mask.push({tool:'brush',target:'mask',points:[{x:18,y:13}],size:1,color:'#ffffff'});
  const painted=await renderer.render({id:'after-refined-paint',graph:candidate}),document={pages:[{objects:[{canvasPhoto:{graph:candidate}}]}]},bundle=await archive.export(document),restored=await archive.restore(document,bundle),replayed=await renderer.render({id:'portable-refined',graph:restored.document.pages[0].objects[0].canvasPhoto.graph});assert.deepEqual(decode(Buffer.from(replayed.base64,'base64')).data,decode(Buffer.from(painted.base64,'base64')).data);await archive.finish(restored.token,false);
  assert.deepEqual(await fs.readFile(record.checkpoint),before);await refine.finish(result.token,false);
 }
}));

test('Refined original-image copies retain alpha for later erasing without revealing the hidden original',{timeout:30000},()=>fixture(async({renderer,refine})=>{
 const input=graph();input.pixelLayers=[];input.operations=input.operations.slice(0,1);const result=await refine.prepare({id:'base-copy',graph:input,target:{kind:'base'},selection:selection(),settings:{output:'new layer with mask',radius:2}}),candidate={...input,baseVisible:false,pixelLayers:[{id:'refined',name:'Refined original',nativeLayerSource:result.reference,maskPresent:true,mask:[{kind:'native-mask',nativeMaskSource:result.reference}],strokes:[{tool:'erase',target:'pixels',points:[{x:16,y:12}],size:6,opacity:100,settings:{hardness:100}}]}]};
 const frame=await renderer.render({id:'erase-refined-original',graph:candidate}),pixels=decode(Buffer.from(frame.base64,'base64')).data;assert.equal(pixels[(12*32+16)*4+3],0);assert.equal(pixels[3],0);await refine.finish(result.token,false);
}));
test('Refined vector masks remain attached through later native transforms',{timeout:30000},()=>fixture(async({engine,store,renderer,refine})=>{
 const input=graph();input.vectorLayers=[{id:'shape',type:'shape',shape:'rect',name:'Masked shape',x:4,y:4,w:24,h:16,fill:'#0000ff'}];
 const result=await refine.prepare({id:'vector-mask',graph:input,target:{kind:'vector',id:'shape'},selection:selection(),settings:{output:'layer mask',radius:2}}),candidate=structuredClone(input),move={matrix:[1,0,0,1,2,1],interpolation:'nearest',afterMask:1};Object.assign(candidate.vectorLayers[0],{maskPresent:true,mask:[{kind:'native-mask',nativeMaskSource:result.reference}],transforms:[move]});
 const actual=await renderer.render({id:'moved-vector-mask',graph:candidate}),record=await store.read('history',result.reference.id),opened=await engine.request('doc.open',{path:record.checkpoint});
 await engine.request('engine.execute',{command:'edit.transform',params:{layers:[record.layers.result],matrix:move.matrix,rect:[0,0,32,24],interpolation:'nearest'}});await engine.request('engine.execute',{command:'select.allLayers'});await engine.request('engine.execute',{command:'layer.groupLayers'});await engine.request('engine.execute',{command:'layer.smartObjects.convertToSmartObject'});const filter=require('../../src/native/smart.cjs').nativeFilter(input.operations[1]);await engine.request('engine.execute',{command:filter.command,params:filter.params});const expected=await engine.request('canvas.render',{maxSide:4096});await engine.request('doc.close',{index:opened.index});assert.equal(Buffer.compare(Buffer.from(decode(Buffer.from(actual.base64,'base64')).data),Buffer.from(decode(Buffer.from(expected.base64,'base64')).data)),0);await refine.finish(result.token,false);
}));
test('Refined imported pixels stay inside their original native group with its masks and opacity',{timeout:30000},()=>fixture(async({root,engine,store,files,renderer,refine})=>{
 const run=(command,params={})=>engine.request('engine.execute',{command,params});await engine.request('doc.new',{width:32,height:24,depth:32,mode:'rgb',background:'transparent'});const pixel=await run('layer.new.layer',{name:'Imported red'});await run('paint.stroke',{points:[[16,12]],size:20,hardness:1,color:'#ff0000'});await run('layer.setProps',{layer:pixel.layer,opacity:.8});await run('layer.groupLayers',{name:'Masked native parent'});const parent=(await engine.request('doc.inspect')).activeLayer;await run('layer.setProps',{layer:parent,opacity:.6});await run('layer.layerMask.revealAll',{layer:parent});await run('paint.stroke',{target:'mask',points:[[12,12]],size:2,hardness:1,color:'#000000'});const file=path.join(root,'group.pcraft');await engine.request('doc.save',{path:file,format:'pcraft'});await engine.request('doc.close');
 const imported=await files.import(file);if(imported.warnings.length)await files.accept(imported.nativeSource.id);const sourceRecord=await store.read('imports',imported.nativeSource.id),originalBytes=await fs.readFile(sourceRecord.original),input={source:'data:image/png;base64,'+imported.preview.base64,nativeSource:imported.nativeSource,importedLayers:imported.layers,nativeTarget:pixel.layer,operations:[{label:'Gaussian blur',settings:{radius:1}}]};
 const result=await refine.prepare({id:'imported-group-refine',graph:input,target:{kind:'native',id:pixel.layer},selection:selection(),settings:{output:'new layer with mask',radius:2}}),candidate={...input,nativeEdits:[{kind:'props',layer:pixel.layer,patch:{visible:false}}],pixelLayers:[{id:'refined-child',name:'Refined native child',nativePlacement:{above:{kind:'native',id:pixel.layer},parent},nativeLayerSource:result.reference,maskPresent:true,mask:[{kind:'native-mask',nativeMaskSource:result.reference}],strokes:[]}]};
 const actual=await renderer.render({id:'nested-refinement',graph:candidate}),record=await store.read('history',result.reference.id),opened=await engine.request('doc.open',{path:record.checkpoint});await run('select.allLayers');await run('layer.groupLayers');await run('layer.smartObjects.convertToSmartObject');const filter=require('../../src/native/smart.cjs').nativeFilter(input.operations[0]);await run(filter.command,filter.params);const expected=await engine.request('canvas.render',{maxSide:4096});await engine.request('doc.close',{index:opened.index});assert.equal(Buffer.compare(Buffer.from(decode(Buffer.from(actual.base64,'base64')).data),Buffer.from(decode(Buffer.from(expected.base64,'base64')).data)),0,'Preserve the imported parent mask and opacity instead of moving the output to the root.');assert.deepEqual(await fs.readFile(sourceRecord.original),originalBytes);
 candidate.operations=[];const copy=require('../../src/photo-duplicate.mjs').duplicatePhotoLayer(candidate,'pixel','refined-child','refined-copy');copy.name='Refined native copy';
 const duplicated=await renderer.render({id:'duplicated-refinement',graph:candidate}),saved=await store.read('graphs',duplicated.nativeProject.id),copiedDoc=await engine.request('doc.open',{path:saved.checkpoint});try{const group=(await engine.request('doc.inspect')).layers.find(l=>l.name==='Masked native parent');assert.deepEqual(group.children.filter(l=>l.name.startsWith('Refined native')).map(l=>l.name),['Refined native copy','Refined native child']);}finally{await engine.request('doc.close',{index:copiedDoc.index});}
 const second=require('../../src/photo-duplicate.mjs').duplicatePhotoLayer(candidate,'pixel','refined-child','second-copy');second.name='Second refined copy';candidate.pixelLayers.find(layer=>layer.id==='refined-child').visible=false;const beforeDelete=await renderer.render({id:'before-delete-refinement',graph:candidate});require('../../src/photo-delete.mjs').deletePhotoLayer(candidate,'pixel','refined-child');const deleted=await renderer.render({id:'deleted-refinement-source',graph:candidate});assert.equal(deleted.base64,beforeDelete.base64);
 const deletedFile=path.join(root,'deleted-copy.psd');await fs.writeFile(deletedFile,(await files.export(deleted.nativeProject,'psd')).bytes);const reopened=await engine.request('doc.open',{path:deletedFile});try{const group=(await engine.request('doc.inspect')).layers.find(l=>l.name==='Masked native parent');assert.deepEqual(group.children.filter(l=>l.name.includes('copy')).map(l=>l.name),['Refined native copy','Second refined copy']);assert(!group.children.some(l=>l.name==='Refined native child'));assert(group.children.filter(l=>l.name.includes('copy')).every(l=>l.hasMask));}finally{await engine.request('doc.close',{index:reopened.index});}
 await refine.finish(result.token,false);
}));

test('The shared editor graph builder replays refined original, own and imported targets',{timeout:45000},()=>fixture(async({refine,renderer,engine,files,root})=>{
 const {refinementGraph}=await import('../../src/photo-refinement.mjs');
 for(const target of [{kind:'base'},{kind:'pixel',id:'paint'},{kind:'vector',id:'shape'},{kind:'adjustment',id:'exposure'}]){
  const input=graph();input.vectorLayers=[{id:'shape',type:'shape',shape:'rect',name:'Editable shape',x:2,y:2,w:10,h:10,fill:'#0000ff'}];input.adjustments=[{id:'exposure',kind:'Exposure',value:0,enabled:true}];
  const output=['vector','adjustment'].includes(target.kind)?'layer mask':'new layer with mask',result=await refine.prepare({id:'shared-builder',graph:input,target,selection:selection(),settings:{output}}),candidate=refinementGraph(input,target,result,'refined');
  const preview=await renderer.render({id:'shared-builder-preview',graph:candidate});assert.equal(preview.width,32);assert.equal(preview.nativeProject.depth,32);assert.equal(input.baseVisible,undefined);
  if(target.kind==='base'){assert.equal(candidate.baseVisible,false);assert.equal(candidate.layerOrder[0],'pixel:refined');}
  if(target.kind==='pixel')assert.deepEqual(candidate.layerOrder.slice(0,2),['pixel:paint','pixel:refined']);
  await refine.finish(result.token,false);
 }
 const input=graph();await renderer.render({id:'imported-builder',graph:input});const saved=await renderer.capture({id:'imported-raw',graph:input,name:'Imported raw'}),record=await refine.store.read('history',saved.id),imported=await files.import(record.checkpoint),target={kind:'native',id:imported.layers.find(l=>l.kind==='Pixel').id},importGraph={source:'data:image/png;base64,'+imported.preview.base64,nativeWidth:32,nativeHeight:24,nativeSource:imported.nativeSource,importedLayers:imported.layers,nativeTarget:target.id};
 for(const output of ['layer mask','new layer with mask']){
  const result=await refine.prepare({id:'imported-builder',graph:importGraph,target,selection:selection(),settings:{output}}),candidate=refinementGraph(importGraph,target,result,'derived');await renderer.render({id:'imported-builder-output',graph:candidate});await refine.finish(result.token,false);
 }
}));

test('A cleanup failure cannot strand an unreachable refinement result',{timeout:15000},()=>fixture(async({refine,engine,store})=>{
 const original=engine.request.bind(engine);for(const phase of ['capture','output']){let injected=false;
 engine.request=async(name,value)=>{const result=await original(name,value);if(name==='doc.close'&&!injected&&(phase==='capture'||refine.pending.size>0)){injected=true;throw Error('Synthetic refinement cleanup failure');}return result;};
 await assert.rejects(refine.prepare({id:'cleanup',graph:graph(),target:{kind:'pixel',id:'paint'},selection:selection(),settings:{output:'layer mask'}}),/cleanup/);
 assert.equal(refine.pending.size,0);assert.deepEqual(await store.list('history'),[]);assert.deepEqual((await original('session.list')).documents,[]);}
}));


test('Refinement refuses oversized PNG dimensions before decoding their pixels',{timeout:10000},()=>fixture(async({refine,store})=>{
 const malformed=Buffer.from(selection().source.split(',')[1],'base64');malformed.writeUInt32BE(100000,16);
 await assert.rejects(refine.prepare({id:'invalid-coverage',graph:graph(),target:{kind:'pixel',id:'paint'},selection:{...selection(),source:'data:image/png;base64,'+malformed.toString('base64')},settings:{output:'layer mask'}}),/original image dimensions/);
 assert.equal(refine.pending.size,0);assert.deepEqual(await store.list('history'),[]);
}));


test('Color decontamination promotes selection and mask outputs to retained editable pixel layers',{timeout:15000},()=>fixture(async({refine,renderer})=>{
 const {refinementGraph}=await import('../../src/photo-refinement.mjs');
 for(const output of ['selection','layer mask']){
  const input=graph(),result=await refine.prepare({id:'decontaminate',graph:input,target:{kind:'pixel',id:'paint'},selection:selection(),settings:{output,decontaminate:true,amount:50,smartRadius:true,radius:3,contrast:10,shift:-5}});
  assert.equal(result.output,'newLayerWithMask');assert(result.mask);assert(result.preview);
  const next=refinementGraph(input,{kind:'pixel',id:'paint'},result,'decontaminated');assert.equal((await renderer.render({id:'decontamination-replay',graph:next})).nativeProject.depth,32);await refine.finish(result.token,false);
 }
}));


test('Refined children convert and copy as independent smart objects without losing native parent, masks or portable source',{timeout:60000},()=>fixture(async({root,engine,store,files,renderer,refine})=>{
 const {recordPhotoReplay}=require('../../src/photo-replay.mjs'),{refinementGraph}=require('../../src/photo-refinement.mjs'),{convertPixelSmart,pixelSmartAction}=require('../../src/photo-pixel-smart.mjs'),{duplicatePixelSmart}=require('../../src/photo-duplicate.mjs'),{NativeProjectArchive}=require('../../src/native/project-archive.cjs');
 const run=(command,params={})=>engine.request('engine.execute',{command,params});
 await engine.request('doc.new',{width:32,height:24,depth:32,mode:'rgb',background:'transparent'});
 const pixel=await run('layer.new.layer',{name:'Retained source'});await run('paint.stroke',{points:[[16,12]],size:20,hardness:1,color:'#ff0000'});
 await run('layer.groupLayers',{name:'Retained masked parent'});const parent=(await engine.request('doc.inspect')).activeLayer;
 await run('layer.setProps',{layer:parent,opacity:.6});await run('layer.layerMask.revealAll',{layer:parent});
 await run('paint.stroke',{target:'mask',points:[[12,12]],size:2,hardness:1,color:'#000000'});
 const file=path.join(root,'smart-refinement.pcraft');await engine.request('doc.save',{path:file,format:'pcraft'});await engine.request('doc.close');
 const imported=await files.import(file);if(imported.warnings.length)await files.accept(imported.nativeSource.id);
 const record=await store.read('imports',imported.nativeSource.id),originalBytes=await fs.readFile(record.original),input={source:'data:image/png;base64,'+imported.preview.base64,nativeWidth:32,nativeHeight:24,nativeSource:imported.nativeSource,importedLayers:imported.layers,nativeTarget:pixel.layer};
 const result=await refine.prepare({id:'smart-refined',graph:input,target:{kind:'native',id:pixel.layer},selection:selection(),settings:{output:'new layer with mask',radius:2}});
 const candidate=refinementGraph(input,{kind:'native',id:pixel.layer},result,'refined-smart'),before=await renderer.render({id:'refined-before-smart',graph:candidate});
 let previous=structuredClone(candidate);convertPixelSmart(candidate,'refined-smart');recordPhotoReplay(previous,candidate);const converted=await renderer.render({id:'refined-smart',graph:candidate});assert.equal(converted.base64,before.base64);
 const read=async rendered=>{const saved=await store.read('graphs',rendered.nativeProject.id),opened=await engine.request('doc.open',{path:saved.checkpoint});try{return {saved,doc:await engine.request('doc.inspect'),states:await engine.request('canvas.layerStates')};}finally{await engine.request('doc.close',{index:opened.index});}};
 const first=await read(converted),group=first.doc.layers.find(l=>l.name==='Retained masked parent'),child=group.children.find(l=>l.id===first.saved.layerIds['pixel:refined-smart']);
 assert.equal(child.kind,'Smart Object');assert(group.hasMask);assert.equal(group.opacity,Math.fround(.6));
 const contents=await files.openContents(converted.nativeProject,{kind:'pixel',id:'refined-smart'});assert(contents.layers.some(l=>l.kind==='Pixel'));assert(contents.layers.some(l=>l.hasMask));
 previous=structuredClone(candidate);const copy=duplicatePixelSmart(candidate,'refined-smart','refined-independent');copy.name='Independent refined smart';recordPhotoReplay(previous,candidate);
 const duplicated=await renderer.render({id:'refined-independent',graph:candidate}),state=await read(duplicated),children=state.doc.layers.find(l=>l.name==='Retained masked parent').children;
 assert.deepEqual(children.slice(0,2).map(l=>l.name),['Independent refined smart',candidate.pixelLayers[0].name]);
 const ids=['refined-smart','refined-independent'].map(id=>state.saved.layerIds['pixel:'+id]);assert.notEqual(...ids.map(id=>state.states.find(s=>s.id===id).smartContentsId));
 const replacement=path.join(root,'replacement.png');await fs.writeFile(replacement,Buffer.from(encode({width:2,height:2,channels:4,data:Uint8Array.from({length:16},(_,i)=>[20,80,220,255][i%4])})));
 const local=await files.import(replacement);if(local.warnings.length)await files.accept(local.nativeSource.id);
 previous=structuredClone(candidate);pixelSmartAction(candidate,{kind:'pixel',id:copy.id},{kind:'replaceContents',nativeSource:local.nativeSource});recordPhotoReplay(previous,candidate);
 const changed=await renderer.render({id:'refined-replaced',graph:candidate}),untouched=await files.openContents(changed.nativeProject,{kind:'pixel',id:'refined-smart'});
 assert.equal(untouched.preview.base64,contents.preview.base64);assert.notEqual(changed.base64,duplicated.base64);assert.deepEqual(await fs.readFile(record.original),originalBytes);
 const archive=new NativeProjectArchive({engine,root,store}),document={pages:[{objects:[{canvasPhoto:{graph:candidate}}]}]},bundle=await archive.export(document);
 const restored=await archive.restore(document,bundle);try{assert.equal((await renderer.render({id:'refined-portable',graph:restored.document.pages[0].objects[0].canvasPhoto.graph})).base64,changed.base64);}finally{await archive.finish(restored.token,true);}
 const psd=await files.export(changed.nativeProject,'psd'),psdFile=path.join(root,'refined-smart.psd');await fs.writeFile(psdFile,psd.bytes);
 const opened=await engine.request('doc.open',{path:psdFile});try{const parent=(await engine.request('doc.inspect')).layers.find(l=>l.name==='Retained masked parent');assert(parent.hasMask);assert.equal(parent.children.filter(l=>l.kind==='Smart Object').length,2);}finally{await engine.request('doc.close',{index:opened.index});}
 await refine.finish(result.token,true);
}));
