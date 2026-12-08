const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createCompletedModelReplies}=require('../desktop/completed-model-replies.cjs');
const channel='com.matiq.canvas:request',turn=()=>new Promise(resolve=>setImmediate(resolve));
function actualEntry(listener){
 const handlers=new Map(),events=new Map(),ipcMain={handle:(name,fn)=>handlers.set(name,fn)},app={setPath(){},on(name,fn){events.set(name,fn);},exit(){throw Error('Do not launch a real Electron app in this synthetic entry-hook test.');}},dialog={};
 const context={console,process:{env:{CANVAS_DESKTOP_FIXTURE:'synthetic-fixture.json'}},setTimeout,clearTimeout};
 context.require=name=>{
  if(name==='electron')return {app,dialog,ipcMain};
  if(name==='node:path')return path;
  if(name==='node:fs/promises')return require('node:fs/promises');
  if(name==='node:fs')return {readFileSync:()=>JSON.stringify({appData:'/synthetic/appData',mode:'standalone',source:'/synthetic/source',profile:'/synthetic/profile'})};
  if(name==='./completed-model-replies.cjs')return {createCompletedModelReplies};
  if(name==='./native-transport.cjs')return require('../desktop/native-transport.cjs');
  if(name==='@matiq-solutions/runtime/standalone.cjs')return {launch(){ipcMain.handle(channel,listener);return Promise.resolve({});}};
  throw Error('Keep this synthetic hook test isolated: '+name);
 };
 vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../desktop/entry.cjs'),'utf8'),context,{filename:'actual-test-desktop-entry.cjs'});
 return {gate:context.canvasCompletedModelReplies,transport:context.canvasFixtureNativeTransport,call:(...args)=>handlers.get(channel)({},...args),quit:()=>events.get('before-quit')()};
}
const cases=[
 ['sam',['model-select',{rgba:'synthetic'}]],
 ['depth',['model-depth',{rgba:'synthetic'}]],
 ['depth-state',['model-state',{model:'depth'}]],
 ['lama',['photo',{action:'prepare-inpaint',graph:{id:'synthetic'}}]],
 ['upscale',['photo',{action:'preview-graph',graph:{operations:[{label:'Image size and resampling',settings:{method:'Real-ESRGAN'},enabled:true}]}}]]
];
for(const [kind,args] of cases)test('Actual entry holds only the completed '+kind+' reply, leaving cancellation live',async()=>{
 let complete,settled=false;const order=[],reply={width:96,height:80,ownedToken:'synthetic-original-result'};
 const fixture=actualEntry(async(_event,name)=>{
  if(name==='model-cancel'){order.push('cancel');return {requested:true};}
  order.push('listener-start');await new Promise(resolve=>complete=resolve);order.push('listener-complete');return reply;
 });
 try{
  fixture.gate.arm(kind);
  const pending=fixture.call(...args).then(value=>{settled=true;return value;});
  assert.equal(fixture.gate.status(kind).started,true);assert.equal(fixture.gate.status(kind).completed,false);
  assert.deepEqual(order,['listener-start']);
  complete();await turn();
  assert.equal(fixture.gate.status(kind).completed,true);assert.equal(settled,false);
  assert.deepEqual(order,['listener-start','listener-complete']);
  assert.deepEqual(await fixture.call('model-cancel',{model:kind}),{requested:true});
  assert.equal(settled,false);fixture.gate.releaseChecked(kind);
  assert.equal(await pending,reply,'Deliver the exact actual listener result, not a fabricated or cloned reply.');
  assert.equal(fixture.gate.status(kind),null);
  assert.deepEqual(fixture.gate.trace().filter(row=>row.kind===kind).map(row=>row.event),['started','completed','delivered']);
  if(kind==='upscale')assert.deepEqual(fixture.gate.trace().find(row=>row.event==='completed'),{kind:'upscale',event:'completed',width:96,height:80});
 }finally{fixture.quit();}
});
test('Actual entry quit releases a completed owned reply even after an assertion fails',async()=>{
 const fixture=actualEntry(async()=>({result:'exact'}));
 fixture.gate.arm('sam');const pending=fixture.call('model-select',{});await turn();
 try{assert.fail('Synthetic fixture assertion failure.');}catch(error){assert.match(error.message,/Synthetic fixture/);}finally{fixture.quit();}
 assert.deepEqual(await pending,{result:'exact'});assert.equal(fixture.gate.status('sam'),null);fixture.quit();
});
test('Listener errors propagate without holding; duplicate arms and unrelated requests cannot replace an owner',async()=>{
 const failure=Error('Actual listener refusal'),fixture=actualEntry(async(_event,name)=>{if(name==='model-select')throw failure;return {method:name};});
 try{
  fixture.gate.arm('sam');assert.throws(()=>fixture.gate.arm('sam'),/Release the existing/);
  assert.deepEqual(await fixture.call('model-state',{model:'lama'}),{method:'model-state'});
  assert.equal(fixture.gate.status('sam').started,false);
  await assert.rejects(fixture.call('model-select',{}),error=>error===failure);
  assert.equal(fixture.gate.status('sam'),null);
 }finally{fixture.quit();}
});
test('Finite gate expiry releases the original completed reply and records a visible fixture failure',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const gate=createCompletedModelReplies({timeoutMs:20}),reply={exact:true};
 try{
  gate.arm('sam');const pending=gate.deliver(channel,['model-select',{}],async()=>reply);
  await turn();t.mock.timers.tick(20);
  assert.equal(await pending,reply);assert.equal(gate.status('sam'),null);
  assert(gate.trace().some(row=>row.event==='expired'));
 }finally{gate.releaseAll();}
});
test('Upscale gate ignores disabled operations and previews using another resampler',async()=>{
 const fixture=actualEntry(async()=>({width:24,height:20}));
 try{
  fixture.gate.arm('upscale');
  for(const op of [{label:'Image size and resampling',enabled:false,settings:{method:'Real-ESRGAN'}},{label:'Image size and resampling',settings:{method:'Lanczos'}}]){
   assert.deepEqual(await fixture.call('photo',{action:'preview-graph',graph:{operations:[op]}}),{width:24,height:20});
   assert.equal(fixture.gate.status('upscale').started,false);
  }
 }finally{fixture.quit();}
});

test('Expiry after completed wait remains a terminal journey failure at checked release',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});
 const gate=createCompletedModelReplies({timeoutMs:20}),reply={exact:true};
 try{
  gate.arm('sam');const pending=gate.deliver(channel,['model-select',{}],async()=>reply);
  await turn();assert.equal(gate.status('sam').completed,true,'The actual journey wait has already observed completion.');
  t.mock.timers.tick(20);
  assert.equal(await pending,reply);
  assert.throws(()=>gate.releaseChecked('sam'),/expired; do not claim controlled late-delivery coverage/);
  assert.equal(gate.status('sam'),null,'Checked failure must still release the owned gate.');
  gate.releaseAll();
 }finally{gate.releaseAll();}
});

test('Actual entry transport probes preserve completed-model gates and unrelated cancellation',async()=>{
 const calls=[],fixture=actualEntry(async(_event,name,payload)=>{calls.push([name,payload]);return {name,payload};});
 try{
  fixture.transport.evaluate(()=>{const original=window.canvasNativeRequest;window.canvasNativeRequest=(name,payload)=>name==='photo'?original(name,{...payload,probed:true}):original(name,payload);});
  assert.deepEqual(await fixture.call('photo',{action:'preview-graph'}),{name:'photo',payload:{action:'preview-graph',probed:true}});
  fixture.gate.arm('sam');let settled=false;const reply=fixture.call('model-select',{id:'owned-model'}).then(value=>{settled=true;return value;});await turn();
  assert.equal(fixture.gate.status('sam').completed,true);assert.equal(settled,false);assert.deepEqual(await fixture.call('model-cancel',{model:'sam'}),{name:'model-cancel',payload:{model:'sam'}});
  fixture.gate.releaseChecked('sam');assert.deepEqual(await reply,{name:'model-select',payload:{id:'owned-model'}});
  assert.deepEqual(calls.map(row=>row[0]),['photo','model-select','model-cancel']);
 }finally{fixture.quit();}
});
