const filesystem = require('node:fs/promises');
const path = require('node:path');
const {writeAtomicFile,syncDirectory} = require('./atomic-file.cjs');

function createStore(root, {fs = filesystem} = {}) {
  let tail = Promise.resolve();
  const collections = ['designs', 'assets', 'state', 'photos', 'graphs', 'imports', 'history'];
  function directory(kind) {
    if (!collections.includes(kind)) throw Error('Choose a listed Canvas record collection.');
    return path.join(root, kind);
  }
  function file(kind, id) {
    if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(id)) throw Error('Choose a valid local record ID.');
    return path.join(directory(kind), id + '.json');
  }
  function enqueue(operation) {
    const result = tail.then(operation);
    // Return each failure to its caller while leaving the queue available for a retry.
    tail = result.then(() => {}, () => {});
    return result;
  }
  async function readFile(target) {
    try { return JSON.parse(await fs.readFile(target, 'utf8')); }
    catch (error) {
      if (error.code === 'ENOENT') return null;
      throw Error('Could not read Canvas data. Preserve the local file and retry or recover a backup: ' + error.message, {cause: error});
    }
  }
  return {
    async read(kind, id) { const target = file(kind, id); await tail; return readFile(target); },
    write(kind, id, value) {
      const target = file(kind, id);
      const bytes = JSON.stringify(value);
      if (bytes === undefined) throw Error('Save a JSON Canvas record rather than an undefined value.');
      return enqueue(() => writeAtomicFile(target,bytes,{fs}));
    },
    async list(kind) {
      const folder = directory(kind); await tail;
      let names;
      try { names = await fs.readdir(folder); }
      catch (error) { if (error.code === 'ENOENT') return []; throw error; }
      return Promise.all(names.filter(name => /^[a-zA-Z0-9_-]{1,100}\.json$/.test(name)).sort().map(name => readFile(path.join(folder, name))));
    },
    remove(kind, id) {
      const target = file(kind, id);
      return enqueue(async () => { try { await fs.rm(target); } catch (error) { if (error.code === 'ENOENT') return; throw error; } await syncDirectory(path.dirname(target),fs); });
    },
    async recoveries() {
      await tail;
      const result = [];
      for (const kind of collections) {
        let names;
        try { names = await fs.readdir(directory(kind)); }
        catch (error) { if (error.code === 'ENOENT') continue; throw error; }
        for (const name of names.filter(name => /^[a-zA-Z0-9_-]{1,100}\.json\.[a-f0-9-]+\.tmp$/.test(name))) {
          const target = path.join(directory(kind), name), stat = await fs.stat(target);
          let valid = true;
          try { JSON.parse(await fs.readFile(target, 'utf8')); } catch (error) { if (error instanceof SyntaxError) valid = false; else throw Error('Could not inspect the retained recovery snapshot: ' + error.message, {cause:error}); }
          result.push({kind, name, valid, bytes: stat.size, modifiedAt: stat.mtimeMs});
        }
      }
      return result;
    },
    idle: () => tail,
  };
}
module.exports = {createStore};
