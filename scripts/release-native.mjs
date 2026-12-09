import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import integrity from './release-integrity.cjs';

const root = path.resolve(import.meta.dirname, '..');
const selected = integrity.target(process.env.CANVAS_RELEASE_TARGET);
const [platform, arch] = selected.split('-');
const triple = integrity.triples[selected];
const executionHost = process.platform + '-' + process.arch;
const components = {'engine': 'canvas-engine', 'print-engine': 'canvas-print-engine'};
const [operation, component] = process.argv.slice(2);

assert.equal(process.platform, platform, 'Build each native component on its actual operating system.');
assert(process.arch === arch || (platform === 'darwin' && process.arch === 'arm64' && arch === 'x64'), 'Use the matching architecture worker.');
assert(
 operation === undefined || (operation === '--compile-component' && Object.hasOwn(components, component)) ||
 (operation === '--assemble' && component === undefined),
 'Choose the complete native build or one approved Mac component phase.',
);

const hostedMac = platform === 'darwin' && process.env.RUNNER_ENVIRONMENT === 'github-hosted';
if (operation) assert(hostedMac && executionHost === selected, 'Use the matching approved hosted Mac for both native component phases.');
const memoryGiB = os.totalmem() / 1024 ** 3;
const memoryBound = memoryGiB >= 13 ? 4 : memoryGiB >= 6 ? 3 : 2;
const compileJobs = hostedMac ? Math.min(os.availableParallelism(), memoryBound) : 2;
const compileTimeout = 1800000;
const sourceFiles = await integrity.sourceFiles(root);
const commit = integrity.git(root, ['rev-parse', 'HEAD']);
const identity = {schema: 1, target: selected, mode: 'release', commit, triple, executionHost, sourceFiles};
const nativeDir = path.join(root, 'native/bin', selected);
const componentDir = name => path.join(root, '.ci', 'native-components', name);
const executable = name => components[name] + (platform === 'win32' ? '.exe' : '');
const write = (file, value) => fs.writeFile(file, JSON.stringify(value, null, 2) + '\n', {flag: 'wx'});

function prepareToolchain() {
 assert(process.env.CARGO_TARGET_DIR, 'Set the task-owned Cargo output directory before building.');
 console.log('Native release compiler jobs:', compileJobs);
 execFileSync('rustup', ['target', 'add', '--toolchain', '1.95.0', triple], {stdio: 'inherit', timeout: 120000});
}

async function compile(name, directory) {
 const filename = executable(name);
 execFileSync('cargo', ['+1.95.0', 'build', '--manifest-path', 'native/' + name + '/Cargo.toml',
  '--locked', '--release', '--target', triple, '--jobs', String(compileJobs)],
 {cwd: root, stdio: 'inherit', timeout: compileTimeout});
 await fs.mkdir(directory, {recursive: true});
 const target = path.join(directory, filename);
 await fs.copyFile(path.join(process.env.CARGO_TARGET_DIR, triple, 'release', filename), target);
 if (platform !== 'win32') await fs.chmod(target, 0o755);
 return integrity.hash(target);
}

async function verifySource() {
 assert.deepEqual(await integrity.sourceFiles(root), sourceFiles, 'Native inputs changed during the release phase.');
}

if (operation === '--compile-component') {
 prepareToolchain();
 const binarySha256 = await compile(component, componentDir(component));
 await verifySource();
 await write(path.join(componentDir(component), 'component-receipt.json'), {...identity, component, binarySha256});
} else {
 const binaries = {};
 await fs.mkdir(nativeDir, {recursive: true});
 if (operation === '--assemble') {
  for (const name of Object.keys(components)) {
   const directory = componentDir(name);
   const memo = JSON.parse(await fs.readFile(path.join(directory, 'component-receipt.json'), 'utf8'));
   const file = path.join(directory, executable(name));
   const stat = await fs.lstat(file);
   assert(stat.isFile() && !stat.isSymbolicLink(), 'Require a regular native artifact file.');
   const sha = await integrity.hash(file);
   assert.deepEqual(memo, {...identity, component: name, binarySha256: sha});
   await fs.copyFile(file, path.join(nativeDir, executable(name)), constants.COPYFILE_EXCL);
   await fs.chmod(path.join(nativeDir, executable(name)), 0o755);
   binaries[executable(name)] = sha;
  }
 } else {
  prepareToolchain();
  for (const name of Object.keys(components)) binaries[executable(name)] = await compile(name, nativeDir);
 }
 await verifySource();
 await write(path.join(nativeDir, 'release-receipt.json'), {...identity, binaries});
}
