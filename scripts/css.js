'use strict';

/**
 * styles inliner — reads <link rel="stylesheet" href="..."> tags from
 * src/index.html in order, validates that each sheet is self-contained,
 * and replaces the tag with an inline <style> block.
 */

const fs = require('node:fs');
const path = require('node:path');

const STYLESHEET_RE = /<link\s+rel="stylesheet"\s+href="([^"]+)"\s*\/?>/g;

function readSheet(srcDir, href) {
  if (/^(?:[a-z]+:)?\/\//i.test(href) || href.startsWith('/') || href.startsWith('\\')) {
    throw new Error(`stylesheet must be a relative path inside src/: ${href}`);
  }
  const file = path.resolve(srcDir, href);
  const rel = path.relative(srcDir, file);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`stylesheet escapes src/: ${href}`);
  }
  if (!fs.existsSync(file)) {
    throw new Error(`stylesheet not found: src/${href}`);
  }
  const css = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
  if (/@import\b/i.test(css)) {
    throw new Error(`${href}: @import is not allowed (all sheets are inlined in order)`);
  }
  if (/url\s*\(/i.test(css)) {
    throw new Error(`${href}: url() is not allowed (pureline ships zero external assets)`);
  }
  return css.trim();
}

function inlineStyles(html, rootDir) {
  const srcDir = path.join(rootDir, 'src');
  let count = 0;
  const out = html.replace(STYLESHEET_RE, (match, href) => {
    count += 1;
    const css = readSheet(srcDir, href);
    return `<style data-source="${href}">\n${css}\n</style>`;
  });
  if (count === 0) {
    throw new Error('no stylesheet <link> tags found in src/index.html');
  }
  return out;
}

module.exports = { inlineStyles, STYLESHEET_RE };
