const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

test('matiq-app.json declares accurate Factory App manifest, permissions, capabilities, and settingsEntry', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'matiq-app.json'), 'utf8'));
  const tool = JSON.parse(fs.readFileSync(path.join(root, 'matiq-tool.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));

  assert.equal(manifest.id, 'com.matiq.canvas');
  assert.equal(manifest.id, tool.id);
  assert.equal(manifest.slug, 'matiq-canvas');
  assert.equal(manifest.name, 'MatiQ Canvas');
  assert.equal(manifest.version, pkg.version);
  assert.equal(manifest.kind, 'native_suite');
  assert.equal(manifest.entry, 'src/index.html');
  assert.equal(manifest.settingsEntry, 'src/index.html#settings');
  assert.equal(manifest.permissionTier, 'app_permissions');
  assert.equal(manifest.optInGlassTheme, true);
  assert.ok(Array.isArray(manifest.requiredSecrets));
  assert.ok(Array.isArray(manifest.requiredConnectors));
  const permIds = new Set(manifest.permissions.map(p => p.id));
  for (const id of ['local-storage', 'optional-local-models']) {
    assert.ok(permIds.has(id), `Missing permission ${id}`);
  }
  for (const cap of ['files', 'storage', 'fs.pick', 'theme']) {
    assert.ok(manifest.capabilities.includes(cap), `Missing capability ${cap}`);
  }
  for (const rel of [manifest.icon, manifest.entry, manifest.adapter, manifest.preload, manifest.setupSteps]) {
    assert.ok(fs.existsSync(path.join(root, rel)), `Manifest referenced file missing: ${rel}`);
  }
  assert.ok(pkg.build.files.includes('matiq-app.json'), 'package.json build.files must include matiq-app.json');
});

test('UI uses official matiq-brand-identity assets, calibrated Dark+Light Liquid Glass tokens, and full Canvas views/toolbars/settings', () => {
  const html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
  const css = fs.readFileSync(path.join(root, 'src/desktop.css'), 'utf8');
  const desktopJs = fs.readFileSync(path.join(root, 'src/desktop.js'), 'utf8');

  assert.equal(html.includes('@matiq-solutions/shell/assets/'), false, 'Legacy @matiq-solutions/shell branding must be replaced');
  for (const asset of ['matiq-wordmark-dark.png', 'matiq-wordmark-dark@2x.png', 'matiq-wordmark-light.png', 'matiq-wordmark-light@2x.png', 'app-icon.svg']) {
    assert.ok(fs.existsSync(path.join(root, 'src/assets', asset)), `Missing official brand asset: ${asset}`);
  }
  for (const id of ['page-create', 'page-editor', 'page-photo', 'page-brands', 'page-assets', 'page-projects', 'page-settings', 'open-setup', 'settings-summary']) {
    assert.ok(html.includes(`id="${id}"`), `Missing Canvas section #${id}`);
  }
  for (const token of ['--mq-bg-0: #131a2a', '--mq-bg-0: #ffffff', '--mq-glass-filter:', '--mq-glass-sheen:', '--mq-glass-edge:', 'data-theme="dark"', 'data-theme="light"']) {
    assert.ok(css.includes(token), `Missing calibrated Liquid Glass CSS token: ${token}`);
  }
  for (const hook of ['matiq:open-settings', 'matiq:navigate', 'matiq:theme', 'window.matiqFactoryApp']) {
    assert.ok(desktopJs.includes(hook), `Missing Factory Apps host hook: ${hook}`);
  }
});
