const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{encode,decode}=require('fast-png');
const {toolFields}=require('../../src/photo-tools.mjs'),{nativeStroke}=require('../../src/native/paint.cjs'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to verify actual painting-option effects.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-paint-options-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{await run({engine,renderer,store});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
const source=()=>{const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<64;x++)data.set([64,128,96,255],(y*64+x)*4);return 'data:image/png;base64,'+Buffer.from(encode({width:64,height:48,channels:4,data})).toString('base64');},pixel=r=>{const p=decode(Buffer.from(r.base64,'base64'));return [...p.data.slice((24*p.width+32)*4,(24*p.width+32)*4+4)];};
test('Paint options expose supported tool-specific controls and reject malformed loop choices',()=>{
 for(const tool of ['blur','sharpen','smudge'])assert(toolFields(tool).some(f=>f.id==='strength'&&f.label==='Strength'));
 for(const tool of ['spotHeal','remove'])assert.equal(toolFields(tool).some(f=>f.id==='aligned'),false);
 assert.equal(toolFields('remove').some(f=>f.id==='method'),false);assert(toolFields('remove').some(f=>f.id==='closeLoops'));assert(toolFields('spotHeal').some(f=>f.id==='method'));
 assert.throws(()=>nativeStroke({tool:'remove',points:[{x:1,y:1}],settings:{closeLoops:'false'}}),/loop/i);
});
test('Remove closes an enclosing stroke only when chosen and preserves native replay at every depth',{timeout:45000},()=>fixture(async({renderer,engine,store})=>{
 const ink={tool:'pencil',points:[{x:32,y:24}],size:16,color:'#ff0000',settings:{hardness:100}},points=[{x:20,y:12},{x:44,y:12},{x:44,y:36},{x:20,y:36},{x:20,y:12}];
 for(const depth of ['8-bit','16-bit','32-bit float'])for(const closeLoops of [false,true]){
  const graph={source:source(),operations:[{label:'Image color and depth',settings:{model:'RGB',profile:'sRGB',depth}}],strokes:[ink,{tool:'remove',points,size:4,settings:{hardness:100,sample:'current layer',closeLoops}}]},before=structuredClone(graph),result=await renderer.render({id:'remove-loop-'+depth+'-'+closeLoops,graph});assert.deepEqual(graph,before);
  if(closeLoops)assert(pixel(result)[0]<128,'Enclosed removal must repair the red object, not just its boundary.');else assert.deepEqual(pixel(result),[255,0,0,255],'Brush-only removal must preserve an object the stroke never touched.');
  const record=await store.read('graphs',result.nativeProject.id),opened=await engine.request('doc.open',{path:record.checkpoint});assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);await engine.request('doc.close',{index:opened.index});
 }
}));
test('Blur and Sharpen strength change actual native pixels without changing image alpha',{timeout:15000},()=>fixture(async({renderer})=>{
 const data=new Uint8Array(64*48*4);for(let y=0;y<48;y++)for(let x=0;x<64;x++)data.set([48+(x%4)*32,64+(y%4)*32,72+((x+y)%4)*24,128],(y*64+x)*4);
 const image='data:image/png;base64,'+Buffer.from(encode({width:64,height:48,channels:4,data})).toString('base64');
 for(const tool of ['blur','sharpen']){const frames=[];for(const strength of [1,100]){const graph={source:image,strokes:[{tool,points:[{x:24,y:24},{x:40,y:24}],size:16,settings:{hardness:100,strength}}]},result=await renderer.render({id:tool+'-strength-'+strength,graph});frames.push(decode(Buffer.from(result.base64,'base64')).data);for(let k=3;k<data.length;k+=4)assert.equal(frames.at(-1)[k],128,'Strength must not change image transparency.');}assert.notDeepEqual(frames[0],frames[1],tool+' must honor Strength rather than just retaining its number.');}
}));
