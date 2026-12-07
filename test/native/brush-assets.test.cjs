const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{createHash}=require('node:crypto'),{encode,decode}=require('fast-png');
const {NativeBrushAssets}=require('../../src/native/brush-assets.cjs'),{PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify native PNG sampled brush retention.');
function asset(value=0){const width=8,height=8,data=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set(x<2?[value,value,value,255]:y===0?[0,0,0,128]:x===7&&y===7?[0,0,0,128]:[255,255,255,255],(y*width+x)*4);const bytes=Buffer.from(encode({width,height,channels:4,data}));return{hash:createHash('sha256').update(bytes).digest('hex'),name:'Retained '+value,source:'data:image/png;base64,'+bytes.toString('base64'),width,height};}
const stroke=asset=>({tool:'brush',brush:{asset:asset.hash}});
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-brush-assets-')),engine=new PhotoEngine({binary,root}),manager=new NativeBrushAssets({engine,root}),execute=(command,params={})=>engine.request('engine.execute',{command,params});try{await run({root,engine,manager,execute});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}}
test('Retained PNG brush validation rejects missing, duplicate, changed and overbudget assets before native mutation',{timeout:20000},()=>fixture(async({manager,execute})=>{
 const {validateBrushAssets}=await import('../../src/photo-brush-assets.mjs'),tip=asset(),before=await execute('brush.presets.list');
 assert.deepEqual(validateBrushAssets([tip],[stroke(tip)]),[tip]);assert.throws(()=>validateBrushAssets([],[stroke(tip)]),/Restore the original/);assert.throws(()=>validateBrushAssets([tip,tip],[]),/unique/);
 await assert.rejects(manager.prepare([{...tip,hash:'f'.repeat(64)}],[stroke({hash:'f'.repeat(64)})]),/changed/);
 await assert.rejects(manager.prepare([{...tip,width:7}],[stroke(tip)]),/changed/);
 assert.throws(()=>validateBrushAssets([{...tip,width:2501}],[]),/2500/);assert.throws(()=>validateBrushAssets(Array.from({length:33},()=>tip),[]),/32/);
 assert.deepEqual(await execute('brush.presets.list'),before);
}));
test('Native PNG sampled tips retain luminance/alpha shape and pressure without changing selected brush or documents',{timeout:20000},()=>fixture(async({root,engine,manager,execute})=>{
 const tip=asset(),beforeBrush=await execute('brush.get'),beforeSession=await engine.request('session.list'),mapped=await manager.prepare([tip],[stroke(tip)]),name=mapped.get(tip.hash);assert.equal(name,'Canvas Brush '+tip.hash);assert.deepEqual(await execute('brush.get'),beforeBrush);assert.deepEqual(await engine.request('session.list'),beforeSession);
 const inventory=await execute('brush.presets.list'),owned=inventory.presets.find(p=>p.name===name);assert.equal(owned.tip,'sampled');assert.equal(owned.builtin,false);assert.deepEqual(await fs.readdir(path.join(root,'brush-assets')),[]);
 async function stamp(pressure,settings={}){await engine.request('doc.new',{width:64,height:64,background:'transparent'});await execute('paint.stroke',{preset:name,points:[[32,32,pressure]],size:24,color:'#ff0000',opacity:1,brush:{pressureSize:false,pressureOpacity:false,...settings}});const png=decode(Buffer.from((await engine.request('canvas.render',{maxSide:64})).base64,'base64'));await engine.request('doc.close');return png;}
 const normal=await stamp(1),alpha=[];for(let y=0;y<64;y++)for(let x=0;x<64;x++){const a=normal.data[(y*64+x)*4+3];if(a)alpha.push({x,y,a});}assert(alpha.length>0);assert(alpha.some(p=>p.a>240));assert(alpha.some(p=>p.a>90&&p.a<170));const left=alpha.filter(p=>p.x<32).reduce((s,p)=>s+p.a,0),right=alpha.filter(p=>p.x>=32).reduce((s,p)=>s+p.a,0);assert(left>right*1.5,'Retain the asymmetric sampled tip rather than substituting a round brush.');
 const low=await stamp(.25,{pressureSize:true}),high=await stamp(1,{pressureSize:true}),painted=image=>Array.from(image.data).filter((v,i)=>i%4===3&&v>0).length;assert(painted(high)>painted(low)*2,'Native sampled tips must consume pressure size.');
 const faint=await stamp(.25,{pressureOpacity:true}),strong=await stamp(1,{pressureOpacity:true}),coverage=image=>Array.from(image.data).reduce((s,v,i)=>s+(i%4===3?v:0),0);assert(coverage(strong)>coverage(faint)*2,'Native sampled tips must consume pressure opacity.');
}));
test('Owned native tip cache reuses and evicts only its presets and refuses unowned name collisions',{timeout:20000},()=>fixture(async({manager,execute,engine,root})=>{
 await execute('brush.presets.save',{name:'Unowned neighbor'});const original=await execute('brush.presets.list'),tips=Array.from({length:9},(_,i)=>asset(i*4));let imports=0;const request=engine.request.bind(engine);manager.engine={request:async(method,value)=>{if(method==='canvas.importBrushTip'){imports++;assert(Buffer.byteLength(JSON.stringify(value))<1024);assert(value.path.endsWith('tip.png'));}return request(method,value);}};
 await manager.prepare(tips,[stroke(tips[0])]);await manager.prepare(tips,[stroke(tips[0])]);assert.equal(imports,1);
 for(const tip of tips.slice(1))await manager.prepare(tips,[stroke(tip)]);const inventory=await execute('brush.presets.list');assert(!inventory.presets.some(p=>p.name==='Canvas Brush '+tips[0].hash));assert(inventory.presets.some(p=>p.name==='Unowned neighbor'));assert.equal(manager.entries.size,8);
 await manager.dispose();assert.deepEqual(await execute('brush.presets.list'),original);assert.deepEqual(await fs.readdir(path.join(root,'brush-assets')),[]);
 await execute('brush.presets.save',{name:'Canvas Brush '+tips[0].hash});await assert.rejects(manager.prepare(tips,[stroke(tips[0])]),/unowned preset/);assert((await execute('brush.presets.list')).presets.some(p=>p.name==='Canvas Brush '+tips[0].hash));
}));
test('PNG native import errors clean owned files/presets while preserving foreign presets',{timeout:20000},()=>fixture(async({manager,execute,engine,root})=>{
 const tip=asset(),before=await execute('brush.presets.list'),request=engine.request.bind(engine);
 manager.engine={request:async(method,value)=>{const result=await request(method,value);if(method==='canvas.importBrushTip')throw Error('Synthetic response failure after native import.');return result;}};
 await assert.rejects(manager.prepare([tip],[stroke(tip)]),/Synthetic response failure/);assert.deepEqual(await execute('brush.presets.list'),before);assert.equal(manager.entries.size,0);assert.deepEqual(await fs.readdir(path.join(root,'brush-assets')),[]);
}));
test('Native PNG brush boundary refuses outside-root, oversized geometry/bytes and paint-free images without preset mutation',{timeout:20000},()=>fixture(async({engine,root,execute,manager})=>{
 const tip=asset(),name='Canvas Brush '+tip.hash,request=params=>engine.request('canvas.importBrushTip',params),before=await execute('brush.presets.list'),beforeBrush=await execute('brush.get'),beforeSession=await engine.request('session.list');
 await assert.rejects(request({path:path.join(root,'..','outside-tip.png'),name}),/denied|outside|root/i);
 const geometry=Buffer.from(tip.source.slice(22),'base64');geometry.writeUInt32BE(2501,16);const file=path.join(root,'geometry.png');await fs.writeFile(file,geometry);await assert.rejects(request({path:file,name}),/one megapixel.*2500/);
 const large=path.join(root,'oversized.png');await fs.writeFile(large,Buffer.alloc(8*1024*1024+1));await assert.rejects(request({path:large,name}),/eight MiB/);
 await assert.rejects(request({path:file,name:'Foreign preset'}),/stable/);
 const white=Buffer.from(encode({width:8,height:8,channels:4,data:new Uint8Array(8*8*4).fill(255)})),blank={...tip,hash:createHash('sha256').update(white).digest('hex'),source:'data:image/png;base64,'+white.toString('base64')};
 await assert.rejects(manager.prepare([blank],[stroke(blank)]),/no paint|white or transparent/);
 assert.deepEqual(await execute('brush.presets.list'),before);assert.deepEqual(await execute('brush.get'),beforeBrush);assert.deepEqual(await engine.request('session.list'),beforeSession);assert.deepEqual(await fs.readdir(path.join(root,'brush-assets')),[]);
}));
test('PNG brush inspector verifies native paint while retaining exact portable PNG bytes and cleaning its engine',{timeout:20000},()=>fixture(async({root})=>{
 const {inspectBrushAsset}=require('../../src/native/brush-assets.cjs'),tip=asset(),bytes=Buffer.from(tip.source.slice(22),'base64'),before=await fs.readdir(root),result=await inspectBrushAsset({binary,root,bytes,name:tip.name});
 assert.deepEqual(result.asset,tip);assert.deepEqual(Buffer.from(result.asset.source.slice(22),'base64'),bytes);assert.deepEqual(await fs.readdir(root),before);
 const blank=Buffer.from(encode({width:8,height:8,channels:4,data:new Uint8Array(8*8*4).fill(255)}));await assert.rejects(inspectBrushAsset({binary,root,bytes:blank,name:'No paint'}),/no paint|white or transparent/);assert.deepEqual(await fs.readdir(root),before);
}));
test('A genuine one-megapixel PNG larger than the RPC command budget imports by capability path only',{timeout:30000},()=>fixture(async({engine,root,manager})=>{
 const width=1024,height=1024,data=require('node:crypto').randomBytes(width*height*4),bytes=Buffer.from(encode({width,height,channels:4,data}));assert(bytes.length>1024*1024);const tip={hash:createHash('sha256').update(bytes).digest('hex'),name:'Large sampled source',source:'data:image/png;base64,'+bytes.toString('base64'),width,height},request=engine.request.bind(engine);let maxCommand=0;
 manager.engine={request:async(method,params)=>{maxCommand=Math.max(maxCommand,Buffer.byteLength(JSON.stringify({method,params})));assert(!JSON.stringify(params).includes(tip.source));return request(method,params);}};
 const mapped=await manager.prepare([tip],[stroke(tip)]);assert.equal(mapped.get(tip.hash),'Canvas Brush '+tip.hash);assert(maxCommand<1024);assert.deepEqual(await fs.readdir(path.join(root,'brush-assets')),[]);await manager.dispose();
}));
