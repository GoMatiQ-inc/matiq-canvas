const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const {execFileSync} = require('node:child_process');
const {git, hash} = require('./release-integrity.cjs');

const target = 'darwin-arm64';
const repo = 'GoMatiQ-inc/matiq-canvas';

async function main() {
  assert.equal(process.env.GITHUB_REPOSITORY, repo);
  assert.equal(process.env.GITHUB_EVENT_NAME, 'workflow_dispatch');
  const commit = git(process.cwd(), ['rev-parse', 'HEAD']);
  git(process.cwd(), ['merge-base', '--is-ancestor', commit, 'origin/main']);
  const {version} = require('../package.json');
  assert.equal(process.env.GITHUB_REF, 'refs/tags/v' + version + '-signing.mac-preview.' + commit);

  const read = async suffix => JSON.parse(await fs.readFile('dist/' + target + '-' + suffix + '.json', 'utf8'));
  const name = 'Canvas-' + version + '-' + target + '.pkg';
  const file = 'dist/' + name;
  const sha256 = await hash(file);
  const signing = await read('signature');
  const install = await read('installer-proof');
  const update = await read('upgrade-proof');
  const marketplace = await read('marketplace-proof');
  for (const proof of [signing, install, update, marketplace]) {
    assert.equal(proof.commit, commit);
    assert.equal(proof.target, target);
  }
  assert(signing.signed && signing.notarized && signing.stapled);
  assert.equal(signing.assets[name], sha256);
  assert.deepEqual(install, {commit, target, version, sha256, installed: true, cleanupVerified: true});
  assert.equal(update.baseVersion, version);
  assert.equal(update.basePackageSha256, signing.assets[name.replace(/\.pkg$/, '.zip')]);
  assert(update.signedDownloadRestart && update.automaticRelaunch && update.cleanupVerified);
  assert.deepEqual(update.retained, {projects: true, settings: true, nativeSources: true});
  assert.equal(marketplace.version, version);
  assert(marketplace.cleanupVerified && marketplace.installedExactSignedPackage &&
    marketplace.openedNativeAndSaved && marketplace.reopenedExactPixels);
  const tool = name.replace(/\.pkg$/, '.mqt');
  assert.equal(marketplace.packageSha256, signing.assets[tool]);
  assert.equal(marketplace.descriptorSha256, signing.assets[tool + '.release.json']);

  const tag = 'v' + version + '-mac-preview.1';
  const staged = git(process.cwd(), ['tag', '--list', tag]);
  if (!staged) {
    execFileSync('gh', ['api', '--method', 'POST', 'repos/' + repo + '/git/refs',
      '-f', 'ref=refs/tags/' + tag, '-f', 'sha=' + commit], {stdio: 'inherit', timeout: 30000});
  } else {
    assert.equal(git(process.cwd(), ['rev-parse', 'refs/tags/' + tag + '^{commit}']), commit);
  }
  const sums = 'dist/SHA256SUMS.txt';
  await fs.writeFile(sums, sha256 + '  ' + name + '\n', {flag: 'wx'});
  execFileSync('gh', ['release', 'create', tag, file, sums, '--repo', repo, '--verify-tag', '--target', commit,
    '--prerelease', '--latest=false', '--title', 'Canvas ' + version + ' Apple silicon preview',
    '--notes', 'Signed and notarized installer for Macs with Apple silicon. Open the .pkg to install Canvas. This preview is distributed as a manual download.'], {
    stdio: 'inherit',
    timeout: 180000,
  });
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
