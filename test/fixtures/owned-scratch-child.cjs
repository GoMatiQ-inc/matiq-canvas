const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),readline=require('node:readline');
const [root,mode]=process.argv.slice(2);let held;
const calls=path.join(root,'child-calls.jsonl');
process.on('SIGTERM',()=>setTimeout(()=>process.exit(0),100));
const lines=readline.createInterface({input:process.stdin});
lines.on('line',line=>{const {id,method,params}=JSON.parse(line);fs.appendFileSync(calls,JSON.stringify({method})+'\n');
 let result;if(method==='session.list')result={documents:[],active:null};
 else if(method==='canvas.processBirth'){
  const {pid}=params;
  assert(pid===process.pid||pid===process.ppid,'Only witness this synthetic worker and its owner.');
  const identity={pid,status:'present',bootId:'04253abc-0000-4000-a000-000000000001'};
  result=process.platform==='darwin'?{...identity,startSeconds:String(pid),startMicroseconds:'0'}:{...identity,creationTicks:String(pid)};
 }else if(method==='canvas.syncOwnedSourceStage'){
  assert.equal(process.platform,'win32');
  assert.equal(params.bindings.length,3);
  assert.equal(params.bindings[0].path,root);
  assert.equal(params.stageDirectory,params.bindings[2].path);
  result={synced:true,directories:3};
 }
 else if(method==='canvas.configureOwnedScratch'){held=fs.openSync(path.join(params.stageDirectory,params.file.name),'r+');fs.unlinkSync(path.join(params.stageDirectory,params.file.name));fs.writeFileSync(path.join(root,'held.json'),JSON.stringify({pid:process.pid,fd:held}));if(mode==='inflight')return;result={configured:true,anonymous:mode!=='unknown',policy:params.policy};}
 else if(method==='test.scratchFailure'){process.stdout.write(JSON.stringify({id,ok:false,error:{code:'CANVAS_OWNED_SCRATCH_FAILED',message:'Preserve the first actual scratch failure and stop its original owned worker.'}})+'\n');return;}
 else if(method==='doc.new')result={document:0};
 else throw Error('Unexpected synthetic lifecycle method '+method);
 process.stdout.write(JSON.stringify({id,ok:true,result})+'\n');
});
lines.on('close',()=>process.exit(0));
