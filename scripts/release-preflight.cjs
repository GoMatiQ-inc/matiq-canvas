const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{git,target}=require('./release-integrity.cjs');
const root=path.resolve(__dirname,'..'),selected=target(process.env.CANVAS_RELEASE_TARGET),manifest=require('../matiq-tool.json'),pkg=require('../package.json');
assert.equal(process.env.GITHUB_REPOSITORY,'GoMatiQ-inc/matiq-canvas');assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(pkg.version,manifest.version);assert.equal(pkg.build.appId,manifest.id);assert.equal(manifest.id,'com.matiq.canvas');assert(manifest.targets.includes(selected));
const tag=process.env.GITHUB_REF_NAME;
const preview=tag?.startsWith('v'+manifest.version+'-signing.mac-preview.');
if(preview){
 assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
 assert.equal(selected,'darwin-arm64');
 assert.equal(process.arch,'arm64');
 assert.equal(tag,'v'+manifest.version+'-signing.mac-preview.'+git(root,['rev-parse','HEAD']));
}
const stableMacPrefix='v'+manifest.version+'-signing.mac-stable.';
if(tag?.startsWith(stableMacPrefix)){
 assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
 assert.equal(selected,'darwin-'+process.arch);
 assert.equal(tag,stableMacPrefix+git(root,['rev-parse','HEAD']));
}
assert(tag==='v'+manifest.version||tag?.startsWith('v'+manifest.version+'-signing.'));git(root,['merge-base','--is-ancestor','HEAD','origin/main']);assert.equal(git(root,['status','--porcelain']),'','Build from exact reviewed committed source.');
assert.equal(process.platform,selected.split('-')[0]);if(process.platform==='darwin')assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted','Keep Mac signing inside the approved disposable hosted job.');else assert.equal(process.env.CANVAS_PUBLIC_REPOSITORY,'true','Standard hosted build capacity must remain public and free.');
const disk=fs.statfsSync(root,{bigint:true}),reserve=process.platform==='darwin'?12n:8n;assert(disk.bavail*disk.bsize>=(20n+reserve)*1024n**3n,'Preserve the 20GiB floor and the actual platform build reserve.');
const packages=require('../package-lock.json').packages;
for(const module of ['sdk','runtime','shell'])assert.equal(packages['node_modules/@matiq-solutions/'+module].version,'0.1.11');
assert.equal(require('../prototype/production.json').prototypeApprovalCommit,'751eeff5c7a08e0a2411ad820b190fe6df399fe6');
