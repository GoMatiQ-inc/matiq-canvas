const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to test native smart selections.');
const w=120,h=100,uri=data=>'data:image/png;base64,'+Buffer.from(encode({width:w,height:h,data,channels:4})).toString('base64'),image=fn=>{const data=new Uint8Array(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++)data.set(fn(x,y),(y*w+x)*4);return uri(data);},alpha=(r,x,y)=>{const png=decode(Buffer.from(r.base64,'base64'));return png.data[(y*png.width+x)*4+3];};
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-smart-selection-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store}),source=image(x=>x<60?[16,32,48,255]:[240,224,208,255]);try{await run({root,engine,store,renderer,source,select:(graph,selection)=>renderer.render({id:'smart-selection',graph,preview:true,selectionSample:{kind:'quick',points:[{x:20,y:50}],settings:{size:8},target:{kind:'base'},...selection}})});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
test('Quick selection samples actual edited pixels or the selected layer without a model',{timeout:15000},()=>fixture(async({select,source,store,engine})=>{
 const graph={source,vectorLayers:[{id:'overlay',type:'shape',shape:'rect',name:'Cover left',x:0,y:0,w:60,h:100,fill:'#f0e0d0',opacity:100,rotation:0}]};
 const current=await select(graph);assert.equal(alpha(current,10,10),255);assert.equal(alpha(current,100,50),0);
 const composite=await select(graph,{settings:{size:8,sampleAll:true}});assert.equal(alpha(composite,100,50),255,'Visible vector edits must participate in composite sampling.');
 assert.deepEqual(await store.list('graphs'),[]);assert.deepEqual(await store.list('history'),[]);assert.deepEqual((await engine.request('session.list')).documents,[]);
}));
test('Smart composition retains soft raster masks, missed selections and original crop coordinates',{timeout:15000},()=>fixture(async({select,source})=>{
 const existingSource=image(()=>[255,255,255,128]);
 for(const [mode,left,right]of [['add',255,128],['subtract',0,128],['intersect',128,0]]){const result=await select({source},{mode,existingSource});assert.equal(alpha(result,10,50),left,mode);assert.equal(alpha(result,100,50),right,mode);}
 const missed=await select({source},{points:[{x:-100,y:-100}],existingSource});assert.equal(missed.matched,false);assert.equal(alpha(missed,100,50),128,'A missed heuristic must preserve the previous coverage.');
 const cropped=await select({source,crop:{x:16,y:8,w:80,h:64}},{points:[{x:20,y:30}]});assert.equal(alpha(cropped,20,30),255);assert.equal(alpha(cropped,10,30),0);assert.equal(alpha(cropped,90,30),0);assert.equal(cropped.width,w);assert.equal(cropped.height,h);
 const empty=await select({source},{mode:'intersect'});assert.equal(empty.empty,true);assert.equal(alpha(empty,10,50),0);
}));
test('Object and Magnetic selection return real heuristic coverage; magnetic detection width remains meaningful',{timeout:15000},()=>fixture(async({select})=>{
 const source=image((x,y)=>x>=40&&x<80&&y>=30&&y<70?[0,0,0,255]:[255,255,255,255]);
 for(const kind of ['object','magnetic']){const result=await select({source},{kind,points:kind==='object'?[{x:30,y:20},{x:90,y:80}]:[{x:43,y:33},{x:77,y:27},{x:83,y:72},{x:37,y:66}],settings:{sampleAll:true,width:10,edgeContrast:10}});assert.equal(alpha(result,60,50),255,kind);assert.equal(alpha(result,10,10),0,kind);}
 const colored=image((x,y)=>x>=40&&x<80&&y>=30&&y<70?[16,32,48,255]:[240,224,208,255]),points=[{x:43,y:33},{x:77,y:27},{x:83,y:72},{x:37,y:66}];
 const narrow=await select({source:colored},{kind:'magnetic',points,settings:{width:5}}),wide=await select({source:colored},{kind:'magnetic',points,settings:{width:15}});assert.notEqual(narrow.base64,wide.base64,'Do not ignore detection width.');
}));
test('Read-only selection restores prior native focus and rejects invalid controls',{timeout:15000},()=>fixture(async({select,source,engine})=>{
 await engine.request('doc.new',{width:8,height:8});await engine.request('doc.new',{width:8,height:8});await engine.request('engine.execute',{command:'document.activate',params:{document:0}});const before=await engine.request('session.list');await select({source});assert.deepEqual(await engine.request('session.list'),before);
 for(const selection of [{kind:'unknown'},{settings:{sampleAll:'yes'}},{kind:'magnetic',points:[{x:1,y:1}]},{settings:{size:0}},{target:{kind:'pixel',id:'absent'}}])await assert.rejects(select({source},selection));
 assert.deepEqual(await engine.request('session.list'),before);await engine.request('doc.close',{index:1});await engine.request('doc.close',{index:0});
}));

test('Returned smart coverage clips actual native painting without changing unselected pixels',{timeout:15000},()=>fixture(async({select,source,renderer})=>{
 const coverage=await select({source}),painted=await renderer.render({id:'smart-clipped-paint',graph:{source,strokes:[{tool:'brush',points:[{x:20,y:50}],size:200,color:'#ff0000',settings:{hardness:100},selectionSource:'data:image/png;base64,'+coverage.base64}]}}),png=decode(Buffer.from(painted.base64,'base64')),pixel=(x,y)=>[...png.data.slice((y*png.width+x)*4,(y*png.width+x)*4+4)];assert.deepEqual(pixel(20,50),[255,0,0,255]);assert.deepEqual(pixel(100,50),[240,224,208,255]);
}));
test('Imported native pixel identities remain valid during read-only smart selection',{timeout:15000},()=>fixture(async({root,engine,store,renderer,source,select})=>{
 const seed=await renderer.render({id:'smart-native-import-seed',graph:{source}}),record=await store.read('graphs',seed.nativeProject.id),before=await fs.readFile(record.checkpoint),{NativeFiles}=require('../../src/native/files.cjs'),files=new NativeFiles({engine,root,store}),imported=await files.import(record.checkpoint);await files.accept(imported.nativeSource.id);const target=imported.layers.find(l=>['Pixel','Background'].includes(l.kind));assert(target);
 const result=await select({source,nativeSource:imported.nativeSource,nativeTarget:target.id},{target:{kind:'native',id:target.id}});assert.equal(alpha(result,10,50),255);assert.equal(alpha(result,100,50),0);assert.deepEqual(await fs.readFile(record.checkpoint),before,'Read-only selection must preserve the retained checkpoint bytes.');
}));
test('Subtracting a feathered smart region uses alpha difference rather than inverse intersection',{timeout:15000},()=>fixture(async({select,source})=>{
 const existingSource=image(()=>[255,255,255,128]),soft=await select({source},{settings:{size:8,feather:2}}),subtracted=await select({source},{settings:{size:8,feather:2},mode:'subtract',existingSource});
 for(let x=56;x<65;x++){const expected=Math.max(0,128-alpha(soft,x,50));assert(Math.abs(alpha(subtracted,x,50)-expected)<=1,'Soft subtraction at '+x+' must keep max(0, old coverage minus new coverage); expected '+expected+', got '+alpha(subtracted,x,50));}
}));
