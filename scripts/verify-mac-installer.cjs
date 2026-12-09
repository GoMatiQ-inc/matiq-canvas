const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const {execFileSync, spawnSync} = require('node:child_process');
const {git, hash} = require('./release-integrity.cjs');

const run = (file, args) => execFileSync(file, args, {encoding: 'utf8', timeout: 120000});
const installed = '/Applications/Canvas.app';
const target = process.env.CANVAS_RELEASE_TARGET;

async function main() {
  assert(['darwin-arm64', 'darwin-x64'].includes(target));
  assert.equal(process.platform + '-' + process.arch, target);
  assert.equal(process.env.RUNNER_ENVIRONMENT, 'github-hosted');
  assert.equal(process.env.GITHUB_ACTIONS, 'true');

  const commit = git(process.cwd(), ['rev-parse', 'HEAD']);
  const {version} = require('../package.json');
  const name = 'Canvas-' + version + '-' + target + '.pkg';
  const pkg = 'dist/' + name;
  const signing = JSON.parse(await fs.readFile('dist/' + target + '-signature.json', 'utf8'));
  assert.equal(signing.commit, commit);
  assert.equal(signing.target, target);
  assert.equal(signing.version, version);
  assert(signing.signed && signing.notarized && signing.stapled);
  const sha256 = await hash(pkg);
  assert.equal(signing.assets[name], sha256);
  run('/usr/sbin/pkgutil', ['--check-signature', pkg]);
  run('/usr/bin/xcrun', ['stapler', 'validate', pkg]);
  run('/usr/sbin/spctl', ['--assess', '--type', 'install', '--verbose=4', pkg]);

  await assert.rejects(fs.lstat(installed), {code: 'ENOENT'});
  const zip = pkg.replace(/\.pkg$/, '.zip');
  assert.equal(await hash(zip), signing.assets[path.basename(zip)]);
  const reference = await fs.mkdtemp(path.join(os.tmpdir(), 'canvas-preview-'));
  try {
    run('/usr/bin/ditto', ['-x', '-k', zip, reference]);
    run('/usr/bin/sudo', ['-n', '/usr/sbin/installer', '-pkg', pkg, '-target', '/']);
    run('/usr/bin/codesign', ['--verify', '--deep', '--strict', installed]);
    run('/usr/sbin/spctl', ['--assess', '--type', 'execute', '--verbose=4', installed]);
    const info = key => run('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', installed + '/Contents/Info.plist']).trim();
    assert.equal(info('CFBundleIdentifier'), 'com.matiq.canvas');
    assert.equal(info('CFBundleShortVersionString'), version);
    assert.equal(run('/usr/bin/lipo', ['-archs', installed + '/Contents/MacOS/Canvas']).trim(), process.arch === 'arm64' ? 'arm64' : 'x86_64');
  } finally {
    run('/usr/bin/sudo', ['-n', '/bin/rm', '-rf', installed]);
    await assert.rejects(fs.lstat(installed), {code: 'ENOENT'});
    await fs.rm(reference, {recursive: true});
  }
  const proof = {commit, target, version, sha256, installed: true, cleanupVerified: true};
  await fs.writeFile('dist/' + target + '-installer-proof.json', JSON.stringify(proof, null, 2) + '\n', {flag: 'wx'});
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
