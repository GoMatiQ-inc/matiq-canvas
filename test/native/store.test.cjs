const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const {createStore} = require('../../src/native/store.cjs');
async function fixture(run) { const root = await fs.mkdtemp(path.join(os.tmpdir(), 'canvas-store-')); try { await run(root); } finally { await fs.rm(root, {recursive: true, force: true}); } }
test('Queued native writes, reads and deletion have consistent ordering', () => fixture(async root => {
 const store = createStore(root), write = store.write('designs','example',{revision:1}), read = store.read('designs','example');
 assert.deepEqual(await read,{revision:1}); await write;
 await Promise.all([store.write('designs','example',{revision:2}),store.write('designs','example',{revision:3})]);
 assert.deepEqual(await store.read('designs','example'),{revision:3});
 const pending=store.write('designs','example',{revision:4});const removed=store.remove('designs','example');await Promise.all([pending,removed]);assert.equal(await store.read('designs','example'),null);await store.remove('designs','example');await store.remove('assets','never-created');
}));
test('Failed replacement retains prior data and an identifiable recovery snapshot', () => fixture(async root => {
 const normal=createStore(root);await normal.write('state','library',{revision:1});
 const failing=createStore(root,{fs:{...fs,rename:async()=>{throw Object.assign(Error('Synthetic disk full'),{code:'ENOSPC'});}}});
 await assert.rejects(failing.write('state','library',{revision:2}),/Keep the app open and retry/);
 assert.deepEqual(await normal.read('state','library'),{revision:1});
 const snapshots=await failing.recoveries();assert.equal(snapshots.length,1);assert.equal(snapshots[0].valid,true);
 assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'state',snapshots[0].name),'utf8')),{revision:2});
 await normal.write('state','library',{revision:3});assert.deepEqual(await normal.read('state','library'),{revision:3});
}));
test('Corrupt saved data fails visibly and is never replaced by empty defaults', () => fixture(async root => {
 await fs.mkdir(path.join(root,'state'));const target=path.join(root,'state','library.json');await fs.writeFile(target,'{broken');
 await assert.rejects(createStore(root).read('state','library'),/Preserve the local file/);assert.equal(await fs.readFile(target,'utf8'),'{broken');
}));
test('Unrecognized collections and traversal IDs cannot address other files', () => fixture(async root => {
 const store=createStore(root);assert.throws(()=>store.write('outside','valid',{}),/listed Canvas/);assert.throws(()=>store.write('state','../other',{}),/valid local record/);await assert.rejects(store.read('state','a/b'),/valid local record/);assert.throws(()=>store.remove('state','..'),/valid local record/);
}));
test('Native records survive reopening and use private file permissions', () => fixture(async root => {
 const store=createStore(root);await store.write('photos','graph',{original:'retained',mask:[{x:1,y:2}]});await store.idle();
 assert.deepEqual(await createStore(root).list('photos'),[{original:'retained',mask:[{x:1,y:2}]}]);
 if(process.platform!=='win32')assert.equal((await fs.stat(path.join(root,'photos','graph.json'))).mode&0o777,0o600);
}));
