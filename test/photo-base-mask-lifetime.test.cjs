const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
const {encode}=require('fast-png'),{baseMaskDescriptor,validateBaseMaskDescriptor,baseMaskEvents,reduceBaseMaskReplay,validateBaseMaskHistory,baseMaskTransaction}=require('../src/photo-base-mask-lifetime.mjs');
const hash='a'.repeat(64),other='b'.repeat(64),png=alpha=>'data:image/png;base64,'+Buffer.from(encode({width:2,height:2,data:Uint8Array.from({length:16},(_,i)=>i%4===3?alpha:255),channels:4})).toString('base64'),mask=png(128);
const ref={version:1,id:'11111111-1111-4111-8111-111111111111',sourceHash:hash,checkpointHash:other,width:2,height:2};
function fixture(initial={}){const work={...structuredClone(initial),replay:{sourceHash:hash,initial:structuredClone(initial),events:[],payloads:{}}},append=(kind,target,value)=>{const id='e'+(work.replay.events.length+1),payload='p'+id,event={id,kind,target,payload};reduceBaseMaskReplay(work,event,value,{inPlace:true,sourceHash:hash});work.replay.events.push(event);work.replay.payloads[payload]=structuredClone(value);};return {work,change(target){return baseMaskTransaction(work,target,{sourceHash:hash,append});}};}
test('Global mask create, revision, disable, reset and new birth preserve immutable payloads and unrelated editable fields',()=>{
 const {work,change}=fixture({pixelLayers:[{id:'p',strokes:[]}],mask:[],channels:[]});const initial=structuredClone(work.replay.initial);
 assert(change({maskCoverage:mask,maskEnabled:true}));const created=structuredClone(work.replay.payloads);
 assert(change({coverageSource:ref,maskEnabled:true}));assert(change({coverageSource:ref,maskEnabled:false}));
 assert(change({maskEnabled:false}));assert(change({maskCoverage:png(255),maskEnabled:true}));
 assert.deepEqual(work.replay.initial,initial);assert.deepEqual(created.pe1,work.replay.payloads.pe1);assert.deepEqual(work.pixelLayers,initial.pixelLayers);assert.deepEqual(work.mask,[]);assert.deepEqual(work.channels,[]);
 const result=validateBaseMaskHistory(work.replay);assert.equal(result.origin,'e5');assert.equal(result.checks.length,4);assert.deepEqual(result.mask,baseMaskDescriptor(work));assert.deepEqual(work.replay.events.map(e=>e.kind),['baseMaskCreate','baseMaskRevision','baseMaskRevision','baseMaskReset','baseMaskCreate']);
});
test('Initial global mask revision/reset retains initial birth; historical immutable references remain discoverable',()=>{
 const {work,change}=fixture({coverageSource:ref});change({maskCoverage:mask});change({});
 assert.equal(work.replay.payloads.pe1.origin,'initial');assert.equal(work.replay.payloads.pe2.origin,'initial');assert.equal(validateBaseMaskHistory(work.replay).origin,null);
 const {projectNativeRefs,coverageGraphBindings}=require('../src/project-native-refs.mjs'),doc={canvasPhoto:{graph:work}};
 assert.equal(projectNativeRefs(doc).filter(x=>x.ref.id===ref.id).length,1);assert.equal(coverageGraphBindings(doc).length,1);
});
test('Mask revisions reject stale births, source mismatches and revision before creation without changing source state',()=>{
 const {work,change}=fixture();change({maskCoverage:mask});change({});change({maskCoverage:mask});const snapshot=structuredClone(work);
 const stale={id:'e4',kind:'baseMaskRevision',target:{kind:'base'},payload:'p4'};work.replay.events.push(stale);work.replay.payloads.p4={sourceHash:hash,origin:'e1',mask:{maskCoverage:png(255)}};
 assert.throws(()=>validateBaseMaskHistory(work.replay),/matching live.*birth/);assert.deepEqual({...work,replay:snapshot.replay},snapshot);
 for(const [kind,value]of [['baseMaskRevision',{sourceHash:hash,origin:'initial',mask:{maskCoverage:mask}}],['baseMaskCreate',{sourceHash:other,mask:{maskCoverage:mask}}]]){
  const state={};assert.throws(()=>reduceBaseMaskReplay(state,{kind,target:{kind:'base'}},value,{inPlace:true,sourceHash:hash}),/existing live|original source identity/);assert.deepEqual(state,{});
 }
});
test('Mask source validation rejects ambiguous, malformed, excessive or foreign coverage before publication',()=>{
 for(const value of [{maskCoverage:mask,coverageSource:ref},{maskCoverage:'data:image/png;base64,AAAA'},{coverageSource:{...ref,sourceHash:other}},{maskCoverage:mask,maskEnabled:1},{maskCoverage:undefined},{maskCoverage:{sourceHash:hash}},{maskCoverage:null},{maskCoverage:mask,unrelated:true}])assert.throws(()=>validateBaseMaskDescriptor(value,hash));
 const data=Buffer.from(mask.slice(22),'base64');data.writeUInt32BE(12001,16);assert.throws(()=>validateBaseMaskDescriptor({maskCoverage:'data:image/png;base64,'+data.toString('base64')},hash),/admitted original canvas/);
 assert.throws(()=>validateBaseMaskDescriptor({maskCoverage:'data:image/png;base64,'+'A'.repeat(24*1024*1024)},hash),/bounded embedded PNG/);
 const before={};assert.throws(()=>reduceBaseMaskReplay(before,{kind:'baseMaskCreate',target:{kind:'native',id:1}},{sourceHash:hash,mask:{maskCoverage:mask}},{inPlace:true}),/stable original|original image/);assert.deepEqual(before,{});
});
test('No-op and source-free enablement keep existing property semantics; invalid replacement cannot mutate or append',()=>{
 const f=fixture();assert.equal(f.change({maskEnabled:false}),false);assert.equal(f.work.replay.events.length,0);
 f.change({maskCoverage:mask});const before=structuredClone(f.work);assert.equal(f.change({maskCoverage:mask}),false);assert.throws(()=>f.change({coverageSource:{...ref,sourceHash:other}}),/exact original/);assert.deepEqual(f.work,before);
 assert.deepEqual([...baseMaskEvents],['baseMaskCreate','baseMaskRevision','baseMaskReset']);
});
test('Actual SAM/Depth accept callbacks refuse canceled or replaced images before edit or coverage publication',async()=>{
 const sam=fs.readFileSync(require.resolve('../src/local-models.mjs'),'utf8'),depth=fs.readFileSync(require.resolve('../src/local-depth.mjs'),'utf8'),from=sam.indexOf("apply=button('Apply selection',async()=>{")+ "apply=button('Apply selection',async()=>{".length,to=sam.indexOf("},'primary');",from),samBody=sam.slice(from,to),depthBody=depth.slice(depth.indexOf('  async function accept(selectionOnly){'),depth.indexOf("  const apply=button('Apply depth mask'"));
 assert(from>0&&to>from);for(const canceled of [true,false])for(const kind of ['sam','depth']){
  let edits=0,finishes=0;const context={busy:false,ended:canceled,samples:new Float32Array([1]),result:{},owns:()=>true,current:()=>false,finish:()=>finishes++,edit:()=>edits++,Error};vm.createContext(context);
  vm.runInContext(kind==='sam'?'this.run=async()=>{'+samBody+'};':depthBody+';this.run=accept;',context);await context.run(false);assert.equal(edits,0);assert.equal(finishes,canceled?0:1);
 }
});
