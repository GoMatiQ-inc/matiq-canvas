const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{randomUUID}=require('node:crypto'),{execFile}=require('node:child_process'),{decode}=require('fast-png');
const {PrintService}=require('../../src/native/print.cjs'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{DesignRaster}=require('../../src/native/design-raster.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_PRINT_ENGINE,photo=process.env.CANVAS_NATIVE_ENGINE,proofs={pdfium:process.env.CANVAS_PDF_PROOF_PYTHON,mupdf:process.env.CANVAS_MUPDF_PROOF_PYTHON};
if(!binary||!photo||Object.values(proofs).some(v=>!v))throw Error('Set exact native print/Photo workers and both pinned PDF proof Python paths; do not silently skip a renderer.');
async function fixture(run,signal){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-print-analytic-')),engine=new PhotoEngine({binary:photo,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),design=new DesignRaster({binary:photo,root:path.join(root,'jobs'),renderer,store}),service=new PrintService({binary,root:path.join(root,'print')}),pids=new Set(),children=new Set(),start=PhotoEngine.prototype.start;
 PhotoEngine.prototype.start=async function(){const out=await start.call(this);if(this.child?.pid)pids.add(this.child.pid);return out;};
 let stopping;
 const stop=()=>{stopping=Promise.allSettled([...service.active.keys()].map(id=>service.cancel(id)).concat([...design.active.keys()].map(id=>design.cancel(id))));};
 const proof=(python,args)=>new Promise((resolve,reject)=>{
  try{signal?.throwIfAborted();}catch(error){reject(error);return;}
  let result;const child=execFile(python,args,{encoding:'utf8',timeout:20000,killSignal:'SIGKILL',signal},(error,stdout)=>{result={error,stdout};});
  children.add(child);if(child.pid)pids.add(child.pid);
  child.once('error',error=>{result={error};});
  child.once('close',()=>{children.delete(child);if(result?.error)reject(result.error);else if(result)resolve(result.stdout);else reject(Error('PDF proof child closed without an output result.'));});
 });
 signal?.addEventListener('abort',stop,{once:true});
 let primary;
 try{signal?.throwIfAborted();await run({service,design,root,proof,signal});}
 catch(error){primary=error;throw error;}
 finally{
  const cleanupErrors=[],attempt=async action=>{try{await action();}catch(error){cleanupErrors.push(error);}};
  signal?.removeEventListener('abort',stop);
  try{
   if(stopping)await attempt(async()=>{const stopped=await stopping;for(const result of stopped)if(result.status==='rejected')cleanupErrors.push(result.reason);});
   await Promise.all([...children].map(child=>attempt(async()=>{const closed=new Promise(resolve=>child.once('close',resolve));child.kill('SIGKILL');await closed;})));
   for(const id of [...service.active.keys()])await attempt(()=>service.cancel(id));
   await attempt(()=>design.dispose());await attempt(()=>engine.dispose());
   for(const pid of pids)await attempt(()=>assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH'));
   await attempt(()=>assert.equal(service.busy,false));
   if(!cleanupErrors.length)await attempt(async()=>{await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');});
  }finally{PhotoEngine.prototype.start=start;}
  console.log('Analytic PDF owned cleanup',JSON.stringify({root,pids:[...pids],stopped:!cleanupErrors.length,rootRemoved:!cleanupErrors.length,errors:cleanupErrors.map(error=>error.message)}));
  if(cleanupErrors.length)throw new AggregateError([primary,...cleanupErrors].filter(Boolean),'Owned analytic PDF cleanup failed. Preserve its root and retry exact cleanup.');
 }
}

function input(kind='linear',standard='pdf'){
 const multi=kind.startsWith('multi-'),overlap=multi||kind.startsWith('overlap-'),base=multi?kind.slice(6):overlap?kind.slice(8):kind,radial=base==='radial',clip=base==='clip'||base==='last-declaration',group=['nested','multiply','screen','opaque-stops-opacity'].includes(base),blend=['multiply','screen'].includes(base)?base:'normal',fill={kind:radial?'radial':'linear',matrix:[1,0,0,1,0,0],coords:radial?[100,50,100,50,0,100]:[0,0,200,0],stops:[[0,64/255,176/255,112/255,.2],[1,208/255,80/255,144/255,.8]]},node={kind:'rect',width:200,height:100,matrix:[1,0,0,1,100,50],fill},scene={width:200,height:100,background:'#a060c0',fonts:[],objects:[node]};
 if(base==='opaque-stops-opacity')fill.stops.forEach(s=>s[4]=1);
 if(overlap)scene.objects.unshift({kind:'rect',width:140,height:60,matrix:[1,0,0,1,100,50],fill:'#40a0c0',opacity:.35});
 if(multi)scene.objects.splice(0,1,...[[20,10,130,60,'#40a0c0',.35],[80,30,100,60,'#d04080',.55],[40,60,100,30,'#60b020',.25]].map(([x,y,width,height,fill,opacity])=>({kind:'rect',width,height,matrix:[1,0,0,1,x+width/2,y+height/2],fill,opacity})));
 if(group)scene.groups=[{start:scene.objects.length-1,end:scene.objects.length,opacity:.7,blend}];
 if(clip)node.clips=[{subpaths:[{closed:true,knots:[[20,10],[180,10],[180,90],[20,90]].map(anchor=>({anchor}))}]}];
 let shape='<rect width="200" height="100" fill="url(#g)"'+(clip?' clip-path="url(#clip)"':'')+'/>';
 if(group)shape='<g opacity=".7" style="mix-blend-mode:'+blend+'">'+shape+'</g>';
 const tag=radial?'radialGradient':'linearGradient',svg='<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100"><defs><'+tag+' id="g" gradientUnits="userSpaceOnUse" '+(radial?'cx="100" cy="50" r="100"':'x1="0" y1="0" x2="200" y2="0"')+'><stop offset="0" stop-color="rgb(64,176,112)" stop-opacity=".2"/><stop offset="1" stop-color="rgb(208,80,144)" stop-opacity=".8"/></'+tag+'>'+(clip?'<clipPath id="clip"><rect x="20" y="10" width="160" height="80"/></clipPath>':'')+'</defs><rect width="200" height="100" fill="#a060c0"/>'+(overlap?'<rect x="30" y="20" width="140" height="60" fill="#40a0c0" opacity=".35"/>':'')+shape+'</svg>';
 const normalized=base==='opaque-stops-opacity'?svg.replace('stop-opacity=".2"','stop-opacity="1"').replace('stop-opacity=".8"','stop-opacity="1"'):svg;
 let source=kind==='last-declaration'?normalized.replace('fill="#a060c0"','fill="#00ff00" style="FILL:rgba(160,96,192,.5);fill:rgb(160,96,192)"'):normalized;
 if(multi)source=source.replace('<rect x="30" y="20" width="140" height="60" fill="#40a0c0" opacity=".35"/>',scene.objects.slice(0,-1).map(n=>'<rect x="'+(n.matrix[4]-n.width/2)+'" y="'+(n.matrix[5]-n.height/2)+'" width="'+n.width+'" height="'+n.height+'" fill="'+n.fill+'" opacity="'+n.opacity+'"/>').join(''));
 return {scene,request:{svgPages:[source],sizes:[{width:200,height:100}],bleedMm:0,cropMarks:false,standard,profile:'fogra39',fonts:[],analyticGradient:true,...(overlap?{analyticOverlap:true}:{})}};
}
function compare(actual,native){let sum=0,max=0,coreError=0,core=0;assert.equal(actual.width,native.width);assert.equal(actual.height,native.height);for(let y=0;y<native.height;y++)for(let x=0;x<native.width;x++){const n=(y*native.width+x)*4,a=(y*actual.width+x)*actual.channels;for(let c=0;c<3;c++){const error=Math.abs(actual.data[a+c]-native.data[n+c]);sum+=error;max=Math.max(max,error);}if(x<1||y<1||x>=native.width-1||y>=native.height-1)continue;const neighbors=[-1,0,1].flatMap(dy=>[-1,0,1].map(dx=>((y+dy)*native.width+x+dx)*4)),bands=[0,1,2].map(c=>neighbors.map(i=>native.data[i+c]));if(bands.some(v=>Math.max(...v)-Math.min(...v)>8))continue;core++;for(let c=0;c<3;c++)coreError=Math.max(coreError,Math.min(...bands[c])-actual.data[a+c],actual.data[a+c]-Math.max(...bands[c]));}return {mean:sum/(native.width*native.height*3),max,coreError,core};}
test('Actual analytic vector PDF preserves linear/radial alpha, clips and group blends in PDFium and MuPDF',{timeout:180000},t=>fixture(async({service,design,root,proof,signal})=>{
 const originalRgbProfiles=new Map(),originalIntentProfiles=new Map();
 for(const [kind,standard]of [['linear','pdf'],['last-declaration','pdf'],['radial','pdf'],['clip','pdf'],['nested','pdf'],['multiply','pdf'],['screen','pdf'],['linear','pdfx4'],['opaque-stops-opacity','pdf'],['overlap-linear','pdf'],['overlap-radial','pdf'],['overlap-clip','pdf'],['overlap-multiply','pdf'],['overlap-screen','pdf'],['overlap-linear','pdfx4'],['overlap-radial','pdfx4'],['overlap-clip','pdfx4'],['glyph-linear','pdf'],['glyph-radial','pdf'],['glyph-multiply','pdf'],['glyph-screen','pdf'],['glyph-clip','pdf'],['glyph-linear','pdfx4'],['glyph-multiply','pdfx4'],['glyph-screen','pdfx4'],['glyph-clip','pdfx4'],...['multi-linear','multi-radial','multi-clip','multi-multiply','multi-screen','multi-glyph-linear','multi-glyph-multiply'].flatMap(kind=>[[kind,'pdf'],[kind,'pdfx4']])]){
  signal.throwIfAborted();const multi=kind.startsWith('multi-'),glyph=kind.startsWith('glyph-')||kind.startsWith('multi-glyph-'),{request,scene}=input(glyph?(multi?'multi-'+kind.slice(12):'overlap-'+kind.slice(6)):kind,standard);
  if(glyph){const node=scene.objects.at(-1);delete node.width;delete node.height;Object.assign(node,{kind:'text',textId:'analytic-glyph',font:'exact',size:42,weight:400,italic:false,matrix:[1,0,0,1,25,75],warp:{warpStyle:'arc',bend:30},lines:[{text:'OO fi',x:0,y:0}]});scene.fonts=[{id:'exact',family:'Exact Inter analytic glyph',base64:(await fs.readFile(path.resolve(__dirname,'../../vendor/designcraft/assets/fonts/Inter-Regular.ttf'))).toString('base64')}];}
  const sourceBefore=structuredClone(scene),reference=await design.render(randomUUID(),scene,glyph?{outlineTargets:['analytic-glyph']}:{ });assert.deepEqual(scene,sourceBefore);signal.throwIfAborted();
  if(glyph){const row=reference.outlines[0],paths=row.referencePaths||row.paths;assert.equal(row.target,'analytic-glyph');assert(paths.length>2);request.svgPages[0]=request.svgPages[0].replace('</defs>','<clipPath id="glyph"><path d="'+paths.join(' ')+'" clip-rule="nonzero"/></clipPath></defs>').replace(/<rect width="200" height="100" fill="url\(#g\)"[^>]*\/>/,'<g clip-path="url(#glyph)">$&</g>');}
  const original=structuredClone({request,scene}),native=decode(Buffer.from(reference.base64,'base64')),result=await service.render(randomUUID(),request),file=path.join(root,kind+'-'+standard+'.pdf'),bytes=Buffer.from(result.base64,'base64');await fs.writeFile(file,bytes);signal.throwIfAborted();assert.deepEqual({request,scene},original);assert(bytes.includes(Buffer.from('/FunctionType 4')),'Retain an exact analytic vector shading function.');
  for(const [name,python]of Object.entries(proofs)){const raster=path.join(root,kind+'-'+standard+'-'+name+'.png'),report=JSON.parse(await proof(python,[path.resolve(__dirname,'../qualification/pdf-linear-proof.py'),file,raster,name])),metrics=compare(decode(await fs.readFile(raster)),native);console.log('Analytic PDF native parity',JSON.stringify({kind,standard,renderer:name,...metrics}));assert.equal(report.images,0,'Keep the vector page free of bitmap substitutes.');assert.equal(report.pages,1);if(name==='pdfium'){assert.equal(report.outputIntents,standard==='pdfx4'?1:0);assert(report.rgbProfiles.length>0,'Retain explicit source RGB color profiles.');if(kind==='linear'){originalRgbProfiles.set(standard,report.rgbProfiles);originalIntentProfiles.set(standard,report.outputIntentHashes);}if((kind.startsWith('overlap-')||multi||glyph)&&standard==='pdfx4'){assert(report.pageRgbProfile&&report.rgbProfiles.includes(report.pageRgbProfile),'Keep the owned opaque RGB page in its original managed source space.');assert.deepEqual(report.outputIntentHashes,originalIntentProfiles.get(standard),'Preserve the exact print-intent profile bytes.');assert.deepEqual(report.outputIntentSpaces,['CMYK']);}if(kind.startsWith('overlap-')||multi||glyph)for(const profile of originalRgbProfiles.get(standard))assert(report.rgbProfiles.includes(profile),'Preserve the original gradient RGB profile bytes through vector-form placement.');}assert(metrics.mean<3&&metrics.max<40&&metrics.core>40&&metrics.coreError<=6,'Preserve the existing vector interior and edge oracle: '+JSON.stringify(metrics));}
 }
},t.signal));
test('Analytic producer refuses unowned backdrops, overlaps, effects and malformed requests',{timeout:30000},()=>fixture(async({service})=>{
 for(const change of [r=>r.svgPages[0]=r.svgPages[0].replace('fill="#a060c0"','fill="rgba(160,96,192,.5)"'),r=>r.svgPages[0]=r.svgPages[0].replace('</svg>','<rect width="10" height="10" fill="white"/></svg>'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#a060c0"','fill="#a060c0" opacity=".5"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#a060c0"','fill="#a060c0" visibility="hidden"'),r=>r.svgPages[0]=r.svgPages[0].replace('id="g"','id="g" spreadMethod="repeat"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="url(#g)"','fill="url(#g)" filter="url(#unknown)"'),r=>r.svgPages[0]=r.svgPages[0].replace('<rect width="200" height="100" fill="#a060c0"/>','<g fill-opacity=".5"><rect width="200" height="100" fill="#a060c0"/></g>'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#a060c0"','fill="#a060c0" style="clip-path:url(#missing)"'),r=>r.svgPages[0]=r.svgPages[0].replace('stop-color="rgb(64,176,112)"',''),r=>r.svgPages[0]=r.svgPages[0].replace('<defs>','<defs><clipPath id="background"><rect width="200" height="100" clip-path="url(#missing)"/></clipPath>').replace('fill="#a060c0"','fill="#a060c0" clip-path="url(#background)"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#a060c0"','fill="#a060c0" style="fill:rgb(160,96,192);FILL:rgba(160,96,192,.5)"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#a060c0"','fill="#a060c0" style="width:0"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#a060c0"','fill="#a060c0" style="transform:matrix(1,0,0,1,20,0)"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#a060c0"','fill="#a060c0" style="all:initial"'),r=>r.analyticGradient='yes',r=>r.bleedMm=3,r=>r.svgPages.push(r.svgPages[0])&&r.sizes.push(r.sizes[0])]){
  const {request}=input();change(request);await assert.rejects(service.render(randomUUID(),request),/analytic|backdrop|gradient|ordinary page|explicit/i);assert.equal(service.busy,false);
 }
}));


test('Overlap producer refuses fractional or unowned prior regions and hyperlink loss',{timeout:30000},()=>fixture(async({service})=>{
 for(const change of [r=>r.svgPages[0]=r.svgPages[0].replace('x="30" y="20"','x="30.5" y="20"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#40a0c0"','fill="#40a0c0" rx="4"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#40a0c0"','fill="#40a0c0" clip-path="url(#foreign)"'),r=>r.analyticGradient=false,r=>r.analyticOverlap='yes',r=>r.links=[[{url:'https://example.com/owned-source',x:0,y:0,width:10,height:10}]]]){const {request}=input('overlap-linear');change(request);await assert.rejects(service.render(randomUUID(),request),/analytic|gradient|opaque|backdrop|overlap|region/i);assert.equal(service.busy,false);}
}));
test('Multiple prior regions refuse excess source paints and fractional or rounded neighbors',{timeout:30000},()=>fixture(async({service})=>{
 for(const mutate of [r=>r.svgPages[0]=r.svgPages[0].replace('x="80"','x="80.5"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#d04080"','fill="#d04080" rx="2"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="#60b020"','fill="#60b020" style="mix-blend-mode:screen"'),r=>r.svgPages[0]=r.svgPages[0].replace('fill="url(#g)"','fill="#404040"/><rect width="200" height="100" fill="url(#g)"')]){const {request}=input('multi-linear');mutate(request);await assert.rejects(service.render(randomUUID(),request),/analytic|gradient|opaque|backdrop|overlap|region/i);assert.equal(service.busy,false);}
}));
test('Aborted analytic proof waits for its exact owned subprocess and removes its root',{timeout:5000},async()=>{
 const controller=new AbortController();let ownedRoot,timer;
 try{await assert.rejects(fixture(async({root,proof})=>{ownedRoot=root;timer=setTimeout(()=>controller.abort(),100);await proof(process.execPath,['-e','setInterval(()=>{},1000)']);},controller.signal),{name:'AbortError'});}
 finally{clearTimeout(timer);}
 assert(ownedRoot);await assert.rejects(fs.stat(ownedRoot),e=>e.code==='ENOENT');
});
test('A cancellation failure still stops independent proof children and restores native instrumentation',{timeout:5000},async()=>{
 const controller=new AbortController(),before=PhotoEngine.prototype.start;let ownedRoot,timer,closeAttempts=0;
 try{
  await assert.rejects(fixture(async({root,proof,service})=>{
   ownedRoot=root;service.active.set('synthetic-close-failure',{});
   service.cancel=async id=>{closeAttempts++;service.active.delete(id);throw Error('Synthetic owned cancellation failure.');};
   timer=setTimeout(()=>controller.abort(),100);await proof(process.execPath,['-e','setInterval(()=>{},1000)']);
  },controller.signal),error=>{assert(error instanceof AggregateError);assert.match(error.message,/Owned analytic PDF cleanup failed/);assert(error.errors.some(item=>item.message==='Synthetic owned cancellation failure.'));assert(error.errors.some(item=>item.name==='AbortError'));return true;});
  assert.equal(closeAttempts,1);assert.equal(PhotoEngine.prototype.start,before);assert((await fs.stat(ownedRoot)).isDirectory(),'Preserve failed cleanup evidence even after the independent child exited.');
 }finally{clearTimeout(timer);assert.equal(PhotoEngine.prototype.start,before);if(ownedRoot){await fs.rm(ownedRoot,{recursive:true});await assert.rejects(fs.stat(ownedRoot),e=>e.code==='ENOENT');}}
});
