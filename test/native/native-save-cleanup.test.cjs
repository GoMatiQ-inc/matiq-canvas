// Synthetic RPC/document fixture exercises actual file cleanup ownership, not image processing.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {NativeFiles}=require('../../src/native/files.cjs'),{createStore}=require('../../src/native/store.cjs');
async function fixture(run){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-native-save-cleanup-')),store=createStore(path.join(root,'records')),checkpoint=path.join(root,'source.pcraft'),original=Buffer.from('Synthetic unchanged source checkpoint'),documents=[{name:'Unrelated main document',identity:'41'}],previous={documents:structuredClone(documents),active:0},state={allow:false,failSave:true,closes:0,aborts:0,active:0,nextIdentity:42,child:{pid:12345},activations:0,closedIdentities:[]};await fs.writeFile(checkpoint,original);
 const session=()=>({documents:documents.map((row,index)=>({...row,index})),active:state.active});
 const engine={get child(){return state.child;},cleanupPending:false,request:async(method,params={})=>{
  if(method==='session.list')return session();
  if(method==='doc.open'){if(state.reuseIdentity){const index=documents.findIndex(row=>row.identity===state.reuseIdentity);state.active=index;return {index,identity:state.reuseIdentity};}const index=documents.length,identity=String(state.nextIdentity++);documents.push({name:'Owned temporary export',path:params.path,identity});state.active=index;if(state.failOpenReply)throw Error('Owned document open reply was lost.');return {index,identity:state.wrongIdentity??identity};}
  if(method==='doc.save'){
   state.output=params.path;
   if(state.failSave){state.temporary=params.path+'.owned.tmp';state.held=await fs.open(state.temporary,'wx');await state.held.writeFile('Owned partial output');engine.cleanupPending=true;throw Object.assign(Error('Native save cleanup pending.'),{nativeCleanupFailed:true});}
   await fs.writeFile(params.path,'Synthetic native output');if(state.afterSave)await state.afterSave(params.path);return {};
  }
  if(method==='canvas.recoverWorkspaceCleanup'){state.recoveries=(state.recoveries||0)+1;if(!state.allow)throw Object.assign(Error('Owned native close remains unconfirmed.'),{nativeCleanupFailed:true});if(state.held?.fd>=0)await state.held.close();if(state.temporary)await fs.unlink(state.temporary);state.temporary=null;engine.cleanupPending=false;return {clean:true};}
  if(method==='canvas.closeOwnedDocument'){
   if(state.beforeClose)await state.beforeClose();assert.equal(engine.cleanupPending,false);if(documents[params.index]?.identity!==params.identity)throw Error('The exact native instance moved before close.');
   const wasActive=state.active===params.index,focus=documents[state.active]?.identity;state.closes++;state.closedIdentities.push(params.identity);documents.splice(params.index,1);state.active=wasActive?(documents.length?Math.min(params.index,documents.length-1):null):documents.findIndex(row=>row.identity===focus);return {...session(),wasActive};
  }
  if(method==='canvas.activateOwnedDocument'){if(state.beforeActivate)await state.beforeActivate();if(documents[params.index]?.identity!==params.identity||(documents[state.active]?.identity??null)!==params.expectedActiveIdentity)throw Error('The native restore owner or current focus changed.');state.activations++;state.active=params.index;return session();}
  if(state.contents&&method==='doc.inspect')return {layers:[{id:7,name:'Owned Smart',kind:'Smart Object',smartContents:{instances:1}}]};
  if(state.contents&&method==='canvas.layerStates')return [{id:7,locked:false,smartContentsId:'18'}];
  if(state.contents&&method==='engine.execute'&&params.command==='layer.smartObjects.editContents'){const index=documents.length,identity=String(state.nextIdentity++);documents.push({name:'Owned contents child',identity});state.active=index;return {document:index,identity};}
  if(method==='doc.close'||method==='engine.execute')throw Error('Do not close or restore file documents by index alone.');
  throw Error('Unexpected synthetic native request: '+method);
 },abort:async()=>{state.aborts++;}};
 const files=new NativeFiles({engine,root,store});files.ensureGraphFonts=async()=>{};const project={id:'saved',revision:'retained'};await store.write('graphs',project.id,{status:'saved',revision:project.revision,checkpoint,graph:{source:'synthetic ownership fixture'}});
 try{await run({root,files,engine,state,project,documents,previous,checkpoint,original});}finally{state.allow=true;if(files.recovering)await files.recover();if(state.held?.fd>=0)await state.held.close();await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),{code:'ENOENT'});}
}
test('Native export retains descriptor, directory and unrelated main document until exact recovery',{timeout:10000},()=>fixture(async({files,engine,state,project,documents,previous,checkpoint,original})=>{
 await assert.rejects(files.export(project,'pcraft'),/cleanup failed/);assert(files.recovering&&engine.cleanupPending);assert(state.held.fd>=0);await state.held.stat();await fs.stat(path.dirname(state.output));assert.equal(state.closes,0);assert.equal(state.aborts,0);assert.deepEqual(documents[0],previous.documents[0]);assert.deepEqual(await fs.readFile(checkpoint),original);await assert.rejects(files.recover(),/unconfirmed/);assert(state.held.fd>=0);assert.equal(documents.length,2);
 state.allow=true;assert.equal((await files.recover()).requested,true);assert.equal(state.held.fd,-1);assert.equal(state.closes,1);assert.equal(state.aborts,0);assert.deepEqual(documents,previous.documents);assert.equal(files.recovering,false);await assert.rejects(fs.stat(path.dirname(state.output)),{code:'ENOENT'});assert.deepEqual(await fs.readFile(checkpoint),original);assert.equal((await files.recover()).requested,false);
}));
test('Export directory retry never closes the already-closed main-session tail twice',{timeout:10000},()=>fixture(async({files,state,project,documents,previous})=>{
 state.failSave=false;const remove=fs.rm;let refuse=true;
 fs.rm=async(target,...args)=>{if(refuse&&state.output&&target===path.dirname(state.output))throw Object.assign(Error('Owned export directory is temporarily unavailable.'),{code:'EACCES'});return remove(target,...args);};
 try{await assert.rejects(files.export(project,'pcraft'),/cleanup failed/);assert(files.recovering);assert.equal(state.closes,1);assert.deepEqual(documents,previous.documents);refuse=false;assert.equal((await files.recover()).requested,true);assert.equal(state.closes,1);assert.deepEqual(documents,previous.documents);assert.equal(state.aborts,0);}finally{refuse=false;fs.rm=remove;}
}));

test('Native export refuses a replaced output directory and preserves the foreign namespace',{timeout:10000},()=>fixture(async({root,files,state,project,documents,previous})=>{
 state.failSave=false;let moved,foreign;state.afterSave=async output=>{foreign=path.dirname(output);moved=foreign+'-original';await fs.rename(foreign,moved);await fs.mkdir(foreign);await fs.writeFile(path.join(foreign,'photo.pcraft'),'Foreign output must survive.');await fs.writeFile(path.join(foreign,'keep.txt'),'Foreign file must survive.');};
 try{await assert.rejects(files.export(project,'pcraft'),/owned|identity|namespace|cleanup/i);assert.equal(await fs.readFile(path.join(foreign,'keep.txt'),'utf8'),'Foreign file must survive.');assert.equal(await fs.readFile(path.join(foreign,'photo.pcraft'),'utf8'),'Foreign output must survive.');assert.deepEqual(documents,previous.documents);assert(files.recovering);await assert.rejects(files.recover(),/owned|identity|namespace/i);}finally{if(moved){await fs.rm(foreign,{recursive:true,force:true});await fs.rename(moved,foreign);}state.afterSave=null;}
}));


test('Export source survives a held atomic destination until exact inner cleanup',{timeout:10000},()=>fixture(async({root,files,state,project,documents,previous})=>{
 const {copyAtomicFile}=require('../../src/native/atomic-file.cjs');state.failSave=false;const target=path.join(root,'chosen-output.pcraft');await fs.writeFile(target,'Previous destination');let allow=false,held,temp;
 const injected=Object.create(fs);injected.open=async(name,...args)=>{const handle=await fs.open(name,...args);if(name.startsWith(target+'.')){held=handle;temp=name;return new Proxy(handle,{get(object,key){if(key==='close')return async()=>{if(!allow)throw Error('Destination handle close is unconfirmed.');return object.close();};const value=Reflect.get(object,key,object);return typeof value==='function'?value.bind(object):value;}});}return handle;};
 try{
  await assert.rejects(files.export(project,'pcraft',undefined,file=>copyAtomicFile(file.path,target,{fs:injected})),/cleanup failed/);
  assert(files.recovering);assert(held.fd>=0);await held.stat();assert.equal(await fs.readFile(temp,'utf8'),'Synthetic native output');await fs.stat(state.output);assert.equal(await fs.readFile(target,'utf8'),'Previous destination');assert.equal(state.closes,0);assert.equal(documents.length,2);
  await assert.rejects(files.recover(),/close|cleanup|unconfirmed/i);await fs.stat(state.output);assert(held.fd>=0);
  allow=true;assert.equal((await files.recover()).requested,true);assert.equal(held.fd,-1);await assert.rejects(fs.stat(temp),{code:'ENOENT'});await assert.rejects(fs.stat(path.dirname(state.output)),{code:'ENOENT'});assert.equal(await fs.readFile(target,'utf8'),'Previous destination');assert.deepEqual(documents,previous.documents);assert.equal(state.closes,1);
 }finally{allow=true;if(files.recovering)await files.recover();if(held?.fd>=0)await held.close();}
}));

for(const sameFile of [false,true])test('A same-index '+(sameFile?'same-file reopened':'foreign replacement')+' instance is never closed or focused by export cleanup',{timeout:10000},()=>fixture(async({files,state,project,documents,checkpoint})=>{
 state.failSave=false;state.afterSave=async()=>{documents[1]={name:sameFile?'Owned temporary export':'Foreign replacement',path:sameFile?checkpoint:'/foreign/keep.pcraft',identity:'99'};state.active=1;};
 const result=await files.export(project,'pcraft');assert.equal(result.bytes.toString(),'Synthetic native output');assert.equal(state.closes,0);assert.equal(state.active,1);assert.equal(documents[1].identity,'99');assert.equal(files.recovering,false);assert.equal(state.activations,0);assert.equal(state.aborts,0);
}));
test('A reordered owned instance closes at its actual index while extra foreign focus remains unchanged',{timeout:10000},()=>fixture(async({files,state,project,documents})=>{
 state.failSave=false;state.afterSave=async()=>{const owned=documents.pop();documents.unshift(owned);documents.push({name:'Keep foreign focus',identity:'99'});state.active=2;};
 await files.export(project,'pcraft');assert.deepEqual(state.closedIdentities,['42']);assert.deepEqual(documents.map(row=>row.identity),['41','99']);assert.equal(documents[state.active].identity,'99');assert.equal(state.activations,0);assert.equal(state.aborts,0);
}));
test('Only an actually active owned instance restores the previous active identity after closing',{timeout:10000},()=>fixture(async({files,state,project,documents})=>{
 state.failSave=false;state.afterSave=async()=>{documents.push({name:'Extra foreign document',identity:'99'});state.active=1;};
 await files.export(project,'pcraft');assert.deepEqual(state.closedIdentities,['42']);assert.deepEqual(documents.map(row=>row.identity),['41','99']);assert.equal(documents[state.active].identity,'41');assert.equal(state.activations,1);
}));
test('Atomic native close rejects an intervening index replacement and recovery then locates only its own instance',{timeout:10000},()=>fixture(async({files,state,project,documents})=>{
 state.failSave=false;state.beforeClose=async()=>{state.beforeClose=null;documents.splice(1,0,{name:'Foreign inserted before close',identity:'99'});state.active=1;};
 await assert.rejects(files.export(project,'pcraft'),/instance moved|cleanup failed/);assert(files.recovering);assert.equal(state.closes,0);assert.equal(documents[state.active].identity,'99');
 await files.recover();assert.deepEqual(state.closedIdentities,['42']);assert.equal(documents[state.active].identity,'99');assert.equal(files.recovering,false);assert.equal(state.activations,0);
}));
test('Atomic focus restore rejects a foreign focus change and later recovery never overwrites that focus',{timeout:10000},()=>fixture(async({files,state,project,documents})=>{
 documents.push({name:'Existing secondary',identity:'52'});state.active=0;state.failSave=false;
 state.afterSave=async()=>{documents.push({name:'New foreign document',identity:'99'});state.active=2;};state.beforeActivate=async()=>{state.beforeActivate=null;state.active=1;};
 await assert.rejects(files.export(project,'pcraft'),/current focus changed|cleanup failed/);assert(files.recovering);assert.deepEqual(state.closedIdentities,['42']);assert.equal(documents[state.active].identity,'52');assert.equal(state.activations,0);
 await files.recover();assert.equal(documents[state.active].identity,'52');assert.deepEqual(documents.map(row=>row.identity),['41','52','99']);assert.equal(state.activations,0);assert.equal(files.recovering,false);
}));
test('A new worker reusing the same identity and PID never receives stale file cleanup',{timeout:10000},()=>fixture(async({files,engine,state,project,documents})=>{
 const originalChild=state.child,originalMain=structuredClone(documents[0]);state.failSave=false;let foreign;
 state.afterSave=async()=>{state.child={pid:originalChild.pid};foreign={name:'New worker instance with same counter',identity:'42'};documents[1]=foreign;state.active=1;};
 await assert.rejects(files.export(project,'pcraft'),/worker changed|cleanup failed/);assert(files.recovering);assert.equal(state.closes,0);engine.cleanupPending=true;await assert.rejects(files.recover(),/worker changed/);assert.equal(state.recoveries||0,0,'Reject the stale worker before requesting cleanup from the replacement.');engine.cleanupPending=false;assert.equal(state.closes,0);assert.equal(documents[1],foreign);assert.equal(state.active,1);assert.equal(state.aborts,0);
 state.afterSave=null;state.child=originalChild;documents.splice(0,documents.length,originalMain);state.active=0;await files.recover();assert.equal(state.closes,0);assert.equal(files.recovering,false);
}));
test('An unknown open outcome retains ownership until exact prior instances are restored without adopting its tail',{timeout:10000},()=>fixture(async({files,state,project,documents})=>{
 state.failOpenReply=true;await assert.rejects(files.export(project,'pcraft'),/unconfirmed|cleanup failed/);assert(files.recovering);assert.equal(documents.length,2);assert.equal(state.closes,0);await assert.rejects(files.recover(),/unconfirmed/);assert.equal(state.closes,0);
 documents.pop();state.active=0;state.failOpenReply=false;await files.recover();assert.equal(state.closes,0);assert.equal(files.recovering,false);
}));
test('A returned pre-existing instance is rejected without adopting or closing it',{timeout:10000},()=>fixture(async({files,state,project,documents})=>{
 state.reuseIdentity='41';await assert.rejects(files.export(project,'pcraft'),/freshly owned/);assert.equal(state.closes,0);assert.equal(state.activations,0);assert.equal(documents[0].identity,'41');assert.equal(files.recovering,false);assert.equal(documents.length,1);
}));

test('A valid-looking wrong open identity never confirms or closes the actual new instance',{timeout:10000},()=>fixture(async({root,files,state,project,documents,checkpoint,original})=>{
 state.failSave=false;state.wrongIdentity='999';await assert.rejects(files.export(project,'pcraft'),/newly returned|unconfirmed|cleanup failed/);assert(files.recovering);assert.equal(state.output,undefined,'Refuse before writing or handing off an export.');assert.equal(state.closes,0);assert.equal(documents[1].identity,'42');const directory=[...files.pendingExports.keys()][0];await fs.stat(directory);assert.deepEqual(await fs.readFile(checkpoint),original);
 await assert.rejects(files.recover(),/unconfirmed/);assert.equal(state.closes,0);await fs.stat(directory);documents.pop();state.active=0;state.wrongIdentity=null;await files.recover();assert.equal(state.closes,0);assert.equal(files.recovering,false);await assert.rejects(fs.stat(directory),{code:'ENOENT'});
}));

test('Contents cleanup retains its real native-save descriptor and both exact documents until recovery',{timeout:10000},()=>fixture(async({files,engine,state,project,documents,previous,root})=>{
 state.contents=true;await files.store.write('graphs',project.id,{status:'saved',revision:project.revision,sourceHash:'source',checkpoint:require('node:path').join(root,'source.pcraft'),layerIds:{'native:7':7},graph:{}});project.sourceHash='source';
 await assert.rejects(files.openContents(project,7),/Contents cleanup failed/);assert(files.recovering&&engine.cleanupPending);assert.equal(documents.length,3);assert.equal(state.closes,0);assert(state.held.fd>=0);await state.held.stat();await fs.stat(path.dirname(state.output));await assert.rejects(files.recover(),/unconfirmed/);assert.equal(documents.length,3);assert.equal(state.closes,0);
 state.allow=true;await files.recover();assert.equal(state.held.fd,-1);assert.deepEqual(state.closedIdentities,['43','42']);assert.deepEqual(documents,previous.documents);assert.equal(state.aborts,0);assert.equal(files.recovering,false);await assert.rejects(fs.stat(path.dirname(state.output)),{code:'ENOENT'});
}));

test('Confirmed stopped disposable contents worker releases only its owned directory without querying a replacement',{timeout:10000},()=>fixture(async({files,engine,state,project,root})=>{
 state.contents=true;await files.store.write('graphs',project.id,{status:'saved',revision:project.revision,sourceHash:'source',checkpoint:path.join(root,'source.pcraft'),layerIds:{'native:7':7},graph:{}});project.sourceHash='source';await assert.rejects(files.openContents(project,7),/Contents cleanup failed/);
 await state.held.close();await fs.unlink(state.temporary);state.temporary=null;engine.cleanupPending=false;state.child={pid:12346};files.jobs={skipNativeCleanup:async()=>true};const originalRequest=engine.request;engine.request=async()=>{throw Error('Never query the replacement worker after confirmed disposable worker exit.');};
 try{await files.recover();assert.equal(files.recovering,false);assert.equal(state.closes,0);await assert.rejects(fs.stat(path.dirname(state.output)),{code:'ENOENT'});}finally{engine.request=originalRequest;files.jobs=null;}
}));

test('Contents recovery preserves a foreign replacement directory until exact namespace restoration',{timeout:10000},()=>fixture(async({files,state,project,root})=>{
 state.contents=true;await files.store.write('graphs',project.id,{status:'saved',revision:project.revision,sourceHash:'source',checkpoint:path.join(root,'source.pcraft'),layerIds:{'native:7':7},graph:{}});project.sourceHash='source';await assert.rejects(files.openContents(project,7),/Contents cleanup failed/);const directory=path.dirname(state.output),moved=directory+'-owned';await fs.rename(directory,moved);state.temporary=path.join(moved,path.basename(state.temporary));await fs.mkdir(directory);await fs.writeFile(path.join(directory,'keep.txt'),'Foreign contents must survive.');state.allow=true;
 try{await assert.rejects(files.recover(),/exact owned contents directory/);assert.equal(state.held.fd,-1);assert.equal(await fs.readFile(path.join(directory,'keep.txt'),'utf8'),'Foreign contents must survive.');assert.deepEqual(state.closedIdentities,['43','42']);assert(files.recovering);}finally{await fs.rm(directory,{recursive:true});await fs.rename(moved,directory);}await files.recover();assert.deepEqual(state.closedIdentities,['43','42']);assert.equal(files.recovering,false);
}));
