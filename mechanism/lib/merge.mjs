/**
 * The three-way merge an update runs on what the kit writes into a project: the project's text
 * (ours), the previous kit version's rendering (base) and the new one (theirs). Text merges line by
 * line with `git merge-file`; an agent's JSON settings merge by key; each file keeps its own
 * byte-order mark and line endings. Nothing here writes into the project.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** git, its output as bytes. Throws only when git cannot run at all. */
export function git(args, { cwd, input, env } = {}) {
  const bytes = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  const r = spawnSync('git', args, { cwd, input: bytes, env, encoding: 'buffer', maxBuffer: 1 << 30, windowsHide: true });
  if (r.error) throw new Error(`git could not run (${r.error.code ?? r.error.message}): the kit needs git.`);
  return { status: r.status, stdout: r.stdout, stderr: r.stderr.toString('utf8') };
}

/**
 * git on files of a scratch folder (a merge, a diff to show, a matcher to ask), with none of the
 * machine's git settings or variables: a textconv, an external diff, a diff option or a global
 * attributes file would change what the plan shows or merges, and what it shows must be what apply
 * writes. Questions about the project's own repository keep his settings (`git`).
 */
export function scratchGit(dir, args, { input } = {}) {
  const empty = path.join(dir, '.harness-empty');
  writeFileSync(empty, '');
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_ATTR_NOSYSTEM: '1' });
  // A repository around the scratch folder (a home folder kept in git) is never found: its own
  // settings would change the diff or the merge. Git stops its search below these folders.
  env.GIT_CEILING_DIRECTORIES = [...new Set([path.dirname(dir), path.dirname(realpathSync.native(dir))])].join(path.delimiter);
  // The attributes and excludes files git reads by default under the home folder, set to nothing.
  return git(['-c', `core.attributesFile=${empty}`, '-c', `core.excludesFile=${empty}`, ...args], { cwd: dir, input, env });
}

/** Runs `fn` with a fresh scratch folder, removed afterwards whatever happens. */
export function withScratch(fn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'harness-'));
  try {
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** How a file the kit creates is written: no byte-order mark, LF line endings. */
export const NEW_FILE = Object.freeze({ bom: false, eol: '\n' });

/**
 * A file's bytes read as text: `text` with LF line endings and no byte-order mark, `raw` exactly as
 * stored, and the form to write it back in (`bom`, and `eol`, the larger share of its line endings).
 * Null when the bytes are not UTF-8: the kit never rewrites what it cannot read back unchanged.
 */
export function decode(buf) {
  const raw = buf.toString('utf8');
  if (!Buffer.from(raw, 'utf8').equals(buf)) return null;
  const bom = raw.startsWith('﻿');
  const body = bom ? raw.slice(1) : raw;
  const crlf = body.split('\r\n').length - 1;
  const lf = body.split('\n').length - 1 - crlf;
  return { raw, text: body.replaceAll('\r\n', '\n'), bom, eol: crlf > lf ? '\r\n' : '\n', mixed: crlf > 0 && lf > 0 };
}

/** Text written in a file's own form: its byte-order mark, its line endings. */
export function encode(text, form = NEW_FILE) {
  const body = form.eol === '\r\n' ? text.replace(/\r?\n/g, '\r\n') : text;
  return Buffer.from((form.bom ? '﻿' : '') + body, 'utf8');
}

/** The markers of a conflict an update left: a begin line, then an end line after it. */
export const CONFLICT_MARKERS = /^<{7}(?: |$)[\s\S]*?^>{7}(?: |$)/m;

/**
 * The three texts merged line by line (`git merge-file`): `{ text, kept, conflicts }`. `text` holds
 * each conflict between markers, with the project's, the previous kit version's and the new kit
 * version's lines (`--zdiff3`); `kept` is the merge a program can read, as `--ours` makes it: every
 * change of the kit's that does not conflict taken, the project's lines kept where the two do.
 * `labels` names the three sides.
 */
export function mergeText(ours, base, theirs, labels) {
  if (ours === theirs) return { text: ours, kept: ours, conflicts: 0 };
  if (ours === base) return { text: theirs, kept: theirs, conflicts: 0 };
  if (theirs === base) return { text: ours, kept: ours, conflicts: 0 };
  return withScratch((dir) => {
    const files = [ours, base, theirs].map((text, i) => {
      const file = path.join(dir, String(i));
      writeFileSync(file, text, 'utf8');
      return file;
    });
    const merge = (style) => {
      const r = scratchGit(dir, ['merge-file', '-p', style, '-L', labels.ours, '-L', labels.base, '-L', labels.theirs, ...files]);
      if (r.status === null || r.status < 0 || r.status > 127) throw new Error(`git merge-file failed: ${r.stderr.trim()}`);
      return r;
    };
    const marked = merge('--zdiff3');
    const text = marked.stdout.toString('utf8');
    if (marked.status === 0) return { text, kept: text, conflicts: 0 };
    return { text, kept: merge('--ours').stdout.toString('utf8'), conflicts: marked.status };
  });
}

/** A text's lines, each with its line ending. */
const lines = (text) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const closed = (part) => part.map((l) => (l.endsWith('\n') ? l : `${l}\n`)).join('');

/**
 * The project's text and the kit's new text with no base between them: every region where they
 * differ is written as a conflict between the two, and the lines they share stay as they are.
 * `kept`, the merge a program can read, keeps the project's lines in every such region: with no
 * base, no change can be told to be the kit's.
 */
export function twoWay(ours, theirs, labels) {
  if (ours === theirs) return { text: ours, kept: ours, conflicts: 0 };
  return withScratch((dir) => {
    writeFileSync(path.join(dir, 'a'), ours, 'utf8');
    writeFileSync(path.join(dir, 'b'), theirs, 'utf8');
    const r = scratchGit(dir, ['diff', '--no-index', '--no-textconv', '--no-ext-diff', '--no-color', '--text', '-U0', 'a', 'b']);
    if (r.status !== 0 && r.status !== 1) throw new Error(`git diff failed: ${r.stderr.trim()}`);
    const o = lines(ours);
    const t = lines(theirs);
    let out = '';
    let at = 0;
    let conflicts = 0;
    for (const m of r.stdout.toString('utf8').matchAll(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
      const [a, b, c, d] = [Number(m[1]), m[2] === undefined ? 1 : Number(m[2]), Number(m[3]), m[4] === undefined ? 1 : Number(m[4])];
      const start = b === 0 ? a : a - 1;
      const from = d === 0 ? c : c - 1;
      out += o.slice(at, start).join('');
      out += `<<<<<<< ${labels.ours}\n${closed(o.slice(start, start + b))}=======\n${closed(t.slice(from, from + d))}>>>>>>> ${labels.theirs}\n`;
      at = start + b;
      conflicts++;
    }
    return { text: out + o.slice(at).join(''), kept: ours, conflicts };
  });
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (obj, key) => (Object.hasOwn(obj, key) ? obj[key] : undefined);
const put = (obj, key, value) => Object.defineProperty(obj, key, { value, enumerable: true, writable: true, configurable: true });

/** A value as text with its keys sorted, so two equal values compare equal in any key order. */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (isObject(v)) return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return v === undefined ? 'undefined' : JSON.stringify(v);
}
const same = (a, b) => canonical(a) === canonical(b);

/**
 * Who an array item is, so the kit's entries are found again after either side changed them: an
 * agent's hook entry, or one of its commands, is the kit's when it runs a script of `.harness/`
 * (the guard, the update notice, the discussion-mode trial); any other item is its value.
 */
export function itemKey(item) {
  if (isObject(item)) {
    const commands = Array.isArray(item.hooks) ? item.hooks.map((hook) => hook?.command) : [item.command];
    for (const command of commands) {
      const m = /\.harness\/([\w.-]+?)\.mjs/.exec(String(command ?? ''));
      if (m) return `kit:${m[1]}`;
    }
  }
  return canonical(item);
}

/**
 * The three JSON values merged by key: `{ value, conflicts, restored }`. Objects merge key by key;
 * arrays of plain values as sets; arrays of objects item by item (`itemKey`). A value both sides
 * changed, each its own way, is a conflict: the project's value is kept and the conflict named
 * with the three values. A kit entry the project took out is put back and named in `restored`:
 * it is the fence the agents cannot switch off. `base` undefined means there is none: what only
 * one side holds is kept.
 */
export function mergeJson(ours, base, theirs) {
  const conflicts = [];
  conflicts.restored = [];
  // Merged on copies: the result may share parts with a side, and putting entries back changes it.
  const value = structuredClone(mergeValue(ours, base, theirs, '', conflicts));
  restoreKit(value, theirs, '', conflicts.restored);
  return { value, conflicts: [...conflicts], restored: [...new Set(conflicts.restored)] };
}

/** Whether a value holds one of the kit's entries anywhere. */
const holdsKit = (v) => (Array.isArray(v) ? v.some((x) => itemKey(x).startsWith('kit:') || holdsKit(x)) : isObject(v) && Object.values(v).some(holdsKit));

/**
 * Puts back each of the kit's entries the new rendering holds and the merged value lacks (the
 * project took it out, and the kit kept it unchanged), each where the kit's list has it.
 */
function restoreKit(value, theirs, at, restored) {
  if (isObject(theirs) && isObject(value)) {
    for (const key of Object.keys(theirs)) {
      if (Object.hasOwn(value, key)) restoreKit(value[key], theirs[key], `${at}/${key}`, restored);
      else if (holdsKit(theirs[key])) {
        put(value, key, structuredClone(theirs[key]));
        restored.push(`${at}/${key}`);
      }
    }
  } else if (Array.isArray(theirs) && Array.isArray(value)) {
    theirs.forEach((item, i) => {
      const key = itemKey(item);
      if (!key.startsWith('kit:') || value.some((x) => itemKey(x) === key)) return;
      value.splice(Math.min(i, value.length), 0, structuredClone(item));
      restored.push(`${at}/[${key}]`);
    });
  }
}

function mergeValue(o, b, t, at, conflicts) {
  if (same(o, t)) return o;
  if (same(o, b)) return t;
  if (same(t, b)) return o;
  const present = [o, b, t].filter((v) => v !== undefined);
  if (present.every(isObject)) return dropEmpty(mergeObjects(o ?? {}, b ?? {}, t ?? {}, at, conflicts), o, t);
  if (present.every(Array.isArray)) return dropEmpty(mergeArrays(o ?? [], b ?? [], t ?? [], at, conflicts), o, t);
  conflicts.push({ at: at || '/', ours: o, base: b, theirs: t });
  return o;
}

/** A container one side took out, left empty by the merge, stays out. */
function dropEmpty(merged, o, t) {
  const empty = Array.isArray(merged) ? merged.length === 0 : Object.keys(merged).length === 0;
  return empty && (o === undefined || t === undefined) ? undefined : merged;
}

function mergeObjects(o, b, t, at, conflicts) {
  const out = {};
  for (const key of [...Object.keys(o), ...Object.keys(t).filter((k) => !Object.hasOwn(o, k))]) {
    const value = mergeValue(own(o, key), own(b, key), own(t, key), `${at}/${key}`, conflicts);
    if (value !== undefined) put(out, key, value);
  }
  return out;
}

function mergeArrays(o, b, t, at, conflicts) {
  const has = (list, x) => list.some((y) => same(x, y));
  if ([...o, ...b, ...t].every((x) => x === null || typeof x !== 'object')) {
    // Plain values, as a set: what either side took out goes, what either side added comes.
    const out = o.filter((x) => !(has(b, x) && !has(t, x)));
    for (const x of t) if (!has(b, x) && !has(out, x)) out.push(x);
    return out;
  }
  const keyed = (list) => {
    const items = new Map();
    for (const x of list) {
      let key = itemKey(x);
      while (items.has(key)) key += '+';
      items.set(key, x);
    }
    return items;
  };
  const O = keyed(o);
  const B = keyed(b);
  const T = keyed(t);
  const label = (key, i) => `${at}/[${key.startsWith('kit:') ? key : i}]`;
  // An item is one whole: taken out by one side and changed by the other, it is a conflict.
  const mergeItem = (key, i) => {
    const [x, y, z] = [O.get(key), B.get(key), T.get(key)];
    if (x === undefined && z !== undefined && key.startsWith('kit:') && y !== undefined) {
      conflicts.restored.push(label(key, i));
      return z;
    }
    if ((x === undefined || z === undefined) && y !== undefined && !same(x, y) && !same(z, y)) {
      conflicts.push({ at: label(key, i), ours: x, base: y, theirs: z });
      return x;
    }
    return mergeValue(x, y, z, label(key, i), conflicts);
  };
  const out = [];
  [...O.keys()].forEach((key, i) => {
    const value = mergeItem(key, i);
    if (value !== undefined) out.push([key, value]);
  });
  // What the kit added, each after the item it follows in the kit's list (the first, at the top).
  const theirs = [...T.keys()];
  theirs.forEach((key, i) => {
    if (O.has(key)) return;
    const value = mergeItem(key, i);
    if (value === undefined) return;
    const before = theirs.slice(0, i).reverse().map((k) => out.findIndex(([x]) => x === k)).find((j) => j >= 0);
    out.splice(before === undefined ? 0 : before + 1, 0, [key, value]);
  });
  return out.map(([, value]) => value);
}

/**
 * A JSON value as text in the form of `like` (the file it replaces): its indentation, on one line
 * when it was, and its final newline. Without `like`, two spaces and a final newline.
 */
export function jsonText(value, like = null) {
  if (like !== null && !like.trim().includes('\n')) return JSON.stringify(value) + (like.endsWith('\n') ? '\n' : '');
  const indent = /\n([ \t]+)\S/.exec(like ?? '')?.[1] ?? '  ';
  return JSON.stringify(value, null, indent) + (like === null || like.endsWith('\n') ? '\n' : '');
}

/**
 * Where a marked part sits in a file's raw text: `{ start, stop, text }`, from the start of its
 * first line through the end of its last, line ending included. `begin` and `end` test one line
 * (without its line ending or the file's byte-order mark). Null when the file has none; throws,
 * naming the file, when its markers are doubled or out of order.
 */
export function findMarked(raw, begin, end, name) {
  const starts = [];
  const stops = [];
  let at = 0;
  for (const piece of raw.split('\n')) {
    const skip = at === 0 && piece.startsWith('﻿') ? 1 : 0;
    const line = piece.slice(skip).replace(/\r$/, '');
    if (begin(line)) starts.push(at + skip);
    if (end(line)) stops.push(Math.min(at + piece.length + 1, raw.length));
    at += piece.length + 1;
  }
  if (!starts.length && !stops.length) return null;
  if (starts.length !== 1 || stops.length !== 1 || stops[0] <= starts[0])
    throw new Error(`${name}: the kit's markers must stand once each, its begin before its end; put them right, then plan again.`);
  return { start: starts[0], stop: stops[0], text: raw.slice(starts[0], stops[0]) };
}

/** How every kit version begins and ends a section it keeps in a project's file. */
export const SECTION_BEGIN = '# >>> agents-harness';
export const SECTION_END = '# <<< agents-harness';

/**
 * Where the plan's section sits in a project's file (`.gitignore`, `.codex/config.toml`), as
 * `findMarked` gives it, found by the kit's marker lines whatever the rest of each line says, so a
 * kit version that words its markers anew still finds the old ones. Each region from a line that
 * begins `# >>> agents-harness` to the next line that begins `# <<< ` is the kit's; the plan's is
 * the one whose end line begins `# <<< agents-harness` (the setup's own regions end otherwise).
 * Null when the file has none; throws, naming the file, when a begin has no end, a begin stands
 * inside a region, an end of the plan's stands outside one, or the plan's section stands twice.
 */
export function findSection(raw, name) {
  const regions = [];
  let open = null;
  let strays = 0;
  let at = 0;
  for (const piece of raw.split('\n')) {
    const skip = at === 0 && piece.startsWith('﻿') ? 1 : 0;
    const line = piece.slice(skip).replace(/\r$/, '');
    if (open === null) {
      if (line.startsWith(SECTION_BEGIN)) open = at + skip;
      else if (line.startsWith(SECTION_END)) strays++;
    } else if (line.startsWith(SECTION_BEGIN)) strays++;
    else if (line.startsWith('# <<< ')) {
      regions.push({ start: open, stop: Math.min(at + piece.length + 1, raw.length), end: line });
      open = null;
    }
    at += piece.length + 1;
  }
  const mine = regions.filter((r) => r.end.startsWith(SECTION_END));
  if (open !== null || strays || mine.length > 1)
    throw new Error(`${name}: the kit's markers must stand once each, its begin before its end; put them right, then plan again.`);
  return mine.length ? { start: mine[0].start, stop: mine[0].stop, text: raw.slice(mine[0].start, mine[0].stop) } : null;
}
