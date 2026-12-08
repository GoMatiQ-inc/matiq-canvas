const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{nativeFilter}=require('../../src/native/smart.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify native tone workflows.');
const data=Uint8Array.from({length:48*32*4},(_,i)=>{const p=Math.floor(i/4),x=p%48,y=Math.floor(p/48),v=x<24?30:180;return [v+(y%4)*12,v+20,v+35,255][i%4];}),source='data:image/png;base64,'+Buffer.from(encode({width:48,height:32,channels:4,data})).toString('base64');
const cases=[['White balance',{temperature:60,tint:20}],['Local contrast',{amount:80}],['Shadows / highlights',{shadows:70,highlights:40,radius:4}]],pixels=out=>Buffer.from(decode(Buffer.from(out.base64,'base64')).data);
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-tone-workflows-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{await run({root,engine,store,renderer});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}}
test('Native tone workflows retain real smart filters at integer and float depths with mask and opacity controls',{timeout:50000},()=>fixture(async({engine,renderer,store})=>{
 for(const depth of ['8-bit','16-bit','32-bit float']){
  const base={source,operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth}}]},original=await renderer.render({id:'tone-original-'+depth,graph:base});
  for(const [label,settings]of cases){
   const graph={...base,operations:[...base.operations,{label,settings,opacity:100}]},before=structuredClone(graph),changed=await renderer.render({id:'tone-'+label+depth,graph});assert.deepEqual(graph,before);assert.notDeepEqual(pixels(changed),pixels(original),label+' must process native pixels.');
   const record=await store.read('graphs',changed.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});try{const doc=await engine.request('doc.inspect');assert(doc.layers.some(l=>l.kind==='Smart Object'&&l.smartFilters?.length));assert.deepEqual(pixels(await engine.request('canvas.render',{maxSide:4096})),pixels(changed));}finally{await engine.request('doc.close',{index:opened.index});}
   graph.operations.at(-1).opacity=0;assert.deepEqual(pixels(await renderer.render({id:'tone-disabled-opacity',graph})),pixels(original));
   const mask=new Uint8Array(48*32*4);for(let y=0;y<32;y++)for(let x=0;x<24;x++)mask.set([255,255,255,255],(y*48+x)*4);
   graph.operations[graph.operations.length-1]={label,settings:{...settings,useSelection:true},selection:{source:'data:image/png;base64,'+Buffer.from(encode({width:48,height:32,channels:4,data:mask})).toString('base64')}};
   const masked=pixels(await renderer.render({id:'tone-masked',graph})),prior=pixels(original);for(let y=0;y<32;y++)for(let x=30;x<48;x++){const at=(y*48+x)*4;assert.deepEqual(masked.subarray(at,at+4),prior.subarray(at,at+4));}
  }
 }
}));
test('Tone settings reject unsupported ranges and retain the pinned native command mapping',()=>{
 for(const [label,settings]of [['White balance',{temperature:101}],['White balance',{tint:NaN}],['Local contrast',{amount:-101}],['Shadows / highlights',{radius:251}],['Shadows / highlights',{shadows:'50'}]])assert.throws(()=>nativeFilter({label,settings}));
 assert.equal(nativeFilter({label:'White balance'}).command,'filter.cameraRaw');assert.equal(nativeFilter({label:'Local contrast'}).params.clarity,0);assert.equal(nativeFilter({label:'Shadows / highlights'}).command,'image.adjustments.shadowsHighlights');
 const {filterFields}=require('../../src/photo-tools.mjs');for(const [label]of cases)assert(filterFields(label).some(f=>f.id==='useSelection'));
});
