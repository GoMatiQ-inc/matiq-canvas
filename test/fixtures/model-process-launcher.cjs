// Run explicitly with CANVAS_ELECTRON_BINARY set to the verified development runtime.
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto'),{spawn,execFile}=require('node:child_process'),{promisify}=require('node:util');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms)),execute=promisify(execFile);
async function processGroup(pid){
 const {stdout}=await execute('/bin/ps',['-e','-o','pid=','-o','ppid=','-o','pgid='],{timeout:1000,maxBuffer:1024*1024,env:{...process.env,LC_ALL:'C'}});
 return stdout.trim().split('\n').map(line=>line.trim().split(/\s+/).map(Number)).filter(row=>row.length===3&&row.every(Number.isSafeInteger)&&row[2]===pid);
}
async function stopGroup(pid,observed){
 if(!Number.isSafeInteger(pid)||pid<=1)return;
 const read=async()=>{const rows=await processGroup(pid);for(const row of rows)observed.add(row[0]);return rows;};
 const gone=async limit=>{const end=Date.now()+limit;while((await read()).length){if(Date.now()>=end)return false;await pause(25);}return true;};
 if((await read()).length){
  try{process.kill(-pid,'SIGTERM');}catch(error){if(error.code!=='ESRCH')throw error;}
  if(!await gone(250)){try{process.kill(-pid,'SIGKILL');}catch(error){if(error.code!=='ESRCH')throw error;}if(!await gone(5000))throw Error('The owned fixture process group has not stopped. Preserve its root and retry cleanup.');}
 }
 assert.throws(()=>process.kill(-pid,0),error=>error.code==='ESRCH','Confirm the owned fixture group is absent before removing its root.');
}
async function runModelProcessFixture(binary,{fixture=path.join(__dirname,'model-process-electron.cjs'),args=[],timeout=15000}={}){
 if(!['linux','darwin'].includes(process.platform))throw Error('Run this POSIX fixture owner on Linux or macOS with its verified native runtime.');
 assert(Number.isSafeInteger(timeout)&&timeout>=100&&timeout<=60000,'Keep the fixture watchdog between100ms and60seconds.');
 const root=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),'canvas-electron-model-process-'))),token=randomUUID(),observed=new Set();
 let child,closed,timer,failure,result,interrupt;const listeners=[];
 try{
  for(const folder of ['user-data','session-data','tmp'])await fs.mkdir(path.join(root,folder),{mode:0o700});
  await fs.writeFile(path.join(root,'.fixture-owner'),token,{flag:'wx',mode:0o600});
  const env={};for(const key of ['PATH','HOME','LANG','LC_ALL','DISPLAY','XAUTHORITY','WAYLAND_DISPLAY','XDG_RUNTIME_DIR'])if(process.env[key])env[key]=process.env[key];
  Object.assign(env,{TMPDIR:path.join(root,'tmp'),TMP:path.join(root,'tmp'),TEMP:path.join(root,'tmp'),CANVAS_MODEL_PROCESS_TEST_ROOT:root,CANVAS_MODEL_PROCESS_TEST_TOKEN:token});
  // detached creates the fresh POSIX group identified by this owned child's PID.
  child=spawn(binary,[fixture,'--user-data-dir='+path.join(root,'user-data'),'--disk-cache-dir='+path.join(root,'session-data'),...args],{detached:true,env,stdio:['ignore','pipe','pipe']});
  let stderr='';child.stdout.resume();child.stderr.on('data',bytes=>stderr=(stderr+bytes.toString()).slice(-4096));
  let launchError;child.once('error',error=>launchError=error);closed=new Promise(resolve=>child.once('close',(code,signal)=>resolve({code,signal})));
  const stopped=new Promise((_,reject)=>{interrupt=()=>reject(Error('The model-process fixture was interrupted.'));for(const signal of ['SIGINT','SIGTERM']){process.once(signal,interrupt);listeners.push(signal);}timer=setTimeout(()=>reject(Error('The model-process fixture exceeded its watchdog and must stop.')),timeout);});
  const state=await Promise.race([closed,stopped]);if(launchError)throw launchError;if(state.code!==0)throw Error('The model-process fixture exited with '+(state.signal||'code '+state.code)+'. '+stderr);
  result=JSON.parse(await fs.readFile(path.join(root,'result.json'),'utf8'));assert.equal(result.token,token);assert.equal(result.passed,true);assert(Array.isArray(result.pids)&&result.pids.every(pid=>Number.isSafeInteger(pid)&&pid>1),'Return positively identified fixture model processes.');
 }catch(error){failure=error;}finally{clearTimeout(timer);}
 let stopped=false;
 try{if(child)await stopGroup(child.pid,observed);if(closed){let closing;try{await Promise.race([closed,new Promise((_,reject)=>{closing=setTimeout(()=>reject(Error('The owned fixture streams have not closed. Preserve its root and retry cleanup.')),1000);})]);}finally{clearTimeout(closing);}}
  for(const pid of result?.pids||[])assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH','Confirm every reported model host has stopped.');stopped=true;
 }catch(error){failure=failure?new AggregateError([failure,error],'Fixture execution and owned-process cleanup failed. Preserve '+root):error;}
 if(stopped)try{assert.equal(await fs.readFile(path.join(root,'.fixture-owner'),'utf8'),token);const info=await fs.lstat(root);assert(info.isDirectory()&&!info.isSymbolicLink());await fs.rm(root,{recursive:true});await assert.rejects(fs.lstat(root),error=>error.code==='ENOENT');}catch(error){failure=failure?new AggregateError([failure,error],'Fixture execution and root cleanup failed. Preserve '+root):error;}
 for(const signal of listeners)process.removeListener(signal,interrupt);
 if(failure){failure.fixtureRoot=root;failure.observedPids=[...observed];throw failure;}
 return {passed:true,electron:result.electron,fixtureRoot:root,modelPids:result.pids,stoppedPids:[...observed],cleanupVerified:true};
}
module.exports={runModelProcessFixture};
if(require.main===module){const binary=process.env.CANVAS_ELECTRON_BINARY;if(!binary||!path.isAbsolute(binary)){console.error('Set CANVAS_ELECTRON_BINARY to the verified absolute Electron45.2.3 development runtime before running this fixture.');process.exitCode=1;}else runModelProcessFixture(binary).then(result=>{assert.equal(result.electron,'45.2.3','Use the exact pinned Electron45.2.3 runtime.');console.log(JSON.stringify(result));}).catch(error=>{console.error(error.message);process.exitCode=1;});}
