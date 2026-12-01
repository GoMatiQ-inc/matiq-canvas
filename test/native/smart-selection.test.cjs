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
 for(const selection of [{kind:'unknown'},{settings:{sampleAll:'yes'}},{kind:'magnetic',points:[{x:1,y:1}]},{settings:{size:0}},{target:{kind:'pixel',id:'absent'}},{kind:'range',settings:{sample:'constructor'}},{kind:'range',settings:{sample:'midtones',fuzziness:150}},{kind:'wand',points:[{x:1,y:1},{x:2,y:2}]}])await assert.rejects(select({source},selection));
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
test('Wand and Color Range sample actual native pixels and retain explicit empty range results',{timeout:15000},()=>fixture(async({select})=>{
 const source=image(x=>x<60?[255,0,0,255]:[0,0,255,255]),wand=await select({source},{kind:'wand',points:[{x:20,y:50}],settings:{tolerance:0,sampleAll:true}});assert.equal(alpha(wand,10,50),255);assert.equal(alpha(wand,100,50),0);
 const red=await select({source},{kind:'range',points:[],settings:{sample:'reds',sampleAll:true}});assert.equal(alpha(red,10,50),255);assert.equal(alpha(red,100,50),0);
 const inverted=await select({source},{kind:'range',points:[],settings:{sample:'sampled colors',paintColor:'#ff0000',invert:true,sampleAll:true}});assert.equal(alpha(inverted,10,50),0);assert.equal(alpha(inverted,100,50),255);
 const existingSource=image(()=>[255,255,255,128]),empty=await select({source},{kind:'range',points:[],existingSource,settings:{sample:'sampled colors',paintColor:'#00ff00',fuzziness:0,sampleAll:true}});assert.equal(empty.matched,true,'A deliberate empty color range is not a missed heuristic.');assert.equal(alpha(empty,10,50),0);assert.equal(alpha(empty,100,50),0);
 for(const [mode,expected]of [['add',128],['subtract',128],['intersect',0]]){const mixed=await select({source},{kind:'range',points:[],mode,existingSource,settings:{sample:'sampled colors',paintColor:'#00ff00',fuzziness:0,sampleAll:true}});assert.equal(alpha(mixed,10,50),expected,mode+' an empty color range');}
}));
test('Grow stays contiguous while Similar includes matching disconnected regions',{timeout:15000},()=>fixture(async({select})=>{
 const source=image(x=>x<30||x>=90?[255,0,0,255]:[0,0,255,255]),existingSource=image((x,y)=>x>=8&&x<16&&y>=8&&y<16?[255,255,255,255]:[255,255,255,0]);
 await assert.rejects(select({source},{kind:'grow',mode:'add',points:[],existingSource,settings:{tolerance:0,sampleAll:true}}),/existing mask directly/);
 for(const kind of ['grow','similar']){const result=await select({source},{kind,points:[],existingSource,settings:{tolerance:0,sampleAll:true}});assert.equal(alpha(result,20,50),255);assert.equal(alpha(result,60,50),0);assert.equal(alpha(result,100,50),kind==='grow'?0:255);}
 const empty=await select({source},{kind:'grow',points:[],existingSource:image(()=>[255,255,255,0]),settings:{sampleAll:true}});assert.equal(empty.empty,true);
}));
test('Native Subject and Sky heuristic selectors require no model installation',{timeout:15000},()=>fixture(async({select})=>{
 const subject=image((x,y)=>x>=40&&x<80&&y>=30&&y<70?[0,0,0,255]:[255,255,255,255]),selected=await select({source:subject},{kind:'subject',points:[],settings:{sampleAll:true}});assert.equal(alpha(selected,60,50),255);assert.equal(alpha(selected,5,5),0);
 const sky=image((x,y)=>y<50?[100,180,255,255]:[30,100,20,255]),result=await select({source:sky},{kind:'sky',points:[],settings:{sampleAll:true}});assert(alpha(result,30,10)>200);assert.equal(alpha(result,30,90),0);
}));
test('Sampled Color Range interprets picker colors in the actual working depth',{timeout:15000},()=>fixture(async({select})=>{
 const source=image(x=>x<60?[64,128,96,255]:[160,80,40,255]);
 for(const depth of ['8-bit','16-bit','32-bit float']){const result=await select({source,operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth}}]},{kind:'range',points:[],settings:{sample:'sampled colors',paintColor:'#408060',fuzziness:0,sampleAll:true}});assert.equal(alpha(result,10,50),255,depth+' must match the visible sampled midtone.');assert.equal(alpha(result,100,50),0,depth+' must leave a different midtone unselected.');}
}));
test('Color Range refines an existing selection while Add may extend it',{timeout:15000},()=>fixture(async({select})=>{
 const source=image(x=>x<60?[255,0,0,255]:[0,0,255,255]),existingSource=image((x,y)=>x>=8&&x<24&&y>=8&&y<24?[255,255,255,128]:[255,255,255,0]);
 const refined=await select({source},{kind:'range',points:[],existingSource,settings:{sample:'reds',sampleAll:true}});assert.equal(alpha(refined,12,12),128);assert.equal(alpha(refined,30,30),0,'Replace must refine the existing mask instead of selecting matching pixels outside it.');
 const added=await select({source},{kind:'range',points:[],mode:'add',existingSource,settings:{sample:'blues',sampleAll:true}});assert.equal(alpha(added,12,12),128);assert.equal(alpha(added,100,50),255);
 const empty=await select({source},{kind:'range',points:[],existingSource:image(()=>[255,255,255,0]),settings:{sample:'reds',sampleAll:true}});assert.equal(empty.empty,true,'An explicitly empty selection must not become an unrestricted Color Range.');
}));
test('Image-point Color Range samples the edited float scene at full precision',{timeout:15000},()=>fixture(async({select})=>{
 const source=image(x=>x<60?[64,128,96,255]:[160,80,40,255]),graph={source,adjustments:[{id:'dim-red',kind:'Exposure',settings:{exposure:-0.7}}]},settings={sample:'sampled colors',pointSample:true,sampleX:10,sampleY:50,fuzziness:0,sampleAll:true};
 const result=await select(graph,{kind:'range',points:[],settings});assert.equal(alpha(result,10,50),255);assert.equal(alpha(result,100,50),0);
 const cropped=await select({...graph,crop:{x:8,y:8,w:104,h:80}},{kind:'range',points:[],settings});assert.equal(alpha(cropped,10,50),255);assert.equal(alpha(cropped,5,50),0);
 await assert.rejects(select(graph,{kind:'range',points:[],settings:{...settings,sampleX:NaN}}),/sample X/);
}));
