'use strict';

/**
 * release-notes — builds categorized markdown release notes from git history
 * between the previous tag and the current tag. Direct-to-main commits have no
 * PR labels, so grouping is derived from Conventional Commit subjects.
 *
 * Usage: node scripts/release-notes.js [tag] [--out <file>] [--repo owner/name]
 */

const fs = require('node:fs');
const { execFileSync } = require('node:child_process');

const CATEGORY_ORDER = [
  'Features',
  'Bug Fixes',
  'UI, Docs & Refactoring',
  'CI & Build',
  'Other Changes',
];

const TYPE_CATEGORIES = {
  feat: 'Features',
  fix: 'Bug Fixes',
  style: 'UI, Docs & Refactoring',
  refactor: 'UI, Docs & Refactoring',
  docs: 'UI, Docs & Refactoring',
  ci: 'CI & Build',
  build: 'CI & Build',
};

function parseSubject(subject) {
  const text = String(subject == null ? '' : subject).trim();
  const match = /^([a-zA-Z]+)(?:\(([^)]*)\))?(!)?:\s*(.+)$/.exec(text);
  if (!match) return { type: '', scope: '', breaking: false, summary: text };
  return {
    type: match[1].toLowerCase(),
    scope: (match[2] || '').trim().toLowerCase(),
    breaking: Boolean(match[3]),
    summary: match[4].trim(),
  };
}

/** Returns the category and original subject, or null for excluded commits. */
function categorizeSubject(subject) {
  const text = String(subject == null ? '' : subject).trim();
  const parsed = parseSubject(text);
  if (parsed.type === 'chore' && parsed.scope === 'release') return null;
  return {
    category: TYPE_CATEGORIES[parsed.type] || 'Other Changes',
    subject: text,
  };
}

function buildReleaseNotes({ commits = [], tag = '', previousTag = null, repo = 'HC-NC/pureline' } = {}) {
  const groups = new Map(CATEGORY_ORDER.map((category) => [category, []]));
  for (const commit of commits) {
    const entry = categorizeSubject(commit.subject);
    if (!entry) continue;
    const hash = String(commit.hash == null ? '' : commit.hash).trim();
    const suffix = hash ? ` (${hash})` : '';
    groups.get(entry.category).push(`- ${entry.subject}${suffix}`);
  }

  const lines = ["## What's Changed", ''];
  let count = 0;
  for (const category of CATEGORY_ORDER) {
    const items = groups.get(category);
    if (items.length === 0) continue;
    lines.push(`### ${category}`, ...items, '');
    count += items.length;
  }
  if (count === 0) lines.push('No user-facing changes.', '');
  if (previousTag && tag) {
    lines.push(`**Full Changelog**: https://github.com/${repo}/compare/${previousTag}...${tag}`);
  }
  return `${lines.join('\n').trimEnd()}\n`;
}

function parseCommitLog(output) {
  return String(output || '')
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => {
      const index = line.indexOf('\t');
      if (index === -1) return { hash: '', subject: line };
      return { hash: line.slice(0, index), subject: line.slice(index + 1) };
    });
}

function readCommits(tag, previousTag, cwd) {
  const range = previousTag ? `${previousTag}..${tag}` : tag;
  const output = execFileSync('git', ['log', '--no-merges', '--format=%h%x09%s', range], {
    cwd,
    encoding: 'utf8',
  });
  return parseCommitLog(output);
}

function resolvePreviousTag(tag, cwd) {
  try {
    const out = execFileSync('git', ['describe', '--tags', '--abbrev=0', `${tag}^`], {
      cwd,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    return out || null;
  } catch (err) {
    return null;
  }
}

function generateForTag({ tag, repo, cwd = process.cwd() } = {}) {
  const clean = String(tag == null ? '' : tag).trim();
  if (!/^v\d/i.test(clean)) {
    return '## What\'s Changed\n\nNo changelog generated (not a tag build).\n';
  }
  const previousTag = resolvePreviousTag(clean, cwd);
  const commits = readCommits(clean, previousTag, cwd);
  return buildReleaseNotes({ commits, tag: clean, previousTag, repo });
}

function parseArgs(argv) {
  let tag = '';
  let out = '';
  let repo = process.env.GITHUB_REPOSITORY || 'HC-NC/pureline';
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out' && i + 1 < argv.length) out = argv[++i];
    else if (arg === '--repo' && i + 1 < argv.length) repo = argv[++i];
    else if (!arg.startsWith('--') && !tag) tag = arg;
  }
  if (!tag) tag = process.env.GITHUB_REF_NAME || '';
  return { tag, out, repo };
}

if (require.main === module) {
  try {
    const { tag, out, repo } = parseArgs(process.argv.slice(2));
    const notes = generateForTag({ tag, repo });
    if (out) fs.writeFileSync(out, notes, 'utf8');
    else process.stdout.write(notes);
  } catch (err) {
    console.error(`release-notes: ${err.message}`);
    process.exit(1);
  }
}

module.exports = {
  CATEGORY_ORDER,
  buildReleaseNotes,
  categorizeSubject,
  generateForTag,
  parseArgs,
  parseCommitLog,
  parseSubject,
  readCommits,
  resolvePreviousTag,
};
