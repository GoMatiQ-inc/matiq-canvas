const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const {pointProjective,inverseProjective,projectiveFromQuad}=require('../../src/photo-path-pose.mjs');
const {transformParams}=require('../../src/photo-transform.mjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Provide the actual native worker for perspective path editing.');
for(const mode of ['perspective','distort'])test('Perspective path anchor inverse preserves the native '+mode+' frame across edits and reopen',{timeout:30000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-path-projective-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});let opened;
 try{
  const points=[{x:0,y:0},{x:16,y:0},{x:16,y:12},{x:0,y:12}],vector={id:'linked',type:'path',sourcePath:'outline',name:'Editable perspective',x:16,y:16,w:16,h:12,rotation:27,points,closed:true,fill:'#ff0000',stroke:'#0000ff',strokeWidth:1,transforms:[{matrix:[1,.1,.15,1,2,1],afterMask:0},{settings:{transform:mode,...(mode==='perspective'?{perspectiveX:20,perspectiveY:-5}:{tlX:5,tlY:8,trX:95,trY:-5,brX:110,brY:100,blX:-10,blY:95})},afterMask:0},{settings:{transform:'free transform',angle:11,scaleX:110,scaleY:90,dx:2},afterMask:0}]},graph={source:'data:image/png;base64,'+Buffer.from(encode({width:64,height:64,data:new Uint8Array(64*64*4).fill(255),channels:4})).toString('base64'),vectorLayers:[vector],paths:[{id:'outline',name:'Linked perspective',points:points.map(p=>({x:p.x+16,y:p.y+16})),closed:true}]};
  async function geometry(result){
   const record=await store.read('graphs',result.nativeProject.id);opened=await engine.request('doc.open',{path:record.checkpoint});const layers=(await engine.request('doc.inspect')).layers,layer=layers.find(l=>l.name===vector.name),shape=await engine.request('engine.execute',{command:'shape.info',params:{layer:layer.id}}),saved=await engine.request('engine.execute',{command:'path.info',params:{name:'Canvas - Linked perspective'}});
   assert.deepEqual(saved.path,shape.path);await engine.request('doc.close',{index:opened.index});opened=undefined;return shape.path.subpaths[0].knots.map(k=>({x:k.anchor[0],y:k.anchor[1]}));
  }
  const result=await renderer.render({id:'projective-path',graph}),pose=result.workPathTransforms.linked;assert.equal(pose.matrix,null);assert.equal(pose.projective.length,9);assert.equal(pose.actions.length,3);
  const native=await geometry(result),world=points.map(p=>pointProjective(pose.projective,p));for(let i=0;i<points.length;i++)for(const axis of ['x','y'])assert(Math.abs(native[i][axis]-world[i][axis])<1e-8,'Match native shape anchors after the complete transform chain.');
  const frozen=structuredClone(graph);frozen.vectorLayers[0].transforms.forEach((action,i)=>{if(pose.actions[i].projective)action.projective=structuredClone(pose.actions[i].projective);else action.matrix=pose.actions[i];});
  const before=decode(Buffer.from(result.base64,'base64')),stable=await renderer.render({id:'projective-frozen',graph:frozen}),after=decode(Buffer.from(stable.base64,'base64'));assert.deepEqual(after.data,before.data,'Retain exact native placement before changing any anchor.');
  const changed={x:world[0].x+3,y:world[0].y-2},local=pointProjective(inverseProjective(pose.projective),changed);Object.assign(frozen.vectorLayers[0].points[0],local);
  frozen.paths[0].points[0]={x:local.x+vector.x,y:local.y+vector.y};const edited=await renderer.render({id:'projective-edited',graph:frozen}),anchors=await geometry(edited);
  for(let i=0;i<points.length;i++)for(const axis of ['x','y'])assert(Math.abs(anchors[i][axis]-(i===0?changed:world[i])[axis])<1e-8,'Move only the selected displayed anchor without redefining the perspective frame.');
  const {NativeFiles}=require('../../src/native/files.cjs'),files=new NativeFiles({engine,root,store}),output=await files.export(edited.nativeProject,'pcraft'),file=path.join(root,'editable.pcraft');await fs.writeFile(file,output.bytes);opened=await engine.request('doc.open',{path:file});const saved=await engine.request('engine.execute',{command:'path.info',params:{name:'Canvas - Linked perspective'}});for(let i=0;i<points.length;i++)for(let a=0;a<2;a++)assert(Math.abs(saved.path.subpaths[0].knots[i].anchor[a]-anchors[i][a?'y':'x'])<1e-8);await engine.request('doc.close',{index:opened.index});opened=undefined;
 }finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),e=>e.code==='ENOENT');}
});
test('Perspective anchor admission rejects singular, crossing, horizon and ambiguous retained transforms',()=>{
 assert.throws(()=>projectiveFromQuad({rect:[0,0,10,10],quad:[[0,0],[10,10],[10,0],[0,10]]}),/non-crossing/);
 assert.throws(()=>inverseProjective([1,0,0,0,0,0,0,0,1]),/invertible/);
 assert.throws(()=>projectiveFromQuad({rect:[0,0,1e-300,10],quad:[[0,0],[10,0],[10,10],[0,10]]}),/source rectangle/);
 assert.throws(()=>pointProjective([1,0,0,0,1,0,1,0,0],{x:0,y:2}),/horizon/);
 assert.throws(()=>pointProjective([1,0,0,0,1,0,1,0,1],{x:-2,y:2}),/horizon/);
 assert.throws(()=>transformParams({matrix:[1,0,0,1,0,0],settings:{transform:'perspective'},projective:{rect:[0,0,10,10],quad:[[0,0],[10,0],[10,10],[0,10]]}}),/original/);
});
