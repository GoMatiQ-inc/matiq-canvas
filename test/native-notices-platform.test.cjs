const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto'),{spawnSync}=require('node:child_process');
test('Owned platform notices bind the root license and never relabel the crate as third-party',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-platform-notice-'));
 try{
  for(const dir of ['scripts','licenses','native/engine','native/platform'])await fs.mkdir(path.join(root,dir),{recursive:true});
  await fs.copyFile(path.join(__dirname,'../scripts/native-notices.py'),path.join(root,'scripts/native-notices.py'));
  const license='Synthetic first-party No-Sale license\n';await fs.writeFile(path.join(root,'LICENSE'),license);await fs.writeFile(path.join(root,'native/engine/Cargo.lock'),'synthetic lock');await fs.writeFile(path.join(root,'licenses/native-license-sources.json'),JSON.stringify({sources:[]}));
  const pkg={id:'platform',name:'canvas-owned-platform',version:'0.1.0',source:null,license:null,license_file:'../../LICENSE',manifest_path:path.join(root,'native/platform/Cargo.toml')},metadata={packages:[pkg],resolve:{nodes:[{id:'platform'}]}};
  const run=async()=>{await fs.writeFile(path.join(root,'metadata.json'),JSON.stringify(metadata));return spawnSync('python3',[path.join(root,'scripts/native-notices.py'),'--metadata',path.join(root,'metadata.json'),'--target','fixture'],{encoding:'utf8',timeout:10000});};
  let result=await run();assert.equal(result.status,0,result.stderr);const index=JSON.parse(await fs.readFile(path.join(root,'licenses/native/components.json'),'utf8'));assert.deepEqual(index.components,[]);assert.deepEqual(index.firstPartyComponents,[{name:'canvas-owned-platform',version:'0.1.0',source:'path:native/platform',license:'LicenseRef-MatiQ-No-Sale',licenseFile:'LICENSE',sha256:createHash('sha256').update(license).digest('hex')}]);assert(!(await fs.readFile(path.join(root,'licenses/native/LICENSE-TEXTS.txt'),'utf8')).includes(license));
  pkg.source='registry+https://example.invalid';result=await run();assert.notEqual(result.status,0);assert.match(result.stderr,/first-party platform crate and exact root license/);
 }finally{await fs.rm(root,{recursive:true,force:true});}
});
