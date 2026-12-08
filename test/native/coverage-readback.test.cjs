const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{encode,decode}=require('fast-png');
const {PhotoEngine}=require('../../src/native/photo.cjs'),{GraphRenderer}=require('../../src/native/graph.cjs'),{createStore}=require('../../src/native/store.cjs'),{validateCoverageSource}=require('../../src/photo-coverage-source.mjs'),{selectionCoverage,canonicalCoverage}=require('../fixtures/coverage-readback.cjs'),{withNativeOwner}=require('../fixtures/native-owner.cjs');
test('Desktop region readback retains native coverage identity, exact alpha and Magic Eraser replay without inline pixels',{timeout:20000},async t=>{
 const binary=process.env.CANVAS_NATIVE_ENGINE;assert(binary,'Choose the exact native coverage worker.');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-coverage-readback-')),engine=new PhotoEngine({binary,root}),mainEngine=new PhotoEngine({binary,root}),store=createStore(path.join(root,'records')),renderer=new GraphRenderer({engine,root,store});
 await withNativeOwner({root,signal:t.signal},async()=>{
  const width=32,height=24,data=new Uint8Array(width*height*4);for(let y=0;y<height;y++)for(let x=0;x<width;x++)data.set(x<16?[32,80,160,255]:[160,80,32,255],(y*width+x)*4);
  const source='data:image/png;base64,'+Buffer.from(encode({width,height,channels:4,data})).toString('base64'),graph={source},before=structuredClone(graph),fillSample={target:{kind:'base'},point:{x:4,y:8},settings:{tolerance:0,contiguous:true,antiAlias:false,sampleAll:false,feather:0}};
  await mainEngine.request('doc.new',{width:7,height:5,background:'white'});const main=await mainEngine.request('session.list');
  const legacy=await renderer.render({id:'legacy-region',graph,preview:true,fillSample}),retained=await renderer.render({id:'retained-region',graph,preview:true,retainCoverage:true,fillSample});
  validateCoverageSource(retained.coverageSource);assert.equal(retained.selectionSource,undefined);assert.equal(retained.width,width);assert.equal(retained.height,height);await renderer.finishCoverage(retained.coverageToken,true);
  const stroke={id:'magic',tool:'magicEraser',points:[{x:4,y:8}],opacity:50,settings:{...fillSample.settings,regionPrepared:true},coverageSource:retained.coverageSource,selectionWidth:width,selectionHeight:height},image={...graph,strokes:[stroke]},stamp=structuredClone(image);let requests=0;
  const page={evaluate(fn,supplied){return vm.runInNewContext('('+fn.toString()+')(supplied)',{supplied,structuredClone,window:{canvasDesktop:{photo:{editor:{activeImage:()=>image},state:{}}},tool:{async request(channel,value){assert.equal(channel,'photo');assert.equal(value.action,'coverage-preview');requests++;return renderer.coveragePreview(value);}}}});}};
  const selected={coverageSource:stroke.coverageSource,width:stroke.selectionWidth,height:stroke.selectionHeight},readback=await selectionCoverage(page,selected);
  assert.match(readback,/^data:image\/png;base64,/);assert.equal(readback,canonicalCoverage(legacy.selectionSource),'Native ref readback must retain every original prepared-region alpha byte.');
  const alpha=decode(Buffer.from(readback.split(',')[1],'base64'));assert.equal(alpha.data[(8*width+4)*4+3],255);assert.equal(alpha.data[(8*width+20)*4+3],0);
  const actual=await renderer.render({id:'ref-magic',graph:image}),expected=await renderer.render({id:'legacy-magic',graph:{...graph,strokes:[{...stroke,coverageSource:undefined,selectionSource:legacy.selectionSource}]}});
  assert.deepEqual(decode(Buffer.from(actual.base64,'base64')).data,decode(Buffer.from(expected.base64,'base64')).data);assert.equal(decode(Buffer.from(actual.base64,'base64')).data[(8*width+4)*4+3],128);
  assert.equal(await selectionCoverage(page,structuredClone(selected)),readback);assert.equal(requests,2);assert.deepEqual(image,stamp);assert.deepEqual(graph,before);assert.deepEqual(await mainEngine.request('session.list'),main);
 });
});
