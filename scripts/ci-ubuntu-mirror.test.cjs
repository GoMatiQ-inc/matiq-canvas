const {test}=require('node:test'),assert=require('node:assert/strict'),{useUbuntuArchive}=require('./ci-ubuntu-mirror.cjs');
const source='Types: deb\nURIs: mirror+file:///etc/apt/apt-mirrors.txt\nSuites: noble noble-updates noble-backports\nComponents: main universe restricted multiverse\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n\nTypes: deb\nURIs: mirror+file:///etc/apt/apt-security-mirrors.txt\nSuites: noble-security\nComponents: main universe restricted multiverse\nSigned-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n';
test('Disposable Ubuntu mirror configuration changes only repository download URLs',()=>{
 const normalized=source.replace('apt-security-mirrors','security-mirrors'),result=useUbuntuArchive(normalized);assert.equal(result.replace(/^URIs: .+$/gm,''),normalized.replace(/^URIs: .+$/gm,''));assert.equal(result.match(/^URIs: https:\/\/archive.ubuntu.com\/ubuntu\/$/gm).length,2);assert.equal(useUbuntuArchive(result),result);
 for(const uri of ['mirror+file:/etc/apt/apt-mirrors.txt','http://us-east-1.ec2.archive.ubuntu.com/ubuntu','http://us-west-2.ec2.archive.ubuntu.com/ubuntu','http://security.ubuntu.com/ubuntu/'])assert(useUbuntuArchive(normalized.replace('mirror+file:///etc/apt/apt-mirrors.txt',uri)).includes('https://archive.ubuntu.com/ubuntu/'));
});
test('Mirror configuration refuses unknown repositories or missing signing keys',()=>{
 assert.throws(()=>useUbuntuArchive(source.replace('mirror+file:///etc/apt/apt-mirrors.txt','https://unverified.invalid/ubuntu')),/configured Ubuntu source/);assert.throws(()=>useUbuntuArchive(source.replaceAll('Signed-By:','Other:')),/signing key/);assert.throws(()=>useUbuntuArchive('Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg\n'),/repository URI/);
});
