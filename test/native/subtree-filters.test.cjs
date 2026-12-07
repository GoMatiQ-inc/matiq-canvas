const {test}=require('node:test'),assert=require('node:assert/strict'),{filterStateHash,validateSubtreeFilters}=require('../../src/native/subtree-filters.cjs');
const state=()=>({enabled:true,filters:[{command:'filter.blur.gaussianBlur',params:{radius:2},visible:true,opacity:.7,blend:'Normal'}]});
const rows=()=>[{id:7,kind:'Smart Object',smartFiltersEnabled:true,smartFilters:state().filters}];
const record=()=>({layers:{'native:7':7},copyMetadata:{members:[{key:'native:7',kind:'Smart Object',smartFilterHash:filterStateHash(state())}]}});
test('Subtree filter hashes bind complete native state without putting parameters into archived metadata',()=>{
 validateSubtreeFilters({copyMetadata:{members:[]}});const value=record();validateSubtreeFilters(value,rows());assert.equal(filterStateHash({b:1,a:2}),filterStateHash({a:2,b:1}));
 const forged=structuredClone(value),changed=state();changed.filters[0].params.radius=3;forged.copyMetadata.members[0].smartFilterHash=filterStateHash(changed);assert.throws(()=>validateSubtreeFilters(forged,rows()),/immutable Smart filter/);
 const large=state();large.filters[0].params.__canvasLensDepth={f32le:'a'.repeat(11*1024*1024)};const metadata=record();metadata.copyMetadata.members[0].smartFilterHash=filterStateHash(large);assert(JSON.stringify(metadata).length<1000);validateSubtreeFilters(metadata,[{id:7,kind:'Smart Object',smartFiltersEnabled:true,smartFilters:large.filters}]);
});
test('Hidden malformed, extra and unbound native filter metadata refuses before any native operation',()=>{
 for(const mutate of [r=>r[0].smartFilters[0].params.radius=Infinity,r=>r[0].smartFilters[0].extra=true,r=>r[0].kind='Pixel',r=>r[0].smartFilters[0].opacity=2]){
  const actual=rows();mutate(actual);assert.throws(()=>validateSubtreeFilters(record(),actual),/immutable Smart filter/);
 }
 assert.throws(()=>validateSubtreeFilters({...record(),filterStates:{}}),/parameters in their immutable checkpoint/);
});
test('Subtree filter inspection closes an owned tail after unknown open failure and preserves cleanup errors',async()=>{
 const {inspectSubtreeFilters}=require('../../src/native/subtree-filters.cjs'),r=record();r.checkpoint='/owned/source.pcraft';r.width=r.height=8;const primary=Error('Open reply lost');let docs=1,closed=0,restored=0;
 const engine={async request(name){if(name==='session.list')return {documents:Array.from({length:docs},()=>({})),active:docs-1};if(name==='doc.open'){docs++;throw primary;}if(name==='doc.close'){closed++;docs--;return;}if(name==='engine.execute'){restored++;return;}throw Error(name);}};
 await assert.rejects(inspectSubtreeFilters(engine,r),error=>error===primary);assert.equal(closed,1);assert.equal(restored,1);assert.equal(docs,1);
 engine.request=async name=>{if(name==='session.list')return {documents:Array.from({length:docs},()=>({})),active:docs-1};if(name==='doc.open'){docs++;throw primary;}if(name==='doc.close')throw Error('Owned close failed');throw Error(name);};
 await assert.rejects(inspectSubtreeFilters(engine,r),error=>error instanceof AggregateError&&error.errors.includes(primary)&&error.errors.some(row=>row.message==='Owned close failed'));
});
