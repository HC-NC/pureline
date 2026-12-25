'use strict';

/**
 * tiny ES-module bundler — deliberately narrow so it stays auditable.
 *
 * Supported syntax (one statement per line, at column 0):
 *   import './side-effect.js';
 *   import { a, b as c } from './module.js';
 *   export function name() {}
 *   export async function name() {}
 *   export class Name {}
 *   export const|let|var name = ...;
 *   export { local, local as exported };
 *
 * Everything else (default exports, re-exports, dynamic import, cycles,
 * bare specifiers, non-.js specifiers) fails the build with a clear message.
 * Modules are emitted dependency-first and wrapped in an IIFE, so the output
 * runs from file:// and inside a WebView without module/CORS support.
 */

const fs = require('node:fs');
const path = require('node:path');

const IMPORT_RE = /^import\s*\{([^}]*)\}\s*from\s*['"]([^'"]+)['"];?[ \t]*$/gm;
const SIDE_EFFECT_IMPORT_RE = /^import\s*['"]([^'"]+)['"];?[ \t]*$/gm;
const EXPORT_DECL_RE = /^export\s+((?:async\s+)?function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
const EXPORT_LIST_RE = /^export\s*\{([^}]*)\};?[ \t]*$/gm;
const BINDING_RE = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/;
const LEFTOVER_EXPORT_RE = /^[ \t]*export\b/m;
const LEFTOVER_IMPORT_RE = /^[ \t]*import\b/m;

function toPosix(id) {
  return id.split(path.sep).join('/');
}

function normalizeId(rootDir, id) {
  const abs = path.resolve(rootDir, id);
  const rel = toPosix(path.relative(rootDir, abs));
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`module escapes project root: ${id}`);
  }
  return rel;
}

function resolveSpecifier(rootDir, realRoot, fromId, spec) {
  if (!spec.startsWith('./') && !spec.startsWith('../')) {
    throw new Error(`${fromId}: only relative imports are allowed, got "${spec}"`);
  }
  if (!spec.endsWith('.js')) {
    throw new Error(`${fromId}: imports must end in .js, got "${spec}"`);
  }
  const joined = path.posix.normalize(path.posix.join(path.posix.dirname(fromId), spec));
  if (joined.startsWith('../') || joined.startsWith('/')) {
    throw new Error(`${fromId}: import escapes project root: "${spec}"`);
  }
  const file = path.resolve(rootDir, joined);
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) {
    throw new Error(`${fromId}: cannot resolve import "${spec}"`);
  }
  const realRel = path.relative(realRoot, fs.realpathSync(file));
  if (realRel.startsWith('..') || path.isAbsolute(realRel)) {
    throw new Error(`${fromId}: import escapes project root: "${spec}"`);
  }
  return joined;
}

function parseBindingList(id, list) {
  return list
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const match = BINDING_RE.exec(entry);
      if (!match) throw new Error(`${id}: unsupported binding "${entry}"`);
      return { imported: match[1], local: match[2] || match[1] };
    });
}

function transformModule(rootDir, realRoot, id, source) {
  let code = source.replace(/\r\n/g, '\n');
  const deps = [];
  const exports = [];
  const exportedNames = new Set();

  const addExport = (name, local) => {
    if (exportedNames.has(name)) throw new Error(`${id}: duplicate export "${name}"`);
    exportedNames.add(name);
    exports.push({ name, local });
  };

  code = code.replace(IMPORT_RE, (match, list, spec) => {
    const dep = resolveSpecifier(rootDir, realRoot, id, spec);
    if (!deps.includes(dep)) deps.push(dep);
    const bindings = parseBindingList(id, list);
    if (bindings.length === 0) return `__require(${JSON.stringify(dep)});`;
    const pattern = bindings
      .map((b) => (b.imported === b.local ? b.imported : `${b.imported}: ${b.local}`))
      .join(', ');
    return `const { ${pattern} } = __require(${JSON.stringify(dep)});`;
  });

  code = code.replace(SIDE_EFFECT_IMPORT_RE, (match, spec) => {
    const dep = resolveSpecifier(rootDir, realRoot, id, spec);
    if (!deps.includes(dep)) deps.push(dep);
    return `__require(${JSON.stringify(dep)});`;
  });

  code = code.replace(EXPORT_DECL_RE, (match, kind, name) => {
    addExport(name, name);
    return `${kind} ${name}`;
  });

  code = code.replace(EXPORT_LIST_RE, (match, list) => {
    for (const entry of parseBindingList(id, list)) {
      addExport(entry.local, entry.imported);
    }
    return '';
  });

  const leftoverExport = LEFTOVER_EXPORT_RE.exec(code);
  if (leftoverExport) {
    throw new Error(`${id}: unsupported export syntax — write exports at column 0, one declaration per line`);
  }
  const leftoverImport = LEFTOVER_IMPORT_RE.exec(code);
  if (leftoverImport) {
    throw new Error(`${id}: unsupported import syntax — use "import { a } from './x.js';" at column 0`);
  }

  const getters = exports
    .map(({ name, local }) => `Object.defineProperty(__exports, ${JSON.stringify(name)}, { enumerable: true, get: function () { return ${local}; } });`)
    .join('\n');

  // Bodies are emitted verbatim (no re-indentation) so template literals are never altered.
  const body = getters ? `${code.trimEnd()}\n${getters}\n` : `${code.trimEnd()}\n`;
  return { deps, body };
}

function bundle({ rootDir, entry = 'src/js/main.js' }) {
  const realRoot = fs.realpathSync(rootDir);
  const entryId = normalizeId(rootDir, entry);
  const modules = new Map();
  const visiting = [];

  const visit = (id) => {
    if (modules.has(id)) return;
    const cycleAt = visiting.indexOf(id);
    if (cycleAt !== -1) {
      throw new Error(`circular import: ${[...visiting.slice(cycleAt), id].join(' -> ')}`);
    }
    visiting.push(id);
    const file = path.resolve(rootDir, id);
    if (!fs.existsSync(file)) throw new Error(`entry module not found: ${id}`);
    const source = fs.readFileSync(file, 'utf8');
    const { deps, body } = transformModule(rootDir, realRoot, id, source);
    deps.forEach(visit);
    visiting.pop();
    modules.set(id, body);
  };
  visit(entryId);

  const registry = Array.from(modules, ([id, body]) => `  ${JSON.stringify(id)}: function (__exports, __require) {\n${body}  }`);
  const code = [
    '/* pureline bundle — generated by build.js; edit src/ instead */',
    '(function () {',
    "  'use strict';",
    '  var __modules = {',
    registry.join(',\n'),
    '  };',
    '  var __cache = {};',
    '  function __require(id) {',
    '    if (Object.prototype.hasOwnProperty.call(__cache, id)) return __cache[id];',
    '    var factory = __modules[id];',
    "    if (!factory) throw new Error('pureline: unknown module ' + id);",
    '    var exports = {};',
    '    __cache[id] = exports;',
    '    factory(exports, __require);',
    '    return exports;',
    '  }',
    `  __require(${JSON.stringify(entryId)});`,
    '})();',
    '',
  ].join('\n');

  return { code, modules: Array.from(modules.keys()) };
}

module.exports = { bundle };
