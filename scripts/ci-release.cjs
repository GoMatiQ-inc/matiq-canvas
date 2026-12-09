const path=require('node:path'),fs=require('node:fs'),{execFileSync}=require('node:child_process'),assert=require('node:assert/strict'),{target}=require('./release-integrity.cjs');
const root=path.resolve(__dirname,'..'),selected=target(process.env.CANVAS_RELEASE_TARGET),next=require('../package.json').version.split('.').map((n,i)=>Number(n)+(i===2?1:0)).join('.');
const commandTimeout=1800000;
function run(command,args,extra={},timeout=commandTimeout){execFileSync(command,args,{cwd:root,stdio:'inherit',env:{...process.env,...extra},timeout,shell:process.platform==='win32'&&/\.(cmd|bat)$/i.test(command)});}
function node(file,args=[],extra={},timeout){run(process.execPath,[file,...args],extra,timeout);}
if(process.platform==='darwin'){assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted','Keep Mac signing in the approved disposable hosted job.');const disk=fs.statfsSync(root,{bigint:true});assert(disk.bavail*disk.bsize>=32n*1024n**3n,'Preserve the 20GiB floor plus12GiB Mac build reserve; fail closed on insufficient hosted capacity.');}
run(process.platform==='win32'?'npm.cmd':'npm',['ci','--ignore-scripts','--no-audit','--no-fund']);node('node_modules/electron/install.js');node('node_modules/playwright/cli.js',['install','--with-deps','chromium'],{},240000);
run(process.platform==='win32'?'npm.cmd':'npm',['run','build:renderer']);
const sdk = 'node_modules/@matiq-solutions/sdk/cli.cjs';
node(sdk, ['prototype', 'build']);
// Hosted release jobs have Canvas and the pinned Solutions shell checkout.
node(sdk, ['prototype', 'register', '--suite', process.env.CANVAS_SUITE_ROOT]);
node(sdk, ['prototype', 'check', '--production']);
node('scripts/release-native.mjs',process.platform==='darwin'?['--assemble']:[]);const binary=path.join(root,'native/bin',selected,'canvas-engine'+(process.platform==='win32'?'.exe':''));const proofRoot=path.join(root,'.ci','pdf-proof');run(process.platform==='win32'?'python':'python3',['-m','venv',proofRoot]);const python=path.join(proofRoot,process.platform==='win32'?'Scripts/python.exe':'bin/python');run(python,['-m','pip','install','--disable-pip-version-check','pypdf==6.4.0','pypdfium2==5.0.0','Pillow==11.3.0']);const mupdfRoot=path.join(root,'.ci','mupdf-proof');run(process.platform==='win32'?'python':'python3',['-m','venv',mupdfRoot]);const mupdfPython=path.join(mupdfRoot,process.platform==='win32'?'Scripts/python.exe':'bin/python');run(mupdfPython,['-m','pip','install','--disable-pip-version-check','PyMuPDF==1.26.7']);const testTemp=fs.realpathSync(require('node:os').tmpdir());
const env={CANVAS_NATIVE_ENGINE:binary,CANVAS_NATIVE_PRINT_ENGINE:path.join(root,'native/bin',selected,'canvas-print-engine'+(process.platform==='win32'?'.exe':'')),CANVAS_PDF_PROOF_PYTHON:python,CANVAS_MUPDF_PROOF_PYTHON:mupdfPython,TMPDIR:testTemp,TMP:testTemp,TEMP:testTemp};
run(process.platform==='win32'?'npm.cmd':'npm',['run','test:model'],env);run(process.platform==='win32'?'npm.cmd':'npm',['run','test:depth'],env);run(process.platform==='win32'?'npm.cmd':'npm',['run','test:updates'],env);node('--test',['scripts/release-wiring.test.cjs']);
const nativeDeadline=performance.now()+commandTimeout;
const nativeTimeRemaining=()=>{
 const remaining=Math.floor(nativeDeadline-performance.now());
 assert(remaining>0,'The native suite exceeded its 30-minute execution limit.');
 return remaining;
};
if(process.platform==='darwin'){
 const developer=execFileSync('/usr/bin/xcode-select',['--print-path'],{encoding:'utf8',timeout:5000}).trim();
 const bin=path.join(developer,'Toolchains','XcodeDefault.xctoolchain','usr','bin');
 const sysroot=path.join(developer,'Platforms','MacOSX.platform','Developer','SDKs','MacOSX.sdk');
 const probe=path.join(proofRoot,'process-memory-peak');
 run(path.join(bin,'clang'),['-B',bin,'-isysroot',sysroot,'test/qualification/process-peak-macos.c','-O2','-o',probe],{},5000);
 env.CANVAS_MACOS_MEMORY_PROBE=probe;
}
if (selected === 'darwin-x64') {
 const testDirectory='test/native';
 const files=fs.readdirSync(path.join(root,testDirectory)).filter(name=>!name.startsWith('.')&&name.endsWith('.test.cjs')).map(name=>testDirectory+'/'+name);
 const isolated=['design-raster.test.cjs','import-admission.test.cjs'].map(name=>testDirectory+'/'+name);
 assert(isolated.every(file=>files.includes(file)),'Keep both time-sensitive Intel native test files.');
 node('--test',['--test-concurrency=1',...isolated],env,nativeTimeRemaining());
 node('--test',['--test-concurrency=2',...files.filter(file=>!isolated.includes(file))],env,nativeTimeRemaining());
} else run(process.platform==='win32'?'npm.cmd':'npm',['run','test:native'],env,nativeTimeRemaining());
node('scripts/release.cjs');node('scripts/release-metadata.cjs');node('scripts/pack-marketplace.cjs');node('scripts/verify-release.cjs');
node('scripts/release.cjs',[],{CANVAS_RELEASE_VERSION:next,CANVAS_RELEASE_OUTPUT:'upgrade-target'});node('scripts/release-metadata.cjs',[],{CANVAS_RELEASE_VERSION:next,CANVAS_RELEASE_OUTPUT:'upgrade-target'});node('scripts/verify-release.cjs',[],{CANVAS_RELEASE_VERSION:next,CANVAS_RELEASE_OUTPUT:'upgrade-target'});
// A separate artifact-consuming job performs the actual signed upgrade, without rebuilding either version.
