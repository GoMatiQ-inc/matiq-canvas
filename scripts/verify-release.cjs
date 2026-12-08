const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),{hash,target,verifyNative,git}=require('./release-integrity.cjs');
const run=(exe,args)=>{const value=spawnSync(exe,args,{encoding:'utf8',timeout:120000});if(value.error)throw value.error;if(value.status!==0)throw Error(exe+' rejected the signed artifact: '+value.stderr+value.stdout);return value.stdout+value.stderr;};
async function main(){const root=path.resolve(__dirname,'..'),selected=target(process.env.CANVAS_RELEASE_TARGET),[platform,arch]=selected.split('-'),version=process.env.CANVAS_RELEASE_VERSION||require('../package.json').version,output=process.env.CANVAS_RELEASE_OUTPUT||'dist',folder=path.join(root,output),native=await verifyNative(root,selected),assets={};
if(platform!==process.platform)throw Error('Verify native signing on the real target operating system.');
const names=await fs.readdir(folder),stem='Canvas-'+version+'-'+selected,update=stem+'.'+({darwin:'zip',win32:'exe',linux:'AppImage'}[platform]);assert(names.includes(update));
let signed=false,notarized=false,stapled=false;
if(platform==='darwin'){
 assert.match(process.env.APPLE_TEAM_ID||'',/^[A-Z0-9]{10}$/);const app=path.join(folder,arch==='arm64'?'mac-arm64':'mac','Canvas.app'),pkg=path.join(folder,stem+'.pkg');
 const verify=app=>{run('/usr/bin/codesign',['--verify','--deep','--strict',app]);const details=run('/usr/bin/codesign',['--display','--verbose=4',app]);assert(details.includes('TeamIdentifier='+process.env.APPLE_TEAM_ID)&&details.includes('Authority=Developer ID Application:'));assert.match(details,/flags=.*runtime/);const entitlements=run('/usr/bin/codesign',['-d','--entitlements',':-',app]);for(const key of ['com.apple.security.cs.disable-library-validation','com.apple.security.get-task-allow']){const tail=entitlements.split('<key>'+key+'</key>')[1];assert(!tail||!/^\s*<true\s*\/>/.test(tail),'Keep library validation and disallow debugger entitlements.');}run('/usr/bin/xcrun',['stapler','validate',app]);run('/usr/sbin/spctl',['--assess','--type','execute','--verbose=4',app]);};
 verify(app);assert.equal(run('/usr/bin/plutil',['-extract','CFBundleShortVersionString','raw','-o','-',path.join(app,'Contents/Info.plist')]).trim(),version);assert.equal(run('/usr/bin/plutil',['-extract','CFBundleIdentifier','raw','-o','-',path.join(app,'Contents/Info.plist')]).trim(),'com.matiq.canvas');
 assert(run('/usr/sbin/pkgutil',['--check-signature',pkg]).includes(process.env.CSC_INSTALLER_NAME||'\0'));run('/usr/bin/xcrun',['stapler','validate',pkg]);run('/usr/sbin/spctl',['--assess','--type','install','--verbose=4',pkg]);

 const temp=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-signed-zip-'));try{run('/usr/bin/ditto',['-x','-k',path.join(folder,update),temp]);assert.deepEqual(await fs.readdir(temp),['Canvas.app']);verify(path.join(temp,'Canvas.app'));}finally{await fs.rm(temp,{recursive:true,force:true});}signed=notarized=stapled=true;
}else if(platform==='win32'){
 run('pwsh',['-NoProfile','-File',path.join(__dirname,'verify-windows-signing.ps1')]);signed=true;
}
for(const name of names.filter(name=>name.startsWith(stem)&&/\.(pkg|zip|exe|AppImage|blockmap|mqt|json)$/.test(name)))assets[name]=await hash(path.join(folder,name));
assert(assets[update]);await fs.writeFile(path.join(folder,selected+'-signature.json'),JSON.stringify({schema:1,target:selected,version,commit:git(root,['rev-parse','HEAD']),executionHost:process.platform+'-'+process.arch,signed,notarized,stapled,native,assets},null,2)+'\n',{flag:'wx'});
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
