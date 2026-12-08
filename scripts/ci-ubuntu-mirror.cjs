const fs=require('node:fs'),assert=require('node:assert/strict');
function useUbuntuArchive(source){
 assert.match(source,/^Signed-By: \/usr\/share\/keyrings\/ubuntu-archive-keyring.gpg\s*$/m,'Preserve the Ubuntu archive signing key.');
 let changed=0;
 const result=source.replace(/^URIs: (.+)$/gm,(_line,values)=>{
  for(const uri of values.trim().split(/\s+/))assert(/^(?:https?:\/\/(?:[a-z0-9.-]+\.)?(?:archive|security)\.ubuntu\.com\/ubuntu\/?|mirror\+file:(?:\/\/)?\/etc\/apt\/(?:apt|apt-security|security)-mirrors\.txt)$/.test(uri),'Inspect the configured Ubuntu source before changing its mirror.');
  changed++;return 'URIs: https://archive.ubuntu.com/ubuntu/';
 });
 assert(changed>0,'Find the Ubuntu repository URI before configuring this disposable runner.');
 return result;
}
if(require.main===module){
 assert.equal(process.env.GITHUB_ACTIONS,'true');assert.equal(process.env.RUNNER_ENVIRONMENT,'github-hosted','Configure only the disposable GitHub runner.');
 const release=fs.readFileSync('/etc/os-release','utf8');assert.match(release,/^ID=ubuntu$/m);assert.match(release,/^VERSION_ID="24\.04"$/m);
 const file='/etc/apt/sources.list.d/ubuntu.sources',before=fs.readFileSync(file,'utf8'),after=useUbuntuArchive(before);fs.mkdirSync('.ci',{recursive:true});fs.writeFileSync('.ci/ubuntu.sources.before',before);fs.writeFileSync(file,after);
 assert.equal(fs.readFileSync(file,'utf8'),after);console.log('Disposable Ubuntu download URLs configured; suites, components and archive signing key preserved.');
}
module.exports={useUbuntuArchive};
