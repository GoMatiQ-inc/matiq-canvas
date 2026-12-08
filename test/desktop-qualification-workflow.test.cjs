const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/native-development.yml'),'utf8');
const standalone=workflow.split('      - name: Exercise the actual standalone SDK desktop shell\n')[1]?.split('      - name:')[0];
const hosted=workflow.split('      - name: Exercise the actual hosted SDK desktop shell\n')[1]?.split('      - name:')[0];
assert.match(standalone,/^        id: standalone$/m);
const expression=hosted?.match(/^        if: \u0024{{ (.+) }}$/m)?.[1];
assert(expression,'Keep an explicit hosted qualification condition bound to the actual standalone result.');
test('Actual hosted condition collects standalone failures without bypassing prerequisite or cancellation gates',()=>{
 for(const [successful,canceled,outcome,want] of [
  [true,false,'success',true],
  [false,false,'failure',true],
  [false,false,'skipped',false],
  [false,false,'cancelled',false],
  [false,true,'failure',false],
  [true,true,'success',false]
 ])assert.equal(vm.runInNewContext(expression,{success:()=>successful,cancelled:()=>canceled,steps:{standalone:{outcome}}},{timeout:1000}),want,JSON.stringify({successful,canceled,outcome}));
});
test('Both actual desktop failures still fail qualification and retain original finite runtime',()=>{
 for(const block of [standalone,hosted]){
  assert.doesNotMatch(block,/continue-on-error:/);
  assert.match(block,/run: timeout 660 xvfb-run -a npm run test:desktop/);
 }
 assert.match(workflow,/node --test test\/updater-main-fixture.test.cjs test\/desktop-qualification-workflow.test.cjs/);
});
