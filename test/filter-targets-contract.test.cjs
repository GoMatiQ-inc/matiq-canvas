const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('Lens depth revision rejects retargeting before source validation and preserves the retained operation',()=>{
 const code=fs.readFileSync(require.resolve('../src/photo-depth.mjs'),'utf8'),start=code.indexOf('validateLensDepth=()=>{'),end=code.indexOf(';draw();',start);assert(start>=0&&end>start);
 const operation={target:{kind:'pixel',id:'filter-paint'},settings:{depth:'channel'}},before=structuredClone(operation),n={},make=(existing,target)=>Function('existing','retainedFilterTarget','values','filterTarget','activeImage','n','channels','retainedChannel','refreshLensDepth','return '+code.slice(start+'validateLensDepth='.length,end))(existing,()=>target,{depth:'layerMask'},'all',()=>n,n,()=>[],()=>false,false);
 assert.throws(make(operation,{kind:'all'}),/Keep the existing Lens wrapper target while revising its depth source/);assert.deepEqual(operation,before);
 assert.throws(make(null,{kind:'all'}),/Choose one layer with a pixel mask/);
 const fixture=fs.readFileSync(process.env.CANVAS_FILTER_TARGETS_FIXTURE_SOURCE||require.resolve('./fixtures/filter-targets.cjs'),'utf8');assert(fixture.includes("toContainText('Keep the existing Lens wrapper target while revising its depth source.')"));assert(fixture.includes("operations.at(-1).target),{kind:'pixel',id:'filter-paint'}"));
});

test('Shared desktop readiness waits for renderer initialization and native edit commit',()=>{
 const vm=require('node:vm');
 for(const name of ['imported-channels','filter-targets']){
  const source=fs.readFileSync(process.env['CANVAS_'+name.toUpperCase().replaceAll('-','_')+'_READY_SOURCE']||require.resolve('./fixtures/'+name+'.cjs'),'utf8'),marker='const ready=()=>page.waitForFunction(',start=source.indexOf(marker),end=source.indexOf(';})',start)+1;
  assert(start>=0&&end>start);const predicate=source.slice(start+marker.length,end+1),graph={id:'retained-source'},state={nativePreview:{graph:JSON.stringify(graph)}},photo={state,editor:{activeImage:()=>graph}},ready=window=>vm.runInNewContext('('+predicate+')()',{window});
  assert.equal(Boolean(ready({})),false,'A reloading renderer must keep waiting.');
  assert.equal(Boolean(ready({canvasDesktop:{photo}})),true);
  state.preparingGraphEdit=true;assert.equal(Boolean(ready({canvasDesktop:{photo}})),false,'A displayed proposed preview does not finish its native edit transaction.');
  state.preparingGraphEdit=false;assert.equal(Boolean(ready({canvasDesktop:{photo}})),true);
  if(name==='filter-targets'){for(const field of ['preparingSubtreeCopy','subtreeCopyPending']){state[field]=true;assert.equal(Boolean(ready({canvasDesktop:{photo}})),false,'Wait for retained scalar capture and its confirmed cleanup before reading Lens pixels.');state[field]=false;}}
  state.nativePreview.graph='stale';assert.equal(Boolean(ready({canvasDesktop:{photo}})),false,'Keep the exact retained graph preview check.');
 }
});

test('Hosted Photo reload waits for the exact loaded document before sending navigation',async()=>{
 const source=fs.readFileSync(require.resolve('./fixtures/filter-targets.cjs'),'utf8'),marker=' const reloadPhoto=',start=source.indexOf(marker),end=source.indexOf('\n',start);assert(start>=0);
 const run=Function('page','navigation','ready','return ('+source.slice(start+marker.length,end).replace(/;$/,'')+')()');let loaded=false,visible=false;
 const page={evaluate:async()=> 'retained-photo',reload:async()=>{loaded=false;},waitForFunction:async(fn,id)=>{
  const vm=require('node:vm'),test=window=>vm.runInNewContext('('+fn.toString()+')(id)',{window,id});
  assert.equal(Boolean(test({})),false);assert.equal(Boolean(test({canvasDesktop:{photo:{state:{doc:{id:'other'}},editor:{activeImage:()=>({})}}}})),false);
  assert.equal(Boolean(test({canvasDesktop:{photo:{state:{doc:{id}},editor:{activeImage:()=>({})}}}})),true);loaded=true;
 }},navigation={getByRole:(role,{name})=>{assert.equal(role,'button');assert.equal(name,'Photo');return {click:async()=>{assert(loaded,'Wait for the child renderer before sending Photo navigation.');visible=true;}};}};
 await run(page,navigation,async()=>assert(visible,'Open Photo before awaiting its visibility-owned preview.'));
});

test('Existing chronological filter sources stay fixed while new filters choose their own target',()=>{
 const source=fs.readFileSync(require.resolve('../src/photo-depth.mjs'),'utf8'),marker='const validateFilterTarget=',start=source.indexOf(marker),end=source.indexOf('\n',start);assert(start>=0);
 const existing={id:'retained-filter',target:{kind:'pixel',id:'paint'}},n={replay:{events:[{kind:'filterCreate',payload:'p1'}],payloads:{p1:{operation:existing}}}},before=structuredClone(n),guard=(target,label='Gaussian blur',image=n)=>Function('existing','label','n','retainedFilterTarget','return ('+source.slice(start+marker.length,end).replace(/;$/,'')+')()')(existing,label,image,()=>target);
 assert.throws(()=>guard(undefined),/Keep the existing filter source while revising its settings/);assert.throws(()=>guard({kind:'vector',id:'other'}),/Add another filter/);guard(existing.target);guard(undefined,'Gaussian blur',{});guard(undefined,'Lens blur');assert.deepEqual(n,before,'Refusing retargeting must preserve every retained source event.');
});

test('Nested filter controls use the retained operation identity instead of display row order',async()=>{
 const source=fs.readFileSync(require.resolve('./fixtures/filter-targets.cjs'),'utf8'),start=source.indexOf('const nestedFilter='),end=source.indexOf('await expect',start);assert(start>=0&&end>start);
 const operations=[{id:'outer',target:{kind:'base'}},{id:'retained',target:{kind:'pixel',id:'filter-paint'}}];let clicked=false;
 const page={evaluate:async fn=>require('node:vm').runInNewContext('('+fn.toString()+')()',{window:{canvasDesktop:{photo:{editor:{activeImage:()=>({operations})}}}}}),locator:selector=>{assert.equal(selector,'#layer-list [data-operation="retained"]');return {getByRole:(role,{name})=>{assert.equal(role,'button');assert.equal(name,'Gaussian blur');return {click:async()=>{clicked=true;}};}};}};
 await Function('page','return (async()=>{'+source.slice(start,end)+'})()')(page);assert(clicked);
});
