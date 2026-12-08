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
  state.nativePreview.graph='stale';assert.equal(Boolean(ready({canvasDesktop:{photo}})),false,'Keep the exact retained graph preview check.');
 }
});
