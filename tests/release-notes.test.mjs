import test from 'node:test';
import assert from 'node:assert/strict';
import releaseNotes from '../scripts/release-notes.js';

const { buildReleaseNotes, categorizeSubject, parseSubject } = releaseNotes;

test('parseSubject extracts type, scope, breaking marker and summary', () => {
  assert.deepEqual(parseSubject('feat(ui): add thing'), { type: 'feat', scope: 'ui', breaking: false, summary: 'add thing' });
  assert.deepEqual(parseSubject('fix!: break'), { type: 'fix', scope: '', breaking: true, summary: 'break' });
  assert.deepEqual(parseSubject('plain subject'), { type: '', scope: '', breaking: false, summary: 'plain subject' });
});

test('categorizeSubject maps conventional prefixes and drops release bumps', () => {
  assert.equal(categorizeSubject('feat(ui): a').category, 'Features');
  assert.equal(categorizeSubject('fix(editor): b').category, 'Bug Fixes');
  assert.equal(categorizeSubject('style(ui): c').category, 'UI, Docs & Refactoring');
  assert.equal(categorizeSubject('refactor(core): d').category, 'UI, Docs & Refactoring');
  assert.equal(categorizeSubject('docs(readme): e').category, 'UI, Docs & Refactoring');
  assert.equal(categorizeSubject('ci(release): f').category, 'CI & Build');
  assert.equal(categorizeSubject('build: g').category, 'CI & Build');
  assert.equal(categorizeSubject('chore(release): bump version to 1.2.0'), null);
  assert.equal(categorizeSubject('random change').category, 'Other Changes');
});

test('buildReleaseNotes groups commits, skips release bumps and appends compare link', () => {
  const notes = buildReleaseNotes({
    tag: 'v1.2.1',
    previousTag: 'v1.2.0',
    repo: 'HC-NC/pureline',
    commits: [
      { hash: 'aaa1111', subject: 'chore(release): bump version to 1.2.1' },
      { hash: 'bbb2222', subject: 'fix(ui): touch taps' },
      { hash: 'ccc3333', subject: 'feat(ui): new thing' },
      { hash: 'ddd4444', subject: 'ci(release): notes' },
      { hash: 'eee5555', subject: 'docs(readme): update' },
    ],
  });
  assert.match(notes, /^## What's Changed\n/);
  const features = notes.indexOf('### Features');
  const fixes = notes.indexOf('### Bug Fixes');
  const ui = notes.indexOf('### UI, Docs & Refactoring');
  const ci = notes.indexOf('### CI & Build');
  assert.ok(features !== -1 && fixes > features && ui > fixes && ci > ui);
  assert.match(notes, /- feat\(ui\): new thing \(ccc3333\)/);
  assert.match(notes, /- fix\(ui\): touch taps \(bbb2222\)/);
  assert.doesNotMatch(notes, /bump version/);
  assert.match(notes, /\*\*Full Changelog\*\*: https:\/\/github\.com\/HC-NC\/pureline\/compare\/v1\.2\.0\.\.\.v1\.2\.1/);
});

test('buildReleaseNotes handles an empty commit list', () => {
  const notes = buildReleaseNotes({ commits: [], tag: 'v1.0.0' });
  assert.match(notes, /No user-facing changes\./);
  assert.doesNotMatch(notes, /Full Changelog/);
});
