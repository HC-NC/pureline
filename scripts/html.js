'use strict';

/**
 * HTML assembly — inlines styles, bundles the module graph into a classic
 * IIFE script, validates that no external references remain, and optionally
 * produces the Scriptable launcher by substituting the built HTML into the
 * launcher template.
 */

const fs = require('node:fs');
const path = require('node:path');
const { inlineStyles } = require('./css.js');
const { bundle } = require('./bundle.js');

const MODULE_SCRIPT_RE = /<script\s+type="module"\s+src="([^"]+)"\s*><\/script>/;
const HTML_PLACEHOLDER = '/*__PURELINE_HTML__*/';

function readText(file) {
  return fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
}

function escapeInlineScript(js) {
  return js.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
}

function buildStandalone(rootDir) {
  const template = readText(path.join(rootDir, 'src', 'index.html'));
  const scriptMatch = MODULE_SCRIPT_RE.exec(template);
  if (!scriptMatch) {
    throw new Error('src/index.html: missing <script type="module" src="..."></script> entry');
  }
  const entry = path.posix.join('src', scriptMatch[1].replace(/^\.\//, ''));

  let html = inlineStyles(template, rootDir);
  const { code: js, modules } = bundle({ rootDir, entry });

  try {
    // Parse-only sanity check; the bundle is never executed by the build.
    new Function(js);
  } catch (err) {
    throw new Error(`bundle failed syntax check: ${err.message}`);
  }

  const inlineScript = `<script>\n${escapeInlineScript(js)}</script>`;
  html = html.replace(MODULE_SCRIPT_RE, () => inlineScript);

  const forbidden = [
    [/<link\b/i, '<link>'],
    [/\ssrc\s*=/i, 'src='],
    [/\shref\s*=/i, 'href='],
    [/type="module"/i, 'type="module"'],
  ];
  for (const [re, label] of forbidden) {
    if (re.test(html)) {
      throw new Error(`standalone build still contains an external reference (${label})`);
    }
  }

  return { html, js, modules };
}

function buildLauncher(rootDir, html) {
  const launcherFile = path.join(rootDir, 'adapters', 'scriptable.js');
  if (!fs.existsSync(launcherFile)) return null;

  const template = readText(launcherFile);
  if (!template.includes(HTML_PLACEHOLDER)) {
    throw new Error(`adapters/scriptable.js: missing ${HTML_PLACEHOLDER} placeholder`);
  }
  const output = template.replace(HTML_PLACEHOLDER, () => JSON.stringify(html));
  if (output.includes(HTML_PLACEHOLDER)) {
    throw new Error('launcher template placeholder was not substituted');
  }
  try {
    new Function(output);
  } catch (err) {
    throw new Error(`launcher failed syntax check: ${err.message}`);
  }
  return output;
}

module.exports = { buildStandalone, buildLauncher, HTML_PLACEHOLDER, MODULE_SCRIPT_RE };
