#!/usr/bin/env node
'use strict';

/**
 * pureline build — zero-dependency pipeline.
 *
 *   node build.js          write dist/pureline.html (+ dist/Pureline.scriptable.js when available)
 *   node build.js --check  validate and bundle in memory, write nothing
 */

const fs = require('node:fs');
const path = require('node:path');
const { buildStandalone, buildLauncher } = require('./scripts/html.js');

const ROOT = __dirname;

async function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const startedAt = Date.now();

  const { html, modules } = buildStandalone(ROOT);
  const launcher = buildLauncher(ROOT, html);

  const kib = (text) => `${(Buffer.byteLength(text, 'utf8') / 1024).toFixed(1)} KiB`;
  console.log(`js:      ${modules.length} modules (${modules.join(', ')})`);
  console.log(`html:    ${kib(html)}`);
  if (launcher) {
    console.log(`launcher: ${kib(launcher)}`);
  } else {
    console.log('launcher: adapters/scriptable.js not present yet — skipped');
  }

  if (checkOnly) {
    console.log(`check ok in ${Date.now() - startedAt} ms — nothing written`);
    return;
  }

  const dist = path.join(ROOT, 'dist');
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(dist, 'pureline.html'), html, 'utf8');
  console.log('wrote dist/pureline.html');

  // Tauri (and GitHub Pages) load dist/index.html.
  fs.writeFileSync(path.join(dist, 'index.html'), html, 'utf8');
  console.log('wrote dist/index.html');

  if (launcher) {
    fs.writeFileSync(path.join(dist, 'Pureline.scriptable.js'), launcher, 'utf8');
    console.log('wrote dist/Pureline.scriptable.js');
  }

  console.log(`done in ${Date.now() - startedAt} ms`);
}

main().catch((err) => {
  console.error(`build failed: ${err.message}`);
  process.exitCode = 1;
});
