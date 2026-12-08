const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/native-development.yml'),'utf8');
const standalone=workflow.split('      - name: Exercise the actual standalone SDK desktop shell\n')[1]?.split('      - name:')[0];
const hosted=workflow.split('      - name: Exercise the actual hosted SDK desktop shell\n')[1]?.split('      - name:')[0];
assert.match(standalone,/^        id: standalone$/m);
const expression=hosted?.match(/^        if: \u0024{{ (.+) }}$/m)?.[1];
assert(expression,'Keep an explicit hosted qualification condition bound to successful prerequisite setup.');
test('Actual hosted condition collects independent failures without bypassing prerequisite or cancellation gates',()=>{
 for(const setup of ['success','failure','skipped','cancelled'])for(const successful of [false,true])for(const canceled of [false,true])for(const outcome of ['success','failure','skipped','cancelled']){
  const actual=vm.runInNewContext(expression,{success:()=>successful,cancelled:()=>canceled,steps:{model_acquisition:{outcome:setup},standalone:{outcome}}},{timeout:1000});
  assert.equal(actual,!canceled&&setup==='success',JSON.stringify({setup,successful,canceled,outcome}));
 }
});
test('Both actual desktop failures still fail qualification and retain original finite runtime',()=>{
 for(const block of [standalone,hosted]){
  assert.doesNotMatch(block,/continue-on-error:/);
  assert.match(block,/run: timeout 660 xvfb-run -a npm run test:desktop/);
 }
 assert.match(workflow,/node --test test\/updater-main-fixture.test.cjs test\/desktop-qualification-workflow.test.cjs/);
});
test('Actual diagnostic condition retains only bounded synthetic failure evidence before unchanged native/model gates',()=>{
 const names=['Acquire all four explicitly authorized pinned qualification packages','Retain bounded synthetic reference evidence after acquisition failure','Check actual native processing and local persistence','Qualify actual optional models sequentially with the current native engine','Exercise the actual standalone SDK desktop shell'];
 for(let i=1;i<names.length;i++)assert(workflow.indexOf('- name: '+names[i-1])<workflow.indexOf('- name: '+names[i]));
 const acquisition=workflow.split('      - name: '+names[0]+'\n')[1]?.split('      - name:')[0];
 assert.match(acquisition,/^        id: model_acquisition$/m);
 const diagnostic=workflow.split('      - name: '+names[1]+'\n')[1]?.split('      - name:')[0],condition=diagnostic?.match(/^        if: \u0024{{ (.+) }}$/m)?.[1];
 assert(condition);
 for(const [failed,canceled,outcome,want] of [[true,false,'failure',true],[false,false,'success',false],[true,false,'skipped',false],[true,false,'cancelled',false],[true,true,'failure',false]])assert.equal(vm.runInNewContext(condition,{failure:()=>failed,cancelled:()=>canceled,steps:{model_acquisition:{outcome},model_evidence:{outcome:'success'}}},{timeout:1000}),want);
 assert.equal(vm.runInNewContext(condition,{failure:()=>true,cancelled:()=>false,steps:{model_acquisition:{outcome:'failure'},model_evidence:{outcome:'failure'}}},{timeout:1000}),false);
 assert.match(diagnostic,/retention-days: 1\n/);assert.match(diagnostic,/include-hidden-files: true\n/);assert.match(diagnostic,/if-no-files-found: error\n/);
 const files=diagnostic.split('          path: |\n')[1].trim().split('\n').map(row=>row.trim());
 assert.deepEqual(files,['.ci/model-candidates/reference-diagnostic.json','.ci/model-candidates/realesrgan-export.log','.ci/model-candidates/realesrgan/reference-input.f32','.ci/model-candidates/realesrgan/reference-output.f32','.ci/model-candidates/realesrgan/conversion.json']);
 assert.doesNotMatch(diagnostic,/continue-on-error:/);
});
test('Actual evidence guard rejects oversized, nonregular and absent artifacts before upload',()=>{
 const block=workflow.split('      - name: Check the byte bound before retaining failed synthetic references\n')[1]?.split('      - name:')[0],code=block?.match(/node - <<'JS'\n([\s\S]*?)\n          JS/)[1];assert(code);
 const file='.ci/model-candidates/realesrgan/reference-output.f32';
 function execute(entries){
  const map=new Map(entries),fake={existsSync:name=>map.has(name),lstatSync:name=>({isFile:()=>map.get(name).regular,size:map.get(name).bytes})};
  vm.runInNewContext(code,{require:name=>name==='node:fs'?fake:require(name),console:{log(){}}},{timeout:1000});
 }
 execute([[file,{regular:true,bytes:42432}]]);
 assert.throws(()=>execute([[file,{regular:true,bytes:102401}]]),/100 KiB/);
 assert.throws(()=>execute([[file,{regular:false,bytes:42}]]),/regular/);
 assert.throws(()=>execute([]),/No generated/);
 assert.throws(()=>execute([[file,{regular:true,bytes:70000}],['.ci/model-candidates/realesrgan-export.log',{regular:true,bytes:40000}]]),/100 KiB/);
});
