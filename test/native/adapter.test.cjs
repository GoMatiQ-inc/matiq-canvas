const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {activate}=require('../../src/native/adapter.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to run the real native setup/adapter tests.');
async function fixture(mode,run,onStart=()=>{},options={}){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-adapter-')),contents={},window={webContents:mode==='standalone'?contents:{}},handlers=new Map();let instance;
 const showCalls=[];const host={rendererLoads:0,show(){showCalls.push('show');},showCalls,dataDir:root,resourceDir:path.resolve(__dirname,'../..'),window,view:{webContents:{...contents,async loadFile(file){host.rendererLoads++;assert.equal(file,path.join(host.resourceDir,'src/index.html'));}}},handle(channel,fn){assert.equal(channel,'com.matiq.canvas:request');handlers.set(channel,fn);}};
 if(mode==='standalone')host.window.webContents=host.view.webContents;
 const request=(...args)=>handlers.get('com.matiq.canvas:request')(...args);
 const restart=async(engineBinary)=>{assert.equal((await instance.status()).busy,false);await instance.dispose();instance=await activate(host,{...options,engineBinary});return instance;};
 try{const activation=activate(host,{...options,engineBinary:binary});let startupError;try{onStart(host);}catch(error){startupError=error;}instance=await activation;if(startupError)throw startupError;await run({instance,request,root,host,restart});}finally{if(instance){const status=await instance.status();assert.equal(status.busy,false,'The adapter fixture must save its work before cleanup.');await instance.dispose();}const processes=[];for(const entry of await fs.readdir('/proc'))if(/^\d+$/.test(entry)){try{if((await fs.readFile('/proc/'+entry+'/cmdline','utf8')).includes(root))processes.push(entry);}catch(error){if(!['ENOENT','EACCES','ESRCH'].includes(error.code))throw error;}}assert.deepEqual(processes,[]);await fs.rm(root,{recursive:true,force:true});}}
async function complete(request){const state=await request('setup',{command:'state'});for(const [index,step]of state.steps.entries()){if(step.kind==='check')await request('setup',{command:'check',id:step.id});else if(step.kind==='choice')await request('setup',{command:'review',id:step.id,value:step.options.find(o=>['cpu','later','skip','free','offline'].includes(o[0]))?.[0]||step.options[0][0]});else if(step.kind==='review')await request('setup',{command:'review',id:step.id,value:'reviewed'});if(index<state.steps.length-1)await request('setup',{command:'progress',step:index+1});}await request('setup',{command:'complete'});}
for(const mode of ['standalone','hosted']){
 test(mode+': local LUT choice is setup-gated, private, bounded and optional',{timeout:20000},async()=>{
  let choice,canceled=true,calls=0;await fixture(mode,async({request,root})=>{
   await assert.rejects(request('photo',{action:'import-color-lut'}),/Complete setup/);assert.equal(calls,0);await complete(request);
   assert.deepEqual(await request('photo',{action:'import-color-lut'}),{canceled:true});
   choice=path.join(root,'Private studio.cube');const data='LUT_3D_SIZE 2\n'+Array(8).fill('0 0 1').join('\n');await fs.writeFile(choice,data);canceled=false;
   const lut=await request('photo',{action:'import-color-lut'});assert.deepEqual(lut,{data,fileName:'Private studio.cube',lutFormat:'cube'});assert(!JSON.stringify(lut).includes(root));
   const {encode,decode}=require('fast-png'),source='data:image/png;base64,'+Buffer.from(encode({width:2,height:2,channels:4,data:Uint8Array.from({length:16},(_,i)=>[64,128,96,255][i%4])})).toString('base64'),graph={source,adjustments:[{id:'lookup',kind:'Color lookup',settings:{...lut,lut:'custom local file'}}]};
   const rendered=await request('photo',{action:'render-graph',id:'local-lut-adapter',graph});assert.deepEqual(Array.from(decode(Buffer.from(rendered.base64,'base64')).data.subarray(0,4)),[0,0,255,255]);
   await fs.writeFile(choice,Buffer.from([0xff,0xfe]));await assert.rejects(request('photo',{action:'import-color-lut'}),/encoding|UTF|valid/i);
   await fs.writeFile(choice,Buffer.alloc(8*1024*1024+1));await assert.rejects(request('photo',{action:'import-color-lut'}),/eight MiB/);
  },()=>{},{dialog:{async showOpenDialog(window,options){calls++;assert(options.filters[0].extensions.includes('cube'));return {canceled,filePaths:[choice]};}}});
 });

 test(mode+': retained gradient text uses actual native save/export/reopen and subsequent editing',{timeout:30000},async()=>{
  let choice,exported;
  await fixture(mode,async({request,root,restart})=>{
   await complete(request);try{await request('photo',{action:'new',params:{width:160,height:60,mode:'rgb',depth:32}});
   const command=(command,params={})=>request('photo',{action:'command',command,params}),{layer}=await command('type.create',{text:'Gradient text',font:'Inter',size:20,box:[0,0,160,60],color:'#286ac2'}),before=await request('photo',{action:'render'});
   const gradient={Gradient:{stops:[[0,{mode:'Rgb',c:[1,0,0,0],alpha:1}],[1,{mode:'Rgb',c:[0,0,1,0],alpha:1}]],angle:0,scale:1,style:'Linear',reverse:false,opacity_stops:[],midpoints:[],offset:[0,0],dither:false,align:true}};
   await command('type.setStyle',{layer,range:[0,8],gradient,underline:true});const painted=await request('photo',{action:'render'});assert.notEqual(painted.base64,before.base64);await request('photo',{action:'save'});
   exported=path.join(root,'gradient.psd');assert.deepEqual(await request('photo',{action:'export',format:'psd'}),{saved:true});const bytes=await fs.readFile(exported);await restart(binary);choice=exported;await request('photo',{action:'open'});
   const flatten=layers=>layers.flatMap(l=>[l,...flatten(l.children||[])]),target=flatten((await request('photo',{action:'inspect'})).layers).find(l=>l.kind==='Type').id,info=await command('type.info',{layer:target});assert.deepEqual(info.runs[0].style.gradient,gradient);
   await command('type.edit',{layer:target,text:'Gradient edited text'});const edited=await command('type.info',{layer:target});assert.deepEqual(edited.runs[0].style.gradient,gradient);assert.notEqual((await request('photo',{action:'render'})).base64,painted.base64);assert.deepEqual(await fs.readFile(exported),bytes);await request('photo',{action:'save'});
   choice=exported;const imported=await request('photo',{action:'import-file'});if(imported.warnings.length)await request('photo',{action:'accept-import',id:imported.nativeSource.id});const source=imported.layers.find(l=>l.kind==='Type').id,graph={source:'data:image/png;base64,'+imported.preview.base64,nativeSource:imported.nativeSource,importedLayers:imported.layers,nativeTarget:source};
   require('../../src/photo-native-type.mjs').editImportedType(graph,source,{format:{range:[0,8],style:{gradientEdit:{angle:42,scale:130,offsetY:-.2}}}});await request('photo',{action:'render-graph',id:'retained-gradient-parameters',graph});const changed=await request('photo',{action:'inspect-type',id:'retained-gradient-parameters-read',graph,layer:source}),g=changed.runs[0].style.gradient.Gradient;
   assert.deepEqual(g.stops,gradient.Gradient.stops);assert.deepEqual(g.midpoints,gradient.Gradient.midpoints);assert.equal(g.angle,42);assert(Math.abs(g.scale-1.3)<1e-6);assert.equal(g.offset[0],0);assert(Math.abs(g.offset[1]+.2)<1e-6);assert.deepEqual(await fs.readFile(exported),bytes);
   }catch(error){try{await request('photo',{action:'save'});}catch(cleanup){throw new AggregateError([error,cleanup],'Gradient adapter check failed and its owned native save also failed.');}throw error;}
  },()=>{},{dialog:{async showOpenDialog(){return {canceled:false,filePaths:[choice]};},async showSaveDialog(){return {canceled:false,filePath:exported};}}});
 });

 test(mode+': saved patterns are setup-gated, survive reopening and preserve work and library data',{timeout:30000},()=>fixture(mode,async({request,restart})=>{
  await assert.rejects(request('pattern-presets',{action:'list'}),/Complete setup/);await complete(request);
  const library={brands:[{id:'brand',name:'Preserved brand'}],folders:['Designs'],components:[]};await request('library',library);await request('photo',{action:'new',params:{width:8,height:8,name:'Unsaved pattern neighbor'}});const before=await request('photo',{action:'inspect'}),source='data:image/png;base64,'+Buffer.from(require('fast-png').encode({width:1,height:1,channels:4,data:Uint8Array.from([10,20,30,128])})).toString('base64');
  const saved=await request('pattern-presets',{action:'save',source,name:'Shared tile'});await request('pattern-presets',{action:'rename',id:saved.item.id,name:'Renamed shared tile'});assert.deepEqual(await request('photo',{action:'inspect'}),before);assert.deepEqual((await request('load')).library,library);await request('photo',{action:'save'});await restart(binary);
  const list=await request('pattern-presets',{action:'list'});assert.equal(list.items[0].name,'Renamed shared tile');assert.equal(list.items[0].source,source);await request('setup',{command:'reopen'});await assert.rejects(request('pattern-presets',{action:'remove',id:saved.item.id}),/Complete setup/);await complete(request);await request('pattern-presets',{action:'remove',id:saved.item.id});assert.deepEqual(await request('pattern-presets',{action:'list'}),{items:[]});assert.deepEqual((await request('load')).library,library);
 }));

 test(mode+': owned print cancellation remains available after setup reopens and preserves Photo',{timeout:30000},()=>fixture(mode,async({instance,request,root})=>{
  await complete(request);await request('photo',{action:'new',params:{width:8,height:8,name:'Preserved print neighbor'}});await request('photo',{action:'save'});const before=await request('photo',{action:'inspect'}),id=require('node:crypto').randomUUID(),folder=path.join(root,'canvas','print-jobs',id);
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100">'+Array.from({length:4000},(_,i)=>'<rect x="'+(i%200)+'" y="'+(i%100)+'" width="2" height="2" fill="red"/>').join('')+'</svg>',input={svgPages:Array(20).fill(svg),sizes:Array(20).fill({width:200,height:100}),fonts:[],bleedMm:0,cropMarks:false,standard:'pdf'};
  let settled=false;const pending=request('print',{id,input}).then(value=>{settled=true;return {value};},error=>{settled=true;return {error};});
  try{
   const deadline=Date.now()+5000;let started=false;while(Date.now()<deadline&&!settled){try{started=(await fs.stat(path.join(folder,'print',id+'.json'))).isFile();}catch(error){if(error.code!=='ENOENT')throw error;}if(started)break;await new Promise(resolve=>setTimeout(resolve,5));}
   assert(started&&!settled,'Observe the owned print job before canceling it.');await request('setup',{command:'reopen'});assert.deepEqual(await request('print-cancel',{id}),{canceled:true});const outcome=await pending;assert.match(outcome.error?.message||'',/canceled/);assert.equal((await instance.status()).busy,false);await assert.rejects(fs.stat(folder),e=>e.code==='ENOENT');
   await assert.rejects(request('print',{id,input}),/Complete setup/);await complete(request);assert.deepEqual(await request('photo',{action:'inspect'}),before);
   const small={...input,svgPages:['<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="red"/></svg>'],sizes:[input.sizes[0]]},result=await request('print',{id:require('node:crypto').randomUUID(),input:small});assert.equal(Buffer.from(result.base64,'base64').subarray(0,5).toString(),'%PDF-');assert.equal((await instance.status()).busy,false);
  }finally{await request('print-cancel',{id});await pending;}
 }));

 test(mode+': owned design cancellation stops its worker after setup reopens and preserves Photo',{timeout:30000},()=>fixture(mode,async({instance,request,root})=>{
  await complete(request);await request('photo',{action:'new',params:{width:8,height:8,name:'Preserved Photo'}});await request('photo',{action:'save'});const before=await request('photo',{action:'inspect'}),id=require('node:crypto').randomUUID(),folder=path.join(root,'canvas','design-raster',id);
  const scene={width:16,height:16,background:null,fonts:[],objects:Array.from({length:1000},()=>({kind:'rect',width:2,height:2,matrix:[1,0,0,1,8,8],opacity:1,fill:'#204080'}))};
  let settled=false;const pending=request('design-raster',{id,scene}).then(value=>{settled=true;return {value};},error=>{settled=true;return {error};});
  try{
   const deadline=Date.now()+5000;let started=false;while(Date.now()<deadline&&!settled){try{started=(await fs.stat(folder)).isDirectory();}catch(error){if(error.code!=='ENOENT')throw error;}if(started)break;await new Promise(resolve=>setTimeout(resolve,5));}
   assert(started&&!settled,'Observe the owned native export before canceling it.');await request('setup',{command:'reopen'});assert.deepEqual(await request('design-cancel',{id}),{canceled:true});
   const outcome=await pending;assert.match(outcome.error?.message||'',/canceled/);assert.equal((await instance.status()).busy,false);await assert.rejects(fs.stat(folder),e=>e.code==='ENOENT');
   await assert.rejects(request('design-raster',{id,scene}),/Complete setup/);await complete(request);assert.deepEqual(await request('photo',{action:'inspect'}),before);
   const next=await request('design-raster',{id:require('node:crypto').randomUUID(),scene:{...scene,objects:[]}});assert.equal(next.compositor,'linear-f32');assert.equal((await instance.status()).busy,false);
  }finally{await request('design-cancel',{id});await pending;}
 }));

 test(mode+': an owned original-copy capture can cancel after setup reopens without unlocking native work',{timeout:30000},()=>fixture(mode,async({request,root,instance})=>{
  const {encode}=require('fast-png'),{convertBaseSmart}=require('../../src/photo-smart-convert.mjs'),graph={source:'data:image/png;base64,'+Buffer.from(encode({width:2,height:2,channels:4,data:new Uint8Array(16).fill(255)})).toString('base64')};convertBaseSmart(graph);await assert.rejects(request('photo',{action:'capture-original-smart',id:'setup-copy',graph}),/Complete setup/);await complete(request);
  const capture=await request('photo',{action:'capture-original-smart',id:'setup-copy',graph});assert.match((await instance.status()).reason,/original smart-object copy/);await request('setup',{command:'reopen'});await assert.rejects(request('photo',{action:'render-graph',id:'still-gated',graph}),/Complete setup/);let failure;
  try{await request('photo',{action:'finish-original-smart',token:capture.token,keep:false});}catch(error){failure=error;}finally{if(failure){await complete(request);await request('photo',{action:'finish-original-smart',token:capture.token,keep:false});}}
  assert.ifError(failure);assert.equal((await instance.status()).busy,false);assert.equal((await request('setup',{command:'state'})).completed,false);for(const file of [path.join(root,'canvas/history',capture.token+'.json'),path.join(root,'canvas/photo-engine/history',capture.token+'.pcraft')])await assert.rejects(fs.stat(file),e=>e.code==='ENOENT');await assert.rejects(request('photo',{action:'render-graph',id:'still-gated-after-cancel',graph}),/Complete setup/);
 }));

 test(mode+': linked-source chooser identifies its desktop host, respects setup and keeps paths private',{timeout:30000},async()=>{
  let chosen,calls=0,seen;
  await fixture(mode,async({request,root,host})=>{
   const {encode}=require('fast-png'),file=path.join(root,'chosen.png');await fs.writeFile(file,Buffer.from(encode({width:2,height:2,channels:4,data:new Uint8Array(16).fill(255)})));
   await assert.rejects(request('photo',{action:'import-linked-source'}),/Complete setup/);assert.equal(calls,0);await complete(request);
   assert.deepEqual(await request('photo',{action:'import-linked-source'}),{canceled:true});assert.equal(seen.parent,host.window);assert.equal(seen.options.title,'Link local smart-object source — '+(mode==='standalone'?'Canvas':'MatiQ Solutions'));
   chosen=file;const imported=await request('photo',{action:'import-linked-source'});assert(!JSON.stringify(imported).includes(root));const stored=JSON.parse(await fs.readFile(path.join(root,'canvas','imports',imported.nativeSource.id+'.json'),'utf8'));assert.equal(stored.localSource,await fs.realpath(file));assert.equal(calls,2);
  },()=>{},{dialog:{async showOpenDialog(parent,options){calls++;seen={parent,options};return chosen?{canceled:false,filePaths:[chosen]}:{canceled:true,filePaths:[]};}}});
 });




 test(mode+': versioned Type conversion stays setup-gated and preserves actual preview pixels',{timeout:30000},()=>fixture(mode,async({request,instance})=>{
  const {encode}=require('fast-png'),{convertVectorSmart}=require('../../src/photo-vector-smart.mjs'),graph={source:'data:image/png;base64,'+Buffer.from(encode({width:120,height:80,channels:4,data:Uint8Array.from({length:120*80*4},(_,i)=>[30,40,50,255][i%4])})).toString('base64'),vectorLayers:[{id:'words',name:'Words',type:'text',text:'Type',font:'Inter',size:24,x:4,y:4,w:110,h:65,color:'#208040'}]};
  await assert.rejects(request('photo',{action:'preview-graph',id:'gated-type',graph}),/Complete setup/);await complete(request);const before=await request('photo',{action:'preview-graph',id:'type-before',graph});convertVectorSmart(graph,'words');assert.equal(graph.vectorLayers[0].transforms[0].appearanceVersion,1);const after=await request('photo',{action:'preview-graph',id:'type-after',graph});assert.equal(after.base64,before.base64);assert.equal((await instance.status()).busy,false);await request('setup',{command:'reopen'});await assert.rejects(request('photo',{action:'preview-graph',id:'gated-type-again',graph}),/Complete setup/);
 }));
 test(mode+': PAT chooser is setup-gated, names its host and preserves unsaved native work',{timeout:30000},async()=>{
  let chosen,seen,calls=0;await fixture(mode,async({request,root})=>{
   await assert.rejects(request('photo',{action:'import-pattern-tile'}),/Complete setup/);assert.equal(calls,0);await complete(request);assert.deepEqual(await request('photo',{action:'import-pattern-tile'}),{canceled:true});assert.equal(seen.title,'Choose pattern tile — '+(mode==='standalone'?'Canvas':'MatiQ Solutions'));assert(seen.filters[0].extensions.includes('pat'));
   chosen=path.join(root,'Chosen.PAT');await fs.writeFile(chosen,require('../fixtures/pat-file.cjs').patFile([{name:'One'},{name:'Two'}]));await request('photo',{action:'new',params:{width:8,height:8,name:'Preserve active Photo'}});const before=await request('photo',{action:'inspect'});
   try{const result=await request('photo',{action:'import-pattern-tile'});assert.deepEqual(result.patterns.map(t=>t.name),['One','Two']);assert.deepEqual(await request('photo',{action:'inspect'}),before);assert.deepEqual(await fs.readdir(path.join(root,'canvas','pattern-inspection')),[]);assert(!JSON.stringify(result).includes(root));}finally{await request('photo',{action:'save'});}
  },()=>{},{dialog:{async showOpenDialog(parent,options){calls++;seen=options;return chosen?{canceled:false,filePaths:[chosen]}:{canceled:true};}}});
 });
 test(mode+': Photo local-face chooser names the actual host, stays setup-gated and preserves active work',{timeout:30000},async()=>{
  let chosen,seen,calls=0;await fixture(mode,async({request,root,host})=>{
   await assert.rejects(request('photo',{action:'import-type-face'}),/Complete setup/);assert.equal(calls,0);await complete(request);assert.deepEqual(await request('photo',{action:'import-type-face'}),{canceled:true});assert.equal(seen.title,'Choose local font face — '+(mode==='standalone'?'Canvas':'MatiQ Solutions'));
   chosen=path.resolve(__dirname,'../../vendor/designcraft/assets/fonts/SourceSans3-It.ttf');const bytes=await fs.readFile(chosen),face=await request('photo',{action:'import-type-face'});assert.equal(face.base64,bytes.toString('base64'));assert.equal(face.hash,require('node:crypto').createHash('sha256').update(bytes).digest('hex'));assert.equal(face.name,'SourceSans3-It.ttf');assert(!JSON.stringify(face).includes(path.dirname(chosen)));assert.deepEqual(await fs.readdir(path.join(root,'canvas','font-inspection')),[]);
   chosen=path.join(root,'invalid.ttf');await fs.writeFile(chosen,'invalid font');await assert.rejects(request('photo',{action:'import-type-face'}),/font|decode/i);assert.deepEqual(await fs.readdir(path.join(root,'canvas','font-inspection')),[]);
  },()=>{},{dialog:{async showOpenDialog(parent,options){calls++;seen=options;return chosen?{canceled:false,filePaths:[chosen]}:{canceled:true};}}});
 });
 test(mode+': local font metadata is setup-gated, isolated and cleaned after success or failure',{timeout:30000},()=>fixture(mode,async({request,root,instance})=>{
  const input=async file=>({base64:(await fs.readFile(path.resolve(__dirname,'../..',file))).toString('base64')});
  const regular=await input('vendor/designcraft/assets/fonts/SourceSans3-Regular.ttf');
  await assert.rejects(request('font-inspect',regular),/Complete setup/);await complete(request);
  await request('photo',{action:'new',params:{width:8,height:8,name:'Preserve active Photo'}});
  const before=await request('photo',{action:'inspect'});
  try{
   for(const [file,weight,style]of [['SourceSans3-Regular.ttf',400,'normal'],['SourceSans3-Bold.ttf',700,'normal'],['SourceSans3-It.ttf',400,'italic']]){
    const info=await request('font-inspect',await input('vendor/designcraft/assets/fonts/'+file));assert.equal(info.weight,weight);assert.equal(info.style,style);assert.equal(info.weight_range,undefined);assert.equal(info.variable,false);
   }
   const variable=await request('font-inspect',await input('node_modules/@fontsource-variable/inter/files/inter-latin-wght-normal.woff2'));assert.equal(variable.variable,true);assert.deepEqual(variable.weight_range,[100,900]);
   await assert.rejects(request('font-inspect',{base64:Buffer.from('invalid font').toString('base64')}),/font|decode/i);
   await assert.rejects(request('font-inspect',{base64:'not-base64'}),/font/i);
   assert.deepEqual(await request('photo',{action:'inspect'}),before);assert.equal((await instance.status()).busy,true,'Font inspection must preserve unsaved Photo state.');
   assert.deepEqual(await fs.readdir(path.join(root,'canvas','font-inspection')),[]);
  }finally{await request('photo',{action:'save'});}
 }));

 test(mode+': rendering choice reaches native Photo and design PNG with visible backend state',{timeout:30000},()=>fixture(mode,async({request})=>{
  await complete(request);await request('photo',{action:'new',params:{width:8,height:8,mode:'rgb',depth:32}});
  const cpu=await request('photo',{action:'render'});assert.equal(cpu.rendering.requested,'cpu');assert.equal(cpu.rendering.backend,'cpu');assert.equal(cpu.rendering.initializations,0);await request('photo',{action:'save'});
  await request('setup',{command:'review',id:'rendering',value:'auto'});await request('setup',{command:'complete'});
  const first=await request('photo',{action:'render'}),second=await request('photo',{action:'render'});assert.equal(first.rendering.requested,'auto');assert.equal(second.rendering.initializations,first.rendering.initializations);assert.equal(first.rendering.precision,'f32');if(first.rendering.backend==='cpu')assert(first.rendering.fallback);else assert.equal(first.rendering.backend,'gpu');
  const design=await request('design-raster',{id:require('node:crypto').randomUUID(),scene:{width:8,height:8,background:'#808080',objects:[],fonts:[]}});assert.equal(design.rendering.requested,'auto');assert.equal(design.rendering.precision,'f32');
  const state=await request('rendering-state');assert.equal(state.mode,'auto');assert.deepEqual(state.photo,second.rendering);assert.deepEqual(state.design,design.rendering);
  await request('setup',{command:'review',id:'rendering',value:'cpu'});await request('setup',{command:'complete'});const restored=await request('photo',{action:'render'});assert.equal(restored.rendering.backend,'cpu');assert.equal(restored.rendering.initializations,second.rendering.initializations);
 }));
 test(mode+': refinement setup, pending-close and cleanup gates retain local state',{timeout:30000},()=>fixture(mode,async({instance,request,root})=>{
  const {encode}=require('fast-png'),data=new Uint8Array(16*16*4).fill(255),source='data:image/png;base64,'+Buffer.from(encode({width:16,height:16,data,channels:4})).toString('base64'),args={action:'prepare-refinement',id:'adapter-refine',graph:{source,nativeWidth:16,nativeHeight:16},target:{kind:'base'},selection:{source,width:16,height:16},settings:{output:'layer mask'}};
  await assert.rejects(request('photo',args),/Complete setup/);await complete(request);
  const result=await request('photo',args);
  try{
   assert.equal((await instance.status()).busy,true);assert.match((await instance.status()).reason,/Select and Mask/);await assert.rejects(instance.dispose(),/save active work/);
   await request('setup',{command:'reopen'});await assert.rejects(request('photo',args),/Complete setup/);
  }finally{await request('refinement-finish',{token:result.token,keep:false});}
  assert.equal((await instance.status()).busy,false);assert.deepEqual(await fs.readdir(path.join(root,'canvas','photo','history')).catch(error=>{if(error.code==='ENOENT')return [];throw error;}),[]);await complete(request);
 }));

 test(mode+': native design PNG remains gated after setup is dismissed or reopened',{timeout:30000},()=>fixture(mode,async({instance,request})=>{
  const input={id:require('node:crypto').randomUUID(),scene:{width:16,height:16,background:'#000000',objects:[],fonts:[]}};await assert.rejects(request('design-raster',input),/Complete setup/);assert.deepEqual(await request('design-cancel'),{canceled:false});await complete(request);const result=await request('design-raster',input);assert.equal(result.compositor,'linear-f32');assert.equal((await instance.status()).busy,false);await request('setup',{command:'reopen'});await assert.rejects(request('design-raster',input),/Complete setup/);assert.deepEqual(await request('design-cancel'),{canceled:false});
 }));
 test(mode+': PDF/X requires an explicit print-profile choice',{timeout:30000},()=>fixture(mode,async({request})=>{await complete(request);await assert.rejects(request('print',{id:'not-started',input:{standard:'pdfx4'}}),/Choose Coated FOGRA39/);}));

 test(mode+': renderer startup failure stops the prerequisite worker',{timeout:30000},()=>fixture(mode,async({request,host,restart})=>{await complete(request);host.view.webContents.loadFile=async()=>{throw Error('Synthetic renderer load failure');};await assert.rejects(restart(binary),/Synthetic renderer load failure/);}));

 test(mode+': starts the renderer before awaiting setup disk reads',{timeout:30000},()=>fixture(mode,async({request})=>{await assert.rejects(request('load'),/Complete setup/);},host=>assert.equal(host.rendererLoads,1,'Start renderer navigation before asynchronous prerequisite reads; retain the backend setup gate.')));

 test(mode+': real SDK setup gates native storage and resumes persistent choices',{timeout:30000},()=>fixture(mode,async({instance,request,root})=>{assert.equal((await request('context')).hostName,mode==='standalone'?'Canvas':'MatiQ Solutions');await assert.rejects(request('load'),/Complete setup/);await assert.rejects(request('setup',{command:'complete'}),/every required/);await assert.rejects(request('project-native',{action:'export',document:{pages:[]}}),/Complete setup/);await assert.rejects(request('project-native',{action:'restore',document:{pages:[]}}),/Complete setup/);await complete(request);const portable=await request('project-native',{action:'export',document:{pages:[]}}),restored=await request('project-native',{action:'restore',document:{pages:[]},bundle:portable});assert.deepEqual(restored.document,{pages:[]});assert.equal((await instance.status()).busy,true,'A restored native archive remains busy until its design record commits.');await assert.rejects(instance.dispose(),/save active work/);await request('project-native',{action:'finish',token:restored.token,keep:true});assert.equal((await instance.status()).busy,false);await request('library',{brands:[],folders:['Personal'],components:[]});assert.deepEqual((await request('load')).library.folders,['Personal']);const saved=JSON.parse(await fs.readFile(path.join(root,'canvas/setup.json'),'utf8'));assert.equal(saved.completed,true);assert.equal(saved.values.models,'skip');await request('setup',{command:'reopen'});await assert.rejects(request('load'),/Complete setup/);assert.equal((await request('setup',{command:'state'})).values.models,'skip');await complete(request);}));
 test(mode+': reopened setup rechecks required resources and retains optional choices',{timeout:30000},()=>fixture(mode,async({request,root,restart})=>{await complete(request);await restart(path.join(root,'missing-native-engine'));const state=await request('setup',{command:'state'});assert.equal(state.completed,false);assert.equal(state.step,0);assert.equal(state.values.storage,undefined);assert.equal(state.values.models,'skip');assert.match(state.steps.find(step=>step.id==='storage').help,/expired.*unavailable/);await assert.rejects(request('load'),/Complete setup/);await assert.rejects(request('setup',{command:'complete'}),/every required/);await restart(binary);await complete(request);assert.equal((await request('setup',{command:'state'})).completed,true);}));
 test(mode+': navigation refresh follows readiness and tool visibility',{timeout:30000},()=>fixture(mode,async({instance,request,host})=>{await assert.rejects(request('navigation-changed'),/Complete setup/);await complete(request);instance.onVisibility(false);await request('navigation-changed');assert.equal(host.showCalls.length,0);instance.onVisibility(true);assert.equal(host.showCalls.length,1);instance.onVisibility(true);assert.equal(host.showCalls.length,1);await request('navigation-changed');assert.equal(host.showCalls.length,2);}));
 test(mode+': invalid Photo saves preserve prior valid data',{timeout:30000},()=>fixture(mode,async({instance,request})=>{await complete(request);const valid={id:'retained',pages:[{width:16,height:16,objects:[]}]};await request('photo-save',valid);await assert.rejects(request('photo-save',{id:'retained',pages:[]}),/invalid pages/);assert.deepEqual((await request('photo-load')).saved,valid);assert.equal((await instance.status()).busy,false);}));
 test(mode+': saving renderer state cannot clear an unsaved native session',{timeout:30000},()=>fixture(mode,async({instance,request})=>{await complete(request);await request('photo',{action:'new',params:{width:16,height:16}});await assert.rejects(request('project-native',{action:'export',document:{pages:[]}}),/Save the open native photo/);assert.equal((await instance.status()).busy,true);await request('photo-save',{id:'renderer-graph',pages:[{width:16,height:16,objects:[]}]});assert.equal((await instance.status()).busy,true);await assert.rejects(instance.dispose(),/save active work/);await request('photo',{action:'save'});assert.equal((await instance.status()).busy,false);}));
}

for(const mode of ['standalone','hosted'])test(mode+': retained PDF choices and SVG use the native import and warning-review workflow',{timeout:20000},async()=>{
 let file,calls=0,pdfOnly=true;
 await fixture(mode,async({request,root})=>{
  await assert.rejects(request('photo',{action:'import-file',pdfOnly:true,pdf:{dpi:72,pages:[2,2]}}),/setup/i);assert.equal(calls,0);await complete(request);
  file=path.join(root,'pages.pdf');await fs.writeFile(file,require('../fixtures/pdf-import.cjs').twoPagePdf());
  const pdf=await request('photo',{action:'import-file',pdfOnly:true,pdf:{dpi:72,pages:[2,2]}});assert.deepEqual(pdf.pdfImport,{dpi:72,pages:[2,2],actualDpi:72});assert.equal(pdf.width,36);assert.equal(pdf.height,72);await fs.rm(file);
  const next=await request('photo',{action:'reimport-pdf',id:pdf.nativeSource.id,pdf:{dpi:144,pages:[1,1]}});assert.equal(calls,1);assert.deepEqual(next.pdfImport,{dpi:144,pages:[1,1],actualDpi:144});assert.equal(next.width,144);assert.equal(next.height,72);
  pdfOnly=false;file=path.join(root,'shape.svg');await fs.writeFile(file,'<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16"><rect width="24" height="16" fill="red"/></svg>');const svg=await request('photo',{action:'import-file'});assert(svg.layers.some(l=>l.kind==='Shape'));if(svg.warnings.length)await request('photo',{action:'accept-import',id:svg.nativeSource.id});await assert.rejects(request('photo',{action:'reimport-pdf',id:svg.nativeSource.id,pdf:{dpi:72,pages:[1,1]}}),/retain a PDF/);
 },()=>{},{dialog:{async showOpenDialog(window,options){calls++;if(pdfOnly)assert.deepEqual(options.filters[0].extensions,['pdf']);else{assert(options.filters[0].extensions.includes('pdf'));assert(options.filters[0].extensions.includes('svg'));}return {canceled:false,filePaths:[file]};}}});
});
for(const mode of ['standalone','hosted'])test(mode+': exact Graph tokens cancel active and queued work after setup reopens while main Photo stays intact',{timeout:30000},()=>fixture(mode,async({request,root,instance})=>{
 await complete(request);const {encode}=require('fast-png'),make=(width,height)=>({source:'data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data:Uint8Array.from({length:width*height*4},(_,i)=>[40+i%127,80,120,255][i%4])})).toString('base64')}),stable=await request('photo',{action:'render-graph',id:'ipc-cancel',graph:make(8,8)});
 await request('photo',{action:'new',params:{width:7,height:5,name:'Keep user Photo'}});await request('photo',{action:'save'});const before=await request('photo',{action:'inspect'}),store=require('../../src/native/store.cjs').createStore(path.join(root,'canvas')),saved=await store.read('graphs',stable.nativeProject.id),source=await fs.readFile(saved.checkpoint),directory=path.dirname(saved.checkpoint),active=require('node:crypto').randomUUID(),queued=require('node:crypto').randomUUID(),graph={...make(1024,1024),operations:[{label:'Lens blur',settings:{radius:100}}]},sourceFile=image=>path.join(root,'canvas','photo-engine','originals',require('node:crypto').createHash('sha256').update(Buffer.from(image.source.slice(image.source.indexOf(',')+1),'base64')).digest('hex')+'.png');
 let settled=false,waiting;const processing=request('photo',{action:'preview-graph',operationToken:active,id:'ipc-cancel',graph}).then(value=>{settled=true;return{value};},error=>{settled=true;return{error};});
 try{
  let admitted=false;for(let i=0;i<500&&!settled;i++){try{await fs.stat(sourceFile(graph));admitted=true;break;}catch(error){if(error.code!=='ENOENT')throw error;}await new Promise(resolve=>setTimeout(resolve,5));}assert(admitted&&!settled,'Observe the owned Graph operation after source admission before cancellation.');
  const queuedGraph=make(9,9);waiting=request('photo',{action:'preview-graph',operationToken:queued,id:'must-not-run',graph:queuedGraph}).then(value=>({value}),error=>({error}));const queuedCancel=await request('photo',{action:'cancel-graph',operationToken:queued});assert.equal(queuedCancel.queued,true);
  await request('setup',{command:'reopen'});assert.equal((await request('photo',{action:'cancel-graph',operationToken:active})).requested,true);assert.match((await processing).error?.message||'',/canceled/);assert.match((await waiting).error?.message||'',/canceled/);await assert.rejects(fs.stat(sourceFile(queuedGraph)),{code:'ENOENT'});
  assert.deepEqual(await store.read('graphs',stable.nativeProject.id),saved);assert.deepEqual(await fs.readFile(saved.checkpoint),source);assert.deepEqual(await fs.readdir(directory),[path.basename(saved.checkpoint)]);
  await complete(request);assert.deepEqual(await request('photo',{action:'inspect'}),before);assert.equal((await instance.status()).busy,false);
 }finally{await request('photo',{action:'cancel-graph',operationToken:active});await request('photo',{action:'cancel-graph',operationToken:queued});await processing;if(waiting)await waiting;}
}));
for(const mode of ['standalone','hosted'])test(mode+': owned source import cancels by exact token after setup reopens without changing main Photo',{timeout:60000},async()=>{
 let chosen;await fixture(mode,async({request,root,instance})=>{
  await complete(request);await request('photo',{action:'new',params:{width:7,height:5,name:'Preserve user import neighbor'}});await request('photo',{action:'save'});const before=await request('photo',{action:'inspect'}),crypto=require('node:crypto'),bytes=Buffer.from(require('fast-png').encode({width:4000,height:4000,channels:4,data:crypto.randomBytes(4000*4000*4)}));chosen=path.join(root,'chosen.png');await fs.writeFile(chosen,bytes);const originalHash=crypto.createHash('sha256').update(bytes).digest('hex'),token=crypto.randomUUID(),imports=path.join(root,'canvas','photo-engine','imports');let settled=false,snapshot;
  const pending=request('photo',{action:mode==='standalone'?'import-file':'import-linked-source',operationToken:token}).then(value=>{settled=true;return{value};},error=>{settled=true;return{error};});
  try{
   for(let i=0;i<2000&&!settled;i++){let folders=[];try{folders=await fs.readdir(imports);}catch(error){if(error.code!=='ENOENT')throw error;}for(const id of folders){const file=path.join(imports,id,'original.png');try{const stat=await fs.stat(file);if(stat.size===bytes.length)snapshot={id,file};}catch(error){if(error.code!=='ENOENT')throw error;}}if(snapshot)break;await new Promise(resolve=>setTimeout(resolve,2));}
   assert(snapshot&&!settled,'Observe the verified immutable source before canceling its owned import.');await request('setup',{command:'reopen'});assert.equal((await request('photo',{action:'cancel-graph',operationToken:token})).requested,true);assert.match((await pending).error?.message||'',/canceled/);
   const store=require('../../src/native/store.cjs').createStore(path.join(root,'canvas'));assert.equal(await store.read('imports',snapshot.id),null);assert.equal(crypto.createHash('sha256').update(await fs.readFile(snapshot.file)).digest('hex'),originalHash);await assert.rejects(fs.stat(path.join(imports,snapshot.id,'checkpoint.pcraft')),{code:'ENOENT'});assert.equal(crypto.createHash('sha256').update(await fs.readFile(chosen)).digest('hex'),originalHash);
   await complete(request);assert.deepEqual(await request('photo',{action:'inspect'}),before);assert.equal((await instance.status()).busy,false);
  }finally{await request('photo',{action:'cancel-graph',operationToken:token});await pending;}
 },()=>{},{dialog:{async showOpenDialog(){return{canceled:false,filePaths:[chosen]};}}});
});
for(const mode of ['standalone','hosted'])test(mode+': recover-graph restores a failed publication through the public route without manual record edits',{timeout:30000},()=>fixture(mode,async({request,root,instance})=>{
 await complete(request);const source='data:image/png;base64,'+Buffer.from(require('fast-png').encode({width:8,height:8,channels:4,data:Uint8Array.from({length:256},(_,i)=>[40,80,120,255][i%4])})).toString('base64'),graph={source},saved=await request('photo',{action:'render-graph',id:'public-publication',graph}),store=require('../../src/native/store.cjs').createStore(path.join(root,'canvas')),prior=await store.read('graphs',saved.nativeProject.id),checkpoint=await fs.readFile(prior.checkpoint);
 await request('photo',{action:'new',params:{width:7,height:5,name:'Preserve publication neighbor'}});await request('photo',{action:'save'});const main=await request('photo',{action:'inspect'}),pixels=(await request('photo',{action:'render',maxSide:64})).base64,directory=path.join(root,'canvas','graphs'),open=fs.open;let fault=true,refuseRestore=false;
 fs.open=async(target,...args)=>{if(fault&&refuseRestore&&path.dirname(target)===directory&&args[0]==='wx')throw Object.assign(Error('Synthetic restore write refusal.'),{code:'EACCES'});const handle=await open(target,...args);if(target===directory){const sync=handle.sync.bind(handle);handle.sync=async()=>{if(fault&&!refuseRestore){refuseRestore=true;throw Object.assign(Error('Synthetic publication committed before directory fsync failure.'),{code:'EIO'});}return sync();};}return handle;};
 try{
  await assert.rejects(request('photo',{action:'render-graph',id:'public-publication',graph:{...graph,adjustments:[{kind:'Exposure',value:10}]}}),/recovery/);const candidate=await store.read('graphs',saved.nativeProject.id);assert.notEqual(candidate.revision,prior.revision);await fs.stat(candidate.checkpoint);assert.equal((await instance.status()).busy,true);
  await request('setup',{command:'reopen'});await assert.rejects(request('photo',{action:'recover-graph'}),/cleanup/);await fs.stat(candidate.checkpoint);fault=false;assert.equal((await request('photo',{action:'recover-graph'})).requested,true);
  assert.deepEqual(await store.read('graphs',saved.nativeProject.id),prior);assert.deepEqual(await fs.readFile(prior.checkpoint),checkpoint);await assert.rejects(fs.stat(candidate.checkpoint),{code:'ENOENT'});await complete(request);assert.deepEqual(await request('photo',{action:'inspect'}),main);assert.equal((await request('photo',{action:'render',maxSide:64})).base64,pixels);assert.equal((await instance.status()).busy,false);
 }finally{fault=false;fs.open=open;await request('photo',{action:'recover-graph'});}
}));

for(const mode of ['standalone','hosted'])test(mode+': file-backed project backup uses the chooser and returns no archive payload',{timeout:20000},async()=>{
 let target,canceled=true,calls=0;
 await fixture(mode,async({request,root})=>{
  await assert.rejects(request('project-native',{action:'export-file'}),/Complete setup/);assert.equal(calls,0);await complete(request);
  assert.deepEqual(await request('project-native',{action:'export-file'}),{canceled:true});
  const id=require('node:crypto').randomUUID();target=path.join(root,'backup.mqcanvas');canceled=false;
  await request('store',{kind:'designs',action:'put',record:{id,title:'Streamed design',document:{pages:[{objects:[]}]}}});
  const result=await request('project-native',{action:'export-file',id,assetIds:[]});assert.deepEqual(result,{saved:true});
  const entries=require('fflate').unzipSync(await fs.readFile(target)),manifest=JSON.parse(Buffer.from(entries['project.json']).toString());assert.equal(manifest.title,'Streamed design');assert.equal(manifest.version,1);assert.deepEqual(Object.keys(entries),['project.json']);
  await assert.rejects(request('project-native',{action:'export-file',id,assetIds:[require('node:crypto').randomUUID()]}),/assets changed/);
 },()=>{},{dialog:{async showSaveDialog(){calls++;return {canceled,filePath:target};}}});
});

for(const mode of ['standalone','hosted'])test(mode+': staged project import is chooser-owned and cleanup remains available after setup reopens',{timeout:20000},async()=>{
 let chosen,canceled=true,calls=0;
 await fixture(mode,async({instance,request,root})=>{
  await assert.rejects(request('project-native',{action:'import-file'}),/Complete setup/);assert.equal(calls,0);await complete(request);
  assert.deepEqual(await request('project-native',{action:'import-file'}),{canceled:true});
  const assetId=require('node:crypto').randomUUID(),document={pages:[{objects:[{type:'image',src:'idb://'+assetId}]}]},manifest={format:'doory-project',version:1,title:'Device import',document,assets:[{id:assetId,path:'assets/'+assetId,name:'Reference.png',mime:'image/png',width:1,height:1}]};
  const {zipSync}=require('fflate');chosen=path.join(root,'Input.mqcanvas');await fs.writeFile(chosen,zipSync({'project.json':Buffer.from(JSON.stringify(manifest)),['assets/'+assetId]:Buffer.from([1,2,3])}));canceled=false;
  await request('photo',{action:'new',params:{width:7,height:5}});await request('photo',{action:'save'});const before=await request('photo',{action:'inspect'});
  const staged=await request('project-native',{action:'import-file'});assert.deepEqual(staged.manifest,manifest);assert.equal((await instance.status()).busy,true);assert(!JSON.stringify(staged).includes(root));
  assert.deepEqual(await request('project-native',{action:'import-entry',token:staged.token,path:'assets/'+assetId}),{encoding:'base64',size:3,data:'AQID'});
  await assert.rejects(request('project-native',{action:'import-entry',token:staged.token,path:'project.json'}),/declared project asset/);
  const restored=await request('project-native',{action:'import-restore',token:staged.token,document});assert.deepEqual(restored.document,document);assert.deepEqual(await request('photo',{action:'inspect'}),before);
  await request('setup',{command:'reopen'});await assert.rejects(request('project-native',{action:'import-finish',token:staged.token}),/explicitly/);
  assert.deepEqual(await request('project-native',{action:'import-finish',token:staged.token,keep:true}),{finished:true});assert.equal((await instance.status()).busy,false);
  assert.deepEqual(await fs.readdir(path.join(root,'canvas/photo-engine/archive-imports')),[]);
 },()=>{},{dialog:{async showOpenDialog(){calls++;return {canceled,filePaths:[chosen]};}}});
});

let projectExportRecoveryTarget;
test('Failed project export cleanup holds the adapter until its exact owned staging is removed',{timeout:20000},()=>fixture('standalone',async({instance,request,root})=>{
 await complete(request);const id=require('node:crypto').randomUUID(),target=path.join(root,'Recoverable.mqcanvas');projectExportRecoveryTarget=target;
 await request('store',{kind:'designs',action:'put',record:{id,title:'Recovery',document:{pages:[{objects:[]}]}}});
 const remove=fs.rm;let blocked=true;fs.rm=async(file,...args)=>{if(blocked&&String(file).startsWith(path.join(root,'canvas/photo-engine/archive-exports')+path.sep))throw Error('Synthetic archive removal fault');return remove(file,...args);};
 try{
  await assert.rejects(request('project-native',{action:'export-file',id,assetIds:[]}),/removal fault/);assert.equal((await instance.status()).busy,true);assert.match((await instance.status()).reason,/Retry project backup/);await assert.rejects(instance.dispose(),/Finish or save/);
  blocked=false;assert.deepEqual(await request('project-native',{action:'export-file',id,assetIds:[]}),{saved:true});assert.equal((await instance.status()).busy,false);assert.deepEqual(await fs.readdir(path.join(root,'canvas/photo-engine/archive-exports')),[]);
 }finally{blocked=false;fs.rm=remove;}
},()=>{},{dialog:{async showSaveDialog(window,options){return {canceled:false,filePath:projectExportRecoveryTarget};}}}));


for(const mode of ['standalone','hosted'])test(mode+': external atomic save holds the public adapter until its file closes',{timeout:30000},async()=>{
 let target;
 await fixture(mode,async({request,root,instance})=>{
  await complete(request);target=path.join(root,'chosen-export.png');await fs.writeFile(target,'Previous destination');const open=fs.open;let allow=false,held,temp;
  fs.open=async(name,...args)=>{const handle=await open(name,...args);if(typeof name==='string'&&name.startsWith(target+'.')){held=handle;temp=name;return new Proxy(handle,{get(object,key){if(key==='close')return async()=>{if(!allow)throw Error('External file close unconfirmed.');return object.close();};const value=Reflect.get(object,key,object);return typeof value==='function'?value.bind(object):value;}});}return handle;};
  try{
   const value={name:'Image.png',base64:Buffer.from('New export').toString('base64')};
   await assert.rejects(request('export-file',value),/close|save/i);assert(held.fd>=0);await held.stat();assert.equal(await fs.readFile(target,'utf8'),'Previous destination');assert.equal(await fs.readFile(temp,'utf8'),'New export');assert.equal((await instance.status()).busy,true);assert.equal(instance.diagnostics().graph.recovering,true);await assert.rejects(instance.dispose(),/Finish or save/);
   await assert.rejects(request('photo',{action:'recover-graph'}),/close|cleanup/i);assert(held.fd>=0);
   allow=true;assert.equal((await request('photo',{action:'recover-graph'})).requested,true);assert.equal(held.fd,-1);assert.equal((await instance.status()).busy,false);assert.equal(await fs.readFile(target,'utf8'),'Previous destination');assert.equal(await fs.readFile(temp,'utf8'),'New export');
   assert.deepEqual(await request('export-file',value),{saved:true});assert.equal(await fs.readFile(target,'utf8'),'New export');
  }finally{allow=true;fs.open=open;await request('photo',{action:'recover-graph'});if(held?.fd>=0)await held.close();}
 },()=>{},{dialog:{async showSaveDialog(){return {canceled:false,filePath:target};}}});
});


for(const mode of ['standalone','hosted'])test(mode+': restart checkpoint depth proof uses render-graph rather than ephemeral preview',{timeout:20000},()=>fixture(mode,async({request:baseRequest,root,instance})=>{
 await complete(baseRequest);const transport=require('../desktop/native-transport.cjs').createNativeTransport(),request=(...args)=>transport.deliver(args,baseRequest);transport.evaluate('()=>{window.calls=[];const original=window.canvasNativeRequest;window.canvasNativeRequest=async(name,value)=>{window.calls.push({name,action:value?.action});return original(name,value);};}');const {encode,decode}=require('fast-png'),source='data:image/png;base64,'+Buffer.from(encode({width:2,height:2,channels:4,data:Uint8Array.from({length:16},(_,i)=>[40,80,120,255][i%4])})).toString('base64'),graph={source,operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth:'32-bit float'}}]},before=structuredClone(graph);
 const preview=await request('photo',{action:'preview-graph',id:'restarted-depth',graph});assert.equal(preview.nativeProject,undefined,'Display previews do not publish checkpoints.');
 const result=await request('photo',{action:'render-graph',id:'restarted-depth',graph});assert.equal(result.nativeProject.depth,32);assert.deepEqual(decode(Buffer.from(result.base64,'base64')).data,decode(Buffer.from(preview.base64,'base64')).data);
 const record=await require('../../src/native/store.cjs').createStore(path.join(root,'canvas')).read('graphs',result.nativeProject.id);assert.equal(record.depth,32);assert((await fs.stat(record.checkpoint)).isFile());assert.deepEqual(graph,before);assert.equal((await instance.status()).busy,false);assert.deepEqual(transport.evaluate('()=>window.calls'),[{name:'photo',action:'preview-graph'},{name:'photo',action:'render-graph'}]);
}));
