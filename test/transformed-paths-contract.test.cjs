const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
async function fixtureDrag({failMove=false,observe={}}={}){
 const file=fs.readFileSync(require.resolve('./fixtures/transformed-paths.cjs'),'utf8'),start=file.indexOf('const drag=async(start,end)=>{'),end=file.indexOf('\n const moved=',start);assert(start>=0&&end>start);const expression=file.slice(start+'const drag='.length,end),vector={id:'path',points:[{x:13,y:26}]},image={nativeWidth:96,nativeHeight:80,crop:{x:10,y:20,w:40,h:20},vectorLayers:[vector]},state={tool:'directSelection',selectedPath:'source',selectedVector:'path'},positions=[];let ups=0,readies=0;
 const page={locator:selector=>({scrollIntoViewIfNeeded:async()=>assert.equal(selector,'#artboard'),boundingBox:async()=>({x:100,y:200,width:80,height:40}),innerText:async()=> 'The owned path gesture failed.'}),evaluate:async(fn,arg)=>vm.runInNewContext('('+fn.toString()+')(arg)',{arg,window:{canvasDesktop:{photo:{state,editor:{activeImage:()=>image}}}}}),mouse:{move:async(x,y)=>{positions.push({x,y});if(failMove&&positions.length===2)throw Error('controlled pointer move failure');},down:async()=>{},up:async()=>{ups++;observe.ups=ups;vector.points[0]={x:15,y:27};}}};
 const drag=Function('page','ready','vectorId','assert','return '+expression)(page,async()=>{readies++;},'path',assert);await drag({x:13,y:26},{x:15,y:27});return {positions,ups,readies};
}
test('Actual transformed-path fixture uses current crop origin and rendered frame for each pointer gesture',async()=>{
 const result=await fixtureDrag();assert.deepEqual(result.positions,[{x:106,y:212},{x:110,y:214}]);assert.equal(result.ups,1);assert.equal(result.readies,2);
});
test('Actual transformed-path fixture releases its pointer and reports actionable native status on failure',async()=>{
 const observe={};await assert.rejects(fixtureDrag({failMove:true,observe}),error=>/Transformed path gesture failed/.test(error.message)&&/owned path gesture failed/.test(error.message)&&error.cause?.message==='controlled pointer move failure');assert.equal(observe.ups,1,'A failed drag must always release its owned pointer.');
});

test('Actual anchor editor selects its linked saved path by an exact valid row selector',async()=>{
 const file=fs.readFileSync(process.env.CANVAS_TRANSFORMED_PATHS_FIXTURE_SOURCE||require.resolve('./fixtures/transformed-paths.cjs'),'utf8'),start=file.indexOf(' const before=await page.evaluate(id=>structuredClone('),end=file.indexOf('const x=page.getByRole',start);assert(start>=0&&end>start);
 const seen=[],page={evaluate:async()=>({sourcePath:'selected-path'}),locator:selector=>{seen.push(selector);assert.equal(selector,'[data-path-id="selected-path"]');return {getByRole:(role,{name})=>{assert.equal(role,'button');assert.equal(name,'Edit anchors');return {click:async()=>{}};}};}};
 await Function('page','world','paths','vectorId','assert','return (async()=>{'+file.slice(start,end)+'})()')(page,async()=>[{x:2,y:3}],async()=>{},'selected-vector',assert);assert.equal(seen.length,1);
});
