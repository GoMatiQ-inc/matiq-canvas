const {test}=require('node:test'),assert=require('node:assert/strict');
const {withCoverageResult,createCoveragePublication}=require('../src/photo-coverage-publication.mjs');
test('Coverage is kept only after the document publication confirms success',async()=>{
 const calls=[];let stored=false;
 const value=await withCoverageResult({coverageToken:'owned'},async event=>{assert(stored);calls.push(event);},async keep=>{await Promise.resolve();stored=true;keep();return 7;});
 assert.equal(value,7);assert.deepEqual(calls,[{action:'finish-coverage',token:'owned',keep:true}]);
});
test('Canceled or stale coverage rolls back without claiming publication',async()=>{
 const calls=[];await withCoverageResult({coverageToken:'owned'},async event=>calls.push(event),async()=>({canceled:true}));
 assert.equal(calls[0].keep,false);
 const stale=Error('Selection changed');await assert.rejects(withCoverageResult({coverageToken:'owned'},async event=>calls.push(event),async()=>{throw stale;}),error=>error===stale);assert.equal(calls[1].keep,false);
});
test('A failed save and uncertain rollback preserve both primary and cleanup errors',async()=>{
 const save=Error('Draft fsync uncertain'),cleanup=Object.assign(Error('A saved reference is still live'),{code:'CANVAS_COVERAGE_IN_USE'});
 await assert.rejects(withCoverageResult({coverageToken:'owned'},async event=>{assert.equal(event.keep,false);throw cleanup;},async()=>{throw save;}),error=>error instanceof AggregateError&&error.errors[0]===save&&error.errors[1]===cleanup);
});
test('After a confirmed save, later UI failure cannot delete referenced coverage',async()=>{
 const failure=Error('Render failed'),events=[];await assert.rejects(withCoverageResult({coverageToken:'owned'},async event=>events.push(event),async keep=>{keep();throw failure;}),error=>error===failure);assert.equal(events[0].keep,true);
});
test('Legacy PNG results require no coverage finalization',async()=>{
 let calls=0;assert.equal(await withCoverageResult({mime:'image/png'},async()=>calls++,async keep=>{keep();return 3;}),3);assert.equal(calls,0);
});

const reference={version:1,id:'00000000-0000-4000-8000-000000000001',sourceHash:'a'.repeat(64),checkpointHash:'b'.repeat(64),width:8,height:4};
test('An uncertain UI save retains its owner and adopts only an authoritative exact reference',async()=>{
 const events=[];let uncertain=true;const rpc=async event=>{events.push(event);if(event.action==='pending-coverage')return {pending:[{token:'owned',coverageSource:reference}]};if(uncertain)throw Error('A persisted reference needs reconciliation.');return {finished:true};},publication=createCoveragePublication(rpc);
 await assert.rejects(publication.run({coverageToken:'owned',coverageSource:reference},async()=>{throw Error('Draft fsync uncertain');}),AggregateError);
 uncertain=false;await publication.recover({draft:{photoView:{imageSelection:{coverageSource:structuredClone(reference)}}}},{discover:true});assert.equal(events.at(-1).keep,true);
 const count=events.length;await publication.recover({});assert.equal(events.length,count);
});
test('Renderer reload discovers unclaimed owners and retries unused cleanup without adopting altered hashes',async()=>{
 const events=[],rpc=async event=>{events.push(event);return event.action==='pending-coverage'?{pending:[{token:'owned',coverageSource:reference}]}:{finished:true};},publication=createCoveragePublication(rpc);
 await publication.recover({draft:{coverageSource:{...reference,checkpointHash:'c'.repeat(64)}}},{discover:true});assert.deepEqual(events.at(-1),{action:'finish-coverage',token:'owned',keep:false});
});
test('Confirmed publication retains its cleanup owner across a transient finish failure',async()=>{
 let fail=true;const events=[],publication=createCoveragePublication(async event=>{events.push(event);if(fail)throw Error('Finish transport failed');});
 await assert.rejects(publication.run({coverageToken:'owned',coverageSource:reference},async keep=>keep()),/transport/);fail=false;await publication.recover({});assert.equal(events.at(-1).keep,true);
});

test('A save failure after UI mutation holds the file until saved or discarded work is reconciled',async()=>{
 const events=[],publication=createCoveragePublication(async event=>{events.push(event);return {finished:true};}),result={coverageToken:'owned',coverageSource:reference};
 await assert.rejects(publication.run(result,async(_keep,begin)=>{begin();throw Error('Draft fsync uncertain');}),/fsync/);assert.equal(events.length,0);
 await publication.recover({}, {transient:{undo:[{coverageSource:reference}]}});assert.equal(events.length,0,'Do not unlink coverage still held by unsaved undo.');
 await publication.recover({}, {transient:{undo:[{coverageSource:reference}]},confirmedSave:true});assert.equal(events.at(-1).keep,true);
});
test('Recovery treats incomplete preparation as cleanup-only and accepts confirmed completed finish readback',async()=>{
 const events=[],publication=createCoveragePublication(async event=>{events.push(event);if(event.action==='pending-coverage')return {pending:[{token:'preparing',coverageSource:null,phase:'preparing'}]};});
 await publication.recover({}, {discover:true});assert.deepEqual(events.at(-1),{action:'finish-coverage',token:'preparing',keep:false});
 let fail=true;const transport=createCoveragePublication(async event=>{if(event.action==='pending-coverage')return {pending:[]};if(fail)throw Error('Finish reply lost');});
 await assert.rejects(transport.run({coverageToken:'done',coverageSource:reference},async keep=>keep()),/reply lost/);fail=false;await transport.recover({}, {discover:true});
});
