const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),ts=require('typescript');
// Execute the actual renderer adapter with isolated module/IPC fixtures; this is a control-flow regression, not native shell qualification.
function fixture({simulated=false,failSave=false,writeFailure}={}){
 const calls=[],saved=[],messages=[],bridge={async request(action){calls.push(action);if(action==='context')return{simulated};if(action==='load')return{};if(action==='scenario-state'&&simulated)return{failSave};throw Error('Production rejected prototype command: '+action);}};
 const exports={},source=fs.readFileSync(path.join(__dirname,'../../src/local-adapter.ts'),'utf8'),script=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
 vm.runInNewContext(script,{exports,require(name){if(name==='@/lib/local/repository')return{LocalRepository:class{async saveDesign(value){if(writeFailure)throw writeFailure;saved.push(value);}}};return{};},window:{tool:bridge,postMessage:value=>messages.push(value)},location:{protocol:'file:',href:'file:///canvas/src/index.html'},URL,Blob});
 return{adapter:exports.createAdapter(()=> 'design-id',[]),calls,saved,messages};
}
test('A production design save never queries simulated scenario controls',async()=>{const f=fixture();await f.adapter.save({title:'Native saved design',document:{pages:[]}});assert.deepEqual(f.calls,['load','context']);assert.equal(f.saved[0].id,'design-id');assert.equal(f.messages[0].type,'canvas-design-saved');});
test('Prototype failure controls still prevent save and success notification',async()=>{const f=fixture({simulated:true,failSave:true});await assert.rejects(f.adapter.save({title:'Retained'}),/edits remain open/);assert.equal(f.saved.length,0);assert.equal(f.messages.length,0);});
test('Native disk errors reach the renderer without a success notification',async()=>{const error=Error('Disk full; retry in another location.'),f=fixture({writeFailure:error});await assert.rejects(f.adapter.save({title:'Retained'}),e=>e===error);assert.equal(f.messages.length,0);});
