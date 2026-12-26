import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import syncVersion from '../scripts/sync-version.js';

const {
  normalizeVersion,
  parseArgs,
  syncCargoLock,
  syncCargoToml,
  syncPackageJson,
  syncTauriConfig,
  syncVersionFiles,
} = syncVersion;

test('normalizeVersion strips a leading v and whitespace', () => {
  assert.equal(normalizeVersion('v1.2.3'), '1.2.3');
  assert.equal(normalizeVersion(' V2.0.0 '), '2.0.0');
  assert.equal(normalizeVersion('  '), '');
  assert.equal(normalizeVersion(null), '');
});

test('syncTauriConfig updates only the version and keeps two-space JSON', () => {
  const input = JSON.stringify({ productName: 'Pureline', version: '0.1.0', bundle: { active: true } }, null, 2);
  const out = syncTauriConfig(input, 'v1.4.0');
  const parsed = JSON.parse(out);
  assert.equal(parsed.version, '1.4.0');
  assert.equal(parsed.productName, 'Pureline');
  assert.equal(parsed.bundle.active, true);
  assert.match(out, /\n$/);
  assert.throws(() => syncTauriConfig('{nope', '1.0.0'), /not valid JSON/);
});

test('syncCargoToml updates only the [package] version, not dependencies', () => {
  const input = [
    '[package]',
    'name = "pureline"',
    'version = "0.1.0"',
    'edition = "2021"',
    '',
    '[dependencies]',
    'serde = { version = "1.0.200", features = ["derive"] }',
    'tauri = { version = "2.0.0" }',
    '',
    '[build-dependencies]',
    'tauri-build = { version = "2.0.0" }',
    '',
  ].join('\n');
  const out = syncCargoToml(input, 'v1.5.0');
  assert.match(out, /^\[package\]\nname = "pureline"\nversion = "1\.5\.0"\nedition = "2021"/m);
  assert.match(out, /serde = \{ version = "1\.0\.200"/);
  assert.match(out, /tauri = \{ version = "2\.0\.0" \}/);
  assert.match(out, /tauri-build = \{ version = "2\.0\.0" \}/);
});

test('syncCargoToml preserves CRLF line endings and indentation', () => {
  const input = 'workspace = true\r\n\r\n[package]\r\n  version = "0.1.0"\r\n\r\n[dependencies]\r\nfoo = "1"\r\n';
  const out = syncCargoToml(input, '2.3.4');
  assert.equal(out, 'workspace = true\r\n\r\n[package]\r\n  version = "2.3.4"\r\n\r\n[dependencies]\r\nfoo = "1"\r\n');
});

test('syncPackageJson updates only the version field', () => {
  const input = JSON.stringify({ name: 'pureline', version: '0.1.0', scripts: { build: 'node build.js' } }, null, 2);
  const out = syncPackageJson(input, 'v1.6.0');
  const parsed = JSON.parse(out);
  assert.equal(parsed.version, '1.6.0');
  assert.equal(parsed.scripts.build, 'node build.js');
  assert.match(out, /\n$/);
});

test('syncCargoLock updates only the root pureline package version', () => {
  const input = [
    'version = 4',
    '',
    '[[package]]',
    'name = "pureline"',
    'version = "0.1.0"',
    'dependencies = [',
    ' "tauri",',
    ']',
    '',
    '[[package]]',
    'name = "tauri"',
    'version = "2.0.0"',
    '',
  ].join('\n');
  const out = syncCargoLock(input, '1.6.0');
  assert.match(out, /\[\[package\]\]\nname = "pureline"\nversion = "1\.6\.0"/);
  assert.match(out, /name = "tauri"\nversion = "2\.0\.0"/);
  assert.throws(() => syncCargoLock('[[package]]\nname = "other"\nversion = "1.0.0"\n', '1.0.0'), /not found in Cargo\.lock/);
});

test('parseArgs reads a positional version and --root, else env fallback', () => {
  const cwd = process.cwd();
  const parsed = parseArgs(['v9.9.9', '--root', 'some-dir']);
  assert.equal(parsed.version, '9.9.9');
  assert.equal(parsed.root, path.resolve('some-dir'));
  const previous = process.env.GITHUB_REF_NAME;
  process.env.GITHUB_REF_NAME = 'v3.1.4';
  try {
    assert.equal(parseArgs([]).version, '3.1.4');
  } finally {
    if (previous === undefined) delete process.env.GITHUB_REF_NAME;
    else process.env.GITHUB_REF_NAME = previous;
    process.chdir(cwd);
  }
});

test('syncVersionFiles writes all version files from a project root', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pureline-sync-'));
  try {
    const tauriDir = path.join(root, 'src-tauri');
    fs.mkdirSync(tauriDir);
    fs.writeFileSync(path.join(root, 'package.json'), '{\n  "name": "pureline",\n  "version": "0.1.0"\n}\n');
    fs.writeFileSync(path.join(tauriDir, 'tauri.conf.json'), '{\n  "version": "0.1.0"\n}\n');
    fs.writeFileSync(path.join(tauriDir, 'Cargo.toml'), '[package]\nname = "pureline"\nversion = "0.1.0"\n\n[dependencies]\ntauri = { version = "2.0.0" }\n');
    fs.writeFileSync(path.join(tauriDir, 'Cargo.lock'), 'version = 4\n\n[[package]]\nname = "pureline"\nversion = "0.1.0"\n\n[[package]]\nname = "tauri"\nversion = "2.0.0"\n');
    assert.equal(syncVersionFiles({ root, version: 'v1.1.0' }), '1.1.0');
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    assert.equal(pkg.version, '1.1.0');
    const tauri = JSON.parse(fs.readFileSync(path.join(tauriDir, 'tauri.conf.json'), 'utf8'));
    assert.equal(tauri.version, '1.1.0');
    const cargo = fs.readFileSync(path.join(tauriDir, 'Cargo.toml'), 'utf8');
    assert.match(cargo, /\[package\]\nname = "pureline"\nversion = "1\.1\.0"/);
    assert.match(cargo, /tauri = \{ version = "2\.0\.0" \}/);
    const lock = fs.readFileSync(path.join(tauriDir, 'Cargo.lock'), 'utf8');
    assert.match(lock, /\[\[package\]\]\nname = "pureline"\nversion = "1\.1\.0"/);
    assert.match(lock, /name = "tauri"\nversion = "2\.0\.0"/);
    assert.throws(() => syncVersionFiles({ root, version: '' }), /missing version/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
