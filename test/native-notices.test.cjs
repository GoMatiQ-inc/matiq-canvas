const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto'),{spawnSync}=require('node:child_process');
const hash=b=>createHash('sha256').update(b).digest('hex'),raw=Buffer.concat([Buffer.from('Patent '),Buffer.from([147]),Buffer.from('Affiliate'),Buffer.from([148,10])]);
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-notice-'));try{
  for(const dir of ['scripts','licenses','native/engine','package'])await fs.mkdir(path.join(root,dir),{recursive:true});
  await fs.copyFile(path.join(__dirname,'../scripts/native-notices.py'),path.join(root,'scripts/native-notices.py'));await fs.writeFile(path.join(root,'native/engine/Cargo.lock'),'synthetic lock');await fs.writeFile(path.join(root,'package/PATENTS'),raw);await fs.writeFile(path.join(root,'package/LICENSE'),'Fixture notice\n');await fs.writeFile(path.join(root,'package/UPSTREAM.json'),JSON.stringify({repository:'https://example.invalid/source',revision:'verified-fixture',path:'package',license:'BSD-2-Clause'}));
  const metadata={packages:[{id:'legacy',name:'legacy',version:'1.0.0',source:null,license:'BSD-2-Clause',manifest_path:path.join(root,'package/Cargo.toml')}],resolve:{nodes:[{id:'legacy'}]}};await fs.writeFile(path.join(root,'metadata.json'),JSON.stringify(metadata));
  const collect=async encodings=>{await fs.writeFile(path.join(root,'licenses/native-license-sources.json'),JSON.stringify({sources:[],encodings}));return spawnSync('python3',[path.join(root,'scripts/native-notices.py'),'--metadata',path.join(root,'metadata.json'),'--target','fixture'],{encoding:'utf8',timeout:10000});};await run({root,collect});
 }finally{await fs.rm(root,{recursive:true,force:true});}
}
const encoding=sha=>({package:'legacy@1.0.0',name:'PATENTS',encoding:'windows-1252',sha256:sha});
test('Notice collection retains exact legacy bytes and readable UTF-8 with pinned provenance',()=>fixture(async({root,collect})=>{
 const r=await collect([encoding(hash(raw))]);assert.equal(r.status,0,r.stderr);const dir=path.join(root,'licenses/native'),index=JSON.parse(await fs.readFile(path.join(dir,'components.json'),'utf8')),component=index.components[0],patent=component.texts.find(t=>t.name==='PATENTS');
 assert.equal(patent.sourceSha256,hash(raw));assert.equal(patent.sourceEncoding,'windows-1252');assert.deepEqual(await fs.readFile(path.join(dir,patent.original)),raw);assert.equal(patent.sha256,hash(Buffer.from('Patent “Affiliate”\n')));assert((await fs.readFile(path.join(dir,'LICENSE-TEXTS.txt'),'utf8')).includes('Patent “Affiliate”'));assert.equal(component.upstream.revision,'verified-fixture');assert(component.texts.some(t=>t.name==='LICENSE'&&t.sha256===hash(Buffer.from('Fixture notice\n'))));
}));
test('Unverified legacy encoding or changed source hash fails before publishing notices',()=>fixture(async({root,collect})=>{
 for(const encodings of [[],[encoding('0'.repeat(64))]]){const r=await collect(encodings);assert.notEqual(r.status,0);assert.match(r.stderr,/legacy.*PATENTS/);await assert.rejects(fs.stat(path.join(root,'licenses/native/components.json')),{code:'ENOENT'});}
}));
