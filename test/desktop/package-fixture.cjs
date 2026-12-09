const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {execFileSync} = require('node:child_process');
const {pack} = require('@matiq-solutions/sdk');

const source = path.resolve(__dirname, '../..');

async function preparePackage(directory) {
 const manifest = JSON.parse(await fs.readFile(path.join(source, 'matiq-tool.json'), 'utf8'));
 const npmArgs = ['ls', '--omit=dev', '--parseable', '--all'];
 const options = {cwd: source, encoding: 'utf8'};
 const listing = process.env.npm_execpath
  ? execFileSync(process.execPath, [process.env.npm_execpath, ...npmArgs], options)
  : execFileSync('npm', npmArgs, options);
 const moduleRoot = path.join(source, 'node_modules') + path.sep;
 const modules = listing.trim().split(/\r?\n/).filter(file => file.startsWith(moduleRoot));
 const runtimeModules = modules
  .filter(file => !modules.some(parent => file.startsWith(parent + path.sep)))
  .map(file => path.relative(source, file).split(path.sep).join('/'));

 const keys = crypto.generateKeyPairSync('ed25519');
 const packageFile = path.join(directory, 'canvas.mqt');
 const packageURL = 'https://fixture.invalid/canvas.mqt';
 const meta = await pack({
  root: source, manifest, publisher: 'fixture', privateKey: keys.privateKey,
  include: ['src', ...runtimeModules, 'native/bin', 'vendor/designcraft/assets/fonts', 'models', 'licenses', 'LICENSE', 'NOTICE', 'package.json'],
  output: packageFile
 });
 console.log('Packaged native development fixture:', meta.bytes, 'bytes.');
 return {
  packageFile, packageURL,
  catalog: {schema: 1, sequence: 1, tools: [{...manifest, packages: {[process.platform + '-' + process.arch]: {url: packageURL, ...meta}}}]},
  publishers: {fixture: keys.publicKey.export({type: 'spki', format: 'pem'})}
 };
}

async function loadPackage(directory) {
 const prepared = JSON.parse(await fs.readFile(path.join(directory, 'package-fixture.json'), 'utf8'));
 assert.equal(prepared.packageFile, path.join(directory, 'canvas.mqt'));
 assert.equal(prepared.packageURL, 'https://fixture.invalid/canvas.mqt');
 return prepared;
}

if (require.main === module) {
 const directory = process.argv[2];
 assert(path.isAbsolute(directory));
 preparePackage(directory).then(prepared => fs.writeFile(
  path.join(directory, 'package-fixture.json'), JSON.stringify(prepared), {mode: 0o600, flag: 'wx'}
 )).catch(error => {console.error(error); process.exitCode = 1;});
}

module.exports = {preparePackage, loadPackage};
