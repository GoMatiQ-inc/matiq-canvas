const assert=require('node:assert/strict'),fs=require('node:fs'),{triples}=require('./release-integrity.cjs');
assert.equal(process.env.GITHUB_REPOSITORY,'GoMatiQ-inc/matiq-canvas');assert.equal(process.env.CANVAS_PUBLIC_REPOSITORY,'true','Keep standard hosted capacity on this existing public repository.');
const {execFileSync}=require('node:child_process');
const source=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const {version}=require('../package.json');
const previewTag='v'+version+'-signing.mac-preview.'+source;
const dispatch=process.env.GITHUB_EVENT_NAME==='workflow_dispatch';
const macPreview=dispatch&&process.env.GITHUB_REF==='refs/tags/'+previewTag;
const macStable=dispatch&&process.env.GITHUB_REF==='refs/tags/v'+version+'-signing.mac-stable.'+source;
if(macPreview){
 execFileSync('git',['merge-base','--is-ancestor',source,'origin/main'],{timeout:10000});
}else{
 const runs=JSON.parse(execFileSync('gh',['api','repos/'+process.env.GITHUB_REPOSITORY+'/actions/workflows/native-development.yml/runs?head_sha='+source+'&status=completed&per_page=50'],{encoding:'utf8',timeout:30000})).workflow_runs;assert(runs.some(run=>run.head_sha===source&&run.conclusion==='success'&&run.head_repository.full_name===process.env.GITHUB_REPOSITORY&&require('./source-qualification.cjs').fullyQualified(run,JSON.parse(execFileSync('gh',['api','repos/'+process.env.GITHUB_REPOSITORY+'/actions/runs/'+run.id+'/jobs?per_page=100&filter=latest'],{encoding:'utf8',timeout:30000})).jobs,source)),'Finish actual standalone/Solutions/native qualification on this exact source before signing.');
}
// Standard public hosted Macs build/sign exact reviewed source in disposable job VMs.
const matrix={include:[{target:'darwin-arm64',runner:'macos-latest',nodeArch:'arm64'},{target:'darwin-x64',runner:'macos-15-intel',nodeArch:'x64'},{target:'win32-x64',runner:'windows-2025',nodeArch:'x64'},{target:'win32-arm64',runner:'windows-11-arm',nodeArch:'arm64'},{target:'linux-x64',runner:'ubuntu-24.04',nodeArch:'x64'}]};assert.deepEqual(matrix.include.map(row=>row.target).sort(),Object.keys(triples).sort());
const selected=macPreview?{include:matrix.include.filter(row=>row.target==='darwin-arm64')}:
 macStable?{include:matrix.include.filter(row=>row.target.startsWith('darwin-'))}:matrix;
const macNative={include:selected.include.filter(row=>row.target.startsWith('darwin-')).flatMap(row=>['engine','print-engine'].map(component=>({...row,component})))};
fs.appendFileSync(process.env.GITHUB_OUTPUT,'matrix='+JSON.stringify(selected)+'\n'+'qualification='+JSON.stringify(selected)+'\n'+'mac_native='+JSON.stringify(macNative)+'\n'+'mac_preview='+JSON.stringify(macPreview)+'\n'+'mac_stable='+JSON.stringify(macStable)+'\n');
