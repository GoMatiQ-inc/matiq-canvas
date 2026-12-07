const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os'),{createHash}=require('node:crypto');
const {PhotoEngine}=require('../../src/native/photo.cjs');
const binary=process.env.CANVAS_NATIVE_ENGINE;if(!binary)throw Error('Choose the exact native owned-document candidate.');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
test('Creation-bound native instance identities refuse stale close and focus restoration without touching replacements',{timeout:20000},async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'canvas-owned-documents-')),engine=new PhotoEngine({binary,root});
 const close=(index,identity)=>engine.request('canvas.closeOwnedDocument',{index,identity}),activate=(index,identity,expectedActiveIdentity)=>engine.request('canvas.activateOwnedDocument',{index,identity,expectedActiveIdentity});
 try{
  const main=await engine.request('doc.new',{width:7,height:5,depth:32,background:'white'});assert.match(main.identity,/^[1-9][0-9]*$/);
  const mainDoc=await engine.request('doc.inspect'),mainPixels=(await engine.request('canvas.render',{})).base64;
  const original=await engine.request('doc.new',{width:32,height:24,depth:32,background:'white'}),file=path.join(root,'same-source.pcraft');assert.notEqual(original.identity,main.identity);
  await engine.request('doc.save',{path:file,format:'pcraft'});const digest=hash(await fs.readFile(file));
  assert.equal((await close(1,original.identity)).wasActive,true);
  const reopened=await engine.request('doc.open',{path:file});assert.notEqual(reopened.identity,original.identity);
  let before=await engine.request('session.list');assert.equal(before.documents[1].identity,reopened.identity);
  await assert.rejects(close(1,original.identity),/instance changed/);assert.deepEqual(await engine.request('session.list'),before);
  const foreign=await engine.request('doc.new',{width:3,height:2,depth:32,background:'white'});
  const closed=await close(1,reopened.identity);assert.equal(closed.wasActive,false);assert.equal(closed.documents[closed.active].identity,foreign.identity);
  before=await engine.request('session.list');await assert.rejects(close(1,reopened.identity),/instance changed/);assert.deepEqual(await engine.request('session.list'),before);
  await assert.rejects(activate(0,main.identity,reopened.identity),/focus changed/);assert.deepEqual(await engine.request('session.list'),before);
  const restored=await activate(0,main.identity,foreign.identity);assert.equal(restored.documents[restored.active].identity,main.identity);
  assert.equal((await close(1,foreign.identity)).wasActive,false);assert.deepEqual(await engine.request('doc.inspect'),mainDoc);assert.equal((await engine.request('canvas.render',{})).base64,mainPixels);
  await engine.request('canvas.sourceCache',{action:'retain',key:'a'.repeat(64)});const cloned=await engine.request('canvas.sourceCache',{action:'clone',key:'a'.repeat(64)});assert.notEqual(cloned.identity,main.identity);assert.equal((await engine.request('session.list')).documents[cloned.index].identity,cloned.identity);await close(cloned.index,cloned.identity);
  const image=await engine.request('canvas.openImage',{path:file});assert.equal((await engine.request('session.list')).documents[image.index].identity,image.identity);await close(image.index,image.identity);
  const smartParent=await engine.request('doc.open',{path:file}),layer=(await engine.request('doc.inspect')).layers[0].id;
  const smart=await engine.request('engine.execute',{command:'layer.smartObjects.convertToSmartObject',params:{layer}});
  const child=await engine.request('engine.execute',{command:'layer.smartObjects.editContents',params:{layer:smart.layer}});assert.match(child.identity,/^[1-9][0-9]*$/);assert.equal((await engine.request('session.list')).documents[child.document].identity,child.identity);
  await activate(smartParent.index,smartParent.identity,child.identity);
  const reused=await engine.request('engine.execute',{command:'layer.smartObjects.editContents',params:{layer:smart.layer}});assert.equal(reused.document,child.document);assert.equal(reused.identity,child.identity,'Returning an existing tab must expose its existing instance, never claim fresh creation');
  await close(child.document,child.identity);await close(smartParent.index,smartParent.identity);
  assert.deepEqual(await engine.request('doc.inspect'),mainDoc);assert.equal((await engine.request('canvas.render',{})).base64,mainPixels);assert.equal(hash(await fs.readFile(file)),digest);
 }finally{
  const pid=engine.child?.pid;await engine.dispose();if(pid)assert.throws(()=>process.kill(pid,0),error=>error.code==='ESRCH');
  await fs.rm(root,{recursive:true,force:true});await assert.rejects(fs.stat(root),error=>error.code==='ENOENT');
 }
});
