const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {spawnSync}=require('node:child_process'),os=require('node:os');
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
  assert.match(block,/run: timeout --kill-after=15s 660 bash test\/desktop\/qualify\.sh/);
  assert.match(block,/CANVAS_MUPDF_PROOF_PYTHON:.*\.ci\/mupdf-proof\/bin\/python/);
 }
 assert.match(workflow,/node --test test\/updater-main-fixture.test.cjs test\/desktop-qualification-workflow.test.cjs/);
});
test('Desktop qualification requires all eight isolated sections to pass', () => {
 const root = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-qualification-contract-'));
 try {
  const fake = path.join(root, 'xvfb-run');
  fs.writeFileSync(fake, `#!/bin/sh
test "$*" = "-a npm run test:desktop" || exit 2
test -d "$CANVAS_DESKTOP_FIXTURE_PACKAGE" || exit 2
test "$CANVAS_DESKTOP_CORE_SAM_SETTLED" = "$CANVAS_DESKTOP_FIXTURE_PACKAGE/core-sam-settled" || exit 2
test "$CANVAS_DESKTOP_FILTERS_SETTLED" = "$CANVAS_DESKTOP_FIXTURE_PACKAGE/filters-settled" || exit 2
if [ "$CANVAS_DESKTOP_SECTION" = design-text ] || [ "$CANVAS_DESKTOP_SECTION" = design-vector ]; then
  : > "$CANVAS_DESKTOP_FIXTURE_PACKAGE/$CANVAS_DESKTOP_SECTION-started"
fi
if [ "$CANVAS_DESKTOP_SECTION" = filters ] && [ "$CANVAS_TEST_FAILED_SECTION" != filters ]; then
  for attempt in 1 2 3 4 5 6 7 8 9 10; do
    test -f "$CANVAS_DESKTOP_FIXTURE_PACKAGE/design-text-started" && test -f "$CANVAS_DESKTOP_FIXTURE_PACKAGE/design-vector-started" && break
    sleep 0.1
  done
  test -f "$CANVAS_DESKTOP_FIXTURE_PACKAGE/design-text-started" || exit 2
  test -f "$CANVAS_DESKTOP_FIXTURE_PACKAGE/design-vector-started" || exit 2
  : > "$CANVAS_DESKTOP_FILTERS_SETTLED"
fi
if [ "$CANVAS_TEST_FAILED_SECTION" != core ]; then
  if [ "$CANVAS_DESKTOP_SECTION" = core ]; then
    sleep 0.03
    : > "$CANVAS_DESKTOP_CORE_SAM_SETTLED"
  elif [ "$CANVAS_DESKTOP_SECTION" = models ]; then
    test -f "$CANVAS_DESKTOP_CORE_SAM_SETTLED" || exit 2
  fi
fi
if [ "$CANVAS_DESKTOP_SECTION" = design-vector ]; then
  : > "$CANVAS_DESKTOP_FIXTURE_PACKAGE/design-vector-finished"
elif [ "$CANVAS_DESKTOP_SECTION" = design-variants ]; then
  test -f "$CANVAS_DESKTOP_FIXTURE_PACKAGE/design-vector-finished" || exit 2
fi
echo "ran:$CANVAS_DESKTOP_SECTION"
test "$CANVAS_DESKTOP_SECTION" != "$CANVAS_TEST_FAILED_SECTION"
`, {mode: 0o700});
  fs.writeFileSync(path.join(root, 'node'), `#!/bin/sh
test "$#" = 2 || exit 2
test -d "$2" || exit 2
test "\${1##*/}" = package-fixture.cjs || exit 2
echo "packed:$2"
`, {mode: 0o700});
  const workflow = path.join(__dirname, 'desktop', 'qualify.sh');
  const sections = ['core', 'filters', 'models', 'design-vector', 'design-effects', 'design-text', 'design-variants', 'design'];
  const execute = (failure, overrides = {}) => spawnSync('bash', [workflow], {
   encoding: 'utf8',
   timeout: 5000,
   env: {
    ...process.env, PATH: root + path.delimiter + process.env.PATH,
    CANVAS_DESKTOP_MODE: 'standalone', CANVAS_TEST_FAILED_SECTION: failure,
    CANVAS_INSTALL_PREFLIGHT_ONLY: '0', CANVAS_DESKTOP_GPU_PREFLIGHT_ONLY: '0',
    ...overrides,
   },
  });
  for (const failure of ['', ...sections]) {
   const result = execute(failure);
   assert.equal(result.error, undefined);
   assert.equal(result.status, failure ? 1 : 0, result.stderr);
   const preparation = result.stdout.match(/^packed:(.+)$/gm);
   assert.equal(preparation?.length, 1);
   assert(!fs.existsSync(preparation[0].slice(7)), 'Remove the shared fixture after all owned profiles finish.');
   assert.deepEqual(result.stdout.match(/^ran:.+$/gm).sort(), sections.map(section => 'ran:' + section).sort());
  }
  for (const diagnostic of ['CANVAS_INSTALL_PREFLIGHT_ONLY', 'CANVAS_DESKTOP_GPU_PREFLIGHT_ONLY']) {
   const result = execute('', {[diagnostic]: '1'});
   assert.equal(result.status, 2);
   assert.doesNotMatch(result.stdout, /^ran:/m);
  }
 } finally {
  fs.rmSync(root, {recursive: true, force: true});
 }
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
