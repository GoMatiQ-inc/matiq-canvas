// Node-only synthetic outer-owner checks. This never launches Electron.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),Module=require('node:module'),{spawn}=require('node:child_process');
const root=process.env.CANVAS_MODEL_PROCESS_TEST_ROOT,mode=process.argv.at(-1);
if(mode==='startup-failure'){process.stderr.write('Synthetic startup failure.');process.exit(7);}
if(mode==='timeout'||mode==='ignore-term'){if(mode==='ignore-term')process.on('SIGTERM',()=>{});require('./model-process-profile.cjs').claimFixtureProfile({setPath(){}});setInterval(()=>{},1000);}
else{
 const paths=new Map(),load=Module._load;
 const app={getAppMetrics(){return [{pid:process.pid}];},setPath(name,value){assert(value.startsWith(root+path.sep));assert(fs.statSync(value).isDirectory());paths.set(name,value);},
  whenReady(){assert.equal(paths.get('userData'),path.join(root,'user-data'));assert.equal(paths.get('sessionData'),path.join(root,'session-data'));assert(process.argv.includes('--user-data-dir='+paths.get('userData')));assert(process.argv.includes('--disk-cache-dir='+paths.get('sessionData')));return Promise.resolve();},
  exit(code){Module._load=load;if(code===0){assert(fs.existsSync(root));const owned=spawn(process.execPath,['-e','setInterval(()=>{},1000)'],{stdio:'ignore'});owned.unref();}process.exit(code);}};
 Module._load=function(id,...args){if(id==='electron')return {app};return load.call(this,id,...args);};
 require('./model-process-electron.cjs');
}
