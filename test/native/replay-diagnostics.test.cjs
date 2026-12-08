const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {activate}=require('../../src/native/adapter.cjs');
test('Owned replay diagnostics expose bounded job phases without starting a native engine or exposing source paths',{timeout:15000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-replay-diag-')),contents={async loadFile(){}},host={dataDir:root,resourceDir:path.resolve(__dirname,'../..'),window:{webContents:contents},view:{webContents:contents},show(){},handle(){}};let instance;
 try{instance=await activate(host,{engineBinary:process.env.CANVAS_NATIVE_ENGINE});assert.deepEqual(instance.diagnostics(),{graph:{activeToken:null,phase:null,queued:0,recovering:false},design:{busy:false,recovering:false}});assert(!JSON.stringify(instance.diagnostics()).includes(root));assert.equal((await instance.status()).busy,false);}
 finally{if(instance)await instance.dispose();const own=await require('../fixtures/owned-processes.cjs').ownedProcesses(root);assert.deepEqual(own,[]);await fs.rm(root,{recursive:true,force:true});}
});
