const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/native-development.yml'),'utf8'),step=workflow.split('      - name: Verify native component provenance and bytes\n')[1]?.split('      - name: Check included cache capacity')[0],code=step?.match(/node - <<'JS'\n([\s\S]*?)\n          JS/)[1];
assert(code,'Keep the actual native provenance command available for qualification.');
function execute({cached=false,profile='1',patch={},reuse=false,corrupt=false}={}){
 const root='native/bin/linux-x64/',engine=Buffer.from('owned synthetic engine'),print=Buffer.from('owned synthetic print'),hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex'),files=new Map([[root+'canvas-engine',engine],[root+'canvas-print-engine',corrupt?Buffer.from('changed print'):print]]),env={CARGO_PROFILE_DEV_OPT_LEVEL:profile,CARGO_PROFILE_DEV_DEBUG_ASSERTIONS:'true',CARGO_PROFILE_DEV_OVERFLOW_CHECKS:'true',NATIVE_SOURCE_HASH:'a'.repeat(64),NATIVE_CACHE_HIT:String(cached),CANVAS_REUSE_PRINT:String(reuse)};
 files.set(root+'build-receipt.json',JSON.stringify({schema:2,target:'linux-x64',mode:'development',engineProfile:'dev-opt1',debugAssertions:true,overflowChecks:true,printProfile:'dev-opt1',compositorChecks:'gpu-f32-v1',sourceHash:env.NATIVE_SOURCE_HASH,binarySha256:hash(engine),printBinarySha256:hash(print),...patch}));
 const fakeFs={readFileSync:name=>{assert(files.has(name));return files.get(name);},writeFileSync:(name,value)=>files.set(name,value)};
 vm.runInNewContext(code,{process:{env},console:{log(){}},require:name=>name==='node:fs'?fakeFs:name==='node:child_process'?{execFileSync:(command,args)=>{assert.equal(command,'git');assert.deepEqual(Array.from(args),['rev-parse','HEAD']);return 'b'.repeat(40);}}:require(name)},{timeout:1000});
 return JSON.parse(files.get(root+'build-receipt.json'));
}
test('Actual provenance command records optimized workers and labels qualified legacy print reuse separately',()=>{
 for(const reuse of [false,true]){const receipt=execute({reuse});assert.equal(receipt.engineProfile,'dev-opt1');assert.equal(receipt.printProfile,reuse?'qualified-legacy-byte-reuse':'dev-opt1');assert.equal(receipt.schema,2);}
 assert.match(workflow,/key: canvas-native-dev-opt1-ubuntu24-rust1\.95-/);assert.match(workflow,/CARGO_PROFILE_DEV_OPT_LEVEL: '1'/);
});
test('Actual cache consumer refuses missing optimization and unqualified worker profile labels',()=>{
 assert.equal(execute({cached:true}).engineProfile,'dev-opt1');
 assert.equal(execute({cached:true,patch:{printProfile:'qualified-legacy-byte-reuse'}}).printProfile,'qualified-legacy-byte-reuse');
 for(const patch of [{engineProfile:undefined},{engineProfile:'dev-opt0'},{debugAssertions:false},{overflowChecks:false},{printProfile:'dev-opt0'}])assert.throws(()=>execute({cached:true,patch}));
 assert.throws(()=>execute({profile:'0'}));assert.throws(()=>execute({cached:true,profile:''}));
});
test('Actual optimized cache consumer retains exact source and binary-byte rejection',()=>{
 assert.throws(()=>execute({cached:true,patch:{sourceHash:'c'.repeat(64)}}));
 assert.throws(()=>execute({cached:true,patch:{binarySha256:'d'.repeat(64)}}));
 assert.throws(()=>execute({cached:true,corrupt:true}));
});
