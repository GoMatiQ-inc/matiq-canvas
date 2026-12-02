const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to test actual native selection coverage.');
const width=64,height=48,png=data=>'data:image/png;base64,'+Buffer.from(encode({width,height,data,channels:4})).toString('base64'),uri=result=>'data:'+result.mime+';base64,'+result.base64,alpha=(result,x,y)=>{const p=decode(Buffer.from(result.base64,'base64'));return p.data[(y*p.width+x)*4+3];},rect=(x,y,w,h,mode='replace',kind='rect')=>({kind,mode,rect:{x,y,w,h}});
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-select-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{await run({root,engine,store,renderer,select:input=>renderer.prepareSelection({width,height,...input})});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
test('Native geometry produces real feather/antialias coverage for rectangles, ellipses and lassos',{timeout:15000},()=>fixture(async({select,engine,store})=>{
 const hard=await select({shape:rect(8,8,16,16)});assert.equal(alpha(hard,8,8),255);assert.equal(alpha(hard,7,8),0);
 const feather=await select({shape:rect(8,8,16,16),settings:{feather:2}});assert.equal(alpha(feather,8,8),92);assert.equal(alpha(feather,7,8),61);assert.equal(alpha(feather,12,12),249);
 for(const [shape,settings]of [[rect(8,8,16,16,'replace','ellipse'),{antiAlias:true}],[{kind:'lasso',points:[{x:8,y:8},{x:24,y:8},{x:8,y:24}]},{antiAlias:true,feather:1}]]){
  const result=await select({shape,settings}),image=decode(Buffer.from(result.base64,'base64'));assert.equal(alpha(result,12,12),255);assert(image.data.some((v,i)=>i%4===3&&v>0&&v<255),'Antialiased or feathered geometry must have partial edge coverage.');
 }
 const sharp=await select({shape:rect(8,8,16,16,'replace','ellipse'),settings:{antiAlias:false}}),pixels=decode(Buffer.from(sharp.base64,'base64'));assert(pixels.data.every((v,i)=>i%4!==3||v===0||v===255));
 assert.deepEqual((await engine.request('session.list')).documents,[]);assert.deepEqual(await store.list('graphs'),[],'Selection preparation must not create saved graph checkpoints.');
}));
test('Add/subtract/intersect preserve raster-only and soft selection masks without a shape history',{timeout:15000},()=>fixture(async({select})=>{
 const data=new Uint8Array(width*height*4);for(let y=8;y<24;y++)for(let x=8;x<24;x++)data.set([255,255,255,128],(y*width+x)*4);const source=png(data);
 const added=await select({shape:rect(32,8,8,8,'add'),existingSource:source});assert.equal(alpha(added,12,12),128);assert.equal(alpha(added,35,12),255);
 const subtracted=await select({shape:rect(8,8,8,8,'subtract'),existingSource:uri(added)});assert.equal(alpha(subtracted,12,12),0);assert.equal(alpha(subtracted,20,20),128);assert.equal(alpha(subtracted,35,12),255);
 const intersected=await select({shape:rect(16,16,8,8,'intersect'),existingSource:uri(subtracted)});assert.equal(alpha(intersected,20,20),128);assert.equal(alpha(intersected,35,12),0);
 const empty=await select({shape:rect(0,0,width,height,'subtract'),existingSource:uri(intersected)});assert.equal(empty.empty,true);assert(decode(Buffer.from(empty.base64,'base64')).data.every((v,i)=>i%4!==3||v===0));
 const soft=await select({shape:rect(8,8,16,16),settings:{feather:2}}),mixed=await select({shape:rect(32,8,8,8,'add'),existingSource:uri(soft)});assert.equal(alpha(mixed,8,8),92);assert.equal(alpha(mixed,7,8),61);
}));
test('Native selections keep original crop coordinates and drive real clipped painting',{timeout:15000},()=>fixture(async({select,renderer})=>{
 const coverage=await select({shape:rect(18,10,8,8),settings:{feather:0}});assert.equal(alpha(coverage,20,12),255);assert.equal(alpha(coverage,4,4),0);const data=new Uint8Array(width*height*4);for(let i=0;i<data.length;i+=4)data.set([64,128,96,255],i);
 const result=await renderer.render({id:'selected-crop-paint',graph:{source:png(data),crop:{x:16,y:8,w:32,h:24},strokes:[{tool:'brush',points:[{x:20,y:12}],size:40,color:'#ff0000',settings:{hardness:100},selectionSource:uri(coverage)}]}}),image=decode(Buffer.from(result.base64,'base64')),pixel=(x,y)=>[...image.data.slice((y*image.width+x)*4,(y*image.width+x)*4+4)];assert.deepEqual(pixel(4,4),[255,0,0,255]);assert.deepEqual(pixel(20,12),[64,128,96,255]);
 const row=await select({shape:rect(0,20,width,1),settings:{line:'row'}});assert.equal(alpha(row,4,20),255);assert.equal(alpha(row,4,21),0);
}));
test('Preparation restores preexisting document focus and closes only its temporary document on failure',{timeout:15000},()=>fixture(async({select,engine})=>{
 await engine.request('doc.new',{name:'Keep first',width,height});await engine.request('doc.new',{name:'Keep second',width,height});await engine.request('engine.execute',{command:'document.activate',params:{document:0}});const before=await engine.request('session.list');await select({shape:rect(8,8,8,8)});assert.deepEqual(await engine.request('session.list'),before);
 const corrupt=Buffer.alloc(32);Buffer.from([137,80,78,71,13,10,26,10]).copy(corrupt);corrupt.writeUInt32BE(width,16);corrupt.writeUInt32BE(height,20);await assert.rejects(select({shape:rect(8,8,8,8,'add'),existingSource:'data:image/png;base64,'+corrupt.toString('base64')}));assert.deepEqual(await engine.request('session.list'),before);
 await engine.request('doc.close',{index:1});await engine.request('doc.close',{index:0});
}));
test('Selection preparation rejects malformed geometry, oversized coverage and unsupported combinations',{timeout:15000},()=>fixture(async({select})=>{
 for(const input of [{width:4097,shape:rect(0,0,1,1)},{width:4096,height:4096,shape:rect(0,0,1,1)},{shape:rect(0,0,2,2,'unknown')},{shape:{kind:'lasso',points:[{x:0,y:0}]}},{shape:rect(0,0,1,1),settings:{antiAlias:'yes'}},{shape:rect(0,0,1,1),settings:{feather:251}},{shape:rect(0,0,1,1,'add'),existingSource:'data:image/png;base64,invalid'}])await assert.rejects(select(input));
}));
test('Native mask modifiers change coverage without creating image operations',{timeout:15000},()=>fixture(async({select,store})=>{
 const original=await select({shape:rect(8,8,16,16)}),source=uri(original),modify=(operation,amount=2,extra={})=>select({shape:{kind:'modify',operation},existingSource:source,settings:{amount,...extra}});
 const inverse=await modify('inverse');assert.equal(alpha(inverse,12,12),0);assert.equal(alpha(inverse,2,2),255);
 const expanded=await modify('expand');assert.equal(alpha(expanded,7,16),255);const contracted=await modify('contract');assert.equal(alpha(contracted,8,16),0);assert.equal(alpha(contracted,12,16),255);
 const feathered=await modify('feather');assert.equal(alpha(feathered,8,8),92);assert.equal(alpha(feathered,7,8),61);const smooth=await modify('smooth');assert.equal(alpha(smooth,8,8),0);assert.equal(alpha(smooth,12,12),255);const border=await modify('border');assert.equal(alpha(border,8,8),255);assert.equal(alpha(border,16,16),0);
 const cropped=await modify('expand',4,{crop:{x:8,y:8,w:16,h:16}});assert.equal(alpha(cropped,7,16),0);assert.equal(alpha(cropped,8,16),255);assert.deepEqual(await store.list('graphs'),[]);
}));
test('Empty and invalid modifier masks fail safely or preserve explicit empty coverage',{timeout:15000},()=>fixture(async({select,engine})=>{
 const source=png(new Uint8Array(width*height*4)),empty=await select({shape:{kind:'modify',operation:'expand'},existingSource:source,settings:{amount:2}});assert.equal(empty.empty,true);assert.equal(alpha(empty,12,12),0);
 for(const input of [{shape:{kind:'modify',operation:'unknown'},existingSource:source},{shape:{kind:'modify',operation:'expand'}},{shape:{kind:'modify',operation:'border'},existingSource:source,settings:{amount:201}},{shape:{kind:'modify',operation:'feather'},existingSource:source,settings:{amount:0}},{shape:{kind:'modify',operation:'expand'},existingSource:source,settings:{applyAtCanvasBounds:'yes'}}])await assert.rejects(select(input));assert.deepEqual((await engine.request('session.list')).documents,[]);
}));


test('Curved work paths produce Bézier selection coverage rather than their control polygon',{timeout:15000},()=>fixture(async({select,renderer,engine})=>{
 const points=[{x:8,y:24},{x:32,y:0},{x:56,y:24},{x:32,y:48}],shape={kind:'path',path:{points,curved:true},mode:'replace'},curve=await select({shape,settings:{antiAlias:true}}),polygon=await select({shape:{kind:'lasso',points,mode:'replace'},settings:{polygonal:true}});
 assert.equal(alpha(curve,32,4),0,'The quadratic contour stays below its top control point.');assert.equal(alpha(polygon,32,4),255);assert.equal(alpha(curve,32,24),255);
 const soft=await select({shape,settings:{feather:2}});assert.notEqual(soft.base64,curve.base64);
 const hard=await select({shape,settings:{antiAlias:false}});assert(decode(Buffer.from(hard.base64,'base64')).data.every((v,i)=>i%4!==3||v===0||v===255));
 for(const mode of ['add','subtract','intersect']){const out=await select({shape:{...shape,mode},existingSource:uri(curve)});assert.equal(alpha(out,32,24),mode==='subtract'?0:255);}
 const source=png(Uint8Array.from({length:width*height*4},(_,i)=>[64,128,96,255][i%4])),painted=await renderer.render({id:'path-selection-paint',graph:{source,strokes:[{tool:'pencil',points:[{x:32,y:4},{x:32,y:24}],size:12,color:'#ff0000',settings:{hardness:100},selectionSource:uri(curve)}]}}),image=decode(Buffer.from(painted.base64,'base64'));assert.deepEqual([...image.data.slice((4*width+32)*4,(4*width+32)*4+4)],[64,128,96,255]);assert.deepEqual([...image.data.slice((24*width+32)*4,(24*width+32)*4+4)],[255,0,0,255]);assert.deepEqual((await engine.request('session.list')).documents,[]);
}));

test('Path selection rejects malformed anchors and retains explicit straight geometry and document focus',{timeout:15000},()=>fixture(async({select,engine})=>{
 await engine.request('doc.new',{name:'Keep path source',width,height});const before=await engine.request('session.list'),points=[{x:8,y:24,smooth:true},{x:32,y:0},{x:56,y:24},{x:32,y:48}];
 const straight=await select({shape:{kind:'path',path:{points,curved:false}}});assert.equal(alpha(straight,32,4),255,'An explicit straight path must override smooth-point hints.');assert.deepEqual(await engine.request('session.list'),before);
 for(const path of [undefined,{points:[]},{points:points.slice(0,2)},{points:[null,...points]},{points:[{x:NaN,y:0},...points]},{points:Array(10001).fill({x:0,y:0})},{points,curved:'yes'}]){await assert.rejects(select({shape:{kind:'path',path}}),/finite anchors|curved-path state/);assert.deepEqual(await engine.request('session.list'),before);}
 await engine.request('doc.close',{index:0});
}));
