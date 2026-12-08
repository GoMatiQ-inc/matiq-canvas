const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{spawn}=require('node:child_process'),{once}=require('node:events'),vm=require('node:vm');
const {ownedProcesses}=require('../fixtures/owned-processes.cjs');
test('Owned process inspection detects an actual fixture child and verifies its exit',{timeout:25000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-process-owner-'));let child;
 try{
  child=spawn(process.execPath,['-e',"process.stdout.write('ready');setInterval(()=>{},1000)",root],{stdio:['ignore','pipe','pipe']});const exited=once(child,'exit');await once(child.stdout,'data');
  assert((await ownedProcesses(root)).includes(child.pid),'Detect the actual child whose arguments retain the unique fixture root.');
  child.kill();await exited;assert.deepEqual(await ownedProcesses(root),[]);
 }finally{
  if(child&&child.exitCode===null&&child.signalCode===null){const exited=once(child,'exit');child.kill();await exited;}
  assert.deepEqual(await ownedProcesses(root),[]);await fs.rm(root,{recursive:true,force:true});
 }
});
test('Portable process inspection preserves owned roots and refuses failed inspection',async()=>{
 const source=await fs.readFile(require.resolve('../fixtures/owned-processes.cjs'),'utf8'),root='C:\\owned fixture\\source';
 async function inspect(platform,output,fail=false){
  const module={exports:{}},calls=[];
  vm.runInNewContext(source,{module,process:{platform},require:name=>name==='node:child_process'?{execFileSync:(command,args,options)=>{calls.push({command,args,options});if(fail)throw Error('Process inspection denied');return output;}}:require(name)});
  const result=await module.exports.ownedProcesses(root);return {result:Array.from(result),calls};
 }
 const mac=await inspect('darwin',' 12 other\n 45 node '+root+'\n');assert.deepEqual(mac.result,[45]);assert.equal(mac.calls[0].command,'/bin/ps');assert.equal(mac.calls[0].options.timeout,15000);
 const win=await inspect('win32',JSON.stringify({rows:[{pid:12,command:'other'},{pid:45,command:'node '+root}]}));assert.deepEqual(win.result,[45]);assert.equal(win.calls[0].command,'powershell.exe');assert(!win.calls[0].args.join(' ').includes(root),'Do not interpolate fixture paths into shell programs.');
 await assert.rejects(inspect('darwin','',true),/inspection denied/);await assert.rejects(inspect('darwin',''),/empty macOS process table/);await assert.rejects(inspect('darwin','unrecognized table'),/macOS process-table response/);await assert.rejects(inspect('win32','{}'),/process-table response/);await assert.rejects(inspect('unsupported',''),/Provide an owned-process inspection/);
});
