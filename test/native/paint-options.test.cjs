const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {toolFields}=require('../../src/photo-tools.mjs'),{nativeStroke}=require('../../src/native/paint.cjs'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify actual painting-option effects.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-paint-options-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{await run({root,engine,renderer,store});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}}
const source=()=>{const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<64;x++)data.set([64,128,96,255],(y*64+x)*4);return 'data:image/png;base64,'+Buffer.from(encode({width:64,height:48,channels:4,data})).toString('base64');},pixel=r=>{const p=decode(Buffer.from(r.base64,'base64'));return [...p.data.slice((24*p.width+32)*4,(24*p.width+32)*4+4)];};
test('Paint options expose supported tool-specific controls and reject malformed loop choices',()=>{
 for(const tool of ['blur','sharpen','smudge'])assert(toolFields(tool).some(f=>f.id==='strength'&&f.label==='Strength'));
 for(const tool of ['spotHeal','remove'])assert.equal(toolFields(tool).some(f=>f.id==='aligned'),false);
 assert.equal(toolFields('remove').some(f=>f.id==='method'),false);assert(toolFields('remove').some(f=>f.id==='closeLoops'));assert(toolFields('spotHeal').some(f=>f.id==='method'));
 assert.throws(()=>nativeStroke({tool:'remove',points:[{x:1,y:1}],settings:{closeLoops:'false'}}),/loop/i);
});
test('Remove closes an enclosing stroke only when chosen and preserves native replay at every depth',{timeout:45000},()=>fixture(async({renderer,engine,store})=>{
 const ink={tool:'pencil',points:[{x:32,y:24}],size:16,color:'#ff0000',settings:{hardness:100}},points=[{x:20,y:12},{x:44,y:12},{x:44,y:36},{x:20,y:36},{x:20,y:12}];
 for(const depth of ['8-bit','16-bit','32-bit float'])for(const closeLoops of [false,true]){
  const graph={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth}}],strokes:[ink,{tool:'remove',points,size:4,settings:{hardness:100,sample:'current layer',closeLoops}}]},before=structuredClone(graph),result=await renderer.render({id:'remove-loop-'+depth+'-'+closeLoops,graph});assert.deepEqual(graph,before);
  if(closeLoops)assert(pixel(result)[0]<128,'Enclosed removal must repair the red object, not just its boundary.');else assert.deepEqual(pixel(result),[255,0,0,255],'Brush-only removal must preserve an object the stroke never touched.');
  const record=await store.read('graphs',result.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close',{index:opened.index});
 }
}));
test('Blur and Sharpen strength change actual native pixels without changing image alpha',{timeout:15000},()=>fixture(async({renderer})=>{
 const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<64;x++)data.set([48+(x%4)*32,64+(y%4)*32,72+((x+y)%4)*24,128],(y*64+x)*4);
 const image='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,channels:4,data})).toString('base64');
 for(const tool of ['blur','sharpen']){const frames=[];for(const strength of [1,100]){const graph={source:image,strokes:[{tool,points:[{x:24,y:24},{x:40,y:24}],size:16,settings:{hardness:100,strength}}]},result=await renderer.render({id:tool+'-strength-'+strength,graph});frames.push(decode(Buffer.from(result.base64,'base64')).data);for(let k=3;k<data.length;k+=4)assert.equal(frames.at(-1)[k],128,'Strength must not change image transparency.');}assert.notDeepEqual(frames[0],frames[1],tool+' must honor Strength rather than just retaining its number.');}
}));

test('Brush studio connects exact retained Dry Bristle and pinned procedural Texture/Dual defaults',()=>{
 const stroke={tool:'brush',points:[{x:8,y:24},{x:56,y:24}],size:32,color:'#ef2060',settings:{tip:'round'},brush:{preset:'Soft round'}};
 const texture=nativeStroke({...stroke,brush:{...stroke.brush,Texture:true,'Texture depth':63}}).params.brush.texture;
 assert.deepEqual(texture,{enabled:true,pattern:{procedural:{style:'paper',size:128,seed:1}},invert:false,scale:1,brightness:0,contrast:0,eachTip:false,mode:'multiply',depth:.63});
 const dual=nativeStroke({...stroke,brush:{...stroke.brush,'Dual brush':true}}).params.brush.dualBrush;
 assert.deepEqual(dual,{enabled:true,mode:'multiply',tip:'round',size:20,hardness:1,roundness:1,angle:0,spacing:.25,scatter:0,bothAxes:false,count:1,flip:false});
 for(const tool of ['brush','pencil','erase','mixerBrush','colorReplacement']){const operation=nativeStroke({...stroke,tool,brush:{preset:'Dry bristle'}});assert.equal(operation.params.preset,'Dry Bristle');assert.equal(operation.params.brush.tip,undefined);}
 for(const tool of ['historyBrush','patternStamp']){const op=nativeStroke({...stroke,tool,brush:{preset:'Dry bristle'},...(tool==='historyBrush'?{historySource:{kind:'original',layer:'base'}}:{})});assert.equal(op.brushPreset,'Dry Bristle');assert.equal(op.brushState.tip,undefined);}
 for(const brush of [{Texture:'true'},{'Dual brush':'true'},{Texture:true,'Texture depth':101},{Texture:true,'Texture depth':NaN},{preset:'Watercolor'},{preset:'Texture'},{preset:'unknown'}])assert.throws(()=>nativeStroke({...stroke,brush}));
 assert.throws(()=>nativeStroke({...stroke,brush:{preset:'Dry bristle'},settings:{tip:'square'}}),/native bristle tip/);
 assert.throws(()=>nativeStroke({...stroke,tool:'clone',brush:{preset:'Dry bristle'}}),/basic brush/);
 assert.throws(()=>nativeStroke({...stroke,tool:'blur',brush:{Texture:true,'Texture depth':100}}),/does not consume Brush studio/);
 const untouched=nativeStroke({...stroke,brush:{preset:'Dry bristle'}}).params.brush;for(const key of ['shapeDynamics','scattering','transfer','wetEdges','buildUp','smoothing','colorDynamics','hardness','flow','spacing'])assert.equal(untouched[key],undefined,'Keep unrecorded native preset '+key);
 const explicit=nativeStroke({...stroke,brush:{preset:'Dry bristle','Shape dynamics':false,Scattering:false,Transfer:false,'Wet edges':false,'Build-up':false}}).params.brush;assert.equal(explicit.shapeDynamics.enabled,false);assert.equal(explicit.scattering,undefined);assert.equal(explicit.transfer.enabled,false);assert.equal(explicit.wetEdges,undefined);assert.equal(explicit.buildUp,undefined);
 for(const tool of ['blur','sharpen','smudge','sponge','dodge','burn','clone','heal','spotHeal','remove','patch','contentAwareMove','redEye','paintBucket','magicEraser','artHistoryBrush','backgroundEraser'])for(const feature of ['Texture','Dual brush'])assert.throws(()=>nativeStroke({...stroke,tool,brush:{[feature]:true}}),/does not consume Brush studio/,tool+' must not silently ignore '+feature);
 const disabled=nativeStroke({...stroke,brush:{Texture:false,'Dual brush':false}}).params.brush;assert.deepEqual(disabled.texture,{enabled:false});assert.deepEqual(disabled.dualBrush,{enabled:false});
});
test('Native Texture, Dual brush and Dry Bristle produce distinct selected pixels and retain replay at every depth',{timeout:45000},async()=>{
 const variants=[{preset:'Soft round',Texture:false,'Dual brush':false},{preset:'Soft round',Texture:true,'Texture depth':100},{preset:'Soft round','Dual brush':true},{preset:'Dry bristle'}],replay=[];
 const mask=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<32;x++)mask.set([0,0,0,255],(y*64+x)*4);const selectionSource='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,channels:4,data:mask})).toString('base64');
 await fixture(async({renderer,engine,store})=>{
  const preset=(await engine.request('engine.execute',{command:'brush.presets.list',params:{full:true}})).presets.find(p=>p.name==='Dry Bristle');assert(preset?.builtin);assert(preset.brush.tip.sampled.data.length>0,'Use the real retained bristle bitmap, not an invented tip.');
  for(const depth of ['8-bit','16-bit','32-bit float']){
   const frames=[];
   for(const [i,brush]of variants.entries()){
    const graph={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth}}],strokes:[{tool:'brush',points:[{x:8,y:24},{x:56,y:24}],size:32,opacity:80,color:'#ef2060',settings:{tip:'round',hardness:75,spacing:10},selectionSource,brush}]},before=structuredClone(graph);
    const result=await renderer.render({id:'native-brush-'+depth+'-'+i,graph});assert.deepEqual(graph,before);const pixels=decode(Buffer.from(result.base64,'base64'));frames.push(result.base64);
    for(let y=0;y<48;y++)for(let x=32;x<64;x++)assert.deepEqual([...pixels.data.slice((y*64+x)*4,(y*64+x)*4+4)],[64,128,96,255],'Keep unselected source pixels untouched.');
    const record=await store.read('graphs',result.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close',{index:opened.index});
    if(depth==='32-bit float')replay.push({graph,result:result.base64});
   }
   assert.equal(new Set(frames).size,4,'Each pinned brush feature must change actual pixels at '+depth);
  }
 });
 await fixture(async({renderer})=>{for(const [i,{graph,result}]of replay.entries())assert.equal((await renderer.render({id:'fresh-brush-replay-'+i,graph})).base64,result,'Fresh worker replay retains deterministic preset/texture identities.');});
});

test('Texture and Dual brush affect native pattern/history coverage instead of being ignored',{timeout:30000},()=>fixture(async({renderer})=>{
 for(const tool of ['patternStamp','historyBrush']){
  const frames=[];
  for(const [i,brush]of [{Texture:false,'Dual brush':false},{Texture:true,'Texture depth':100},{'Dual brush':true}].entries()){
   const ink={tool:'pencil',points:[{x:4,y:24},{x:60,y:24}],size:40,color:'#ff0000',settings:{hardness:100}},stroke={tool,points:[{x:8,y:24},{x:56,y:24}],size:32,opacity:80,color:'#ef2060',settings:{tip:'round',hardness:75,spacing:10},brush,...(tool==='historyBrush'?{historySource:{kind:'original',layer:'base'}}:{})};
   const graph={source:source(),strokes:[...(tool==='historyBrush'?[ink]:[]),stroke]},before=structuredClone(graph),result=await renderer.render({id:'brush-driven-'+tool+'-'+i,graph});assert.deepEqual(graph,before);frames.push(result.base64);
  }
  assert.equal(new Set(frames).size,3,tool+' must consume both feature settings in its native coverage.');
 }
}));

test('The pinned Dry Bristle preset executes through every connected native brush-driven command',{timeout:30000},()=>fixture(async({renderer})=>{
 const before=(await renderer.render({id:'dry-preset-baseline',graph:{source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:'8-bit'}}]}})).base64;
 for(const tool of ['brush','pencil','erase','mixerBrush','colorReplacement']){
  const graph={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:'8-bit'}}],strokes:[{tool,points:[{x:8,y:24},{x:56,y:24}],size:32,opacity:80,color:'#ef2060',settings:{tip:'round',hardness:75,spacing:10},brush:{preset:'Dry bristle'}}]},copy=structuredClone(graph),result=await renderer.render({id:'dry-preset-'+tool,graph});
  assert.deepEqual(graph,copy);assert.notEqual(result.base64,before,tool+' must execute its real native preset paint.');
 }
}));

test('Exact brush catalog preserves native defaults and rejects ambiguous legacy choices',()=>{
 const {brushPresetNames,brushPresetDefaults,nativeBrushPreset}=require('../../src/photo-brush-presets.mjs'),stroke={tool:'brush',points:[{x:8,y:12,pressure:.2},{x:32,y:24,pressure:.7},{x:56,y:36,pressure:1}],size:32,color:'#ef2060',settings:{pressure:true,hardness:75,flow:70,spacing:10,smoothing:0}};
 for(const name of ['Watercolor Wet Edges','Watercolor Wash','Canvas Texture']){
  assert(brushPresetNames.includes(name));assert.equal(nativeBrushPreset(name),name);
  const defaults=brushPresetDefaults(name),full=nativeStroke({...stroke,brush:defaults}),minimal=nativeStroke({...stroke,brush:{preset:name}});
  assert.deepEqual(full,minimal,'Displaying/saving native defaults must not override native preset behavior.');
  const changed=nativeStroke({...stroke,brush:{...defaults,'Texture depth':50}});assert.deepEqual(changed.params.brush.texture,{depth:.5},'A depth edit must preserve the native pattern, scale and mode.');
  assert.deepEqual(nativeStroke({...stroke,brush:{...defaults,Texture:false}}).params.brush.texture,{enabled:false});
 }
 for(const name of ['Watercolor','Texture']){assert.throws(()=>brushPresetDefaults(name),/exact listed/);assert.throws(()=>nativeStroke({...stroke,brush:{preset:name}}),/precise choice/);}
 assert.equal(brushPresetDefaults('Watercolor Wash')['Flow jitter'],20);assert.equal(brushPresetDefaults('Canvas Texture')['Texture depth'],70);
});

test('UI-default exact presets match direct native preset oracles with pressure and scalar overrides at every depth',{timeout:60000},async()=>{
 const {brushPresetDefaults}=require('../../src/photo-brush-presets.mjs'),{nativeColor}=require('../../src/native/color.cjs'),names=['Watercolor Wet Edges','Watercolor Wash','Canvas Texture'],replay=[];
 await fixture(async({root,renderer,engine,store})=>{
  const original=path.join(root,'brush-preset-oracle.png');await fs.writeFile(original,Buffer.from(source().split(',')[1],'base64'));
  const execute=(command,params={})=>engine.request('engine.execute',{command,params}),presets=(await execute('brush.presets.list',{full:true})).presets,points=[{x:8,y:12,pressure:.2},{x:32,y:24,pressure:.7},{x:56,y:36,pressure:1}],digest=value=>require('node:crypto').createHash('sha256').update(value).digest('hex');
  const direct=async(name,depth,texture)=>{const opened=await engine.request('doc.open',{path:original});try{
   await engine.request('canvas.convertRgbProfile',{profile:'srgb',depth,intent:'relative',bpc:true});await execute('layer.new.layerFromBackground',{ifPresent:true,select:false});await execute('channel.target',{channel:'composite'});
   await execute('tools.setColors',{foreground:nativeColor('#ef2060',depth),background:nativeColor('#ffffff',depth)});
   await execute('paint.stroke',{preset:name,target:'pixels',points:points.map(p=>[p.x,p.y,p.pressure]),size:32,opacity:.8,hardness:.75,flow:.7,spacing:.1,smoothing:0,color:nativeColor('#ef2060',depth),seed:0,brush:{pressureSize:true,pressureOpacity:false,shapeDynamics:{enabled:true,size:{control:'penPressure'}},spacingEnabled:true,seed:0,...(texture?{texture}:{})}});
   return (await engine.request('canvas.render',{maxSide:4096})).base64;
  }finally{await engine.request('doc.close',{index:opened.index});}};
  for(const [depth,label]of [[8,'8-bit'],[16,'16-bit'],[32,'32-bit float']]){
   const frames=[];
   for(const name of names){
    const expected=presets.find(p=>p.name===name).brush,defaults=brushPresetDefaults(name);
    for(const [key,value]of [['Texture',expected.texture.enabled],['Wet edges',expected.wetEdges],['Shape dynamics',expected.shapeDynamics.enabled],['Transfer',expected.transfer.enabled],['Smoothing',expected.smoothing.enabled]])assert.equal(defaults[key],value,name+' displayed '+key);
    assert.equal(defaults['Texture depth'],Math.round(expected.texture.depth*100));
    const settings={tip:'round',pressure:true,hardness:75,flow:70,spacing:10,smoothing:0},graph={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:label}}],strokes:[{tool:'brush',points,size:32,opacity:80,color:'#ef2060',settings,brush:defaults}]},before=structuredClone(graph);
    const result=await renderer.render({id:'exact-preset-'+depth+'-'+name,graph});assert.deepEqual(graph,before);frames.push(result.base64);
    const record=await store.read('graphs',result.nativeProject.id),saved=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close',{index:saved.index});
    assert.equal(digest(await direct(name,depth)),digest(result.base64),'UI default replay must match direct pinned preset: '+name+' '+label);
    if(name==='Canvas Texture')for(const [change,patch]of [[{'Texture depth':50},{depth:.5}],[{Texture:false},{enabled:false}]]){
     const draft=structuredClone(graph);Object.assign(draft.strokes[0].brush,change);const changed=await renderer.render({id:'exact-preset-edit-'+depth+'-'+JSON.stringify(change),graph:draft});
     assert.equal(digest(await direct(name,depth,patch)),digest(changed.base64),'Depth/flag changes must retain the Canvas tile, subtract mode and inversion.');
     assert.notEqual(changed.base64,result.base64);
    }
    if(depth===32)replay.push({graph,result:result.base64});
   }
   assert.equal(new Set(frames).size,3,'Exact preset choices must produce distinct native paint at '+label);
  }
 });
 await fixture(async({renderer})=>{for(const [i,{graph,result}]of replay.entries())assert.equal((await renderer.render({id:'exact-preset-fresh-'+i,graph})).base64,result);});
});

test('Brush Studio preferences are scoped only away from proven nonconsuming tools',()=>{
 const {brushPreferencesForTool,brushPresetDefaults}=require('../../src/photo-brush-presets.mjs'),prefs={...brushPresetDefaults('Canvas Texture'),custom:{retained:true}},original=structuredClone(prefs);
 for(const tool of ['patch','contentAwareMove','redEye','paintBucket','magicEraser'])assert.deepEqual(brushPreferencesForTool(tool,prefs),{});
 for(const tool of ['brush','pencil','erase','mixerBrush','colorReplacement','historyBrush','patternStamp','blur','sharpen','sponge','dodge','burn','remove','backgroundErase']){
  const retained=brushPreferencesForTool(tool,prefs);assert.deepEqual(retained,prefs);assert.notEqual(retained,prefs);retained.custom.retained=false;assert.deepEqual(prefs,original);
 }
});


test('Named History and Pattern presets match full pinned native BrushSettings with pressure',{timeout:60000},async()=>{const replay=[];await fixture(async({root,engine,renderer,store})=>{
 const file=path.join(root,'named-brush-source.png');await fs.writeFile(file,Buffer.from(source().split(',')[1],'base64'));
 const execute=(command,params={})=>engine.request('engine.execute',{command,params}),presets=(await execute('brush.presets.list',{full:true})).presets;
 const ink={tool:'brush',points:[{x:4,y:24},{x:60,y:24}],size:40,color:'#ff0000',settings:{hardness:100}},settings={pressure:true,hardness:75,flow:70,spacing:10,smoothing:0},digest=v=>require('node:crypto').createHash('sha256').update(v).digest('hex'),points=[{x:8,y:12,pressure:.2},{x:32,y:24,pressure:.7},{x:56,y:36,pressure:1}],names=['Dry bristle','Watercolor Wet Edges','Watercolor Wash','Canvas Texture'],{brushPresetDefaults,nativeBrushPreset}=require('../../src/photo-brush-presets.mjs');
 const render=async(tool,name,depth,full,constant=false)=>{
  const opened=await engine.request('doc.open',{path:file});try{
   await engine.request('canvas.convertRgbProfile',{profile:'srgb',depth,intent:'relative',bpc:true});await execute('layer.new.layerFromBackground',{ifPresent:true,select:false});await execute('channel.target',{channel:'composite'});
   await execute('tools.setBrush',{reset:true});const snapshot=(await execute('history.newSnapshot',{name:'Original native oracle'})).snapshot;
   if(tool==='historyBrush'){const stroke=nativeStroke(ink,{depth});await execute(stroke.command,stroke.params);}
   const base=nativeStroke({tool:'brush',points:constant?points.map(p=>({...p,pressure:1})):points,size:32,opacity:80,color:'#ef2060',settings:{pressure:true,hardness:75,flow:70,spacing:10,smoothing:0},brush:brushPresetDefaults(name)}),preset=nativeBrushPreset(name);
   await execute('tools.setBrush',{reset:true});
   if(full)await execute('tools.setBrush',presets.find(p=>p.name===preset).brush);else await execute('tools.setBrush',{preset});
   await execute('tools.setBrush',{brush:base.params.brush});
   const params={points:base.params.points,size:32,hardness:75,opacity:80,flow:70,spacing:10,smoothing:0,target:'pixels',mode:'normal',seed:0,...(tool==='historyBrush'?{snapshot}:{pattern:(await engine.request('canvas.pattern',{name:'Checkerboard',depth})).pattern,scale:100,angle:0,aligned:true,impressionist:false})};
   await execute('paint.'+tool,params);return (await engine.request('canvas.render',{maxSide:4096})).base64;
  }finally{await execute('tools.setBrush',{reset:true});await engine.request('doc.close',{index:opened.index});}
 };
 for(const depth of [8,16,32])for(const tool of ['historyBrush','patternStamp'])for(const name of names){
  const actual=await render(tool,name,depth,false),expected=await render(tool,name,depth,true);assert.equal(digest(actual),digest(expected),tool+' '+name+' '+depth+' must use the original pinned native tip/texture/dynamics');assert.equal(digest(await render(tool,name,depth,false)),digest(actual),'Exact native preset replay must be deterministic.');
  const graph={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:depth===32?'32-bit float':depth+'-bit'}}],strokes:[...(tool==='historyBrush'?[ink]:[]),{tool,points,size:32,opacity:80,color:'#ef2060',settings,brush:brushPresetDefaults(name),...(tool==='historyBrush'?{historySource:{kind:'original',layer:'base'}}:{})}]},copy=structuredClone(graph),prior=await execute('brush.get'),result=await renderer.render({id:'named-'+tool+'-'+name+'-'+depth,graph});
  assert.deepEqual(graph,copy);assert.deepEqual(await execute('brush.get'),prior,'Scoped named strokes restore the complete prior native brush.');assert.equal(digest(result.base64),digest(expected),'Retained '+tool+' '+name+' '+depth+' must equal the independent native full-preset oracle.');
  const record=await store.read('graphs',result.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close',{index:opened.index});
  if(depth===8)assert.notEqual(digest(await render(tool,name,depth,true,true)),digest(expected),'Retain varying pen pressure in '+tool+' '+name);
  if(depth===32)replay.push({graph,base64:result.base64});
 }
 });await fixture(async({renderer})=>{for(const [i,{graph,base64}]of replay.entries())assert.equal((await renderer.render({id:'named-fresh-'+i,graph})).base64,base64,'A fresh worker retains native preset resources and pressure.');});
});
