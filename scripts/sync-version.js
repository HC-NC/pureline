'use strict';

/**
 * sync-version — writes the release version into Tauri's config and the
 * `[package]` version in Cargo.toml. Only the package version is touched;
 * dependency versions in Cargo.toml are left alone.
 *
 * Usage: node scripts/sync-version.js [version] [--root <dir>]
 * Falls back to GITHUB_REF_NAME / RELEASE_VERSION when no argument is given.
 */

const fs = require('node:fs');
const path = require('node:path');

function normalizeVersion(raw) {
  return String(raw == null ? '' : raw).trim().replace(/^v/i, '');
}

function syncTauriConfig(text, version) {
  const clean = normalizeVersion(version);
  let config;
  try {
    config = JSON.parse(text);
  } catch (err) {
    throw new Error(`sync-version: tauri.conf.json is not valid JSON (${err.message})`);
  }
  config.version = clean;
  return `${JSON.stringify(config, null, 2)}\n`;
}

function syncCargoToml(text, version) {
  const clean = normalizeVersion(version);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  let inPackage = false;
  let replaced = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith('[')) {
      inPackage = trimmed === '[package]';
      continue;
    }
    if (!inPackage) continue;
    const match = /^(\s*version\s*=\s*")([^"]*)(")/.exec(line);
    if (match) {
      lines[i] = `${match[1]}${clean}${match[3]}${line.slice(match[0].length)}`;
      replaced = true;
      break;
    }
  }
  if (!replaced) throw new Error('sync-version: [package] version not found in Cargo.toml');
  return lines.join(eol);
}

function syncVersionFiles({ root = path.resolve(__dirname, '..'), version } = {}) {
  const clean = normalizeVersion(version);
  if (!clean) throw new Error('sync-version: missing version');
  const tauriPath = path.join(root, 'src-tauri', 'tauri.conf.json');
  const cargoPath = path.join(root, 'src-tauri', 'Cargo.toml');
  const tauriText = fs.readFileSync(tauriPath, 'utf8');
  const cargoText = fs.readFileSync(cargoPath, 'utf8');
  fs.writeFileSync(tauriPath, syncTauriConfig(tauriText, clean));
  fs.writeFileSync(cargoPath, syncCargoToml(cargoText, clean));
  return clean;
}

function parseArgs(argv) {
  let version = '';
  let root = path.resolve(__dirname, '..');
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--root' && i + 1 < argv.length) {
      root = path.resolve(argv[++i]);
    } else if (!arg.startsWith('--') && !version) {
      version = arg;
    }
  }
  if (!version) version = process.env.GITHUB_REF_NAME || process.env.RELEASE_VERSION || '';
  return { version: normalizeVersion(version), root };
}

if (require.main === module) {
  try {
    const { version, root } = parseArgs(process.argv.slice(2));
    const clean = syncVersionFiles({ root, version });
    console.log(`sync-version: ${clean}`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = {
  normalizeVersion,
  parseArgs,
  syncCargoToml,
  syncTauriConfig,
  syncVersionFiles,
};
