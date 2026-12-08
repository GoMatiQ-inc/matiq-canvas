const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
test('Lens depth revision rejects retargeting before source validation and preserves the retained operation',()=>{
 const code=fs.readFileSync(require.resolve('../src/photo-depth.mjs'),'utf8'),start=code.indexOf('validateLensDepth=()=>{'),end=code.indexOf(';draw();',start);assert(start>=0&&end>start);
 const operation={target:{kind:'pixel',id:'filter-paint'},settings:{depth:'channel'}},before=structuredClone(operation),n={},make=(existing,target)=>Function('existing','retainedFilterTarget','values','filterTarget','activeImage','n','channels','retainedChannel','refreshLensDepth','return '+code.slice(start+'validateLensDepth='.length,end))(existing,()=>target,{depth:'layerMask'},'all',()=>n,n,()=>[],()=>false,false);
 assert.throws(make(operation,{kind:'all'}),/Keep the existing Lens wrapper target while revising its depth source/);assert.deepEqual(operation,before);
 assert.throws(make(null,{kind:'all'}),/Choose one layer with a pixel mask/);
 const fixture=fs.readFileSync(process.env.CANVAS_FILTER_TARGETS_FIXTURE_SOURCE||require.resolve('./fixtures/filter-targets.cjs'),'utf8');assert(fixture.includes("toContainText('Keep the existing Lens wrapper target while revising its depth source.')"));assert(fixture.includes("operations.at(-1).target),{kind:'pixel',id:'filter-paint'}"));
});
