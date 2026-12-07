const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript'),{webcrypto}=require('node:crypto');
// Execute the actual export registry adapter with isolated IPC/renderer fixtures.
// Native pixels and desktop behavior have separate real-worker journeys.
async function fixture(failNative=false,cleanupFailure=false,objects=[]){
 let format,legacyCalls=0,controller;const calls=[],bridge={async request(name,value){calls.push({name,value});if(name==='context')return{simulated:false};if(name==='design-cancel'){if(cleanupFailure&&value?.id)throw Error('Synthetic cleanup remains pending');return{canceled:false};}if(name==='design-raster'){if(cleanupFailure)controller.abort();if(failNative||cleanupFailure)throw Error('Synthetic native processing failed');throw Error('This control-flow fixture must not claim native pixel success.');}throw Error('Unexpected fixture IPC '+name);}};
 const registry={list:()=>[],get(){return{id:'png',async run(ctx){legacyCalls++;ctx.onProgress(1);return[{blob:new Blob(['owned-preview']),filename:ctx.title+'.png'}];}};},register(value){format=value;}};
 const source=fs.readFileSync(path.resolve(__dirname,'../../src/native-design.ts'),'utf8'),script=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,exports={};
 const modules={'@/editor/engine/text/fontStack':{primaryFamily(){throw Error('This isolated control-flow fixture contains no text.');}},'./local-bytes.mjs':require('../../src/local-bytes.mjs'),'fabric':{Color:class{toHexa(){return '000000FF';}},util:{}},'@/editor/engine/serialization':{deserializeObjects:async()=>objects},'@/editor/engine/docOps':{pageSize:()=>({width:64,height:48})},'@/editor/engine/render':{stillObjects:x=>x},'@/editor/engine/export/formats':{pageMultiplier:()=>1},'@/editor/engine/export/registry':{exportFormats:registry,exportFilename:(_ctx,name)=>name,pageFilename:(title,ext,index,total)=>title+(total>1?'-'+index:'')+'.'+ext},'./local-adapter':{bridge,userFonts:async()=>[]}};
 for(const name of ['./photo-native-source.mjs','./photo-path-data.mjs','./design-text-warp.mjs','./design-font-variant.mjs','./design-blends.mjs','./design-image-filters.mjs','./photo-resample.mjs','./design-shared-fields.mjs','./design-svg-images.mjs'])modules[name]=require('../../src/'+name.slice(2));
 const paintExports={};vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.resolve(__dirname,'../../src/design-paint.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports:paintExports,require:()=>modules.fabric,Error});modules['./design-paint']=paintExports;
 const unavailable=()=>{throw Error('Add actual background/fill fixtures before exercising this path.');};modules['@/editor/engine/objects/background']={buildBackground:unavailable};modules['@/editor/engine/objects/fills']={buildFill:unavailable};
 vm.runInNewContext(script,{exports,require(name){assert(name in modules,'Add an explicit control-flow fixture for '+name);return modules[name];},Blob,AbortController,Error,DOMException,structuredClone,crypto:webcrypto,document:{createElement:()=>({getContext:()=>({})})}});
 await exports.configureNativeDesign();
 const run=async(backgrounds,onNote=()=>{})=>{controller=new AbortController();const pages=backgrounds.map((type,index)=>({page:{id:'p'+index,background:{type,color:'#000000'},objects:[]},index})),progress=[];const ctx={pages,document:{pages:pages.map(p=>p.page)},title:'Deck',options:{transparent:false,optimize:backgrounds.every(type=>type==='gradient')},engine:{adapter:{services:{fonts:{list:async()=>({results:[]})}}}},signal:controller.signal,onNote,onProgress:value=>progress.push(value)};return{files:await format.run(ctx),progress};};
 return{run,calls,prepare:exports.prepareViewportScene,legacyCalls:()=>legacyCalls};
}
test('Unsupported optimized PNG fallback keeps unique batch filenames and batch progress',async()=>{
 const f=await fixture(),{files,progress}=await f.run(['gradient','gradient','gradient']);assert.deepEqual(Array.from(files,f=>f.filename),['Deck-1.png','Deck-2.png','Deck-3.png']);assert.deepEqual(progress,[1/3,2/3,1]);assert.equal(f.legacyCalls(),3);
});
test('Native export failures never fall back to the preview renderer',async()=>{
 const f=await fixture(true);await assert.rejects(f.run(['solid']),/Synthetic native processing failed/);assert.equal(f.legacyCalls(),0);
});
test('Cleanup failure stays visible after cancellation so PNG export can retry it',async()=>{
 const f=await fixture(false,true);await assert.rejects(f.run(['solid']),/cleanup needs recovery.*retry raster export/);assert.equal(f.legacyCalls(),0);assert(f.calls.some(call=>call.name==='design-cancel'&&call.value===undefined));
});

test('Retained image viewport preparation never resolves, reads or encodes renderer display bytes',async()=>{
 const graph={source:'data:image/png;base64,DISPLAY_ONLY',nativeSource:{id:'retained-source',sourceHash:'a'.repeat(64),preview:'data:image/png;base64,DISPLAY_ONLY'},nativeWidth:32,nativeHeight:24},before=structuredClone(graph),object={id:'retained',type:'image',width:32,height:24,opacity:1,canvasPhoto:{original:{src:'https://unread.example/original.png'},graph},calcTransformMatrix:()=>[1,0,0,1,32,24],dispose(){}},f=await fixture(false,false,[object]),page={id:'page',background:{type:'solid',color:'#000000'},objects:[]},engine={adapter:{services:{fonts:{list:async()=>({results:[]})}}}};
 const scene=await f.prepare(engine,{pages:[page]},page,new AbortController().signal);assert.equal(scene.objects[0].kind,'image');assert.equal(scene.objects[0].graph.source,undefined);assert.equal(scene.objects[0].graph.nativeSource.preview,undefined);assert.equal(scene.objects[0].graph.nativeSource.sourceHash,graph.nativeSource.sourceHash);assert.deepEqual(graph,before);
});
