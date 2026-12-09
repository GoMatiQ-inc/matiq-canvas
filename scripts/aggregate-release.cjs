const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{hash,triples,macTargets}=require('./release-integrity.cjs');
async function main(){const root=path.resolve(__dirname,'..'),folder=path.join(root,'release-assets'),manifest=require('../matiq-tool.json'),commit=process.env.CANVAS_RELEASE_COMMIT,version=manifest.version,macStable=process.env.CANVAS_MAC_STABLE==='true',targets=macStable?macTargets:manifest.targets;
assert.match(commit||'',/^[a-f0-9]{40}$/);assert.deepEqual([...manifest.targets].sort(),Object.keys(triples).sort());const entries=await fs.readdir(folder),proofs={},parts=[];
for(const selected of targets){
 const proof=JSON.parse(await fs.readFile(path.join(folder,selected+'-signature.json'),'utf8'));assert.equal(proof.target,selected);assert.equal(proof.version,version);assert.equal(proof.commit,commit);if(!selected.startsWith('linux-'))assert.equal(proof.signed,true);if(selected.startsWith('darwin-')){assert.equal(proof.notarized,true);assert.equal(proof.stapled,true);}
 const hosted=JSON.parse(await fs.readFile(path.join(folder,selected+'-marketplace-proof.json'),'utf8'));assert.equal(hosted.target,selected);assert.equal(hosted.version,version);assert.equal(hosted.commit,commit);assert.equal(hosted.installedExactSignedPackage,true);assert.equal(hosted.openedNativeAndSaved,true);assert.equal(hosted.reopenedExactPixels,true);assert.equal(hosted.cleanupVerified,true);assert.equal(hosted.packageSha256,await hash(path.join(folder,'Canvas-'+version+'-'+selected+'.mqt')));assert.equal(hosted.descriptorSha256,await hash(path.join(folder,'Canvas-'+version+'-'+selected+'.mqt.release.json')));
 if(macStable){
  const installation=JSON.parse(await fs.readFile(path.join(folder,selected+'-installer-proof.json'),'utf8'));
  assert.deepEqual(installation,{commit,target:selected,version,sha256:proof.assets['Canvas-'+version+'-'+selected+'.pkg'],installed:true,cleanupVerified:true});
 }
 const upgrade=JSON.parse(await fs.readFile(path.join(folder,selected+'-upgrade-proof.json'),'utf8'));assert.equal(upgrade.baseVersion,version);assert.equal(upgrade.target,selected);assert.equal(upgrade.signedDownloadRestart,true);assert.equal(upgrade.automaticRelaunch,true);assert.equal(upgrade.commit,commit);assert.equal(upgrade.retained.projects,true);assert.equal(upgrade.retained.settings,true);assert.equal(upgrade.retained.nativeSources,true);assert.equal(upgrade.cleanupVerified,true);assert.equal(upgrade.basePackageSha256,proof.assets['Canvas-'+version+'-'+selected+'.'+({darwin:'zip',win32:'exe',linux:'AppImage'}[selected.split('-')[0]])]);
 for(const [name,expected] of Object.entries(proof.assets)){assert(!name.includes('/')&&!name.includes('\\'));assert.equal(await hash(path.join(folder,name)),expected);}
 const channel={darwin:'latest-mac.yml',win32:'latest.yml',linux:'latest-linux.yml'}[selected.split('-')[0]],part=JSON.parse(await fs.readFile(path.join(folder,selected+'-'+channel),'utf8'));assert.equal(part.version,version);
 const file=require('../src/updates.cjs').releaseFile(part,{platform:selected.split('-')[0],arch:selected.split('-')[1],current:'0.0.0',manifest});assert(file);assert.equal(await hash(path.join(folder,file.url),'sha512','base64'),file.sha512);assert.equal((await fs.stat(path.join(folder,file.url))).size,file.size);
 const bundle=JSON.parse(await fs.readFile(path.join(folder,'Canvas-'+version+'-'+selected+'.mqt.release.json'),'utf8'));assert.equal(bundle.signed.id,manifest.id);assert.equal(bundle.signed.version,version);assert.deepEqual(bundle.signed.targets,[selected]);assert.equal(bundle.signed.packages[selected].sha256,await hash(path.join(folder,'Canvas-'+version+'-'+selected+'.mqt')));
 const key=part.matiqReleases[selected].publisher;assert.equal(bundle.publisher,key);const pub='-----BEGIN PUBLIC KEY-----\nMCowBQYDK2VwAyEA2dns5hhEFvQdKNTdnTfUV7zav316nw1Frzr+Y/HtkPU=\n-----END PUBLIC KEY-----\n';assert(require('@matiq-solutions/sdk').verify(bundle.signed,bundle.signature,pub));
 parts.push(part);proofs[selected]=proof;
}
const metadata=require('./release-feeds.cjs').merge(parts,{manifest,commit,targets});
for(const [name,value]of Object.entries(metadata))await fs.writeFile(path.join(folder,name),JSON.stringify(value,null,2)+'\n',{flag:'wx'});
const claimed=new Set(Object.values(proofs).flatMap(proof=>Object.keys(proof.assets)));for(const name of entries.filter(name=>/\.(pkg|zip|exe|AppImage|blockmap|mqt|mqt\.release\.json)$/.test(name)))assert(claimed.has(name),'Refuse an asset outside the exact verified signature/provenance manifests.');
const downloadable=entries.filter(name=>/\.(pkg|zip|exe|AppImage|blockmap|mqt|mqt\.release\.json)$/.test(name)).concat(Object.keys(metadata)),sums=[];
for(const name of downloadable.sort())sums.push(await hash(path.join(folder,name))+'  '+name);
await fs.writeFile(path.join(folder,'SHA256SUMS.txt'),sums.join('\n')+'\n',{flag:'wx'});
await fs.writeFile(path.join(folder,'release-proof.json'),JSON.stringify({schema:1,version,commit,targets,proofs,automaticUpdates:'Independent actual two-version package replacement per target',fullAppQualificationRequired:true},null,2)+'\n',{flag:'wx'});
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
