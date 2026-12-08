const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),{encode}=require('fast-png');
const {createStore}=require('../../src/native/store.cjs'),{createPatternPresets}=require('../../src/native/pattern-presets.cjs');
const source=(color,depth=8)=>'data:image/png;base64,'+Buffer.from(encode({width:1,height:1,channels:4,depth,data:depth===16?Uint16Array.from([color,20000,30000,40000]):Uint8Array.from([color,20,30,128])})).toString('base64');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-pattern-presets-')),store=createStore(root),act=createPatternPresets(store);try{await run({root,store,act});}finally{await store.idle();await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}}
test('Saved patterns preserve exact bytes, precision, names and reopen independently of documents',()=>fixture(async({store,act})=>{
 assert.deepEqual(await act({action:'list'}),{items:[]});const tile=source(1000,16),saved=await act({action:'save',source:tile,name:'Chosen tile'}),document={patternSource:tile,patternName:'Chosen tile'};
 assert.equal(saved.item.depth,16);assert.equal(saved.item.source,tile);assert.equal((await act({action:'save',source:tile,name:'Another name'})).existing,true);assert.equal((await act({action:'list'})).items.length,1);
 await act({action:'rename',id:saved.item.id,name:'Renamed'});const reopened=createPatternPresets(store);assert.equal((await reopened({action:'list'})).items[0].name,'Renamed');await act({action:'remove',id:saved.item.id});assert.deepEqual(await act({action:'list'}),{items:[]});assert.deepEqual(document,{patternSource:tile,patternName:'Chosen tile'});
}));
test('Concurrent pattern saves serialize without losing either choice; invalid edits preserve the catalog',()=>fixture(async({store,act})=>{
 await Promise.all([act({action:'save',source:source(1),name:'One'}),act({action:'save',source:source(2),name:'Two'})]);const before=await store.read('state','pattern-presets');assert.equal(before.items.length,2);
 for(const change of [{action:'save',source:'https://example.com/tile.png',name:'Remote'},{action:'save',source:source(3),name:' Bad '},{action:'rename',id:before.items[0].id,name:'bad\nname'},{action:'remove',id:'missing'}])await assert.rejects(act(change));
 assert.deepEqual(await store.read('state','pattern-presets'),before);await act({action:'rename',id:before.items[0].id,name:'Retry succeeds'});
}));
test('Pattern count admission refuses an extra preset and leaves existing saved data intact',()=>fixture(async({store,act})=>{
 for(let i=0;i<32;i++)await act({action:'save',source:source(i),name:'Tile '+i});const before=await store.read('state','pattern-presets');await assert.rejects(act({action:'save',source:source(32),name:'Extra'}),/32/);assert.deepEqual(await store.read('state','pattern-presets'),before);
}));
test('Malformed saved catalogs fail visibly without being repaired or overwritten',()=>fixture(async({store,act})=>{
 for(const items of [null,[null]]){await store.write('state','pattern-presets',{schema:1,items});await assert.rejects(act({action:'list'}),/Preserve|preserve/);assert.deepEqual(await store.read('state','pattern-presets'),{schema:1,items});}
}));
test('Pattern byte admission refuses excessive real PNG data without changing saved tiles',{timeout:20000},()=>fixture(async({store,act})=>{
 let seed=1;const make=()=>{const data=new Uint8Array(1024*1024*4);for(let i=0;i<data.length;i++){seed=(Math.imul(seed,1664525)+1013904223)>>>0;data[i]=seed>>>24;}return 'data:image/png;base64,'+Buffer.from(encode({width:1024,height:1024,channels:4,data})).toString('base64');};
 for(let i=0;i<3;i++)await act({action:'save',source:make(),name:'Large '+i});const before=await store.read('state','pattern-presets');await assert.rejects(act({action:'save',source:make(),name:'Too much'}),/16 MiB/);assert.deepEqual(await store.read('state','pattern-presets'),before);
}));
test('A failed pattern save preserves the previous catalog and permits an explicit retry',()=>fixture(async({store,act})=>{
 await act({action:'save',source:source(1),name:'Retained'});const before=await store.read('state','pattern-presets'),write=store.write;store.write=async()=>{throw Error('Synthetic disk write failure. Retry saving the preset.');};
 await assert.rejects(act({action:'save',source:source(2),name:'New'}),/Synthetic disk write failure/);assert.deepEqual(await store.read('state','pattern-presets'),before);store.write=write;await act({action:'save',source:source(2),name:'New'});assert.equal((await act({action:'list'})).items.length,2);
}));
