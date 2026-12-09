const assert = require('node:assert/strict');
const fs = require('node:fs/promises');

async function assertOwnedFileHandle(handle, file) {
 assert(handle.fd >= 0);
 const held = await handle.stat({bigint: true});
 const named = await fs.lstat(file, {bigint: true});
 assert(held.isFile() && named.isFile());
 assert.equal(held.dev, named.dev);
 assert.equal(held.ino, named.ino);
 if (process.platform === 'linux') {
  assert.equal(await fs.readlink('/proc/self/fd/' + handle.fd), file);
 }
}

async function assertClosedFileHandle(handle, descriptor) {
 assert.equal(handle.fd, -1);
 await assert.rejects(handle.stat(), {code: 'EBADF'});
 if (process.platform === 'linux') {
  await assert.rejects(fs.readlink('/proc/self/fd/' + descriptor), {code: 'ENOENT'});
 }
}

module.exports = {assertOwnedFileHandle, assertClosedFileHandle};
