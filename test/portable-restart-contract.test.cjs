const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {remapProjectNative}=require('../src/project-native-refs.mjs');
test('Desktop restart captures all retained Photo sources after portable import invalidates native caches',()=>{
 const photo={graph:{nativeProject:{id:'machine-local-cache',depth:32},operations:[{label:'Image color and depth',settings:{depth:32}}]}},before={id:'portable-design',pages:[{objects:[{id:'first',canvasPhoto:photo}]},{objects:[{id:'second',canvasPhoto:structuredClone(photo)}]}]},restored=remapProjectNative(before,new Map());assert.equal(restored.pages[0].objects[0].canvasPhoto.graph.nativeProject,undefined);
 const source=fs.readFileSync(process.env.CANVAS_DESKTOP_RESTART_SOURCE||require.resolve('./desktop/journey.cjs'),'utf8'),start=source.indexOf('const retainedDesign=()=>'),end=source.indexOf(',expectedRetainedDesign=',start);assert(start>=0&&end>start,'Capture editable sources before the actual app restart.');
 const snapshot=vm.runInNewContext('('+source.slice(start+'const retainedDesign='.length,end)+')()', {window:{canvasDesign:{getDocument:()=>restored,getTitle:()=> 'Portable design'}}});
 assert.deepEqual(JSON.parse(JSON.stringify(snapshot)),{title:'Portable design',photos:restored.pages.flatMap(page=>page.objects).map(node=>({id:node.id,photo:node.canvasPhoto}))});assert.equal(snapshot.photos.length,2);
});
test('Reopened transformed path must rebuild at the original native depth',async()=>{
 const source=fs.readFileSync(process.env.CANVAS_TRANSFORMED_REOPEN_SOURCE||require.resolve('./fixtures/transformed-paths.cjs'),'utf8'),start=source.indexOf('if(nativeDepth!==undefined)'),end=source.indexOf('const resumed=',start);assert(start>=0&&end>start);
 const verify=Function('page','assert','nativeDepth','return (async()=>{'+source.slice(start,end)+'})()');
 const graph={id:'saved-image',operations:[{label:'Image color and depth',settings:{depth:'32-bit float'}}]},before=structuredClone(graph);let calls=0;
 const page=depth=>({evaluate:async fn=>vm.runInNewContext('('+fn.toString()+')()', {window:{canvasDesktop:{photo:{state:{doc:{id:'saved-photo'},nativePreview:{graph:JSON.stringify(graph)}},editor:{activeImage:()=>graph}}},tool:{request:async(name,payload)=>{calls++;assert.equal(name,'photo');assert.equal(payload.action,'preview-graph');assert.equal(payload.id,'saved-photo:saved-image:restart-depth');assert.equal(payload.graph,graph);return {nativeProject:{depth}};}}}})});
 await verify(page(32),assert,32);
 await assert.rejects(verify(page(16),assert,32),/original native precision/);assert.equal(calls,2);assert.deepEqual(graph,before,'Depth proof must not mutate the retained source.');
});

test('Restart readiness rejects an unloaded renderer and the wrong project title',()=>{
 const source=fs.readFileSync(process.env.CANVAS_RESTART_READINESS_SOURCE||require.resolve('./desktop/journey.cjs'),'utf8'),marker="page=mode==='standalone'?shell:await workspace();await page.waitForFunction(",start=source.indexOf(marker,source.indexOf('const retainedDesign=()=>')),end=source.indexOf(',expectedRetainedDesign.',start);assert(start>=0&&end>start);
 const predicate=source.slice(start+marker.length,end),ready=window=>vm.runInNewContext('('+predicate+')(expected)',{window,expected:'Portable design'});
 assert.equal(Boolean(ready({})),false,'A missing application must never pass restart readiness.');assert.equal(Boolean(vm.runInNewContext('('+predicate+')(expected)',{window:{},expected:undefined})),false,'Two missing values must not satisfy readiness.');
 assert.equal(Boolean(ready({canvasDesign:{getDocument:()=>({pages:[]}),getTitle:()=> 'Portable design'}})),false);
 assert.equal(Boolean(ready({canvasDesign:{getDocument:()=>({pages:[{}]}),getTitle:()=> 'Other design'}})),false);
 assert.equal(Boolean(ready({canvasDesign:{getDocument:()=>({pages:[{}]}),getTitle:()=> 'Portable design'}})),true);
});

test('Actual restart opens Photo before awaiting its visibility-owned native preview',async()=>{
 const source=fs.readFileSync(process.env.CANVAS_RESTART_VISIBILITY_SOURCE||require.resolve('./desktop/journey.cjs'),'utf8'),begin=source.indexOf('const retained=await page.evaluate'),start=source.indexOf('\n',begin)+1,end=source.indexOf('\n   await verifyTransformedPathReopened',start);assert(begin>=0&&end>start);
 let visible=false,waited=false;const shell={getByRole:(role,{name})=>{assert.equal(role,'button');assert.equal(name,'Photo');return {click:async()=>{visible=true;}};}},page={waitForFunction:async()=>{assert(visible,'Open Photo before waiting for its native preview.');waited=true;}};
 await Function('shell','page','return (async()=>{'+source.slice(start,end)+'})()')(shell,page);assert(waited);
});
