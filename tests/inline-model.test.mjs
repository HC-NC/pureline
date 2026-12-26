import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseLine,
  serializeLine,
  plainLine,
  plainText,
  plainLength,
  markAt,
  toggleMark,
  splitRuns,
  concatRuns,
  insertText,
  insertRun,
  deleteRange,
  makeRun,
  normalizeRuns,
} from '../src/js/editor/inline-model.js';

function LCG(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x100000000;
  };
}

function flagsEqual(a, b) {
  return Boolean(a.bold) === Boolean(b.bold)
    && Boolean(a.italic) === Boolean(b.italic)
    && Boolean(a.underline) === Boolean(b.underline)
    && Boolean(a.accent) === Boolean(b.accent);
}

function runsEqual(actual, expected) {
  assert.equal(actual.length, expected.length, `run count ${JSON.stringify(actual)} vs ${JSON.stringify(expected)}`);
  for (let i = 0; i < expected.length; i += 1) {
    assert.equal(actual[i].text, expected[i].text);
    assert.equal(flagsEqual(actual[i], expected[i]), true);
  }
}

test('parse and serialize basic marks', () => {
  const line = '**bold** *italic* __under__ ==accent==';
  const runs = parseLine(line);
  assert.deepEqual(runs.map((r) => r.text), ['bold', ' ', 'italic', ' ', 'under', ' ', 'accent']);
  assert.equal(runs[0].bold, true);
  assert.equal(runs[2].italic, true);
  assert.equal(runs[4].underline, true);
  assert.equal(runs[6].accent, true);
  assert.equal(serializeLine(runs), line);
});

test('parse handles nested marks and modifiers', () => {
  const runs = parseLine('**a *b* c**');
  assert.deepEqual(runs.map((r) => r.text), ['a ', 'b', ' c']);
  assert.equal(runs[0].bold, true);
  assert.equal(runs[1].bold, true);
  assert.equal(runs[1].italic, true);
  assert.equal(runs[2].bold, true);
  assert.equal(serializeLine(runs), '**a *b* c**');
});

test('unmatched markers stay literal text', () => {
  assert.deepEqual(parseLine('2 * 3').map((r) => r.text), ['2 * 3']);
  assert.deepEqual(parseLine('a**b').map((r) => r.text), ['a**b']);
  assert.deepEqual(parseLine('==x').map((r) => r.text), ['==x']);
  assert.deepEqual(parseLine('__x').map((r) => r.text), ['__x']);
});

test('escapes decode on parse and encode on serialize', () => {
  assert.deepEqual(parseLine('\\*\\*plain\\*\\*').map((r) => r.text), ['**plain**']);
  assert.deepEqual(parseLine('snake\\_case').map((r) => r.text), ['snake_case']);
  assert.deepEqual(parseLine('a \\=\\= b').map((r) => r.text), ['a == b']);
  assert.deepEqual(parseLine('C:\\\\path').map((r) => r.text), ['C:\\path']);
});

test('serialize always escapes literal asterisks and doubles of _ and =', () => {
  const literal = '**bold** and *it* and __u__ and ==a== and snake_case 2 * 3 C:\\x';
  const runs = [makeRun(literal, {})];
  const serialized = serializeLine(runs);
  runsEqual(parseLine(serialized), runs);
  // Underscore pairs are escaped, single snake_case underscore is readable.
  assert.ok(serialized.includes('snake_case'));
  assert.ok(!serialized.includes('**bold**'));
});

test('serialize escapes underscores adjacent to underline runs', () => {
  const runs = normalizeRuns([makeRun('a_', {}), makeRun('u', { underline: true })]);
  const serialized = serializeLine(runs);
  runsEqual(parseLine(serialized), runs);
});

test('round-trip for random run arrays', () => {
  const rand = LCG(1234567);
  const alphabet = ['a', 'b', ' ', '*', '_', '=', '\\', '\u00e9', '\u2014'];
  for (let trial = 0; trial < 500; trial += 1) {
    const count = 1 + Math.floor(rand() * 4);
    const runs = [];
    for (let i = 0; i < count; i += 1) {
      const len = 1 + Math.floor(rand() * 5);
      let text = '';
      for (let k = 0; k < len; k += 1) text += alphabet[Math.floor(rand() * alphabet.length)];
      runs.push(makeRun(text, {
        bold: rand() < 0.4,
        italic: rand() < 0.4,
        underline: rand() < 0.3,
        accent: rand() < 0.3,
      }));
    }
    const normalized = normalizeRuns(runs);
    const serialized = serializeLine(normalized);
    const parsed = parseLine(serialized);
    runsEqual(parsed, normalized);
    assert.equal(plainLine(serialized), normalized.map((r) => r.text).join(''));
  }
});

test('typing marker characters never creates formatting', () => {
  let runs = [makeRun('', {})];
  for (const ch of '**bold** __u__ ==a== *i*') {
    runs = insertText(runs, plainLength(runs), plainLength(runs), ch).runs;
  }
  assert.equal(runs.length, 1);
  assert.equal(runs[0].text, '**bold** __u__ ==a== *i*');
  assert.equal(runs[0].bold, false);
  assert.equal(runs[0].italic, false);
  // On disk the literal markers are escaped so reopening stays plain.
  const onDisk = serializeLine(runs);
  runsEqual(parseLine(onDisk), runs);
});

test('plainText strips marks and resolves escapes per line', () => {
  assert.equal(plainText('**a** b\n\\*x\\* ==y=='), 'a b\n*x* y');
});

test('markAt reports marks at and after offsets', () => {
  const runs = parseLine('**ab**cd');
  assert.equal(markAt(runs, 0).bold, true);
  assert.equal(markAt(runs, 1).bold, true);
  assert.equal(markAt(runs, 2).bold, false);
  assert.equal(markAt(runs, 4).bold, false);
});

test('toggleMark adds and removes marks over ranges', () => {
  const base = [makeRun('hello world', {})];
  const added = toggleMark(base, 0, 5, 'bold');
  assert.equal(added.pending, null);
  assert.deepEqual(added.runs.map((r) => r.text), ['hello', ' world']);
  assert.equal(added.runs[0].bold, true);
  assert.equal(added.runs[1].bold, false);

  const removed = toggleMark(added.runs, 0, 5, 'bold');
  runsEqual(removed.runs, base);

  const partial = toggleMark(added.runs, 3, 7, 'italic');
  const text = partial.runs.map((r) => r.text).join('');
  assert.equal(text, 'hello world');
  assert.equal(partial.runs.find((r) => r.text === 'lo' || r.text.startsWith('lo')).italic, true);
});

test('toggleMark toggles a mark on and off back to plain runs', () => {
  const plain = [makeRun('alpha beta', {})];
  const on = toggleMark(plain, 0, 5, 'italic');
  assert.equal(on.pending, null);
  assert.equal(on.runs[0].italic, true);
  const off = toggleMark(on.runs, 0, 5, 'italic');
  assert.equal(off.pending, null);
  runsEqual(off.runs, plain);
  assert.equal(off.runs.length, 1);
  assert.equal(off.runs[0].italic, false);

  const marked = [makeRun('ab', { bold: true }), makeRun('cd', { bold: true })];
  const merged = toggleMark(normalizeRuns(marked), 0, 4, 'bold');
  runsEqual(merged.runs, [makeRun('abcd', {})]);
});

test('toggleMark with collapsed selection returns pending flag', () => {
  const base = [makeRun('abc', {})];
  const p1 = toggleMark(base, 1, 1, 'bold');
  assert.deepEqual(p1.pending, { bold: true });
  assert.equal(p1.runs[0].bold, false);
  const bold = [makeRun('abc', { bold: true })];
  const p2 = toggleMark(bold, 1, 1, 'bold');
  assert.deepEqual(p2.pending, { bold: false });
});

test('insertRun and deleteRange keep surrounding marks', () => {
  const runs = parseLine('**ab**cd');
  const ins = insertRun(runs, 1, 3, [makeRun('X', { italic: true })]);
  assert.equal(plainLength(ins.runs), 3);
  assert.equal(ins.caret, 2);
  const serialized = serializeLine(ins.runs);
  assert.equal(plainLine(serialized), 'aXd');

  const del = deleteRange(parseLine('**ab**cd'), 1, 3);
  assert.equal(plainLine(serializeLine(del)), 'ad');
});

test('splitRuns and concatRuns are inverse', () => {
  const runs = parseLine('**ab**c*d*');
  for (let i = 0; i <= plainLength(runs); i += 1) {
    const [left, right] = splitRuns(runs, i);
    runsEqual(concatRuns(left, right), runs);
  }
});

test('insertText with pending flags applies them to inserted text', () => {
  const res = insertText([makeRun('abc', {})], 3, 3, '!', { bold: true });
  assert.deepEqual(res.runs.map((r) => r.text), ['abc', '!']);
  assert.equal(res.runs[1].bold, true);
});
