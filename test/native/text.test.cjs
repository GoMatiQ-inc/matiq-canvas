const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {encode,decode}=require('fast-png'),{PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Set CANVAS_NATIVE_ENGINE to qualify native editable text.');
async function fixture(run){const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-type-')),engine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});try{const data=new Uint8Array(160*100*4).fill(255),source='data:image/png;base64,'+Buffer.from(encode({width:160,height:100,data,channels:4})).toString('base64');await run({root,engine,store,renderer,source});}finally{const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),e=>e.code==='ESRCH');await fs.rm(root,{recursive:true,force:true});}}
const text={type:'text',name:'Editable type',x:8,y:8,w:140,h:60,size:24,font:'Source Serif 4',text:'Canvas',color:'#225588'};
test('Bundled native type renders the chosen font/color and stays editable in checkpoints and PSD',{timeout:30000},()=>fixture(async({renderer,source,engine,store})=>{
 for(const font of ['Source Serif 4','Source Sans 3','Inter','JetBrains Mono']){
  const graph={source,vectorLayers:[{...text,font}]},result=await renderer.render({id:'type-'+font,graph}),png=decode(Buffer.from(result.base64,'base64'));
  let colored=0;for(let i=0;i<png.data.length;i+=4)if([34,85,136].every((v,j)=>Math.abs(v-png.data[i+j])<=1))colored++;assert(colored>10,font+' must render the chosen sRGB color, not silently substitute or omit text.');
  const record=await store.read('graphs',result.nativeProject.id);await engine.request('doc.open',{path:record.checkpoint});const info=await engine.request('doc.inspect'),layer=info.layers.find(l=>l.name===text.name);assert(layer,'Keep editable native type in the layer tree.');const details=await engine.request('engine.execute',{command:'type.info',params:{layer:layer.id}});assert.equal(details.text,'Canvas');assert(JSON.stringify(details).includes(font));assert.equal((await engine.request('canvas.render',{maxSide:4096})).base64,result.base64);
  const output=path.join(path.dirname(record.checkpoint),'editable-type.psd'),saved=await engine.request('doc.save',{path:output,format:'psd'});assert.deepEqual(saved.warnings||[],[]);await engine.request('doc.close');await engine.request('doc.open',{path:output});const reopened=await engine.request('doc.inspect');const restored=reopened.layers.find(l=>l.name===text.name);assert.equal((await engine.request('engine.execute',{command:'type.info',params:{layer:restored.id}})).text,'Canvas');await engine.request('doc.close');
 }
}));
test('Native font loading rejects escaped paths, malformed fonts and unqualified family substitution',{timeout:10000},()=>fixture(async({root,engine,renderer,source})=>{
 await assert.rejects(engine.request('canvas.registerFont',{path:path.resolve(__dirname,'../../vendor/designcraft/assets/fonts/Inter-Regular.ttf')}),/inside the tool data/);
 const invalid=path.join(root,'invalid.ttf');await fs.writeFile(invalid,'not a font');await assert.rejects(engine.request('canvas.registerFont',{path:invalid}),/could not be decoded/);
 await assert.rejects(renderer.render({id:'missing-font',graph:{source,vectorLayers:[{...text,font:'Unqualified missing font'}]}}),/Other local fonts/);
 assert.equal((await renderer.render({id:'recovery-after-font-failure',graph:{source,vectorLayers:[{...text,font:'Inter'}]}})).width,160);
}));
