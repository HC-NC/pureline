/**
 * inline-model.js -- pure inline formatting model for the hidden-markup
 * serializer. No DOM access.
 *
 * A line is an array of runs:
 *   { text, bold, italic, underline, accent }
 * Adjacent runs always differ in at least one mark and no run is empty.
 *
 * Markers only exist on disk (.txt): typing never promotes them. parseLine()
 * reads escaped markdown, serializeLine() writes it back with deterministic
 * escaping so literal marker characters typed by the user round-trip.
 */

export const MARKS = Object.freeze(['bold', 'italic', 'underline', 'accent']);

const ORDER = ['accent', 'bold', 'italic', 'underline'];
const OPEN = { accent: '==', bold: '**', italic: '*', underline: '__' };
const CLOSE = { accent: '==', bold: '**', italic: '*', underline: '__' };

function escapeStringChar() {
  return '\\';
}

export function makeRun(text, marks = {}) {
  return {
    text: String(text == null ? '' : text),
    bold: Boolean(marks.bold),
    italic: Boolean(marks.italic),
    underline: Boolean(marks.underline),
    accent: Boolean(marks.accent),
  };
}

export function sameMarks(a, b) {
  return Boolean(a.bold) === Boolean(b.bold)
    && Boolean(a.italic) === Boolean(b.italic)
    && Boolean(a.underline) === Boolean(b.underline)
    && Boolean(a.accent) === Boolean(b.accent);
}

/** Drops empty runs and merges adjacent runs with identical marks. */
export function normalizeRuns(runs) {
  const out = [];
  if (!Array.isArray(runs)) return out;
  for (const run of runs) {
    if (!run || typeof run.text !== 'string' || run.text.length === 0) continue;
    const flags = makeRun('', run);
    const last = out[out.length - 1];
    if (last && sameMarks(last, flags)) last.text += run.text;
    else out.push({ text: run.text, bold: flags.bold, italic: flags.italic, underline: flags.underline, accent: flags.accent });
  }
  return out;
}

function isEscapable(ch) {
  return ch === '\\' || ch === '*' || ch === '_' || ch === '=';
}

/** Finds the next unescaped closer for `marker`, skipping escapes and longer markers. */
function findCloser(text, from, marker) {
  let i = from;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length && isEscapable(text[i + 1])) {
      i += 2;
      continue;
    }
    if (marker === '*') {
      if (ch === '*') {
        if (text[i + 1] === '*') {
          i += 2;
          continue;
        }
        return i;
      }
    } else if (text.startsWith(marker, i)) {
      return i;
    }
    i += 1;
  }
  return -1;
}

function flagsFromStack(stack) {
  const flags = { bold: false, italic: false, underline: false, accent: false };
  for (const name of stack) flags[name] = true;
  return flags;
}

/** Serialized line -> runs. Unmatched markers stay literal text. */
export function parseLine(source) {
  const text = String(source == null ? '' : source).replace(/\r\n?/g, '\n');
  const runs = [];
  const stack = [];
  let current = '';
  const flush = () => {
    if (!current) return;
    runs.push(makeRun(current, flagsFromStack(stack)));
    current = '';
  };
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === '\\' && i + 1 < text.length && isEscapable(text[i + 1])) {
      current += text[i + 1];
      i += 2;
      continue;
    }
    let marker = null;
    let name = null;
    // `***` while italic is open means "close italic, then handle **" (either
    // close bold or open bold inside the next run); `**` alone opens/closes bold
    // inside an italic run.
    const italicBoundary = stack.length > 0
      && stack[stack.length - 1] === 'italic'
      && text[i] === '*'
      && text[i + 1] === '*'
      && text[i + 2] === '*';
    if (ch === '*' && text[i + 1] === '*' && !italicBoundary) {
      marker = '**';
      name = 'bold';
    } else if (ch === '*') {
      marker = '*';
      name = 'italic';
    } else if (ch === '_' && text[i + 1] === '_') {
      marker = '__';
      name = 'underline';
    } else if (ch === '=' && text[i + 1] === '=') {
      marker = '==';
      name = 'accent';
    }
    if (!marker) {
      current += ch;
      i += 1;
      continue;
    }
    const onStack = stack.lastIndexOf(name);
    if (onStack !== -1) {
      if (onStack === stack.length - 1) {
        flush();
        stack.pop();
        i += marker.length;
        continue;
      }
      // A lower open marker closes first (auto-close inner marks).
      flush();
      stack.length = onStack;
      i += marker.length;
      continue;
    }
    if (findCloser(text, i + marker.length, marker) !== -1) {
      flush();
      stack.push(name);
      i += marker.length;
      continue;
    }
    current += marker;
    i += marker.length;
  }
  flush();
  return normalizeRuns(runs);
}

function escapeRunText(run, prevRun, nextRun) {
  const text = run.text;
  let out = '';
  for (let k = 0; k < text.length; k += 1) {
    const ch = text[k];
    const prev = k > 0 ? text[k - 1] : (prevRun ? prevRun.text.slice(-1) : '');
    const next = k + 1 < text.length ? text[k + 1] : (nextRun ? nextRun.text[0] : '');
    if (ch === '\\' || ch === '*') {
      out += escapeStringChar() + ch;
      continue;
    }
    if (ch === '_') {
      const nearUnderscore = prev === '_' || next === '_';
      const prevUnderline = Boolean((prevRun && prevRun.underline) || run.underline);
      const nextUnderline = Boolean((nextRun && nextRun.underline) || run.underline);
      const beforeUnderline = k === 0 && prevUnderline;
      const afterUnderline = k === text.length - 1 && nextUnderline;
      if (nearUnderscore || beforeUnderline || afterUnderline) {
        out += '\\_';
        continue;
      }
    }
    if (ch === '=') {
      const nearEquals = prev === '=' || next === '=';
      const prevAccent = Boolean((prevRun && prevRun.accent) || run.accent);
      const nextAccent = Boolean((nextRun && nextRun.accent) || run.accent);
      const beforeAccent = k === 0 && prevAccent;
      const afterAccent = k === text.length - 1 && nextAccent;
      if (nearEquals || beforeAccent || afterAccent) {
        out += '\\=';
        continue;
      }
    }
    out += ch;
  }
  return out;
}

/** Runs -> serialized line with deterministic escaping. */
export function serializeLine(runs) {
  const list = normalizeRuns(runs);
  const stack = [];
  let out = '';

  const closeForRun = (run) => {
    while (stack.length > 0) {
      const top = stack[stack.length - 1];
      const lowerDrops = stack.some((name) => !run[name]);
      if (run[top] && !lowerDrops) break;
      out += CLOSE[top];
      stack.pop();
    }
  };

  const openForRun = (run) => {
    for (const name of ORDER) {
      if (run[name] && !stack.includes(name)) {
        out += OPEN[name];
        stack.push(name);
      }
    }
  };

  for (let i = 0; i < list.length; i += 1) {
    const run = list[i];
    closeForRun(run);
    openForRun(run);
    out += escapeRunText(run, i > 0 ? list[i - 1] : null, i + 1 < list.length ? list[i + 1] : null);
  }
  while (stack.length > 0) {
    out += CLOSE[stack.pop()];
  }
  return out;
}

/** Plain projection of one serialized line (marks stripped, escapes resolved). */
export function plainLine(source) {
  let out = '';
  for (const run of parseLine(source)) out += run.text;
  return out;
}

/** Plain projection of a whole serialized document. */
export function plainText(serialized) {
  const source = String(serialized == null ? '' : serialized);
  if (!source) return '';
  return source.split('\n').map(plainLine).join('\n');
}

export function plainLength(runs) {
  let total = 0;
  for (const run of runs || []) total += run.text.length;
  return total;
}

export function markAt(runs, offset) {
  const list = normalizeRuns(runs);
  const empty = makeRun('', {});
  const total = plainLength(list);
  if (total === 0) return empty;
  const target = Math.min(Math.max(Math.floor(Number(offset) || 0), 0), total);
  let remaining = target;
  let candidate = empty;
  for (const run of list) {
    candidate = run;
    if (remaining < run.text.length) return makeRun('', run);
    remaining -= run.text.length;
  }
  return makeRun('', candidate);
}

/** Splits normalized runs at a plain-text offset into [left, right]. */
export function splitRuns(runs, offset) {
  const list = normalizeRuns(runs);
  const total = plainLength(list);
  const target = Math.min(Math.max(Math.floor(Number(offset) || 0), 0), total);
  const left = [];
  const right = [];
  let remaining = target;
  for (const run of list) {
    if (remaining <= 0) {
      right.push(run);
      continue;
    }
    if (remaining >= run.text.length) {
      left.push(run);
      remaining -= run.text.length;
      continue;
    }
    left.push(makeRun(run.text.slice(0, remaining), run));
    right.push(makeRun(run.text.slice(remaining), run));
    remaining = 0;
  }
  return [normalizeRuns(left), normalizeRuns(right)];
}

export function concatRuns(left, right) {
  return normalizeRuns([...(left || []), ...(right || [])]);
}

/**
 * Toggles `mark` over [start, end) in plain offsets. A collapsed range returns
 * the pending flag for the next insertion without changing the runs.
 */
export function toggleMark(runs, start, end, mark) {
  const list = normalizeRuns(runs);
  if (!MARKS.includes(mark)) return { runs: list, pending: null };
  const total = plainLength(list);
  let from = Math.min(Math.max(Math.floor(Number(start) || 0), 0), total);
  let to = Math.min(Math.max(Math.floor(Number(end) || from), from), total);
  if (from > to) {
    const swap = from;
    from = to;
    to = swap;
  }
  if (from === to) {
    const flags = markAt(list, from);
    return { runs: list, pending: { [mark]: !flags[mark] } };
  }
  const [left, rest] = splitRuns(list, from);
  const [middle, right] = splitRuns(rest, to - from);
  const allMarked = middle.length > 0 && middle.every((run) => run[mark]);
  const target = !allMarked;
  const nextMiddle = middle.map((run) => makeRun(run.text, { ...run, [mark]: target }));
  return { runs: normalizeRuns([...left, ...nextMiddle, ...right]), pending: null };
}

/** Replaces [start, end) with `inserted` runs. Returns { runs, caret }. */
export function insertRun(runs, start, end, inserted) {
  const list = normalizeRuns(runs);
  const total = plainLength(list);
  let from = Math.min(Math.max(Math.floor(Number(start) || 0), 0), total);
  let to = Math.min(Math.max(Math.floor(Number(end) || from), from), total);
  if (from > to) {
    const swap = from;
    from = to;
    to = swap;
  }
  const [left, rest] = splitRuns(list, from);
  const [, right] = splitRuns(rest, to - from);
  const ins = normalizeRuns(inserted);
  return { runs: normalizeRuns([...left, ...ins, ...right]), caret: from + plainLength(ins) };
}

/** Replaces [start, end) with literal text carrying optional marks. */
export function insertText(runs, start, end, text, flags = {}) {
  const value = String(text == null ? '' : text);
  const inserted = value ? [makeRun(value, flags)] : [];
  return insertRun(runs, start, end, inserted);
}

/** Deletes [start, end) from runs. */
export function deleteRange(runs, start, end) {
  return insertRun(runs, start, end, []).runs;
}
