const fs=require('node:fs/promises'),path=require('node:path'),{execFileSync}=require('node:child_process'),{target,hash,verifyNative}=require('./release-integrity.cjs');
async function main(){const root=path.resolve(__dirname,'..'),selected=target(process.env.CANVAS_RELEASE_TARGET),manifest=require('../matiq-tool.json'),folder=path.join(root,'dist');await verifyNative(root,selected);
const resources=selected.startsWith('darwin-')?path.join(folder,selected.endsWith('arm64')?'mac-arm64':'mac','Canvas.app','Contents','Resources'):path.join(folder,selected.startsWith('win32-')?(selected.endsWith('arm64')?'win-arm64-unpacked':'win-unpacked'):'linux-unpacked','resources');
const filename='Canvas-'+manifest.version+'-'+selected+'.mqt',output=path.join(folder,filename),url='https://github.com/GoMatiQ-inc/matiq-canvas/releases/download/v'+manifest.version+'/'+filename;
execFileSync(process.execPath,['node_modules/@matiq-solutions/sdk/cli.cjs','pack-app','--resources',resources,'--target',selected,'--extra','canvas-native,canvas-fonts','--output',output,'--url',url],{cwd:root,stdio:'inherit',timeout:300000});
const descriptor=JSON.parse(await fs.readFile(output+'.release.json','utf8'));if(descriptor.signed.packages[selected].sha256!==await hash(output))throw Error('The signed marketplace descriptor does not match its immutable packaged bytes.');
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});
