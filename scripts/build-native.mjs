import {spawnSync} from 'node:child_process';
import {mkdir,copyFile,chmod,rm} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url)),debug=process.argv.includes('--debug');
await rm(path.join(root,'native/bin',process.platform+'-'+process.arch,'build-receipt.json'),{force:true});
for(const [folder,base] of [['engine','canvas-engine'],['print-engine','canvas-print-engine']]){
 if(process.argv.includes('--print-only')&&folder==='engine')continue;
 if(process.argv.includes('--engine-only')&&folder==='print-engine')continue;
 const result=spawnSync('cargo',['build','--manifest-path',path.join(root,'native',folder,'Cargo.toml'),'--locked',...(debug?[]:['--release']),'--jobs','2'],{stdio:'inherit'});
 if(result.error)throw result.error;if(result.status!==0)process.exit(result.status??1);
 const name=base+(process.platform==='win32'?'.exe':''),target=process.env.CARGO_TARGET_DIR?path.resolve(process.env.CARGO_TARGET_DIR):path.join(root,'native',folder,'target'),destination=path.join(root,'native/bin',process.platform+'-'+process.arch,name);
 await mkdir(path.dirname(destination),{recursive:true});await copyFile(path.join(target,debug?'debug':'release',name),destination);if(process.platform!=='win32')await chmod(destination,0o755);
 console.log('Staged the '+(debug?'development':'release')+' '+base+' for '+process.platform+'-'+process.arch+'.');
}
