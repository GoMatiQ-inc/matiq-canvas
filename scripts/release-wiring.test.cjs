const {test}=require('node:test'),assert=require('node:assert/strict'),{generateKeyPairSync,createHash}=require('node:crypto'),{triples,target,attestation}=require('./release-integrity.cjs'),{verify}=require('@matiq-solutions/sdk');
test('All declared native targets keep exact target triples and refuse arbitrary target paths',()=>{assert.equal(Object.keys(triples).length,5);for(const value of Object.keys(triples))assert.equal(target(value),value);for(const value of ['__proto__','linux-arm64','../win32-x64'])assert.throws(()=>target(value));});
test('Updater attestation signs exact source, architecture, compatibility, size and bytes',()=>{const {privateKey,publicKey}=generateKeyPairSync('ed25519'),manifest={targets:Object.keys(triples),sdk:1,dataVersion:1,runtime:'electron-45.2.3',capabilities:[]},input={version:'0.1.0',selected:'darwin-arm64',commit:'a'.repeat(40),filename:'Canvas-0.1.0-darwin-arm64.zip',bytes:12,sha512:createHash('sha512').update('actual bytes').digest('base64')},proof=attestation(manifest,input,privateKey);assert(verify(proof.signed,proof.signature,publicKey));assert.equal(proof.signed.package.bytes,12);assert(!verify({...proof.signed,target:'darwin-x64'},proof.signature,publicKey));for(const patch of [{selected:'linux-arm64'},{filename:'../wrong.zip'},{bytes:0},{sha512:'wrong'},{commit:'main'}])assert.throws(()=>attestation(manifest,{...input,...patch},privateKey));});

test('The actual standalone consumer accepts release-wiring metadata and refuses compatibility or byte changes',()=>{const {privateKey,publicKey}=generateKeyPairSync('ed25519'),manifest={targets:Object.keys(triples),sdk:1,dataVersion:1,runtime:'electron-45.2.3',capabilities:[]},selected='darwin-arm64',filename='Canvas-0.1.1-'+selected+'.zip',sha512=createHash('sha512').update('fixed synthetic fixture').digest('base64'),proof=attestation(manifest,{version:'0.1.1',selected,commit:'b'.repeat(40),filename,bytes:23,sha512},privateKey),info={version:'0.1.1',files:[{url:filename,size:23,sha512}],matiqReleases:{[selected]:proof}},options={platform:'darwin',arch:'arm64',current:'0.1.0',manifest,publisherKeys:{'matiq-solutions-release-v1':publicKey}},consume=require('../src/updates.cjs').releaseFile;assert.equal(consume(info,options).version,'0.1.1');assert.throws(()=>consume({...info,files:[{url:filename,size:24,sha512}]},options));assert.throws(()=>consume(info,{...options,manifest:{...manifest,dataVersion:2}}));assert.throws(()=>consume(info,{...options,arch:'x64'}));});

test('Merged publication feeds preserve every architecture signature and select exact target bytes',()=>{const {privateKey,publicKey}=generateKeyPairSync('ed25519'),manifest={targets:Object.keys(triples),sdk:1,dataVersion:1,runtime:'electron-45.2.3',capabilities:[]},commit='c'.repeat(40),publisherKeys={'matiq-solutions-release-v1':publicKey},parts=manifest.targets.map(selected=>{const filename='Canvas-0.1.1-'+selected+'.'+({darwin:'zip',win32:'exe',linux:'AppImage'}[selected.split('-')[0]]),sha512=createHash('sha512').update(selected).digest('base64');return {version:'0.1.1',files:[{url:filename,size:12,sha512}],matiqReleases:{[selected]:attestation(manifest,{version:'0.1.1',selected,commit,filename,bytes:12,sha512},privateKey)}};}),{merge}=require('./release-feeds.cjs'),merged=merge(parts,{manifest,commit,publisherKeys}),consume=require('../src/updates.cjs').releaseFile;assert.equal(merged['latest.yml'].files.length,2);assert.equal(merged['latest-mac.yml'].files.length,2);for(const selected of manifest.targets){const [platform,arch]=selected.split('-'),channel=merged[{darwin:'latest-mac.yml',win32:'latest.yml',linux:'latest-linux.yml'}[platform]];assert(consume(channel,{platform,arch,current:'0.1.0',manifest,publisherKeys}).url.includes(selected));}const targets=['darwin-arm64','darwin-x64'];
const macParts=parts.slice(0,2),macFeeds=merge(macParts,{manifest,commit,publisherKeys,targets});
assert.deepEqual(Object.keys(macFeeds),['latest-mac.yml']);
assert.equal(macFeeds['latest-mac.yml'].files.length,2);
assert.throws(()=>merge(macParts.slice(1),{manifest,commit,publisherKeys,targets}));
assert.throws(()=>merge(parts.slice(1),{manifest,commit,publisherKeys}));assert.throws(()=>merge(parts,{manifest,commit:'d'.repeat(40),publisherKeys}));});

test('Approved hosted Mac routing retains all five standard targets and every exact-source qualification gate',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),code=fs.readFileSync(path.join(__dirname,'release-plan.cjs'),'utf8'),{requiredSteps,fullyQualified}=require('./source-qualification.cjs'),source='a'.repeat(40);
 const execute=({badStep,publicRepository='true',event,ref,merged=true}={})=>{
  let output='';const run={id:12,head_sha:source,conclusion:'success',path:'.github/workflows/native-development.yml',head_repository:{full_name:'GoMatiQ-inc/matiq-canvas'}},job={name:'desktop (light)',conclusion:'success',steps:requiredSteps.map(name=>({name,status:'completed',conclusion:'success'}))};if(badStep!==undefined)job.steps[badStep].conclusion='skipped';
  const child={execFileSync:(command,args)=>{if(command==='git'){if(args[0]==='merge-base'){assert.deepEqual(Array.from(args),['merge-base','--is-ancestor',source,'origin/main']);assert(merged,'Require reviewed merged source');return '';}assert.deepEqual(Array.from(args),['rev-parse','HEAD']);return source;}assert.equal(command,'gh');assert.equal(args[0],'api');if(args[1]==='repos/GoMatiQ-inc/matiq-canvas/actions/workflows/native-development.yml/runs?head_sha='+source+'&status=completed&per_page=50')return JSON.stringify({workflow_runs:[run]});assert.equal(args[1],'repos/GoMatiQ-inc/matiq-canvas/actions/runs/12/jobs?per_page=100&filter=latest');return JSON.stringify({jobs:[job,{...job,name:'desktop (dark)'}]});}};
  vm.runInNewContext(code,{require:name=>name==='node:fs'?{appendFileSync:(file,bytes)=>{assert.equal(file,'controlled-output');output+=bytes;}}:name==='node:child_process'?child:name==='./source-qualification.cjs'?{fullyQualified}:require(name),process:{env:{GITHUB_REPOSITORY:'GoMatiQ-inc/matiq-canvas',CANVAS_PUBLIC_REPOSITORY:publicRepository,GITHUB_OUTPUT:'controlled-output',GITHUB_EVENT_NAME:event,GITHUB_REF:ref}}},{timeout:1000});
  return Object.fromEntries(output.trim().split('\n').map(line=>{const split=line.indexOf('=');return [line.slice(0,split),JSON.parse(line.slice(split+1))];}));
 };
 const {matrix,qualification,mac_native}=execute(),expected=[['darwin-arm64','macos-latest','arm64'],['darwin-x64','macos-15-intel','x64'],['win32-x64','windows-2025','x64'],['win32-arm64','windows-11-arm','arm64'],['linux-x64','ubuntu-24.04','x64']];
 assert.deepEqual(matrix.include.map(row=>[row.target,row.runner,row.nodeArch]),expected);assert.deepEqual(qualification,matrix);
 assert.deepEqual(mac_native.include.map(row=>[row.target,row.runner,row.component]),[
  ['darwin-arm64','macos-latest','engine'],['darwin-arm64','macos-latest','print-engine'],
  ['darwin-x64','macos-15-intel','engine'],['darwin-x64','macos-15-intel','print-engine'],
 ]);
 for(let i=0;i<requiredSteps.length;i++)assert.throws(()=>execute({badStep:i}),/Finish actual standalone\/Solutions\/native qualification/);
 assert.throws(()=>execute({publicRepository:'false'}),/existing public repository/);
 const stableMacRef='refs/tags/v'+require('../package.json').version+'-signing.mac-stable.'+source;
 const stableMac=execute({event:'workflow_dispatch',ref:stableMacRef});
 assert.equal(stableMac.mac_stable,true);
 assert.deepEqual(stableMac.matrix.include.map(row=>row.target),['darwin-arm64','darwin-x64']);
 assert.deepEqual(stableMac.qualification,stableMac.matrix);
 for(let i=0;i<requiredSteps.length;i++)assert.throws(()=>execute({event:'workflow_dispatch',ref:stableMacRef,badStep:i}),/Finish actual standalone\/Solutions\/native qualification/);
 const previewRef='refs/tags/v'+require('../package.json').version+'-signing.mac-preview.'+source;
 const preview=execute({event:'workflow_dispatch',ref:previewRef,badStep:0});
 assert.equal(preview.mac_preview,true);
 assert.deepEqual(preview.matrix.include.map(row=>row.target),['darwin-arm64']);
 assert.deepEqual(preview.qualification,preview.matrix);
 assert.deepEqual(preview.mac_native.include.map(row=>row.component),['engine','print-engine']);
 assert.throws(()=>execute({event:'workflow_dispatch',ref:previewRef,merged:false}),/Require reviewed merged source/);
 for(const [event,ref] of [['push',previewRef],['workflow_dispatch',previewRef.replace(source,'b'.repeat(40))]]){
  assert.throws(()=>execute({event,ref,badStep:0}),/Finish actual standalone\/Solutions\/native qualification/);
 }
});
test('Hosted Mac compilation refuses other execution environments and insufficient free capacity',()=>{
 const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),source=fs.readFileSync(path.join(__dirname,'ci-release.cjs'),'utf8'),start=source.indexOf("if(process.platform==='darwin'){"),end=source.indexOf('\nrun(process.platform',start);assert(start>=0&&end>start);const code=source.slice(start,end),gib=1024n**3n;
 const execute=(environment,free)=>vm.runInNewContext(code,{assert,root:'controlled-root',process:{platform:'darwin',env:{RUNNER_ENVIRONMENT:environment}},fs:{statfsSync:root=>{assert.equal(root,'controlled-root');return {bavail:free,bsize:1n};}}},{timeout:1000});
 execute('github-hosted',32n*gib);assert.throws(()=>execute('github-hosted',32n*gib-1n),/20GiB floor plus12GiB/);assert.throws(()=>execute('self-hosted',100n*gib),/approved disposable hosted job/);assert.throws(()=>execute(undefined,100n*gib),/approved disposable hosted job/);
 const workflow=fs.readFileSync(path.join(__dirname,'../.github/workflows/release.yml'),'utf8');assert(!workflow.includes('CANVAS_MAC_RELEASE_RUNNER'));assert(!workflow.includes('CANVAS_MAC_STORAGE_GUARD'));assert(!workflow.includes('CANVAS_MAC_RELEASE_LABELS'));
});

test('Hosted signing registers Canvas and checks production authorization before native compilation', () => {
 const fs = require('node:fs');
 const path = require('node:path');
 const vm = require('node:vm');
 const release = fs.readFileSync(path.join(__dirname, 'ci-release.cjs'), 'utf8');
 const start = release.indexOf('const sdk = ');
 const end = release.indexOf("node('scripts/release-native.mjs',", start);
 assert(start >= 0 && end > start);
 const suite = path.resolve('pinned-solutions-checkout');
 const commands = [];
 vm.runInNewContext(release.slice(start, end), {
  node: (file, args) => commands.push([file, ...args]),
  process: {env: {CANVAS_SUITE_ROOT: suite}},
 }, {timeout: 1000});
 const sdk = 'node_modules/@matiq-solutions/sdk/cli.cjs';
 assert.deepEqual(commands, [
  [sdk, 'prototype', 'build'],
  [sdk, 'prototype', 'register', '--suite', suite],
  [sdk, 'prototype', 'check', '--production'],
 ]);
});

test('Hosted Mac compilation uses available CPU within the memory bound and existing deadlines', () => {
 const fs = require('node:fs');
 const path = require('node:path');
 const vm = require('node:vm');
 const source = fs.readFileSync(path.join(__dirname, 'release-native.mjs'), 'utf8');
 const start = source.indexOf('const hostedMac =');
 const end = source.indexOf('const compileTimeout', start);
 assert(start >= 0 && end > start);
 const plan = (platform, environment, cores, memory) => vm.runInNewContext(
  source.slice(start, end) + '\ncompileJobs',
  {platform, operation: undefined, process: {env: {RUNNER_ENVIRONMENT: environment}}, console: {log() {}}, os: {
   availableParallelism: () => cores,
   totalmem: () => memory * 1024 ** 3,
  }},
 );
 assert.equal(plan('darwin', 'github-hosted', 3, 7), 3);
 assert.equal(plan('darwin', 'github-hosted', 4, 14), 4);
 assert.equal(plan('darwin', 'github-hosted', 4, 7), 3);
 assert.equal(plan('darwin', 'github-hosted', 3, 5), 2);
 assert.equal(plan('darwin', 'github-hosted', 1, 14), 1);
 assert.equal(plan('darwin', 'self-hosted', 12, 24), 2);
 assert.equal(plan('linux', 'github-hosted', 4, 16), 2);
 assert.match(source, /'--jobs', String\(compileJobs\)/);
 assert.match(source, /const compileTimeout = 1800000;/);
 const release = fs.readFileSync(path.join(__dirname, 'ci-release.cjs'), 'utf8');
 assert.match(release, /const commandTimeout=1800000;/);
 assert.match(release, /function run\(command,args,extra=\{\},timeout=commandTimeout\)/);
 assert.match(release, /nativeDeadline=performance\.now\(\)\+commandTimeout/);
 assert.match(release, /'--test-concurrency=1',\.\.\.isolated/);
 assert.match(release, /'--test-concurrency=2',\.\.\.files\.filter\(file=>!isolated\.includes\(file\)\)/);
 assert.match(release, /node\('scripts\/release-native\.mjs',process.platform==='darwin'\?\['--assemble'\]:\[\]\);/);
 const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/release.yml'), 'utf8');
 const preflight = fs.readFileSync(path.join(__dirname, 'release-preflight.cjs'), 'utf8');
 assert.match(preflight, /reserve=process.platform==='darwin'\?12n:8n/);
 assert.match(workflow, /- name: Compile and record this exact native component\n        timeout-minutes: 30/);
 assert.match(workflow, /name: canvas-native-.*target.*-engine/);
 assert.match(workflow, /name: canvas-native-.*target.*-print-engine/);
});

test('Hosted Mac signing assembles only the two exact native component receipts and verified bytes', async () => {
 const fs = require('node:fs/promises');
 const {constants} = require('node:fs');
 const os = require('node:os');
 const path = require('node:path');
 const integrity = require('./release-integrity.cjs');
 const source = await fs.readFile(path.join(__dirname, 'release-native.mjs'), 'utf8');
 const start = source.indexOf("  for (const name of Object.keys(components)) {");
 const end = source.indexOf('\n } else {\n  prepareToolchain();', start);
 assert(start >= 0 && end > start);
 const assemble = new Function('assert','fs','constants','path','integrity','components','identity','componentDir','executable','nativeDir','binaries',
  'return (async()=>{\n'+ source.slice(start, end) + '\n})();');
 const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), 'canvas-assembly-test-'));
 try {
  const components = {'engine':'canvas-engine','print-engine':'canvas-print-engine'};
  const identity = {schema:1,mode:'release',target:'darwin-arm64',triple:'aarch64-apple-darwin',
   executionHost:'darwin-arm64',commit:'a'.repeat(40),sourceFiles:{'native/engine/src/main.rs':'b'.repeat(64)}};
  const componentDir = name=>path.join(root,name);
  const executable = name=>components[name];
  const make = async (name, overrides={}) => {
   const directory=componentDir(name), file=path.join(directory,executable(name));
   await fs.mkdir(directory,{recursive:true});
   await fs.writeFile(file,name);
   const memo={...identity,component:name,binarySha256:await integrity.hash(file),...overrides};
   await fs.writeFile(path.join(directory,'component-receipt.json'),JSON.stringify(memo));
   return memo;
  };
  const engine = await make('engine');
  const print = await make('print-engine');
  const check = async name => {
   const nativeDir=path.join(root,name),binaries={};
   await fs.mkdir(nativeDir);
   await assemble(assert,fs,constants,path,integrity,components,identity,componentDir,executable,nativeDir,binaries);
   return binaries;
  };
  assert.deepEqual(await check('valid'),{'canvas-engine':engine.binarySha256,'canvas-print-engine':print.binarySha256});
  await make('print-engine',{commit:'c'.repeat(40)});
  await assert.rejects(check('wrong-source'),{code:'ERR_ASSERTION'});
  await make('print-engine');
  await fs.writeFile(path.join(componentDir('engine'),executable('engine')),'changed bytes');
  await assert.rejects(check('wrong-bytes'),{code:'ERR_ASSERTION'});
 } finally {
  await fs.rm(root,{recursive:true,force:true});
 }
});
