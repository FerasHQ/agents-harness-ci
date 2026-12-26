/**
 * What a project records about itself for the kit, read and checked before anything is written.
 *
 * - `.harness/answers.json`: the project's answers (its settings, packs, profile and the rest),
 *   one committed file. An answer is shown and changed one at a time through the kit's command,
 *   checked like the whole; the plan then renders the project from them.
 * - `.harness/lock.json`: what the kit last applied: the kit's commit, release tag and channel,
 *   the answers it rendered from, and a hash of every part it wrote, against which the plan checks
 *   the kit's record of its own text (`.harness/base.json`), the base of its merge.
 *
 * Every path either file names stays inside the project: one that leaves it is refused. A lock or
 * a record a git merge left with its markers is refused with the way out.
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import { listPacks, LOCAL_PACKS_DIR, localPacks, LOCK_FILE, resolveInputs } from './compose.mjs';
import { boundaries, boundsRefusals, entriesUnder, icaseOf, linkRefusals } from './bounds.mjs';
import { replaceFile, tempFolder } from './files.mjs';
import { CONFLICT_MARKERS, decode, encode, git, jsonText, NEW_FILE } from './merge.mjs';
import { pathProblem } from './paths.mjs';
import { stackRecordProblem } from './scaffold.mjs';
import { asList, recordLevels } from '../project/guard.mjs';
import { RETIRED, withoutRetired } from './settings.mjs';

export const ANSWERS_FILE = '.harness/answers.json';
/** The kit's record of its own text as it last wrote it into the project: the base of every merge. */
export const BASE_FILE = '.harness/base.json';
/** The lock's format: the answers in their own file, the kit's own rendering hashed, its record kept. */
export const LOCK_FORMAT = 2;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** The repository's root from any folder inside it; refuses a folder outside git. */
export function projectRoot(start) {
  const r = git(['-C', path.resolve(start), 'rev-parse', '--show-toplevel']);
  if (r.status !== 0)
    throw new Error(`${path.resolve(start)} is not inside a git repository: the plan shows its changes against git, and git is the apply's undo. Run git init there first.`);
  // On its real path, as git names it, whatever linked folder led there (C30 is about paths inside it).
  return realpathSync.native(path.resolve(r.stdout.toString('utf8').trim()));
}

export { pathProblem };

/** Each path the answers name, with where it stands: `[where, path, root allowed]`. */
function answerPaths(answers) {
  const out = [];
  const list = (v) => (Array.isArray(v) ? v : []);
  list(answers.packs).forEach((p, i) => list(p?.roots).forEach((r, j) => out.push([`packs[${i}].roots[${j}]`, r, true])));
  list(answers.nonCode).forEach((n, i) => list(n?.roots).forEach((r, j) => out.push([`nonCode[${i}].roots[${j}]`, r, true])));
  list(answers.code).forEach((glob, i) => out.push([`code[${i}]`, glob, false]));
  if (answers.envTemplate !== undefined) out.push(['envTemplate', answers.envTemplate, false]);
  if (typeof answers.stack === 'string') out.push(['stack', answers.stack, false]);
  return out;
}

/**
 * Throws, naming the first path of the answers that leaves the project by its key, never by its
 * value: an answers file he names may be private, read only to check it (C46).
 */
function checkPaths(answers, where) {
  for (const [at, rel, root] of answerPaths(answers)) {
    const problem = pathProblem(rel, { root });
    if (problem) throw new Error(`${where}: ${at} ${problem}. Every path the answers name stays inside the project; nothing was written.`);
  }
}

/**
 * Throws, naming its key (never its value: C46), on the first answer of text that holds a control
 * character, or the kit's own marker text `<!-- harness:` (C24): every answer is one line, and none
 * can carry a marker line or a pattern into a file the kit writes.
 */
function checkLines(value, at = '') {
  if (typeof value === 'string') {
    if (/[\u0000-\u001f\u007f]/.test(value))
      throw new Error(`The answers: ${at} holds a control character (a line break, a tab): every answer is one line; nothing was written.`);
    if (value.includes('<!-- harness:'))
      throw new Error(`The answers: ${at} holds the kit's own marker text (<!-- harness:), which the rule book reads as the kit's block: say it another way; nothing was written.`);
  } else if (Array.isArray(value)) value.forEach((v, i) => checkLines(v, `${at}[${i}]`));
  else if (isObject(value)) for (const [key, v] of Object.entries(value)) checkLines(v, at ? `${at}.${key}` : key);
}

/** The names an env template has: the kit's section of `.gitignore` keeps the one named open to commit. */
export const TEMPLATE_NAMES = ['.env.example', '.env.sample', '.env.template'];

/**
 * Throws unless the env template is a template's own name (C21): its last part one of
 * `TEMPLATE_NAMES`, at the root or in a folder, with no character `.gitignore` reads as a pattern
 * (`* ? [ ] ! #`, a backslash) and no space at either end. The kit writes it as `!<name>`, so a
 * pattern there would let every env file, secrets among them, into the project's commits.
 */
function checkTemplate(template) {
  if (template === undefined) return;
  const name = typeof template === 'string' ? template.split('/').pop() : null;
  if (typeof template !== 'string' || !TEMPLATE_NAMES.includes(name) || /[*?[\]!#\\]/.test(template) || template !== template.trim())
    throw new Error(`The answers: envTemplate is not an env template's own name: it is the template's path, at the root or in a folder, its last part ${TEMPLATE_NAMES.join(', ')}, with no pattern character; the kit's .gitignore section keeps it alone open to commit. Nothing was written.`);
}

/**
 * The answers checked as the composer reads them: known keys and values (`resolveInputs`), every
 * path inside the project, and packs the project did not hold before (`heldPacks`) backed by the
 * record of how its stack was chosen. Returns the answers; throws naming what is wrong.
 */
export function checkAnswers(kitRoot, root, answers, heldPacks = []) {
  if (!isObject(answers)) throw new Error('The answers are a JSON object, each answer a key of it.');
  checkPaths(answers, 'The answers');
  checkLines(answers);
  checkTemplate(answers.envTemplate);
  resolveInputs(answers, listPacks(kitRoot), localPacks(root));
  const held = new Set(heldPacks);
  const added = (answers.packs ?? []).filter((p) => !held.has(p.id)).map((p) => p.id);
  if (added.length) {
    const problem = stackRecordProblem(root, answers.stack);
    if (problem) throw new Error(`${added.join(', ')}: ${problem}`);
  }
  return answers;
}

/**
 * What to do with a file a git merge left with its markers. The lock and the record go together:
 * both are taken from one side of the merge (`--ours` would keep the text git merged on its own
 * where it did not conflict), so each part of the record still matches the lock.
 */
function mergedFile(name) {
  if (name === LOCK_FILE || name === BASE_FILE)
    return `${name} holds the markers of a git merge: two branches each took a kit update. Take the lock and the record from one side of the merge, together: git checkout HEAD -- ${LOCK_FILE} ${BASE_FILE} (this branch's), or git checkout MERGE_HEAD -- ${LOCK_FILE} ${BASE_FILE} (the branch merged in); commit, then plan again: the plan merges the other side's kit text as the project's, and any part of the record that does not match the lock counts as missing and is never overwritten. Nothing was written.`;
  return `${name} holds the markers of a git merge: resolve it (keep what each side meant), commit, then plan again. Nothing was written.`;
}

/** A JSON file's value; throws, naming it, when it is not UTF-8, holds a git merge's markers, or is not JSON. */
export function readJsonFile(file, name) {
  const d = decode(readFileSync(file));
  if (d === null) throw new Error(`${name} is not UTF-8 text; nothing was written.`);
  if (CONFLICT_MARKERS.test(d.text)) throw new Error(mergedFile(name));
  try {
    return JSON.parse(d.text);
  } catch (error) {
    // Where, never what: the parser's message quotes the text, which may be a private file's (C46).
    const where = /\(line (\d+) column (\d+)\)/.exec(error.message);
    throw new Error(`${name} is not valid JSON${where ? ` (line ${where[1]}, column ${where[2]})` : ''}; nothing was written.`);
  }
}

/** The project's answers file, or null when it has none. */
export function readAnswers(root) {
  const file = path.join(root, ...ANSWERS_FILE.split('/'));
  return existsSync(file) ? readJsonFile(file, ANSWERS_FILE) : null;
}

/**
 * The lock, or null when the project has none: valid JSON, every path it names inside the project
 * (a part of a file is named `<path>#<part>`), its kit commit a commit id.
 */
export function readLock(root) {
  const file = path.join(root, ...LOCK_FILE.split('/'));
  if (!existsSync(file)) return null;
  const lock = readJsonFile(file, LOCK_FILE);
  if (!isObject(lock)) throw new Error(`${LOCK_FILE} is not a JSON object; nothing was written.`);
  if (Number.isInteger(lock.harness) && lock.harness > LOCK_FORMAT)
    throw new Error(`${LOCK_FILE} is of format ${lock.harness}, from a newer kit than this clone: refresh the kit (the entry skill's first step), then plan again. Nothing was written.`);
  // Format 1, from before the kit kept its record of its own text, is read as a lock whose record
  // is missing (C17, C43): its hashes prove the parts the project never edited.
  if (lock.harness !== LOCK_FORMAT && lock.harness !== 1) throw new Error(`${LOCK_FILE} does not name the kit's format ("harness": ${LOCK_FORMAT}): it is not a lock the kit wrote. Nothing was written.`);
  for (const field of ['generated', 'rendered']) {
    if (lock[field] === undefined) continue;
    if (!isObject(lock[field])) throw new Error(`${LOCK_FILE}: "${field}" maps paths to hashes; nothing was written.`);
    for (const key of Object.keys(lock[field])) {
      const problem = pathProblem(key.replace(/#[a-z]+$/, ''));
      if (problem) throw new Error(`${LOCK_FILE} names "${key}", which ${problem}: the plan never writes there, so the lock is refused; nothing was written.`);
    }
  }
  for (const field of ['deleted', 'seeded']) {
    if (lock[field] === undefined) continue;
    if (!Array.isArray(lock[field])) throw new Error(`${LOCK_FILE}: "${field}" lists paths; nothing was written.`);
    for (const rel of lock[field]) {
      const problem = pathProblem(rel);
      if (problem) throw new Error(`${LOCK_FILE} names "${rel}" in "${field}", which ${problem}: the plan never writes there, so the lock is refused; nothing was written.`);
    }
  }
  if (lock.inputs !== undefined) {
    if (!isObject(lock.inputs)) throw new Error(`${LOCK_FILE}: "inputs" holds the answers last applied, a JSON object; nothing was written.`);
    checkPaths(lock.inputs, `${LOCK_FILE}, the answers last applied`);
  }
  if (lock.kit !== undefined && !isObject(lock.kit)) throw new Error(`${LOCK_FILE}: "kit" names the kit version last applied; nothing was written.`);
  if (lock.kit?.commit !== undefined && lock.kit.commit !== null && !/^[0-9a-f]{40,64}$/.test(String(lock.kit.commit)))
    throw new Error(`${LOCK_FILE}: "kit.commit" is not a commit id; nothing was written.`);
  return lock;
}

/** The lock's keys in the order the kit writes them; a key it does not know comes after, as it stands. */
const LOCK_KEYS = ['harness', 'kit', 'inputs', 'adapters', 'codexMcp', 'withUnproven', 'setup', 'generated', 'rendered', 'deleted', 'seeded'];

/** The lock as the kit writes it, from the plan or from the setup: its keys in one order, two spaces, a final newline. */
export function lockText(lock) {
  const ordered = {};
  for (const key of [...LOCK_KEYS, ...Object.keys(lock)]) if (Object.hasOwn(lock, key) && !Object.hasOwn(ordered, key)) ordered[key] = lock[key];
  return JSON.stringify(ordered, null, 2) + '\n';
}

/** Writes the lock in its file's own form (its line endings and byte-order mark), so the next plan reads it unchanged. */
export function writeLock(root, lock) {
  const file = path.join(root, ...LOCK_FILE.split('/'));
  const cur = existsSync(file) ? decode(readFileSync(file)) : null;
  // Replaced whole, as the plan's apply writes (C42), through a temp folder of its own in git's.
  const temp = tempFolder(root);
  mkdirSync(temp, { recursive: true });
  try {
    replaceFile(file, encode(lockText(lock), cur ?? NEW_FILE), temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

const SEGMENT = /^(?:[A-Za-z][\w-]*|\d+)$/;

/** A dotted key of the answers (`settings.replies.language`) as its segments; throws on one it cannot name. */
function segments(key) {
  const parts = String(key).split('.');
  if (!parts.every((p) => SEGMENT.test(p) && !['__proto__', 'constructor', 'prototype'].includes(p)))
    throw new Error(`"${key}" is not an answer's key: its parts are names or list positions, joined by dots (for example settings.replies.language).`);
  return parts;
}

/** The value at a dotted key of the answers, or undefined when it is not set. */
export function answerAt(answers, key) {
  let at = answers;
  for (const part of segments(key)) {
    if (at === null || typeof at !== 'object' || !Object.hasOwn(at, part)) return undefined;
    at = at[part];
  }
  return at;
}

/** The answers with one value set at a dotted key, the containers on its way made as needed. */
export function withAnswer(answers, key, value) {
  const parts = segments(key);
  const out = structuredClone(answers ?? {});
  let at = out;
  for (const [i, part] of parts.slice(0, -1).entries()) {
    if (at[part] === null || typeof at[part] !== 'object') at[part] = /^\d+$/.test(parts[i + 1]) ? [] : {};
    at = at[part];
  }
  at[parts.at(-1)] = value;
  return out;
}

/** A value given on the command line: JSON when it reads as JSON, else the text itself. */
/** How a JSON value reaches a command whole from Windows PowerShell 5.1, which strips the double quotes inside an argument (B5). */
export const JSON_IN_POWERSHELL = "in Windows PowerShell 5.1 a JSON value goes in single quotes, each double quote inside written \\\": '{\\\"web\\\":5173}'";

export function parseValue(text) {
  try {
    return JSON.parse(text);
  } catch {
    // An object or a list that is not JSON was most likely stripped of its quotes on the way: text is no answer for it.
    if (/^\s*[[{]/.test(String(text))) throw new Error(`"${text}" is not JSON: ${JSON_IN_POWERSHELL}. Nothing was written.`);
    return text;
  }
}

/**
 * Shows the project's answers, or one of them, or changes one: checked like the whole, then
 * written to the answers file in its own form. Nothing else in the project changes until a plan
 * renders it and he applies that plan. Returns what it showed or changed.
 */
export function answer(kitRoot, start, key, valueText) {
  const root = projectRoot(start);
  // Never through a link, never out of the project's own repository, and nothing behind either read
  // (C23, C30): the answers file and the lock it falls back on, checked before anything is read.
  const { refusals } = boundsRefusals(root, [ANSWERS_FILE, LOCK_FILE], boundaries(root, icaseOf(root)));
  if (refusals.length) throw new Error(`Nothing was read or written:\n${refusals.map((r) => `- ${r}`).join('\n')}`);
  const lock = readLock(root);
  const current = readAnswers(root) ?? lock?.inputs ?? {};
  if (key === undefined) return { root, answers: current };
  const before = answerAt(current, key);
  if (valueText === undefined) return { root, key, value: before };
  const value = parseValue(valueText);
  const retired = /^settings\.([^.]+)/.exec(key)?.[1];
  if (retired && Object.hasOwn(RETIRED, retired)) throw new Error(`${key}: ${RETIRED[retired]}; nothing was written.`);
  // A setting this kit dropped leaves the answers with this change, and is said.
  const { settings, dropped } = withoutRetired(current?.settings);
  const changed = withAnswer(dropped.length ? { ...current, settings } : current, key, value);
  const set = Object.keys(RETIRED).filter((k) => Object.hasOwn(changed?.settings ?? {}, k));
  if (set.length) throw new Error(`${key}: ${set.map((k) => `${k}: ${RETIRED[k]}`).join('; ')}; nothing was written.`);
  // What the check reads of the project, its own packs entry by entry and the stack record, never
  // through a link, as the plan reads them (C30): refused by name, nothing behind it read.
  const stack = typeof changed?.stack === 'string' && !pathProblem(changed.stack) ? [changed.stack] : [];
  let linked = linkRefusals(root, [LOCAL_PACKS_DIR, ...stack]);
  if (!linked.length) linked = linkRefusals(root, entriesUnder(root, LOCAL_PACKS_DIR));
  if (linked.length) throw new Error(`Nothing was read or written:\n${linked.map((r) => `- ${r}`).join('\n')}`);
  const next = checkAnswers(kitRoot, root, changed, (lock?.inputs?.packs ?? []).map((p) => p.id));
  const file = path.join(root, ...ANSWERS_FILE.split('/'));
  const old = existsSync(file) ? decode(readFileSync(file)) : null;
  mkdirSync(path.dirname(file), { recursive: true });
  // Replaced whole, as every write the kit makes (C42): a hard link there is broken, never written through.
  const temp = tempFolder(root);
  mkdirSync(temp, { recursive: true });
  try {
    replaceFile(file, encode(jsonText(next, old?.text ?? null), old ?? undefined), temp);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  // The levels it changed, into the guard's record of them (G14): the whole of the settings, or one level.
  const level = /^settings(?:\.(grants|buttons|refused)(?:\.|$)|$)/.exec(key);
  // The change named as the guard names it in his button's mark: the record widens only where it was shown.
  const list = (k) => JSON.stringify([...(asList(next?.settings?.[k]) ?? [])].sort());
  const recorded = level ? recordLevels(root, next?.settings ?? {}, level[1] ? [level[1]] : undefined, level[1] ? `levels@${level[1]}=${list(level[1])}` : 'levels@settings') : null;
  return { root, key, before, after: value, recorded, dropped };
}
