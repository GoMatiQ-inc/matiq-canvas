const {test}=require('node:test'),assert=require('node:assert/strict'),{historyMaskLayerKey,historyMaskRecord}=require('../src/photo-history-mask.mjs');
test('History mask members retain native outer identities and require an exact role-bound source record',()=>{
 const record={kind:'history',sourceHash:'a'.repeat(64),maskCheckpointHash:'b'.repeat(64),width:48,height:32,depth:32,maskLayers:{base:1,'native:5':5,'native:-4':9,'pixel:paint':8,'vector:shape':11,'adjustment:levels':12}},before=structuredClone(record);assert.equal(historyMaskRecord(record),record.maskLayers);assert.deepEqual(record,before);for(const name of Object.keys(record.maskLayers))assert(historyMaskLayerKey(name));
 for(const name of ['','native:NaN','pixel:','channel:0','__proto__',null])assert.equal(historyMaskLayerKey(name),false);
 for(const patch of [{kind:'retouch'},{maskLayers:undefined},{maskLayers:[]},{maskLayers:{base:-1}},{maskLayers:{base:0}},{maskLayers:{channel:1}},{maskCheckpointHash:undefined},{sourceHash:'changed'},{width:0},{depth:12}])assert.throws(()=>historyMaskRecord({...record,...patch}),/fresh history snapshot/);
 assert.deepEqual(historyMaskRecord({...record,maskLayers:{}}),{},'A snapshot without masks is valid metadata; a requested missing member still needs explicit refusal.');
});
