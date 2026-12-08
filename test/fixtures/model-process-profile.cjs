const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
function claimFixtureProfile(app){
 const root=process.env.CANVAS_MODEL_PROCESS_TEST_ROOT,token=process.env.CANVAS_MODEL_PROCESS_TEST_TOKEN;
 assert(root&&path.isAbsolute(root)&&fs.realpathSync(root)===root,'Use the owned model-process fixture launcher with a canonical private root.');
 const info=fs.lstatSync(root);assert(info.isDirectory()&&!info.isSymbolicLink()&&(info.mode&0o077)===0,'Keep the fixture root private and outside symlinked directories.');
 if(process.getuid)assert.equal(info.uid,process.getuid());
 assert(token&&fs.readFileSync(path.join(root,'.fixture-owner'),'utf8')===token,'Restore the launcher-owned fixture root and ownership marker.');
 for(const [name,folder]of [['userData','user-data'],['sessionData','session-data']]){const directory=path.join(root,folder),stat=fs.lstatSync(directory);assert(stat.isDirectory()&&!stat.isSymbolicLink());app.setPath(name,directory);}
 return root;
}
function completeFixture(root,pids){
 fs.writeFileSync(path.join(root,'result.json'),JSON.stringify({token:process.env.CANVAS_MODEL_PROCESS_TEST_TOKEN,passed:true,electron:process.versions.electron||null,pids}),{flag:'wx',mode:0o600});
}
module.exports={claimFixtureProfile,completeFixture};
