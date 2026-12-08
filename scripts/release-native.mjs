import fs from 'node:fs/promises';import path from 'node:path';import {execFileSync} from 'node:child_process';import integrity from './release-integrity.cjs';
const root=path.resolve(import.meta.dirname,'..'),selected=integrity.target(process.env.CANVAS_RELEASE_TARGET),[platform,arch]=selected.split('-'),triple=integrity.triples[selected];
if(process.platform!==platform)throw Error('Build each Canvas native component on its actual operating system.');
if(process.arch!==arch&&!(platform==='darwin'&&process.arch==='arm64'&&arch==='x64'))throw Error('Use the matching architecture worker; only explicit MacBook-to-Intel compilation is supported.');
if(!process.env.CARGO_TARGET_DIR)throw Error('Set the task-owned Cargo output directory before a release build.');
const before=await integrity.sourceFiles(root),run=args=>execFileSync('cargo',args,{cwd:root,stdio:'inherit',timeout:1800000});
execFileSync('rustup',['target','add','--toolchain','1.95.0',triple],{stdio:'inherit',timeout:120000});
const dir=path.join(root,'native/bin',selected);await fs.mkdir(dir,{recursive:true});const binaries={};
for(const [folder,base] of [['engine','canvas-engine'],['print-engine','canvas-print-engine']]){run(['+1.95.0','build','--manifest-path','native/'+folder+'/Cargo.toml','--locked','--release','--target',triple,'--jobs','2']);const name=base+(platform==='win32'?'.exe':'');await fs.copyFile(path.join(process.env.CARGO_TARGET_DIR,triple,'release',name),path.join(dir,name));if(platform!=='win32')await fs.chmod(path.join(dir,name),0o755);binaries[name]=await integrity.hash(path.join(dir,name));}
const after=await integrity.sourceFiles(root);if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Native inputs changed during release compilation.');
await fs.writeFile(path.join(dir,'release-receipt.json'),JSON.stringify({schema:1,target:selected,mode:'release',commit:integrity.git(root,['rev-parse','HEAD']),triple,executionHost:process.platform+'-'+process.arch,sourceFiles:after,binaries},null,2)+'\n',{flag:'wx'});
