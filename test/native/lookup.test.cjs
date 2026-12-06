const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{NativeFiles}=require('../../src/native/files.cjs'),{NativeProjectArchive}=require('../../src/native/project-archive.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE for actual embedded LUT workflows.');
const cube=(blue=false)=>'TITLE "Canvas test"\nLUT_3D_SIZE 2\n'+Array.from({length:8},(_,i)=>blue?'0 0 1':[(i&1),((i>>1)&1),((i>>2)&1)].join(' ')).join('\n')+'\n';
const source='data:image/png;base64,'+Buffer.from(encode({width:8,height:6,channels:4,data:Uint8Array.from({length:8*6*4},(_,i)=>[64,128,96,255][i%4])})).toString('base64');
const pixel=result=>Array.from(decode(Buffer.from(result.base64,'base64')).data.subarray(0,4));
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-local-lut-')),instances=[];const open=async name=>{const folder=path.join(root,name);await fs.mkdir(folder,{recursive:true});const engine=new PhotoEngine({binary,root:folder}),store=createStore(path.join(folder,'records')),renderer=new GraphRenderer({engine,root:folder,store}),files=new NativeFiles({engine,root:folder,store}),archive=new NativeProjectArchive({engine,root:folder,store}),entry={engine,store,renderer,files,archive};instances.push(entry);return entry;};try{await run({root,open});}finally{for(const item of instances){const pid=item.engine.child?.pid;await item.engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');}await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}}
test('Embedded local LUTs use native interpolation and survive editable native/PSD and fresh portable replay',{timeout:45000},()=>fixture(async({root,open})=>{
 const a=await open('working'),b=await open('restored'),settings={lut:'custom local file',fileName:'Studio.cube',lutFormat:'cube',data:cube(),interpolation:'tetrahedral',dither:false,intensity:100};
 for(const depth of ['8-bit','16-bit','32-bit float']){
  const graph={source,operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth}}],adjustments:[{id:'lookup',kind:'Color lookup',enabled:true,settings}]};
  const identity=await a.renderer.render({id:'lut-identity-'+depth,graph});for(const [i,v]of [64,128,96,255].entries())assert(Math.abs(pixel(identity)[i]-v)<=1);
  graph.adjustments[0].settings={...settings,data:cube(true)};const blue=await a.renderer.render({id:'lut-blue-'+depth,graph});assert.deepEqual(pixel(blue),[0,0,255,255]);
  graph.adjustments[0].settings.intensity=50;const half=await a.renderer.render({id:'lut-half-'+depth,graph});assert(pixel(half)[0]>0&&pixel(half)[0]<64);assert(pixel(half)[2]>96&&pixel(half)[2]<255);
 }
 const graph={source,adjustments:[{id:'lookup',kind:'Color lookup',enabled:true,settings:{...settings,data:cube(true)}}]},before=structuredClone(graph),blue=await a.renderer.render({id:'portable-lut',graph});
 assert.deepEqual(graph,before);const document={pages:[{objects:[{canvasPhoto:{graph}}]}]},bundle=await a.archive.export(document),restored=await b.archive.restore(document,bundle);
 try{const reopened=await b.renderer.render({id:'restored-lut',graph:restored.document.pages[0].objects[0].canvasPhoto.graph});assert.equal(reopened.base64,blue.base64);}finally{await b.archive.finish(restored.token,true);}
 await assert.rejects(a.files.export(blue.nativeProject,'psd'),/tetrahedral.*trilinear/);graph.adjustments[0].settings.interpolation='trilinear';const compatible=await a.renderer.render({id:'psd-compatible-lut',graph});const file=path.join(root,'lookup.psd');await fs.writeFile(file,(await a.files.export(compatible.nativeProject,'psd')).bytes);const imported=await a.files.import(file);if(imported.warnings.length)await a.files.accept(imported.nativeSource.id);
 assert(imported.layers.some(l=>l.kind==='Adjustment'));assert.deepEqual(pixel(imported.preview),[0,0,255,255]);
 const invalid=structuredClone(graph);invalid.adjustments[0].settings.data='LUT_3D_SIZE 129\n0 0 0';await assert.rejects(a.renderer.render({id:'bad-lut',graph:invalid}),/LUT|cube|table|rows|entries/i);assert.deepEqual((await a.engine.request('session.list')).documents,[]);
 assert.deepEqual(pixel(await a.renderer.render({id:'lut-retry',graph})),[0,0,255,255]);
}));
