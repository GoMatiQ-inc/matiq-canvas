const {test}=require('node:test'),assert=require('node:assert/strict'),{fullyQualified,requiredSteps,appearances}=require('./source-qualification.cjs'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source='a'.repeat(40),run=()=>({head_sha:source,conclusion:'success',path:'.github/workflows/native-development.yml',head_repository:{full_name:'GoMatiQ-inc/matiq-canvas'}}),job=(appearance='light')=>({name:'desktop ('+appearance+')',conclusion:'success',steps:requiredSteps.map(name=>({name,conclusion:'success'}))});
test('Complete exact-source qualification accepts every required native/model/desktop proof',()=>assert.equal(fullyQualified(run(),appearances.map(job),source),true));
test('Diagnostic success, failed/skipped/missing proofs and split jobs cannot authorize release',()=>{
 for(const name of requiredSteps)for(const conclusion of ['failure','skipped','cancelled',null]){
  const candidate=job();candidate.steps.find(step=>step.name===name).conclusion=conclusion;assert.equal(fullyQualified(run(),[candidate,job('dark')],source),false,name+': '+conclusion);
 }
 const missing=job();missing.steps.pop();assert.equal(fullyQualified(run(),[missing,job('dark')],source),false);
 const left=job(),right=job();left.steps=left.steps.slice(0,3);right.steps=right.steps.slice(3);assert.equal(fullyQualified(run(),[left,right,job('dark')],source),false);
 for(const conclusion of ['failure','skipped','cancelled'])assert.equal(fullyQualified(run(),[{...job(),conclusion},job('dark')],source),false);
 for(const appearance of appearances)assert.equal(fullyQualified(run(),[job(appearance)],source),false);
 assert.equal(fullyQualified(run(),[],source),false);assert.equal(fullyQualified(run(),null,source),false);
});
test('Unrelated runs, forks and wrong source never supply complete qualification',()=>{
 for(const patch of [{head_sha:'b'.repeat(40)},{conclusion:'failure'},{path:'.github/workflows/release.yml'},{head_repository:{full_name:'someone/matiq-canvas'}}])assert.equal(fullyQualified({...run(),...patch},appearances.map(job),source),false);
 assert.equal(fullyQualified(null,[job()],source),false);
});
test('Desktop diagnostics skip only heavyweight checks; signing and publication use mandatory-step proof',()=>{
 const root=path.resolve(__dirname,'..'),workflow=fs.readFileSync(path.join(root,'.github/workflows/native-development.yml'),'utf8');
 assert.match(workflow,/desktop_diagnostics:\n[\s\S]*?type: boolean\n\s+default: false/);
 const blocks=workflow.split(/(?=      - name: )/).filter(block=>block.includes('!inputs.desktop_diagnostics'));
 assert.equal(blocks.length,2);for(const name of [requiredSteps[3],requiredSteps[4]])assert(blocks.some(block=>block.startsWith('      - name: '+name+'\n')));
 for(const enabled of [true,false])assert.equal(vm.runInNewContext('!inputs.desktop_diagnostics',{inputs:{desktop_diagnostics:enabled}}),!enabled);
 assert.equal(vm.runInNewContext('!inputs.desktop_diagnostics',{inputs:{}}),true);
 for(const name of ['release-plan.cjs','publish-release.cjs'])assert.match(fs.readFileSync(path.join(root,'scripts',name),'utf8'),/source-qualification\.cjs.*fullyQualified/);
});

test('Independent qualification checks continue after test failure only with successful prerequisite setup',()=>{
 const workflow=fs.readFileSync(path.resolve(__dirname,'../.github/workflows/native-development.yml'),'utf8'),names=requiredSteps.slice(4);
 for(const name of names){
  const block=workflow.split('      - name: '+name+'\n')[1]?.split('      - ')[0];assert(block);assert(!block.includes('continue-on-error'));
  const expression=/        if: \u0024\{\{ (.+) \}\}/.exec(block)?.[1]||'success()',hasStatus=/\b(?:success|failure|cancelled|always)\s*\(/.test(expression);
  for(const setup of ['success','failure','skipped','cancelled'])for(const cancelled of [false,true])for(const diagnostic of [false,true])for(const previousSuccess of [false,true]){
   const actual=(hasStatus||previousSuccess)&&vm.runInNewContext(expression,{success:()=>previousSuccess,cancelled:()=>cancelled,inputs:{desktop_diagnostics:diagnostic},steps:{model_acquisition:{outcome:setup},standalone:{outcome:'skipped'}}});
   assert.equal(actual,!cancelled&&setup==='success'&&(!diagnostic||name!==names[0]),name);
  }
 }
});
