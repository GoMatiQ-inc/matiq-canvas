const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict'),{hash,target,git,attestation}=require('./release-integrity.cjs');
async function main(){const root=path.resolve(__dirname,'..'),selected=target(process.env.CANVAS_RELEASE_TARGET),manifest=require('../matiq-tool.json'),version=process.env.CANVAS_RELEASE_VERSION||manifest.version,folder=path.join(root,process.env.CANVAS_RELEASE_OUTPUT||'dist'),filename='Canvas-'+version+'-'+selected+'.'+({darwin:'zip',win32:'exe',linux:'AppImage'}[selected.split('-')[0]]),file=path.join(folder,filename),size=(await fs.stat(file)).size,sha512=await hash(file,'sha512','base64');
if(!process.env.MATIQ_TOOL_SIGNING_KEY)throw Error('Use the existing release publisher key through the signing environment.');
const proof=attestation(manifest,{version,selected,commit:git(root,['rev-parse','HEAD']),filename,bytes:size,sha512},process.env.MATIQ_TOOL_SIGNING_KEY),metadata={version,files:[{url:filename,sha512,size}],path:filename,sha512,matiqReleases:{[selected]:proof}},name={darwin:'latest-mac.yml',win32:'latest.yml',linux:'latest-linux.yml'}[selected.split('-')[0]];
assert(require('../src/updates.cjs').releaseFile(metadata,{platform:selected.split('-')[0],arch:selected.split('-')[1],current:'0.0.0',manifest}));
await fs.writeFile(path.join(folder,selected+'-'+name),JSON.stringify(metadata,null,2)+'\n',{flag:'wx'});
}
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});module.exports={main};
