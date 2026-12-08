const assert=require('node:assert/strict'),test=require('node:test'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'fixtures/updater-main.cjs'),'utf8');
function fixture(){
 const context={module:{exports:{}},process:{mainModule:{filename:'/electron/loader.cjs',exports:{updates:{state:{status:'wrong-loader'}}}}},Date,setTimeout};
 vm.runInNewContext(source,context);return {context,wait:context.module.exports.waitForUpdaterMain};
}
test('readiness waits for actual main SDK completion despite Electron loader alias',async()=>{
 const {context,wait}=fixture(),actual={},filename=path.resolve(__dirname,'../src/main.cjs'),loaded={filename,exports:actual,loaded:false},calls=[];
 const updates={state:{status:'development'},check(){},download(){},restart(){}};
 let finishLaunch;const launch=new Promise(resolve=>finishLaunch=resolve);
 const electron={app:{quit:()=>calls.push('unexpected-quit')},Menu:{},MenuItem:function(){},dialog:{showErrorBox:()=>calls.push('unexpected-error')}};
 const requireMain=name=>name==='electron'?electron:name==='./updates.cjs'?{configureUpdates:()=>{calls.push('configure');return updates;},installUpdateMenu:()=>calls.push('menu')}:name==='../matiq-tool.json'?require('../matiq-tool.json'):name==='@matiq-solutions/runtime/standalone.cjs'?{launch:()=>launch}:require(name);
 vm.runInNewContext(fs.readFileSync(filename,'utf8'),{require:requireMain,module:loaded,exports:actual,__dirname:path.dirname(filename),console});
 loaded.loaded=true;context.canvasUpdaterMain={filename,module:loaded,exports:actual};
 const waiting=wait(null,{modulePath:filename,timeoutMs:250});
 assert.equal(actual.updates,undefined);assert.deepEqual(calls,[]);
 setTimeout(()=>finishLaunch({window:{},instance:{}}),10);
 const result=await waiting;
 assert.equal(actual.updates,updates);assert.deepEqual(calls,['configure','menu']);
 assert.equal(result.filename,filename);assert.equal(result.loader,'/electron/loader.cjs');
 assert.equal(context.process.mainModule.exports.updates.state.status,'wrong-loader');
});
test('readiness refuses absent actual exports, replaced exports and actual startup failure',async()=>{
 const {context,wait}=fixture();
 await assert.rejects(wait(null,{modulePath:'/canvas/src/main.cjs',timeoutMs:5}),/Actual Canvas main updater was not ready/);
 context.canvasUpdaterMain={filename:'/canvas/src/main.cjs',module:{filename:'/canvas/src/main.cjs',exports:{}},exports:{}};
 await assert.rejects(wait(null,{modulePath:'/canvas/src/main.cjs',timeoutMs:5}),/exact required Canvas main module/);
 delete context.canvasUpdaterMain;context.canvasUpdaterErrors=[{title:'Could not start',message:'real startup fault'}];
 await assert.rejects(wait(null,{modulePath:'/canvas/src/main.cjs',timeoutMs:5}),/real startup fault/);
});
