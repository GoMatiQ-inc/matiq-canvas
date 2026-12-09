const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{execFileSync}=require('node:child_process'),{triples,macTargets,git}=require('./release-integrity.cjs');
const root=path.resolve(__dirname,'..'),repo='GoMatiQ-inc/matiq-canvas',gh=args=>execFileSync('gh',args,{cwd:root,encoding:'utf8',timeout:180000}),api=name=>JSON.parse(gh(['api',name]));
async function main(){
assert.equal(process.env.GITHUB_REPOSITORY,repo);assert.equal(process.env.GITHUB_REF,'refs/heads/main');const marker=path.join(root,'.canvas-qualification-run.json');
const macStable=process.env.CANVAS_MAC_STABLE==='true',targets=macStable?macTargets:Object.keys(triples);
if(process.argv[2]==='verify'){
 const id=process.env.SOURCE_RUN;assert.match(id||'',/^[0-9]+$/);const run=api('repos/'+repo+'/actions/runs/'+id);assert.equal(run.conclusion,'success');assert.equal(run.path,'.github/workflows/release.yml');assert.equal(run.head_repository.full_name,repo);assert(['push','workflow_dispatch'].includes(run.event));git(root,['merge-base','--is-ancestor',run.head_sha,'origin/main']);
 const jobs=JSON.parse(gh(['api','--paginate','--slurp','repos/'+repo+'/actions/runs/'+id+'/jobs?per_page=100&filter=latest'])).flatMap(page=>page.jobs);
 for(const selected of targets)for(const kind of ['signed','qualified'])assert(jobs.some(job=>job.name===kind+'-'+selected&&job.conclusion==='success'),'Require actual '+kind+' proof for '+selected+'.');
 const checks=api('repos/'+repo+'/actions/workflows/native-development.yml/runs?head_sha='+run.head_sha+'&status=completed&per_page=50').workflow_runs;assert(checks.some(row=>row.head_sha===run.head_sha&&row.conclusion==='success'&&row.head_repository.full_name===repo&&require('./source-qualification.cjs').fullyQualified(row,api('repos/'+repo+'/actions/runs/'+row.id+'/jobs?per_page=100&filter=latest').jobs,run.head_sha)),'Require complete exact-source native/model/standalone/hosted proof; desktop diagnostics alone cannot authorize publication.');
 const pkg=JSON.parse(git(root,['show',run.head_sha+':package.json']));assert.match(pkg.version,/^\d+\.\d+\.\d+$/);assert.equal(pkg.build.appId,'com.matiq.canvas');const signedTag='v'+pkg.version+(macStable?'-signing.mac-stable.'+run.head_sha:'');
 if(macStable){
  assert.equal(run.event,'workflow_dispatch');
  assert.equal(run.head_branch,signedTag);
 }
 assert.equal(git(root,['rev-parse','refs/tags/'+signedTag+'^{commit}']),run.head_sha,'Require the release workflow tag on the exact qualified source.');
 execFileSync('git',['checkout','--detach',run.head_sha],{cwd:root,stdio:'inherit',timeout:30000});await fs.writeFile(marker,JSON.stringify({id,commit:run.head_sha,version:pkg.version,macStable})+'\n',{flag:'wx'});
 for(const selected of targets)gh(['run','download',id,'--repo',repo,'--name','canvas-qualified-'+selected,'--dir','release-assets']);return;
}
assert.equal(process.argv[2],'publish');const proof=JSON.parse(await fs.readFile(marker,'utf8'));assert.equal(git(root,['rev-parse','HEAD']),proof.commit);assert.equal(proof.macStable,macStable);const run=api('repos/'+repo+'/actions/runs/'+proof.id);assert.equal(run.conclusion,'success');assert.equal(run.head_sha,proof.commit);
execFileSync(process.execPath,['scripts/aggregate-release.cjs'],{cwd:root,stdio:'inherit',env:{...process.env,CANVAS_RELEASE_COMMIT:proof.commit},timeout:120000});
const exists=spawnView('v'+proof.version);assert.equal(exists,false,'Published release bytes are immutable; never overwrite an existing version.');
const folder=path.join(root,'release-assets'),names=(await fs.readFile(path.join(folder,'SHA256SUMS.txt'),'utf8')).trim().split('\n').map(line=>{const match=/^[a-f0-9]{64}  ([A-Za-z0-9._-]+)$/.exec(line);assert(match,'Publish only explicit verified checksum-manifest names.');return match[1];}).concat(['SHA256SUMS.txt','release-proof.json']);assert(names.length>10);const targetDescription=macStable?'Apple silicon and Intel Macs':'all five declared targets';const notes='Canvas '+proof.version+'\n\nQualified standalone applications and signed MatiQ Solutions tool packages for '+targetDescription+'. Source '+proof.commit+'. Independent two-version replacement retained saved designs, settings and native Photo sources. Third-party licenses remain included. Qualification: '+run.html_url+'.';
await fs.writeFile(path.join(folder,'RELEASE_NOTES.md'),notes+'\n',{flag:'wx'});
const releaseTag='v'+proof.version;
if(macStable){
 const existingTag=git(root,['tag','--list',releaseTag]);
 if(existingTag)assert.equal(git(root,['rev-parse','refs/tags/'+releaseTag+'^{commit}']),proof.commit);
 else gh(['api','--method','POST','repos/'+repo+'/git/refs','-f','ref=refs/tags/'+releaseTag,'-f','sha='+proof.commit]);
}
gh(['release','create',releaseTag,...names.map(name=>path.join(folder,name)),'--verify-tag','--target',proof.commit,'--title','Canvas v'+proof.version,'--notes-file',path.join(folder,'RELEASE_NOTES.md'),...(macStable?['--latest']:[])]);
}
function spawnView(tag){const result=require('node:child_process').spawnSync('gh',['api','repos/'+repo+'/releases/tags/'+tag],{cwd:root,encoding:'utf8',timeout:30000});if(result.status===0)return true;assert(result.status&&/Not Found|HTTP 404/.test(result.stderr),'Resolve release lookup failures before attempting immutable publication.');return false;}
main().catch(error=>{console.error(error.message);process.exitCode=1;});
