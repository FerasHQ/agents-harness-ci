/**
 * Plan and apply: what the kit writes into a project, shown first, then written exactly as shown.
 *
 * The plan renders the kit's version for the project's answers, and merges each part three ways
 * into the project's files: the project's text, the kit's own text as it last wrote it (the record
 * the project keeps, `.harness/base.json`, each part checked against the lock's hash of it) and the
 * new rendering. The parts: the files the kit owns, its block in `AGENTS.md`, its sections of
 * `.gitignore` and `.codex/config.toml`, its keys in the agents' settings. No older kit version is
 * ever rendered again. The plan writes nothing, and shows a unified diff with an id.
 *
 * The kit's machinery in `.harness/` is never merged: an edit there is put back. A conflict in a
 * Markdown file is written with markers; any other file takes the kit's other changes and keeps the
 * project's lines where the two conflict.
 *
 * Apply recomputes the plan and writes it only when the id is the same, every file it writes clean
 * in git, none through a link, out of the project's own repository or where git would ignore it,
 * each file replaced whole, the record and the lock last. It keeps a journal in the git folder
 * while it writes, so an apply stopped half way is finished by the next plan and apply, or set aside
 * when the project moved on since.
 */

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ANSWERS_FILE, BASE_FILE, checkAnswers, LOCK_FORMAT, lockText, pathProblem, projectRoot, readAnswers, readJsonFile, readLock } from './answers.mjs';
import { BLOCK_KEY, END, KIT_SKILLS, kitInfo, listPacks, LOCAL_PACKS_DIR, localPacks, LOCK_FILE, OLD_POINTER, releaseNotes, sha256 } from './compose.mjs';
import { normalize } from './markdown.mjs';
import { boundaries, boundaryProblem, boundsRefusals, entriesUnder, icaseOf, inside, isTracked, linkOn, linkRefusal, linkRefusals, openRefusals, statusOf, storedLinks } from './bounds.mjs';
import { freshTempFolder, replaceFile } from './files.mjs';
import { repoIgnored, wouldIgnore } from './ignore.mjs';
import { canonical, CONFLICT_MARKERS, decode, encode, findMarked, findSection, git, jsonText, mergeJson, mergeText, NEW_FILE, scratchGit, twoWay, withScratch } from './merge.mjs';
import { bookChains, LIMIT } from '../project/check.mjs';
import { ownable, recordLevels } from '../project/guard.mjs';
import { profileFor } from './profile.mjs';
import { hasCommit, isAncestor, kitGit, materialize, rendererAt } from './versions.mjs';
import { REVIEW_FILE } from './coverage.mjs';
import { withoutRetired } from './settings.mjs';
import { agentId } from './agents.mjs';
import { claudeProjectDir } from './render.mjs';

/** Codex reads a chain of `AGENTS.md` files up to this many bytes and cuts the rest off silently. */
export const SIZE_LIMIT = LIMIT;
/** The room the plan keeps under it: a CRLF checkout of an LF file adds a byte a line. */
export const SIZE_MARGIN = 1024;
export { BASE_FILE, LOCK_FORMAT };
const BASE_WHY = "The kit's own text as it last wrote it into this project, part by part: the base each update merges the project's edits against. Written by the kit's apply; never edit it by hand.";
const BLOCK_BEGIN = '<!-- harness:begin';
const JOURNAL = 'harness-apply.json';
/** The kit's machinery in a project: its files are put back when deleted (the fence, the checks). */
const MACHINERY = '.harness/';
const CLAUDE_SKILLS = '.claude/skills';

/**
 * Whether conflict markers may be written into a file: Markdown only, which people and agents read.
 * A program reads every other file the kit writes (the scripts the hooks run, JSON, TOML,
 * `.gitignore`), and markers would stop it, so a conflict there is merged as `git merge-file --ours`
 * merges: the kit's other changes taken, the project's lines kept where the two conflict, and the
 * kit's lines it did not take listed.
 */
const markable = (rel) => rel.toLowerCase().endsWith('.md');
/** The kit's machinery in `.harness/`, the kit's alone and never merged (C39); the answers file there is the project's, and so is a script he made its own (`own`, P8). */
const machinery = (rel, own = {}) => rel.startsWith(MACHINERY) && rel !== ANSWERS_FILE && !Object.hasOwn(own, rel);

/**
 * Whether a merge's conflicts may be written with markers (C8): in a Markdown file, and none in its
 * frontmatter, the block between its first two `---` lines, which agents parse as a program would.
 */
const marks = (rel, m, ours, theirs) => markable(rel) && !touchesFrontmatter(m.text, ours, theirs);

/** Whether a conflict of a merged text stands in the frontmatter one of its sides opens with. */
function touchesFrontmatter(marked, ...sides) {
  if (!sides.some((t) => /^---\r?\n/.test(t))) return false;
  const lines = marked.split('\n').map((l) => l.replace(/\r$/, ''));
  if (/^<{7}(?: |$)/.test(lines[0])) return true;
  if (lines[0] !== '---') return false;
  for (const line of lines.slice(1)) {
    if (/^<{7}(?: |$)/.test(line)) return true;
    if (line === '---') return false;
  }
  return false;
}

/** The conflicting regions of a merged text, as written between markers, indented for a list. */
function hunks(text) {
  const out = [];
  let inside = false;
  for (const line of text.split('\n')) {
    if (/^<{7}(?: |$)/.test(line)) inside = true;
    if (inside) out.push(`    ${line}`);
    if (/^>{7}(?: |$)/.test(line)) inside = false;
  }
  return out.join('\n');
}

/**
 * A conflict in a file a program reads, merged without markers: the kit's changes that do not
 * conflict are taken, the project's lines are kept where the two conflict, and the conflicting
 * hunks are listed with the project's, the previous kit version's and the new kit version's lines.
 */
const keptOut = (where, m, rel = '') =>
  `${where}: ${m.conflicts} conflict(s) between the project's text and the kit's. ${markable(rel) ? "Agents parse this file's frontmatter, where the two conflict" : 'A program reads this file'}, so no conflict markers are written into it: the kit's other changes are taken, the project's lines are kept where the two conflict, and the kit's lines below are not taken (bring them in by hand, on his word):\n${hunks(m.text)}`;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const digest = (buf) => (buf === null ? null : createHash('sha256').update(buf).digest('hex'));
const at = (root, rel) => path.join(root, ...rel.split('/'));
const short = (commit) => (commit ? String(commit).slice(0, 7) : 'unknown');
const named = (kit) => (kit?.version ? `${kit.version} (${short(kit.commit)})` : short(kit?.commit));
const withEol = (text, eol) => (eol === '\r\n' ? text.replace(/\r?\n/g, '\r\n') : text);
const byPath = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
/** A starter file written once (committed, so the project's choice to delete it holds); the others whenever missing. */
const writtenOnce = (rel) => rel !== 'CLAUDE.md' && !rel.startsWith('.context/');

/**
 * A file's bytes, or null when there is none (a folder in its place counts as none); with `size`,
 * its size alone, nothing of it read.
 */
function readBytes(root, rel, { size = false } = {}) {
  const file = at(root, rel);
  if (!existsSync(file) || statSync(file).isDirectory()) return null;
  return size ? statSync(file).size : readFileSync(file);
}

/**
 * The plan for a project: its id, the changes it would write (`{ path, before, after }`, bytes or
 * null; `folder` for a folder it makes), the conflicts, the notes for him, and the refusals that
 * stop it. Writes nothing.
 *
 * Options: `answers` (a first composition, or every answer replaced: written to the answers file),
 * `allowDirty` (the kit's own proofs: uncommitted kit content), `withUnproven` (wire the parts whose
 * live proof has not passed, for that proof), `home` (where the owner's own profile is).
 */
export async function plan(kitRoot, start, { answers: given = null, allowDirty = false, withUnproven = false, home = undefined, forApply = false } = {}) {
  const { root, journalFile } = locate(start);
  const icase = icaseOf(root);
  const bounds = boundaries(root, icase);
  // What lies behind a link, or out of the project's own repository, is never read: each path the
  // plan reads or writes is checked first, and a refusal there is all the plan returns (C30, C41).
  const journal = readJournal(root, journalFile, bounds);
  if (journal.blocked) return blocked(root, journalFile, journal.blocked, { resumed: true });
  if (journal.resume) {
    // The same refusals as a fresh plan's, on every path it still writes (C30, C40, C41).
    const resumed = journal.resume;
    resumed.refusals = pathRefusals(root, resumed.changes, [], icase, new Set(), plannedRoot(resumed.changes));
    return Object.assign(resumed, { journalFile }, forApply ? {} : { diff: unifiedDiff(resumed.changes) });
  }
  const kit = kitInfo(kitRoot);
  if (!kit.commit) throw new Error(kit.owner ? `git refuses the kit's clone at ${kitRoot} as another account's (it says: dubious ownership): the kit's cache is a clone this account makes. Remove it, then install the kit again.` : `The kit at ${kitRoot} is not a clone git can read: only committed kit content reaches a project.`);
  if (kit.dirty && !allowDirty)
    throw new Error("The kit's clone holds uncommitted changes to its tracked files: only committed kit content reaches a project. Commit them in the kit (or refresh its clone), then plan again.");
  const first = [...boundsRefusals(root, FIRST_READ, bounds).refusals, ...linkRefusals(root, READ_ONLY)];
  if (first.length) return blocked(root, journalFile, first);
  // The project's own packs are read whole: a link anywhere in them, on disk or as git stores one,
  // stops the plan before they are (C30, C46).
  const packs = [...new Set([...linkRefusals(root, entriesUnder(root, LOCAL_PACKS_DIR)), ...storedLinks(root, bounds, LOCAL_PACKS_DIR)])];
  if (packs.length) return blocked(root, journalFile, packs);
  // The kit's own records, read only as git tracks them (C46); a lost lock is named first (C43).
  const records = statusOf(root, RECORDS, icase);
  const fold = (rel) => (icase ? rel.toLowerCase() : rel);
  if ([...records.untracked, ...records.ignored].some((rel) => fold(rel) === fold(LOCK_FILE))) return blocked(root, journalFile, openRefusals(records));
  const lock = readLock(root);
  if (!lock) refuseLostLock(root);
  if (records.untracked.length || records.ignored.length) return blocked(root, journalFile, openRefusals(records));
  const versionNotes = checkVersion(kitRoot, kit, lock);
  const inFile = readAnswers(root);
  const stated = given ?? inFile ?? lock?.inputs ?? null;
  if (stated === null)
    throw new Error(`This project has no answers yet: a first composition takes them from a file (plan <project> --answers <file.json>); ${ANSWERS_FILE} holds them after it.`);
  // A setting an earlier kit knew and this one dropped leaves the answers, and the plan says why.
  const retired = retiredOut(stated);
  const answers = retired.answers;
  if (typeof answers.stack === 'string' && !pathProblem(answers.stack)) {
    const stack = linkRefusals(root, [answers.stack]);
    if (stack.length) return blocked(root, journalFile, stack);
  }
  checkAnswers(kitRoot, root, answers, (lock?.inputs?.packs ?? []).map((p) => p.id));

  // The new version from its commit's own objects: only committed kit content reaches a project,
  // except in the kit's own proofs, which render its working tree.
  const nextDir = allowDirty ? kitRoot : materialize(kitRoot, kit.commit);
  const next = await (await rendererAt(nextDir))({ answers, projectRoot: root, profileText: profileFor(answers, home), withUnproven });
  checkRendering(next);
  const record = readRecord(root, lock);
  // Every path the plan reads or writes from here: the rendering's, the record's, the lock's.
  const touched = [
    'AGENTS.md',
    CLAUDE_SKILLS,
    ...Object.keys(next.files),
    ...Object.keys(next.json ?? {}),
    ...Object.keys(next.sections ?? {}),
    ...Object.keys(next.seeds ?? {}),
    ...(next.folders ?? []),
    ...Object.entries(next.renames ?? {}).flat(),
    ...Object.keys(record.base?.files ?? {}),
    ...Object.keys(record.base?.sections ?? {}),
    ...Object.keys(record.base?.json ?? {}),
    ...Object.keys(lock?.generated ?? {}).map((unit) => unit.replace(/#[a-z]+$/, '')),
    ...Object.keys(lock?.rendered ?? {}).map((unit) => unit.replace(/#[a-z]+$/, '')),
    ...(lock?.deleted ?? []),
    ...(lock?.seeded ?? []),
  ];
  // The private context kept apart (a link, a repository of its own) is never touched (C45).
  const apart = privateContext(root) !== null;
  const later = boundsRefusals(root, apart ? touched.filter((rel) => rel !== '.context' && !rel.startsWith('.context/')) : touched, bounds).refusals;
  if (later.length) return blocked(root, journalFile, later);
  // A file there that git does not track, at a path the plan writes: refused by name before any
  // merge reads it, and the plan holds its refusals alone (C3, C46).
  const open = openRefusals(statusOf(root, writtenPaths(next, record.base, lock), icase));
  if (open.length) return blocked(root, journalFile, open);
  const ctx = context(root, lock, record.base, next, kit);
  ctx.notes.push(...(journal.aside ? [journal.aside] : []), ...versionNotes, ...retired.notes, ...record.notes, ...(next.notes ?? []));

  // The .gitignore as the plan writes it judges the copies of the project's own skills (C22, C40).
  planSections(ctx);
  dropIgnoredCopies(ctx);
  planFiles(ctx);
  planBlock(ctx);
  planSettings(ctx);
  planSeeds(ctx);
  noteUnsourcedSkills(ctx);
  planAnswers(ctx, answers, given, inFile, retired.notes.length > 0);
  noteMemory(ctx, home);
  planRecord(ctx);
  planLock(ctx, { kit, answers, next, withUnproven, dirty: kit.dirty });
  if (ctx.missing.size)
    ctx.notes.push(`The kit's record of its last text (${BASE_FILE}) lacks ${[...ctx.missing].sort().join(', ')}: each part the lock proves the project never edited takes the new text; any other that differs from the new rendering is shown as a conflict, never overwritten.`);
  lineEndings(ctx);

  const changes = changesOf(ctx);
  // The kit's own paths too: on a case-insensitive file system the plan reads one under another case.
  const kitPaths = [...Object.keys(next.files), 'AGENTS.md', ...Object.keys(next.sections ?? {}), ...Object.keys(next.json ?? {})];
  const crossing = new Set();
  const copies = new Set(Object.keys(next.copies ?? {}));
  // The ignore rules as the plan leaves them: the root .gitignore as it writes it, the merge's result.
  const rootText = ctx.final.get('.gitignore') ? (decode(ctx.final.get('.gitignore'))?.text ?? null) : null;
  const refusals = [...ctx.refusals, ...pathRefusals(root, changes, kitPaths, ctx.icase, crossing, rootText, copies)];
  const size = sizeOf(root, ctx);
  refusals.push(...size.refusals);
  ctx.notes.push(...size.notes);
  // Git is asked about the project's own repository only: a path refused for leaving it is left out.
  // A file git tracks with uncommitted changes is refused with its diff shown (C3); one git does
  // not track was refused before it was read.
  const held = statusOf(root, changes.filter((c) => !c.folder && !crossing.has(c.path)).map((c) => c.path), ctx.icase);
  if (held.changed.length) refusals.push(`These files have uncommitted changes, and the plan would write them: ${held.changed.join(', ')}. Commit or stash them first.`);
  refusals.push(...openRefusals(held));

  ctx.notes.push(...newRules(changes, root));
  const p = { root, journalFile, id: planId(changes, ctx.conflicts), changes, conflicts: ctx.conflicts, notes: ctx.notes, refusals, size: size.root, kit: { from: lock?.kit ?? null, to: kit } };
  if (!forApply) Object.assign(p, { diff: unifiedDiff(changes), commits: kitLog(kitRoot, lock?.kit?.commit, kit.commit), releaseNotes: kitNotes(kitRoot, lock, kit), promoted: promoted(kitRoot, root, answers) });
  return p;
}

/**
 * Writes the plan `id` names: recomputes it, and refuses, writing nothing, when it is no longer that
 * plan, when a refusal stands, or when a file it writes holds uncommitted changes. Returns the plan
 * it wrote; its `conflicts` were written with markers into Markdown files, and every other file
 * took the kit's other changes, the project's lines kept where the two conflict.
 */
export async function apply(kitRoot, start, id, options = {}) {
  const p = await plan(kitRoot, start, { ...options, forApply: true });
  if (p.refusals.length) throw new Error(`Nothing was written:\n${p.refusals.map((r) => `- ${r}`).join('\n')}`);
  if (p.id !== id)
    throw new Error(`Nothing was written: the plan changed since it was shown (it is ${p.id} now): the project or the kit changed, the options differ (--answers, --with-unproven, --allow-dirty), or the id was mistyped. Show it again with plan, and apply that one with the same options.`);
  if (p.changes.length && !p.resumed) writeFileSync(p.journalFile, JSON.stringify(journalOf(p)));
  // Each write checks its path again, as it is then: what the plan refused never comes to pass. Its
  // new files wait in the git folder (one a stopped apply left is cleared first).
  const guard = { real: realpathSync.native(p.root), bounds: boundaries(p.root, icaseOf(p.root)), temp: freshTempFolder(p.root) };
  for (const change of p.changes) write(p.root, guard, change);
  rmSync(guard.temp, { recursive: true, force: true });
  // The levels it composed, into the guard's record of them (G14): a failure said, never hidden, and the
  // journal kept until it is recorded, so the next plan and apply finish it.
  let composed = null;
  try {
    composed = JSON.parse(readFileSync(path.join(p.root, '.harness', 'guard.json'), 'utf8'));
  } catch {
    // No composed guard: no record to set.
  }
  if (composed) {
    let recorded;
    try {
      recorded = recordLevels(p.root, composed, undefined, 'levels@apply');
    } catch (error) {
      throw new Error(`The files were written, but the guard's record of the project's levels was not (${error instanceof Error ? error.message : String(error)}): plan and apply again to finish it.`);
    }
    if (recorded === 'narrowed')
      p.notes.push("levels: what this apply composes goes further than the guard's record of them, and his button was not shown for it: only what it narrows was recorded. Apply it in a command of its own, so his button shows.");
  }
  rmSync(p.journalFile, { force: true });
  return p;
}

/** Everything a plan step reads and adds to. */
function context(root, lock, base, next, kit) {
  const ctx = {
    root,
    lock,
    base,
    next,
    labels: { ours: 'project', base: `kit ${named(lock?.kit)} (previous)`, theirs: `kit ${named(kit)} (new)` },
    icase: icaseOf(root),
    final: new Map(),
    created: new Set(),
    folders: [],
    generated: {},
    rendered: {},
    deleted: new Set(),
    seeded: new Set(),
    missing: new Set(),
    conflicts: [],
    notes: [],
    refusals: [],
  };
  ctx.read = (rel) => {
    const bytes = readBytes(root, rel);
    if (bytes === null) return null;
    const d = decode(bytes);
    if (d === null) throw new Error(`${rel} is not UTF-8 text: the kit never rewrites what it cannot read back unchanged; nothing was written.`);
    return d;
  };
  // One write per path: a rendering that names a path twice would have one part undo the other.
  ctx.write = (rel, bytes, d = null) => {
    if (ctx.final.has(rel)) throw new Error(`The plan would write ${rel} twice: the kit's rendering names it as two of its parts. Nothing was written; the kit needs a fix.`);
    ctx.final.set(rel, bytes);
    if (d === null && bytes !== null && readBytes(root, rel) === null) ctx.created.add(rel);
    if (d?.mixed && bytes !== null) ctx.notes.push(`${rel} mixes line endings: it is written back with ${d.eol === '\r\n' ? 'CRLF' : 'LF'}, its larger share.`);
  };
  ctx.conflict = (rel, text) => ctx.conflicts.push({ path: rel, text });
  return ctx;
}

/**
 * Refuses a kit clone older than the version the project holds, which would take the project back;
 * notes a clone that lacks that version but is newer, or stands on another line of the kit's
 * history. Returns the notes.
 */
function checkVersion(kitRoot, kit, lock) {
  const was = lock?.kit;
  if (!was?.commit || was.commit === kit.commit || was.dirty === true) return [];
  const older = () => {
    throw new Error(`The kit's clone (${named(kit)}) is older than the version this project holds (${named(was)}): refresh the kit (the entry skill's first step), then plan again. Nothing was written.`);
  };
  if (hasCommit(kitRoot, was.commit)) {
    if (isAncestor(kitRoot, kit.commit, was.commit)) older();
    if (isAncestor(kitRoot, was.commit, kit.commit)) return [];
    return [`The kit's clone (${named(kit)}) and the version this project holds (${named(was)}) stand on two lines of the kit's history: the plan goes on from the clone's.`];
  }
  if (was.date && kit.date && Date.parse(kit.date) < Date.parse(was.date)) older();
  return [`The kit's clone lacks the version this project holds (${named(was)}); its own (${named(kit)}) is ${was.date && kit.date ? 'newer' : 'of an order git cannot tell'}, so the plan goes on: the project keeps the kit's text it last wrote (${BASE_FILE}), so no older version is needed.`];
}

/**
 * Refuses a rendering that would write outside the project, or into `.git`, a path holding "#",
 * which the kit's record keeps for naming a part of a file (`AGENTS.md#block`), and renames that do
 * not map each old path to one new path of another name: the kit's content is checked like the
 * project's.
 */
function checkRendering(r) {
  const paths = [...Object.keys(r.files), ...Object.keys(r.json ?? {}), ...Object.keys(r.sections ?? {}), ...Object.keys(r.seeds ?? {}), ...(r.folders ?? []), ...Object.entries(r.renames ?? {}).flat()];
  for (const rel of paths) {
    const problem = pathProblem(rel.replace(/\/$/, ''));
    if (problem) throw new Error(`The kit would write "${rel}", which ${problem}; nothing was written.`);
    if (rel.includes('#')) throw new Error(`The kit would write "${rel}", whose name holds "#", which the kit's record of its text keeps for a part of a file (AGENTS.md#block); nothing was written.`);
  }
  const renames = Object.entries(r.renames ?? {});
  const targets = renames.map(([, to]) => to.toLowerCase());
  const twice = targets.find((to, i) => targets.indexOf(to) !== i);
  if (twice) throw new Error(`The kit's renames move two files to ${renames.find(([, to]) => to.toLowerCase() === twice)[1]}: a rename maps one old path to one new path. Nothing was written; the kit needs a fix.`);
  for (const [from, to] of renames)
    if (from !== to && from.toLowerCase() === to.toLowerCase())
      throw new Error(`The kit's renames move ${from} to ${to}, its own name in another letter case, which a case-insensitive file system holds as one file. Nothing was written; the kit needs a fix.`);
}

/** The hash the lock recorded for a part the kit rendered last time, or null. */
const recorded = (lock, unit) => lock?.rendered?.[unit] ?? lock?.generated?.[unit] ?? null;

/** A part's hash as the lock keeps it: text by its lines, the kit's JSON keys by their value. */
const partHash = (unit, value) => (unit.endsWith('#json') ? sha256(canonical(value)) : sha256(value));

/**
 * The kit's record of its last text, the base of the merges: each part of `.harness/base.json` whose
 * text hashes to what the lock recorded the kit rendered (any other counts as missing, with a note).
 * No lock (a first composition): no base. A record that is not the kit's shape is refused by name.
 */
function readRecord(root, lock) {
  const base = { files: {}, block: null, sections: {}, json: {} };
  if (!lock) return { base: null, notes: [] };
  if (!existsSync(at(root, BASE_FILE))) return { base, notes: [`${BASE_FILE}, the kit's record of its last text, is missing: the plan writes it again.`] };
  const data = readJsonFile(at(root, BASE_FILE), BASE_FILE);
  if (!isObject(data) || !isObject(data.parts)) throw new Error(`${BASE_FILE} is not the kit's record of its text (an object with "parts"); nothing was written.`);
  const lines = (v) => Array.isArray(v) && v.every((l) => typeof l === 'string');
  const unmatched = [];
  for (const [unit, value] of Object.entries(data.parts)) {
    const kind = /#(block|section|json)$/.exec(unit)?.[1] ?? 'file';
    const rel = kind === 'file' ? unit : unit.slice(0, unit.lastIndexOf('#'));
    const problem = pathProblem(rel);
    if (problem) throw new Error(`${BASE_FILE} names "${unit}", which ${problem}; nothing was written.`);
    const fits = kind === 'json' ? isObject(value) : kind === 'section' ? isObject(value) && typeof value.begin === 'string' && typeof value.end === 'string' && lines(value.lines) : lines(value);
    if (!fits) throw new Error(`${BASE_FILE}: the part "${unit}" is not in the kit's shape; nothing was written.`);
    const text = kind === 'json' ? value : (kind === 'section' ? value.lines : value).join('\n');
    if (recorded(lock, unit) !== partHash(unit, text)) {
      unmatched.push(unit);
      continue;
    }
    if (kind === 'file') base.files[rel] = text;
    else if (kind === 'block') base.block = text;
    else if (kind === 'section') base.sections[rel] = { begin: value.begin, end: value.end, text };
    else base.json[rel] = value;
  }
  const notes = unmatched.length
    ? [`${BASE_FILE}: the record of ${unmatched.sort().join(', ')} does not match what the lock says the kit wrote, so it counts as missing.`]
    : [];
  return { base, notes };
}

/**
 * One part merged: the project's text, the kit's record of its last text and the new one. With the
 * record, three ways. Without it, a part the lock proves the project never edited takes the new
 * text, and any other is shown as a conflict wherever the two texts differ.
 */
function mergePart(ctx, unit, file, ours, baseText, theirs) {
  if (ours === theirs) return { text: ours, kept: ours, conflicts: 0 };
  if (baseText !== null) return mergeText(ours, baseText, theirs, ctx.labels);
  if (ctx.lock) ctx.missing.add(file);
  const was = recorded(ctx.lock, unit);
  if (was && sha256(ours) === was) return { text: theirs, kept: theirs, conflicts: 0 };
  // The kit changed nothing there since it last wrote it: the project's text stands, no conflict.
  if (was && sha256(theirs) === was) return { text: ours, kept: ours, conflicts: 0 };
  return twoWay(ours, theirs, ctx.labels);
}

/** The hashes the lock keeps for a part: what the kit wrote, and its own rendering when that differs. */
function record(ctx, unit, written, theirs) {
  ctx.generated[unit] = sha256(written);
  if (sha256(theirs) !== ctx.generated[unit]) ctx.rendered[unit] = sha256(theirs);
}

/** Old path → new path for each file the kit renamed (following a chain of renames) that the record held. */
function movesOf(renames, B, N) {
  const out = {};
  for (const from of Object.keys(B)) {
    let to = from;
    const seen = new Set();
    while (Object.hasOwn(renames, to) && !seen.has(to)) {
      seen.add(to);
      to = renames[to];
    }
    if (to !== from && Object.hasOwn(N, to) && !Object.hasOwn(N, from)) out[from] = to;
  }
  return out;
}

/** The files the kit owns whole: added, merged, moved, removed, or left as the project decided. */
function planFiles(ctx) {
  const B = ctx.base?.files ?? {};
  const N = ctx.next.files;
  const wrote = Object.keys(ctx.lock?.generated ?? {}).filter((p) => p !== BLOCK_KEY && p !== BASE_FILE);
  const moves = movesOf(ctx.next.renames ?? {}, B, N);
  const pairs = Object.entries(moves).map(([from, to]) => ({ from, to }));
  const paired = new Set(pairs.flatMap((p) => [p.from, p.to]));
  for (const p of [...new Set([...Object.keys(B), ...Object.keys(N), ...wrote, ...(ctx.lock?.deleted ?? [])])].sort()) if (!paired.has(p)) pairs.push({ from: p, to: p });
  for (const { from, to } of pairs) {
    if (from === to) planFile(ctx, to, B[to] ?? null, N[to] ?? null);
    else planMove(ctx, from, to, B[from], N[to]);
  }
}

/** One file the kit owns, at the same path in both versions. */
function planFile(ctx, rel, baseText, theirs) {
  const cur = ctx.read(rel);
  if (theirs === null) return planRemoval(ctx, rel, cur, baseText);
  const known = baseText !== null || Object.hasOwn(ctx.lock?.generated ?? {}, rel) || (ctx.lock?.deleted ?? []).includes(rel);
  const source = ctx.next.copies?.[rel];
  if (source) return planCopy(ctx, rel, cur, theirs, source);
  if (cur === null && known && !machinery(rel, ctx.next.own)) {
    // Deleted by the project: it stays deleted, remembered in the lock and the record (C14).
    ctx.notes.push(`${rel}: the project deleted it, so it stays deleted${baseText !== null && baseText !== theirs ? ' (the kit changed it since)' : ''}.`);
    ctx.deleted.add(rel);
    ctx.rendered[rel] = sha256(theirs);
    return;
  }
  if (cur === null) {
    // New, or the kit's machinery deleted: the fence and the checks are not switched off by deleting them.
    if (known) ctx.notes.push(`${rel}: deleted in the project; the plan puts it back, since the kit's machinery in ${MACHINERY} holds the agents' fence and the project's checks.`);
    ctx.write(rel, encode(theirs));
    record(ctx, rel, theirs, theirs);
    return;
  }
  // The kit's own folder: C20 (a file the kit did not write is the project's) gives way to C39 there.
  if (machinery(rel, ctx.next.own)) return planMachinery(ctx, rel, cur, baseText, theirs, known);
  const own = !known;
  const m = own ? twoWay(cur.text, theirs, ctx.labels) : mergePart(ctx, rel, rel, cur.text, baseText, theirs);
  if (m.conflicts && !marks(rel, m, cur.text, theirs)) {
    ctx.conflict(rel, keptOut(own ? `${rel}, the project's own file at a path the kit writes` : rel, m, rel));
    if (m.kept !== cur.text) ctx.write(rel, encode(m.kept, cur), cur);
    record(ctx, rel, m.kept, theirs);
    return;
  }
  if (m.conflicts && own) ctx.conflict(rel, `${rel} is the project's own, at a path the kit writes: where its text and the kit's differ, they are shown as a conflict, for his decision.`);
  else if (m.conflicts) ctx.conflict(rel, `${rel}: ${m.conflicts} conflict(s) between the project's edits and the kit's.`);
  // A text resolved to the kit's own is no edit to name (C8): the apply records it in silence.
  else if (Object.hasOwn(ctx.lock?.generated ?? {}, rel) && sha256(cur.text) !== ctx.lock.generated[rel] && cur.text !== theirs)
    ctx.notes.push(`${rel}: edited since the kit last wrote it; the edit is kept, and this apply records it.`);
  if (m.text !== cur.text) ctx.write(rel, encode(m.text, cur), cur);
  record(ctx, rel, m.text, theirs);
}

/**
 * A file of the kit's machinery in `.harness/` (the guard and its settings, the scripts the hooks
 * run, the check, the task runner, the enforcers, the review checklist): the kit's alone, never
 * merged (C39). An edit there switches the agents' fence or the project's checks off where no one
 * looks, so the plan writes the kit's text back, shown in the diff, and names the edit in a note. A
 * file the kit did not write at such a path (an older kit's, before its record) takes the kit's text
 * the same way, named: the project's copy stays in git's history, and an untracked one stops the
 * plan (C3).
 */
function planMachinery(ctx, rel, cur, baseText, theirs, known) {
  if (cur.text !== theirs) {
    const was = ctx.lock?.generated?.[rel];
    if (!known) ctx.notes.push(machineryNote(rel, 'holds a file the kit did not write', 'there'));
    else if (was ? sha256(cur.text) !== was : cur.text !== baseText) ctx.notes.push(machineryNote(rel, 'edited in the project'));
    ctx.write(rel, encode(theirs, cur), cur);
  }
  record(ctx, rel, theirs, theirs);
}

const machineryNote = (rel, what, where = 'back') =>
  `${rel}: ${what}. The kit's machinery in ${MACHINERY} is the kit's alone (the agents' fence, the project's checks) and never merged, so the plan puts the kit's text ${where}, as the diff shows; what the project's text was for belongs in its own files${ownable(rel) ? `; or, on his word, the script becomes the project's own (node .harness/choices.mjs own ${rel} "why"), and an update merges into it` : ''}.`;

/**
 * Claude Code's copy of one of the project's own skills: written from its source and never merged.
 * The copy the kit last wrote takes the source's new text; an edit made in the copy is refused, to
 * be made in the source (C22).
 */
function planCopy(ctx, rel, cur, theirs, source) {
  if (cur !== null && cur.text !== theirs) {
    if (sha256(cur.text) !== ctx.lock?.generated?.[rel]) {
      ctx.refusals.push(`${rel}, Claude Code's copy of a project skill, differs from its source and from what the kit last wrote there: the copy is never merged. Make the edit in its source, ${source}; the next apply writes the copy from it.`);
      return;
    }
  }
  if (cur === null || cur.text !== theirs) ctx.write(rel, cur === null ? encode(theirs) : encode(theirs, cur), cur);
  record(ctx, rel, theirs, theirs);
}

/** A file the kit renamed: the project's copy, with its edits, merged and moved to the new path. */
function planMove(ctx, from, to, baseText, theirs) {
  const old = ctx.read(from);
  const now = ctx.read(to);
  if (old !== null && now !== null) {
    // Both paths hold a file: the old one as a file the kit no longer writes, the new one as its own.
    planRemoval(ctx, from, old, baseText);
    return planFile(ctx, to, null, theirs);
  }
  const ours = old ?? now;
  if (ours === null) {
    ctx.notes.push(`${from}: the project deleted it, so it stays deleted (the kit moved it to ${to}).`);
    ctx.deleted.add(to);
    ctx.rendered[to] = sha256(theirs);
    return;
  }
  // The kit's machinery moves as the kit's text (C39); any other file with the project's edits.
  const mine = machinery(to, ctx.next.own);
  let text = theirs;
  if (mine) {
    const was = ctx.lock?.generated?.[from];
    if (ours.text !== theirs && (was ? sha256(ours.text) !== was : ours.text !== baseText)) ctx.notes.push(machineryNote(to, 'edited in the project'));
  } else {
    const m = mergePart(ctx, from, from, ours.text, baseText, theirs);
    const marked = marks(to, m, ours.text, theirs);
    text = m.conflicts && !marked ? m.kept : m.text;
    if (m.conflicts && !marked) ctx.conflict(to, keptOut(to, m, to));
    else if (m.conflicts) ctx.conflict(to, `${to}: ${m.conflicts} conflict(s) between the project's edits and the kit's.`);
  }
  if (old !== null) {
    ctx.write(from, null);
    ctx.notes.push(`${from} -> ${to}: moved by the kit${!mine && ours.text !== baseText ? ", with the project's edits" : ''}.`);
  }
  if (text !== now?.text) ctx.write(to, encode(text, ours), ours);
  record(ctx, to, text, theirs);
}

/**
 * A file the kit no longer writes: removed only when the kit's record of its last text holds it and
 * the project's text is that text; kept otherwise, for his word. A path the lock alone names is
 * never removed (C31).
 */
function planRemoval(ctx, rel, cur, baseText) {
  if (cur === null) return;
  // An older kit's pointer where a skill's one source now lives: its own note says what to do.
  if (cur.text.includes(OLD_POINTER)) return;
  if (baseText !== null && cur.text === baseText) {
    ctx.write(rel, null);
    ctx.notes.push(`${rel}: removed, since the kit no longer writes it.`);
  } else if (baseText === null)
    ctx.notes.push(`${rel}: the kit no longer writes it, and its record of its last text does not hold it, so it stays as it is (only the lock names it): keep it as the project's own, or delete it, on his word.`);
  else ctx.notes.push(`${rel}: the kit no longer writes it, but the project edited it, so it stays: keep it as the project's own, or delete it, on his word.`);
}

/** A part of a file appended at its end, the project's text kept byte for byte. */
function appended(d, part) {
  const body = d.raw.replace(/^﻿/, '');
  const gap = !body ? '' : !body.endsWith('\n') ? d.eol + d.eol : /\n\r?\n$/.test(body) ? '' : d.eol;
  return d.raw + gap + withEol(part, d.eol);
}

/** The line ending a part of a file uses: its own larger share, else the file's. */
function eolOf(part, d) {
  const crlf = part.split('\r\n').length - 1;
  const lf = part.split('\n').length - 1 - crlf;
  return crlf || lf ? (crlf > lf ? '\r\n' : '\n') : d.eol;
}

/**
 * A marked part of a file merged in place: only its bytes change; the project's text around it
 * stays byte for byte. Returns the new raw text and the merge.
 */
function mergeMarked(ctx, unit, file, d, found, baseText, theirs) {
  const raw = found.text.replaceAll('\r\n', '\n');
  const open = !raw.endsWith('\n');
  const m = mergePart(ctx, unit, file, open ? raw + '\n' : raw, baseText, theirs);
  // Markers only where people read the file; anywhere else, the merge a program can read (C8).
  const merged = markable(file) ? m.text : m.kept;
  const text = open && merged.endsWith('\n') ? merged.slice(0, -1) : merged;
  return { raw: d.raw.slice(0, found.start) + withEol(text, eolOf(found.text, d)) + d.raw.slice(found.stop), text, m };
}

/** The kit's block in `AGENTS.md`: created, added at the end, or merged; the rest is the project's. */
function planBlock(ctx) {
  const theirs = ctx.next.block;
  const cur = ctx.read('AGENTS.md');
  let raw;
  if (cur === null) raw = `# ${path.basename(ctx.root)}\n\n${theirs}`;
  else {
    const found = findMarked(cur.raw, (l) => l.startsWith(BLOCK_BEGIN), (l) => l === END, 'AGENTS.md');
    if (!found) {
      raw = appended(cur, theirs);
      ctx.notes.push("AGENTS.md: the kit's block is added at its end; the project's text above it stays as it is.");
    } else {
      const merged = mergeMarked(ctx, BLOCK_KEY, 'AGENTS.md', cur, found, ctx.base?.block ?? null, theirs);
      const was = ctx.lock?.generated?.[BLOCK_KEY];
      if (merged.m.conflicts) ctx.conflict('AGENTS.md', `AGENTS.md: ${merged.m.conflicts} conflict(s) inside the kit's block, between the project's edits and the kit's.`);
      else if (was && sha256(blockOf(cur.raw)) !== was && sha256(blockOf(cur.raw)) !== sha256(theirs))
        ctx.notes.push("AGENTS.md: the kit's block was edited since the kit last wrote it; the edit is kept, and this apply records it.");
      raw = merged.raw;
    }
  }
  if (cur === null || raw !== cur.raw) ctx.write('AGENTS.md', Buffer.from(raw, 'utf8'));
  record(ctx, BLOCK_KEY, blockOf(raw), theirs);
}

/** The kit's block of an `AGENTS.md`, markers included, as the project's check hashes it. */
function blockOf(raw) {
  // By whole lines, as the plan finds the block and as the check does (C24): a marker's text inside
  // a line (an answer quoting it) is no marker.
  const found = findMarked(normalize(raw), (l) => l.startsWith(BLOCK_BEGIN), (l) => l === END, 'AGENTS.md');
  if (!found) return '';
  return found.text.endsWith('\n') ? found.text : `${found.text}\n`;
}

/** The kit's marked sections of the project's own files (`.gitignore`, `.codex/config.toml`). */
function planSections(ctx) {
  const files = new Set([...Object.keys(ctx.next.sections ?? {}), ...Object.keys(ctx.base?.sections ?? {})]);
  for (const file of [...files].sort()) {
    const theirs = ctx.next.sections?.[file] ?? null;
    const before = ctx.base?.sections?.[file] ?? null;
    const unit = `${file}#section`;
    // Nothing of the kit's there: a file git does not track is not read (C46).
    if (!theirs && !before && !isTracked(ctx.root, file)) continue;
    const cur = ctx.read(file);
    if (theirs) ctx.rendered[unit] = sha256(theirs.text);
    if (cur === null) {
      if (theirs) ctx.write(file, encode(theirs.text));
      continue;
    }
    // Found by the kit's marker lines whatever their wording, in this version or an older one (C44).
    const found = findSection(cur.raw, file);
    if (!found) {
      if (!theirs) continue;
      ctx.write(file, Buffer.from(appended(cur, theirs.text), 'utf8'));
      ctx.notes.push(`${file}: the kit's section is added at its end; the project's own lines stay as they are.`);
      continue;
    }
    if (!theirs) {
      if (before && normalize(found.text) === before.text) {
        const head = cur.raw.slice(0, found.start);
        const gap = head.endsWith(cur.eol + cur.eol) ? cur.eol.length : 0;
        ctx.write(file, Buffer.from(head.slice(0, head.length - gap) + cur.raw.slice(found.stop), 'utf8'));
        ctx.notes.push(`${file}: the kit's section is taken out; the project's own lines stay.`);
      } else ctx.notes.push(`${file}: the kit no longer keeps its section there, but the project edited it (or the kit's record lacks it), so it stays, for his word.`);
      continue;
    }
    if (before === null && ctx.lock) {
      sectionAnew(ctx, file, cur, found, theirs.text);
      continue;
    }
    const merged = mergeMarked(ctx, unit, file, cur, found, before?.text ?? null, theirs.text);
    if (merged.m.conflicts && !markable(file)) ctx.conflict(file, keptOut(`${file}, the kit's section`, merged.m));
    else if (merged.m.conflicts) ctx.conflict(file, `${file}: ${merged.m.conflicts} conflict(s) inside the kit's section.`);
    if (merged.raw !== cur.raw) ctx.write(file, Buffer.from(merged.raw, 'utf8'));
  }
}

/**
 * A kit section the record lacks (C17): it takes the kit's new text, never a guess of a merge. In
 * `.gitignore`, each pattern of the old section the new one lacks moves into the project's own
 * lines just above it, and each `!` line it lacks is dropped (it would let back into git what the
 * section keeps out), each named. `.codex/config.toml`'s section mirrors `.mcp.json`: the kit's text.
 */
function sectionAnew(ctx, file, cur, found, theirs) {
  const now = new Set(theirs.split('\n'));
  const moved = [];
  const dropped = [];
  for (const line of normalize(found.text).split('\n')) {
    const l = line.trim();
    if (file !== '.gitignore' || !l || now.has(line) || l.startsWith('#')) continue;
    (l.startsWith('!') ? dropped : moved).push(line);
  }
  const lifted = moved.length ? moved.join(cur.eol) + cur.eol : '';
  const raw = cur.raw.slice(0, found.start) + lifted + withEol(theirs, eolOf(found.text, cur)) + cur.raw.slice(found.stop);
  if (raw === cur.raw) return;
  ctx.write(file, Buffer.from(raw, 'utf8'));
  ctx.notes.push(`${file}: the kit's record of its last text lacks its section there, so the section takes the kit's new text${file === '.gitignore' ? '' : ' (the mirror of .mcp.json)'}.`);
  if (moved.length)
    ctx.notes.push(`${file}: ${moved.join(', ')}, in the old section and not in the new, ${moved.length > 1 ? 'move' : 'moves'} into the project's own lines above it.`);
  if (dropped.length)
    ctx.notes.push(`${file}: ${dropped.join(', ')}, in the old section and not in the new, ${dropped.length > 1 ? 'are' : 'is'} dropped: a "!" line there would let back into git what the kit's section keeps out.`);
}

/** The kit's keys in each agent's JSON settings, merged by key into the project's own. */
function planSettings(ctx) {
  const files = new Set([...Object.keys(ctx.next.json ?? {}), ...Object.keys(ctx.base?.json ?? {})]);
  for (const file of [...files].sort()) {
    const theirs = ctx.next.json?.[file] ?? {};
    const unit = `${file}#json`;
    const some = Object.keys(theirs).length > 0;
    // Nothing of the kit's there: a file git does not track is not read (C46).
    if (!some && ctx.base?.json?.[file] === undefined && !recorded(ctx.lock, unit) && !isTracked(ctx.root, file)) continue;
    const cur = ctx.read(file);
    if (some) ctx.rendered[unit] = sha256(canonical(theirs));
    if (cur === null) {
      if (some) ctx.write(file, encode(jsonText(theirs)));
      continue;
    }
    if (!cur.text.trim()) throw new Error(`${file} is empty, which is not JSON: write {} in it, or delete it; nothing was written.`);
    let ours;
    try {
      ours = JSON.parse(cur.text);
    } catch (error) {
      throw new Error(`${file} is not strict JSON (${error.message}): the kit merges JSON without comments or trailing commas; nothing was written.`);
    }
    if (!isObject(ours)) throw new Error(`${file} is not a JSON object; nothing was written.`);
    const before = ctx.base?.json?.[file];
    if (before === undefined && ctx.lock && recorded(ctx.lock, unit)) ctx.missing.add(file);
    const r = mergeJson(ours, before, theirs);
    const show = (v) => (v === undefined ? 'nothing' : JSON.stringify(v));
    for (const c of r.conflicts)
      ctx.conflict(file, `${file}, at ${c.at}: the project holds ${show(c.ours)}; the kit held ${show(c.base)} and now holds ${show(c.theirs)}. The project's value is kept, and the kit's is not taken (to take it, change the value by hand, then plan again).`);
    for (const where of r.restored) ctx.notes.push(`${file}: the kit's hook entry ${where} was taken out of it; the plan puts it back (the agents' fence is not switched off by deleting it).`);
    if (canonical(r.value) !== canonical(ours)) ctx.write(file, encode(jsonText(r.value, cur.text), cur), cur);
  }
}

/**
 * The project's starter files and the private context's folders. A committed starter file
 * (`.worktreeinclude`) is written once, so his choice to delete it holds (the lock remembers it);
 * `CLAUDE.md` whenever it is absent (C18); the private context's, which no clone shares, wherever
 * missing.
 */
function planSeeds(ctx) {
  const once = new Set(ctx.lock?.seeded ?? []);
  // The private context is the developer's: kept as a link, or as a repository of its own, it gets
  // nothing from the kit, and the plan says so (C45).
  const theirsAlone = privateContext(ctx.root);
  let skipped = 0;
  for (const [rel, text] of Object.entries(ctx.next.seeds ?? {})) {
    if (theirsAlone && rel.startsWith('.context/')) {
      if (!existsSync(at(ctx.root, rel))) skipped++;
      continue;
    }
    const there = existsSync(at(ctx.root, rel));
    if (writtenOnce(rel)) {
      if (there || once.has(rel)) {
        ctx.seeded.add(rel);
        if (!there) ctx.notes.push(`${rel}: a starter file the kit writes once; the project deleted it, so it stays deleted.`);
        continue;
      }
      ctx.seeded.add(rel);
    } else if (there) continue;
    ctx.write(rel, encode(text));
  }
  for (const folder of ctx.next.folders ?? []) {
    if (existsSync(at(ctx.root, folder))) continue;
    if (theirsAlone && folder.startsWith('.context/')) skipped++;
    else ctx.folders.push(folder);
  }
  if (skipped)
    ctx.notes.push(`.context is ${theirsAlone}: the private context is the developer's, so the kit writes nothing in it (${skipped} of its starter folders and files are missing there, and stay missing).`);
  // CLAUDE.md is the project's once it is there: read for a note only, never refused (C18), and
  // only as git tracks it (C46): one not added yet is named, one its rules ignore left alone.
  const claudeThere = !ctx.final.get('CLAUDE.md') && readBytes(ctx.root, 'CLAUDE.md', { size: true }) !== null;
  const claudeTracked = claudeThere && isTracked(ctx.root, 'CLAUDE.md');
  if (claudeThere && !claudeTracked && git(['-C', ctx.root, 'check-ignore', '-q', '--', 'CLAUDE.md']).status !== 0)
    ctx.notes.push('CLAUDE.md is not tracked by git, so the kit does not read it: add it to git, and the next plan checks that it imports the rule book (a line "@AGENTS.md").');
  const bytes = claudeTracked ? readBytes(ctx.root, 'CLAUDE.md') : null;
  const claude = bytes === null ? null : decode(bytes);
  if (bytes !== null && claude === null)
    ctx.notes.push('CLAUDE.md is not UTF-8 text (an editor or a shell may have saved it as UTF-16): the kit cannot tell whether it imports the rule book, and Claude Code may not read it. Save it as UTF-8, with a line "@AGENTS.md".');
  else if (claude && !claude.text.split('\n').some((l) => l.trim() === '@AGENTS.md'))
    ctx.notes.push('CLAUDE.md does not import the rule book (a line "@AGENTS.md"), and the kit never changes it: add the line, or Claude Code will not read AGENTS.md.');
}

/** A skill of the project found only in Claude Code's folder: named, to be moved to its one source (C22). */
function noteUnsourcedSkills(ctx) {
  const dir = at(ctx.root, CLAUDE_SKILLS);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) return;
  const known = [...Object.keys(ctx.next.files), ...Object.keys(ctx.lock?.generated ?? {}), ...Object.keys(ctx.base?.files ?? {})];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => byPath(a.name, b.name))) {
    if (!entry.isDirectory() || KIT_SKILLS.includes(entry.name) || !existsSync(path.join(dir, entry.name, 'SKILL.md'))) continue;
    if (known.some((rel) => rel.startsWith(`${CLAUDE_SKILLS}/${entry.name}/`))) continue;
    // An older kit's pointer stands at its source: the pointer's note names the move.
    const pointer = at(ctx.root, `.agents/skills/${entry.name}/SKILL.md`);
    if (existsSync(pointer) && isTracked(ctx.root, `.agents/skills/${entry.name}/SKILL.md`) && readFileSync(pointer, 'utf8').includes(OLD_POINTER)) continue;
    ctx.notes.push(`${CLAUDE_SKILLS}/${entry.name}/ is a skill with no source in .agents/skills/${entry.name}/: move it there, its one source for every agent; the next apply then writes Claude Code's copy from it.`);
  }
}

/**
 * What Claude Code's auto memory being switched off leaves behind (R4): where this plan first writes it off (the kit's
 * record never held the key, nor the project's settings) and the project's memory folder holds files, a note that
 * counts them and says where what is true belongs. A project that took the key out, or set it back, hears nothing.
 */
function noteMemory(ctx, home) {
  const file = '.claude/settings.json';
  if (ctx.next.json?.[file]?.autoMemoryEnabled !== false) return;
  if (Object.hasOwn(ctx.base?.json?.[file] ?? {}, 'autoMemoryEnabled')) return;
  try {
    const cur = ctx.read(file);
    if (cur?.text && Object.hasOwn(JSON.parse(cur.text), 'autoMemoryEnabled')) return;
  } catch {
    // Not JSON: the plan says so on its own.
  }
  const dir = path.join(claudeProjectDir(ctx.root, home ?? undefined), 'memory');
  let count = 0;
  try {
    count = readdirSync(dir).filter((name) => statSync(path.join(dir, name)).isFile()).length;
  } catch {
    return;
  }
  if (count)
    ctx.notes.push(`${file}: Claude Code's auto memory is off in this project from this apply (autoMemoryEnabled: false), so it no longer reads its memory folder here, ${dir}, which holds ${count} file${count === 1 ? '' : 's'}: move what is still true into the project's records (AGENTS.md's own part, its docs, the private context), where every agent reads it. Setting it back is the project's to do.`);
}

/**
 * The answers without the settings this kit dropped (`lib/settings.mjs`, RETIRED), and a note for each: the
 * answers file is written again without them.
 */
function retiredOut(held) {
  const { settings, dropped } = withoutRetired(held?.settings);
  if (!dropped.length) return { answers: held, notes: [] };
  const notes = dropped.map((why) => `${ANSWERS_FILE}: ${why}; the setting leaves the answers.`);
  if (held.settings.discussionMode === true) {
    // Codex hears his number only where it leads; there its hook moves up into the trial's place.
    const codex = agentId(held.settings.agents?.lead ?? 'Claude Code') === 'codex';
    notes.push(
      `discussionMode was on: its hook entries in the agents' settings and .harness/mode.mjs leave the project with this apply, and a mode file left in the private context stops nothing.${codex ? " On Codex, the hook that hears his number moves up into the trial's place, so Codex asks him to trust it again (/hooks)." : ''}`,
    );
  }
  return { answers: { ...held, settings }, notes };
}

/** The answers file: written from the answers given, or again from the lock's when it was deleted, or without a setting this kit dropped. */
function planAnswers(ctx, answers, given, inFile, retired = false) {
  if (given === null && inFile !== null && !retired) return;
  const cur = ctx.read(ANSWERS_FILE);
  const text = jsonText(answers, cur?.text ?? null);
  if (cur?.text === text) return;
  ctx.write(ANSWERS_FILE, encode(text, cur ?? NEW_FILE), cur);
  // Written again without a dropped setting: its own note says so.
  if (given !== null || inFile !== null) return;
  ctx.notes.push(
    ctx.lock?.harness === 1
      ? `${ANSWERS_FILE}: the answers move out of the lock (format 1) into a file of their own, the project's from now on (change one with answer . <key> <value>).`
      : `${ANSWERS_FILE} is missing: the plan writes it again from the answers last applied (the lock's).`,
  );
}

/**
 * The kit's record of its own text, every part of the new rendering as the kit renders it (a file
 * the project deleted included, while the kit still generates it): the base of the next update's
 * merges. Each line on its own line, so a change shows as itself. The lock keeps each part's hash.
 */
function planRecord(ctx) {
  const parts = {};
  for (const [rel, text] of Object.entries(ctx.next.files)) parts[rel] = text.split('\n');
  parts[BLOCK_KEY] = ctx.next.block.split('\n');
  for (const [file, s] of Object.entries(ctx.next.sections ?? {})) if (s) parts[`${file}#section`] = { begin: s.begin, end: s.end, lines: s.text.split('\n') };
  for (const [file, value] of Object.entries(ctx.next.json ?? {})) if (Object.keys(value).length) parts[`${file}#json`] = value;
  const sorted = Object.fromEntries(Object.entries(parts).sort(([a], [b]) => byPath(a, b)));
  for (const [unit, value] of Object.entries(sorted)) {
    if (Object.hasOwn(ctx.rendered, unit) || Object.hasOwn(ctx.generated, unit)) continue;
    ctx.rendered[unit] = partHash(unit, unit.endsWith('#json') ? value : (Array.isArray(value) ? value : value.lines).join('\n'));
  }
  const text = JSON.stringify({ why: BASE_WHY, parts: sorted }, null, 2) + '\n';
  const cur = ctx.read(BASE_FILE);
  if (cur?.text !== text) ctx.write(BASE_FILE, encode(text, cur ?? NEW_FILE), cur);
  ctx.generated[BASE_FILE] = sha256(text);
}

/** The lock, written last: the kit version, the answers rendered, and the hashes of what the kit wrote. */
function planLock(ctx, { kit, answers, next, withUnproven, dirty }) {
  const sorted = (map) => Object.fromEntries(Object.entries(map).sort(([a], [b]) => byPath(a, b)));
  const lock = {
    harness: LOCK_FORMAT,
    kit: { origin: kit.origin ?? null, commit: kit.commit, date: kit.date ?? null, version: kit.version ?? null, channel: kit.channel ?? null, ...(dirty ? { dirty: true } : {}) },
    inputs: answers,
    adapters: next.adapters ?? [],
    ...(next.codexMcp ? { codexMcp: true } : {}),
    ...(withUnproven ? { withUnproven: true } : {}),
    // What the setup recorded (`lib/setup.mjs`) stays: it names the wires the project's checks hold.
    ...(ctx.lock?.setup ? { setup: ctx.lock.setup } : {}),
    generated: sorted(ctx.generated),
    ...(Object.keys(ctx.rendered).length ? { rendered: sorted(ctx.rendered) } : {}),
    ...(ctx.deleted.size ? { deleted: [...ctx.deleted].sort() } : {}),
    ...(ctx.seeded.size ? { seeded: [...ctx.seeded].sort() } : {}),
  };
  const cur = ctx.read(LOCK_FILE);
  // One writer for the lock, the setup's too (`lockText`): the same keys in the same order.
  const text = lockText(lock);
  if (cur?.text !== text) ctx.write(LOCK_FILE, encode(text, cur ?? NEW_FILE), cur);
}

/**
 * The line endings each file the kit creates gets: the ones git would check it out with, so `git add`
 * takes it as it is (`core.safecrlf` refuses an LF file that `core.autocrlf` would turn into CRLF).
 * The project's `.gitattributes` first (`eol`, `text`), then `core.autocrlf`, then `core.eol`.
 */
function lineEndings(ctx) {
  const paths = [...ctx.created].filter((rel) => ctx.final.get(rel) !== null).sort();
  if (!paths.length) return;
  const config = new Map(
    git(['-C', ctx.root, 'config', '-z', '--get-regexp', '^core\\.(autocrlf|eol)$'])
      .stdout.toString('utf8')
      .split('\0')
      .filter(Boolean)
      .map((entry) => [entry.split('\n')[0].toLowerCase(), (entry.split('\n')[1] ?? '').toLowerCase()]),
  );
  const autocrlf = ['true', 'yes', 'on', '1'].includes(config.get('core.autocrlf')) ? 'true' : config.get('core.autocrlf') ?? 'false';
  const coreEol = config.get('core.eol') ?? 'native';
  const out = git(['-C', ctx.root, 'check-attr', '-z', '--stdin', 'eol', 'text'], { input: paths.join('\0') + '\0' }).stdout.toString('utf8').split('\0');
  const attrs = new Map();
  for (let i = 0; i + 2 < out.length; i += 3) attrs.set(`${out[i]}\0${out[i + 1]}`, out[i + 2]);
  for (const rel of paths) {
    const eol = attrs.get(`${rel}\0eol`);
    const text = attrs.get(`${rel}\0text`);
    let crlf;
    if (eol === 'crlf') crlf = true;
    else if (eol === 'lf' || text === 'unset') crlf = false;
    else if (autocrlf === 'true') crlf = true;
    else if (autocrlf === 'input') crlf = false;
    else if (text === 'set' || text === 'auto') crlf = coreEol === 'crlf' || (coreEol === 'native' && process.platform === 'win32');
    else crlf = false;
    if (crlf) ctx.final.set(rel, Buffer.from(ctx.final.get(rel).toString('utf8').replace(/\r?\n/g, '\r\n'), 'utf8'));
  }
}

/** The plan's changes: each path whose bytes would differ; the folders first, the record and the lock last. */
function changesOf(ctx) {
  const changes = ctx.folders.map((folder) => ({ path: folder, folder: true, before: null, after: null }));
  const rank = (rel) => (rel === LOCK_FILE ? 2 : rel === BASE_FILE ? 1 : 0);
  const files = [...ctx.final.keys()].sort((a, b) => rank(a) - rank(b) || byPath(a, b));
  for (const rel of files) {
    const after = ctx.final.get(rel);
    const before = readBytes(ctx.root, rel);
    if (before === null && after === null) continue;
    if (before !== null && after !== null && before.equals(after)) continue;
    changes.push({ path: rel, before, after });
  }
  return changes;
}

/**
 * What stops the plan in the paths it touches: one that is, or lies under, a link (a symbolic link,
 * a junction), which would carry the write outside the project (C30); one that leaves the project's
 * own repository (C41); two paths that differ only in letter case, which a case-insensitive file
 * system holds as one (C34); on such a file system, a path the project holds under another letter
 * case (C35); and a file git would ignore (C40). Each path refused for leaving the project, or its
 * repository, joins `crossing`: git is not asked about it.
 */
function pathRefusals(root, changes, kitPaths, icase, crossing = new Set(), rootText = null, copies = new Set()) {
  const refusals = [];
  const bounds = boundaries(root, icase);
  const paths = changes.map((c) => c.path.replace(/\/$/, ''));
  for (const [i, rel] of paths.entries()) {
    const link = linkOn(root, rel);
    if (link) refusals.push(linkRefusal(rel, link));
    const crossed = boundaryProblem(root, bounds, rel);
    if (crossed) refusals.push(crossed);
    if (link || crossed) crossing.add(changes[i].path);
  }
  const seen = new Map();
  for (const rel of paths) {
    const other = seen.get(rel.toLowerCase());
    if (other && other !== rel) refusals.push(`The plan would write ${other} and ${rel}, two paths that differ only in letter case, which a case-insensitive file system holds as one file. Nothing can be applied; the kit needs a fix.`);
    seen.set(rel.toLowerCase(), rel);
  }
  if (icase) {
    const names = new Map();
    const list = (dir) => {
      if (!names.has(dir)) names.set(dir, existsSync(dir) && statSync(dir).isDirectory() ? readdirSync(dir) : []);
      return names.get(dir);
    };
    for (const rel of [...new Set([...paths, ...kitPaths])]) {
      let dir = root;
      const held = [];
      for (const part of rel.split('/')) {
        const name = list(dir).find((n) => n.toLowerCase() === part.toLowerCase()) ?? part;
        held.push(name);
        dir = path.join(dir, name);
      }
      if (held.join('/') !== rel) refusals.push(`${rel}: the project holds it as ${held.join('/')}, in another letter case. Give it the kit's name (git mv), commit, then plan again.`);
    }
  }
  // Judged by the ignore rules as the plan leaves them: its own section of .gitignore written (C40).
  // The copies of the project's own skills were judged by the repository's own rules alone (C22).
  const written = changes.filter((c) => !c.folder && c.after !== null && !crossing.has(c.path) && !copies.has(c.path)).map((c) => c.path);
  for (const [rel, rule] of wouldIgnore(root, written, rootText))
    refusals.push(`${rel} would be ignored by git (${rule}), so it would never reach the project's commits, its clones or its worktrees: narrow that rule so it leaves ${rel} to git (a file whose folder a rule ignores cannot be taken back by a later "!" line), then plan again.`);
  return refusals;
}

/** The root `.gitignore` a resumed apply still writes, or null: the rules it leaves. */
function plannedRoot(changes) {
  const change = changes.find((c) => c.path === '.gitignore' && c.after);
  return change ? (decode(change.after)?.text ?? null) : null;
}

/** The paths the plan reads before it renders, and writes: each checked for a link or a way out first (C30, C41). */
const FIRST_READ = [LOCK_FILE, BASE_FILE, ANSWERS_FILE, '.gitignore', '.mcp.json', '.codex/config.toml', 'CLAUDE.md'];
/** The folders it only reads before it renders, the project's own skills and packs: checked for a link (C30). */
const READ_ONLY = ['.agents/skills', LOCAL_PACKS_DIR];
/** The kit's own records in the project, read before it renders: each only as git tracks it (C46). */
const RECORDS = [LOCK_FILE, BASE_FILE, ANSWERS_FILE];

/**
 * The paths the plan may read and write over, its seeds aside (each written only where none is):
 * the rendering's (a settings file or a section only where the kit keeps something), the record's
 * and the lock's.
 */
function writtenPaths(next, base, lock) {
  const units = (o) => Object.keys(o ?? {}).map((unit) => unit.replace(/#[a-z]+$/, ''));
  const paths = [
    'AGENTS.md',
    ...Object.keys(next.files),
    ...Object.entries(next.json ?? {})
      .filter(([, keys]) => Object.keys(keys).length)
      .map(([rel]) => rel),
    ...Object.entries(next.sections ?? {})
      .filter(([, section]) => section)
      .map(([rel]) => rel),
    ...Object.entries(next.renames ?? {}).flat(),
    ...Object.keys(base?.files ?? {}),
    ...Object.keys(base?.sections ?? {}),
    ...Object.keys(base?.json ?? {}),
    ...units(lock?.generated),
    ...units(lock?.rendered),
    ...(lock?.deleted ?? []),
  ];
  return [...new Set(paths)];
}

/**
 * A plan a link, or a way out of the project's own repository, stops before any content behind it
 * is read: its refusals alone, no changes, no diff, no conflicts, no notes (C30).
 */
function blocked(root, journalFile, refusals, extra = {}) {
  return { root, journalFile, id: idOf([], refusals), blocked: true, changes: [], conflicts: [], notes: [], refusals, size: null, kit: null, diff: '', commits: null, releaseNotes: [], promoted: [], ...extra };
}

/**
 * The copies of the project's own skills the repository's own ignore rules would ignore, judged by
 * the root `.gitignore` as the plan writes it (the merge's result) and the copies' own: left out of
 * the copy, each named (C22, C40). Never a machine's own excludes.
 */
function dropIgnoredCopies(ctx) {
  const copies = Object.keys(ctx.next.copies ?? {});
  if (!copies.length) return;
  const planned = ctx.final.get('.gitignore');
  const rootText = planned ? decode(planned)?.text : ctx.read('.gitignore')?.text;
  const own = Object.fromEntries(copies.filter((rel) => rel.split('/').pop() === '.gitignore').map((rel) => [rel, ctx.next.files[rel]]));
  for (const [rel, rule] of repoIgnored(ctx.root, copies, { '.gitignore': rootText ?? null, ...own })) {
    delete ctx.next.files[rel];
    delete ctx.next.copies[rel];
    ctx.notes.push(`${rel} would be ignored by the repository's own rules (${rule}), so it would never reach the project's commits, its clones or its worktrees: it is left out of the copy. Narrow that rule to copy it.`);
  }
}

/** What keeps the private context the developer's alone, or null: kept as a link, or as a repository of its own (C45). */
function privateContext(root) {
  let stat;
  try {
    stat = lstatSync(at(root, '.context'));
  } catch {
    return null;
  }
  if (stat.isSymbolicLink()) return 'a link';
  return stat.isDirectory() && existsSync(at(root, '.context/.git')) ? 'a repository of its own' : null;
}

/**
 * Refuses a project whose lock is gone while what the kit writes with it is there (its record, or
 * an answers file a composition wrote): a first composition would take every file the kit wrote for
 * the project's own (C43). The lock comes back from git, from the last commit that held it.
 */
function refuseLostLock(root) {
  const left = [BASE_FILE, ANSWERS_FILE].filter((rel) => existsSync(at(root, rel)));
  if (!left.length) return;
  const inHead = git(['-C', root, 'cat-file', '-e', `HEAD:${LOCK_FILE}`]).status === 0;
  const last = inHead ? '' : git(['-C', root, 'rev-list', '-1', 'HEAD', '--', LOCK_FILE]).stdout.toString('utf8').trim();
  // Answers written before any composition (no record, no lock in any commit): a first composition.
  if (!left.includes(BASE_FILE) && !inHead && !last) return;
  const lost = `${LOCK_FILE} is missing, while ${left.join(' and ')} ${left.length > 1 ? 'are' : 'is'} there: the kit composed this project before, and a first composition would take every file it wrote for the project's own.`;
  if (inHead || last) throw new Error(`${lost} Restore the lock from git (git checkout ${inHead ? 'HEAD' : `${last.slice(0, 12)}^`} -- ${LOCK_FILE}), then plan again. Nothing was written.`);
  // No commit ever held it: nothing to restore. The way on is a composition he decides file by file.
  throw new Error(`${lost} No commit holds a lock to restore. Set the record and the answers aside (move ${left.join(' and ')} out of the project, the answers to a file to plan with), then plan . --answers <that file>: every file the kit would write is then shown for his decision, never overwritten. Nothing was written.`);
}

/** The plan id: the changes' paths and bytes, and the conflicts. */
const idOf = (entries, conflicts) => createHash('sha256').update(JSON.stringify({ changes: entries, conflicts })).digest('hex').slice(0, 16);
const planId = (changes, conflicts) =>
  idOf(
    changes.map((c) => [c.path, c.folder ? 'folder' : digest(c.before), c.folder ? null : digest(c.after)]),
    conflicts.map((c) => c.text),
  );

/**
 * Each chain of `AGENTS.md` files Codex reads, from the root to a folder holding one, measured as
 * stored (the root's as the plan writes it), against the limit less the margin; and each
 * `AGENTS.override.md`, which Codex reads in place of the `AGENTS.md` beside it.
 */
function sizeOf(root, ctx) {
  const r = git(['-C', root, 'ls-files', '-co', '--exclude-standard', '-z', '--', ':(glob)**/AGENTS.md', ':(glob)**/AGENTS.override.md']);
  const files = new Set(['AGENTS.md', ...r.stdout.toString('utf8').split('\0').filter(Boolean)]);
  const sizes = new Map();
  for (const rel of files) {
    // Measured, never read: a rule book the project keeps elsewhere may be one git does not track.
    const size = rel === 'AGENTS.md' && ctx.final.has(rel) ? (ctx.final.get(rel)?.length ?? null) : readBytes(root, rel, { size: true });
    if (size !== null) sizes.set(rel, size);
  }
  const refusals = [];
  const notes = [];
  let rootChain = null;
  for (const { folder, files: chain, bytes } of bookChains(sizes)) {
    if (folder === '') rootChain = bytes;
    if (bytes > SIZE_LIMIT - SIZE_MARGIN)
      refusals.push(`The rule book Codex reads in ${folder || 'the root'} (${chain.join(' + ')}) would be ${bytes} bytes as stored, past ${SIZE_LIMIT - SIZE_MARGIN} (Codex's ${SIZE_LIMIT} less a margin of ${SIZE_MARGIN}): Codex cuts the rest off without a word. Move details of the project's own part into on-demand rule files (docs/agents/rules/), then plan again.`);
  }
  for (const rel of sizes.keys()) {
    if (rel.endsWith('AGENTS.override.md')) notes.push(`${rel}: Codex reads it in place of the AGENTS.md beside it, so the rules there may never reach Codex; flagged for his decision.`);
  }
  return { refusals, notes, root: rootChain };
}

/** The rules a text holds: each bullet's lead, with the whole bullet, its lines after it included. */
function bulletsOf(bytes) {
  const out = new Map();
  let lead = null;
  let body = [];
  const flush = () => {
    if (lead !== null) out.set(lead, body.join('\n').trim());
    lead = null;
    body = [];
  };
  for (const line of (decode(bytes)?.text ?? '').split(/\r?\n/)) {
    const m = /^- \*\*(.+?)\*\*/.exec(line);
    if (m) {
      flush();
      lead = m[1].replace(/[:;,.]$/, '');
      body = [line];
    } else if (lead !== null && /^\s+\S/.test(line)) body.push(line);
    else flush();
  }
  flush();
  return out;
}

/** The rules a tool holds, by their leads, as the review checklist the plan writes names them. */
const heldByTool = (bytes) => new Set([...((bytes ? decode(bytes)?.text : '') ?? '').matchAll(/^- \*\*(.+?)\*\* \(.+?\):/gm)].map((m) => m[1]));

/**
 * What the kit asks of the project that its version did not (F5): each rule its rule files and its block
 * in `AGENTS.md` add or change, said with its file; those no tool holds are for the review, the others the
 * kit's check says after the apply. A file the project has not had yet (a first adoption) says nothing.
 */
function newRules(changes, root) {
  // The checklist as the plan leaves it: its new text, or the one the project holds where it does not change.
  const review = changes.find((c) => c.path === REVIEW_FILE);
  const there = path.join(root, ...REVIEW_FILE.split("/"));
  const tools = heldByTool(review ? review.after : existsSync(there) ? readFileSync(there) : null);
  const found = [];
  for (const c of changes) {
    if (c.folder || !c.before || !c.after || !(c.path === 'AGENTS.md' || /^docs\/agents\/rules\/[^/]+\.md$/.test(c.path))) continue;
    const [was, now] = [bulletsOf(c.before), bulletsOf(c.after)];
    for (const [lead, text] of now) {
      if (!was.has(lead)) found.push({ lead, file: c.path, how: 'added' });
      else if (was.get(lead).replace(/\s+/g, ' ') !== text.replace(/\s+/g, ' ')) found.push({ lead, file: c.path, how: 'changed' });
    }
  }
  if (!found.length) return [];
  const said = (r) => `${r.lead} (${r.file}, ${r.how})`;
  const held = found.filter((r) => tools.has(r.lead));
  return [
    `The kit added or changed ${found.length} rule(s) since the project's version: ${found.map(said).join('; ')}. Those no tool holds are for the review (the harness-review skill): fix what deviates, or keep it on his word${held.length ? `; those a tool holds (${held.map((r) => r.lead).join('; ')}), the kit's check says after the apply where the project does not meet them` : ''}.`,
  ];
}

/**
 * The changes as a unified diff, each file shown as text with LF line endings, computed with none of
 * the machine's git settings (C33). The kit's record of its own text is one line: its parts are the
 * kit's text the diff shows anyway.
 */
export function unifiedDiff(changes) {
  const files = changes.filter((c) => !c.folder && c.path !== BASE_FILE);
  const record = changes.find((c) => c.path === BASE_FILE);
  let head = '';
  if (record) {
    let parts = '?';
    try {
      parts = Object.keys(JSON.parse(decode(record.after ?? Buffer.alloc(0))?.text ?? '{}').parts ?? {}).length;
    } catch {
      // Shown without its count.
    }
    head = `${BASE_FILE}: ${record.before === null ? 'added' : 'changed'}, the kit's record of its own text, ${parts} parts (the base of the next update; its lines are not shown).\n`;
  }
  if (!files.length) return head;
  return head + withScratch((dir) => {
    for (const side of ['a', 'b']) mkdirSync(path.join(dir, side));
    for (const c of files) {
      for (const [side, bytes] of [['a', c.before], ['b', c.after]]) {
        if (bytes === null) continue;
        const file = path.join(dir, side, ...c.path.split('/'));
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(file, decode(bytes)?.text ?? '(not UTF-8 text)\n');
      }
    }
    const r = scratchGit(dir, ['-c', 'core.quotepath=false', 'diff', '--no-index', '--no-textconv', '--no-ext-diff', '--no-color', '--text', '-M', '--src-prefix=', '--dst-prefix=', 'a', 'b']);
    return r.stdout.toString('utf8').replace(/^diff --git [ab]\/(.*) [ab]\/(.*)$/gm, 'diff --git a/$1 b/$2');
  });
}

/** The kit's commits since the version the project holds, on the paths that reach a project. */
function kitLog(kitRoot, from, to) {
  if (!from || !to || from === to || !hasCommit(kitRoot, from)) return null;
  const r = kitGit(kitRoot, ['log', '--oneline', `${from}..${to}`, '--', 'rules', 'mechanism/project', 'mechanism/lib', 'mechanism/templates', 'mechanism/renames.json', '.claude/skills', '.agents/skills', '.claude/agents']);
  return r.status === 0 ? r.stdout.toString('utf8').split('\n').filter(Boolean) : null;
}

/** The release notes between the project's release and the kit's, when both are releases. */
function kitNotes(kitRoot, lock, kit) {
  const file = path.join(kitRoot, 'CHANGELOG.md');
  return kit.version && existsSync(file) ? releaseNotes(readFileSync(file, 'utf8'), lock?.kit?.version ?? null, kit.version) : [];
}

/** The project's own packs the kit now holds too (promoted), and whether the kit's copy is the same. */
function promoted(kitRoot, root, answers) {
  const kitPacks = listPacks(kitRoot);
  const locals = localPacks(root);
  return (answers.packs ?? [])
    .filter((p) => p.local === true && Object.hasOwn(kitPacks, p.id) && Object.hasOwn(locals, p.id))
    .map(({ id }) => {
      const a = kitPacks[id];
      const b = locals[id];
      const names = [...new Set([...Object.keys(a.files), ...Object.keys(b.files)])];
      // The project's copy as git tracks it alone (C46): a file of it git does not track is never read.
      const read = (pack, n) => (Object.hasOwn(pack.files, n) && existsSync(path.join(pack.dir, n)) ? normalize(readFileSync(path.join(pack.dir, n), 'utf8')) : null);
      return { id, same: names.every((n) => read(a, n) !== null && read(a, n) === read(b, n)) };
    });
}

/**
 * The repository's root from any folder inside it (a folder outside git is refused), and where an
 * apply keeps its journal while it writes: in the repository's git folder, never committed.
 */
function locate(start) {
  // On its real path, as git names it: a project reached through a linked folder above its root
  // (macOS's /var, a junction) names every path from the same root as git does.
  const from = existsSync(path.resolve(start)) ? realpathSync.native(path.resolve(start)) : path.resolve(start);
  const r = git(['-C', from, 'rev-parse', '--show-toplevel', '--git-path', JOURNAL]);
  if (r.status !== 0) {
    projectRoot(from);
    throw new Error(`git cannot name ${from}'s repository: ${r.stderr.trim()}`);
  }
  const [root, journal] = r.stdout.toString('utf8').trim().split('\n');
  return { root: realpathSync.native(path.resolve(root)), journalFile: path.resolve(from, journal) };
}

/** The commit the project stands on, or null in a repository with none yet. */
const headOf = (root) => {
  const r = git(['-C', root, 'rev-parse', '--verify', '-q', 'HEAD']);
  return r.status === 0 ? r.stdout.toString('utf8').trim() : null;
};

/**
 * The journal an apply that stopped half way left: `{ resume }`, the plan that finishes it as first
 * planned; `{ aside }`, a note that it is set aside (the project moved on since, a file it was to
 * write changed, it wrote nothing, or it is not what an apply recorded), so a fresh plan follows and
 * the next apply replaces it; or nothing. It never advises discarding work (C32).
 */
function readJournal(root, file, bounds) {
  if (!existsSync(file)) return {};
  const where = path.relative(root, file).replaceAll('\\', '/');
  const aside = (why) => ({ aside: `${where}: an apply that stopped half way left this journal, and ${why}, so it is set aside: nothing is undone, this plan starts from the project as it is now, and the next apply replaces the journal.` });
  let journal;
  try {
    journal = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return aside('it cannot be read');
  }
  const changes = Array.isArray(journal?.changes) ? journal.changes : null;
  if (!changes || typeof journal.id !== 'string' || !changes.every((c) => typeof c?.path === 'string' && pathProblem(c.path.replace(/\/$/, '')) === null))
    return aside('it is not what an apply records');
  // Its bytes against their digests, and its id against its changes: what the plan he saw was.
  const bytes = (c) => (typeof c.data === 'string' ? Buffer.from(c.data, 'base64') : null);
  if (!changes.every((c) => c.folder || digest(bytes(c)) === c.after))
    return aside('the bytes it recorded do not match their digests');
  const conflicts = Array.isArray(journal.conflicts) ? journal.conflicts : [];
  if (idOf(changes.map((c) => [c.path, c.folder ? 'folder' : c.before, c.folder ? null : c.after]), conflicts.map((c) => c?.text)) !== journal.id)
    return aside('its plan id does not match its changes');
  if (headOf(root) !== (journal.head ?? null)) return aside('the project moved on since (a commit, or a branch switched)');
  // Before any file it was to write is read: a link, or a way out of the repository, since (C30).
  const crossed = boundsRefusals(root, changes.map((c) => c.path), bounds).refusals;
  if (crossed.length) return { blocked: crossed };
  const state = (c) => {
    if (c.folder) return existsSync(at(root, c.path)) ? 'done' : 'pending';
    const now = digest(readBytes(root, c.path));
    return now === c.after ? 'done' : now === c.before ? 'pending' : 'changed';
  };
  const states = changes.map((c) => ({ c, state: state(c) }));
  const changed = states.filter((s) => s.state === 'changed').map((s) => s.c.path);
  if (changed.length) return aside(`${changed.join(', ')} changed since`);
  const done = states.filter((s) => s.state === 'done');
  if (!done.length) return aside('it wrote nothing before it stopped');
  const pending = states
    .filter((s) => s.state === 'pending')
    .map(({ c }) => ({ path: c.path, folder: c.folder || undefined, before: c.folder ? null : readBytes(root, c.path), after: bytes(c) }));
  return {
    resume: {
      root,
      id: journal.id,
      resumed: true,
      changes: pending,
      conflicts,
      notes: [`An apply stopped half way (plan ${journal.id}): ${done.length} change(s) written, ${pending.length} still to write. Applying this plan finishes it, as first planned.`],
      refusals: [],
      size: null,
      kit: null,
      commits: null,
      releaseNotes: [],
      promoted: [],
    },
  };
}

/** What an apply records before it writes: every change with its bytes, and the commit it stands on. */
function journalOf(p) {
  return {
    id: p.id,
    head: headOf(p.root),
    conflicts: p.conflicts,
    changes: p.changes.map((c) => ({ path: c.path, folder: c.folder === true, before: c.folder ? null : digest(c.before), after: c.folder ? null : digest(c.after), data: c.after === null ? null : c.after.toString('base64') })),
  };
}

/** Whether a folder lies inside the project's, as the file system resolves both (links followed). */
const within = (real, dir) => inside(real, realpathSync.native(dir));

/** Why a write cannot happen, as an error its stop names. */
const stopped = (why) => Object.assign(new Error(why), { code: why });

/**
 * One change written, never through a link and never out of the project's own repository: its
 * path is checked again as it is at that moment (C30, C41), and its folder must resolve inside the
 * project. A file is replaced whole (`replaceFile`, C42). A failure says where it stopped, and that the
 * next plan and apply finish it.
 */
function write(root, guard, change) {
  const file = at(root, change.path);
  const rel = change.path.replace(/\/$/, '');
  try {
    if (linkOn(root, rel)) throw stopped('a link on its way');
    if (boundaryProblem(root, guard.bounds, rel)) throw stopped("outside the project's own repository");
    if (change.folder) {
      mkdirSync(file, { recursive: true });
      if (!within(guard.real, file)) throw stopped('outside the project');
    } else if (change.after === null) {
      if (existsSync(path.dirname(file)) && !within(guard.real, path.dirname(file))) throw stopped('outside the project');
      // Removing a hard link removes this name only: the file it shares stays wherever else it is.
      rmSync(file, { force: true });
      prune(root, path.dirname(file));
    } else {
      mkdirSync(path.dirname(file), { recursive: true });
      if (!within(guard.real, path.dirname(file))) throw stopped('outside the project');
      replaceFile(file, change.after, guard.temp);
    }
  } catch (error) {
    throw new Error(`The apply stopped at ${change.path} (${error.code ?? error.message}). Nothing is lost: what it wrote holds the merge, the rest is as it was, and the lock still names the previous version. Once ${change.path} can be written, plan and apply again: they finish it.`);
  }
}

/** Folders a removal left empty, up to the project's root. */
function prune(root, dir) {
  while (path.relative(root, dir) && !path.relative(root, dir).startsWith('..') && existsSync(dir) && !readdirSync(dir).length) {
    rmdirSync(dir);
    dir = path.dirname(dir);
  }
}

/** Whether a text holds the markers of a conflict an update left. */
export const hasConflictMarkers = (text) => CONFLICT_MARKERS.test(text);

/**
 * The plan as he reads it: the kit's versions and what changed in the kit, the unified diff, what
 * he should know, the conflicts, what stops it, and its id with the command that applies it.
 */
export function formatPlan(p, { cli = 'harness.mjs', project = '.' } = {}) {
  const list = (items) => items.map((i) => `- ${i}`).join('\n');
  // A plan a link stopped before reading: what stops it, and nothing of what lies behind (C30).
  if (p.blocked) return `What stops it (nothing can be applied until each is resolved):\n${list(p.refusals)}`;
  const out = [];
  if (p.kit) {
    const to = p.kit.to;
    out.push(`The kit: ${p.kit.from ? named(p.kit.from) : 'none yet (a first composition)'} -> ${named(to)}${to.channel ? `, channel ${to.channel}` : ''}${to.dirty ? ", with uncommitted changes (the kit's own proofs only)" : ''}.`);
  }
  if (p.releaseNotes?.length) out.push(`Its release notes:\n${p.releaseNotes.map((n) => `### ${n}`).join('\n\n')}`);
  if (p.commits?.length) out.push(`Its changes since then:\n${list(p.commits)}`);
  if (p.diff) out.push(p.diff.trimEnd());
  const folders = p.changes.filter((c) => c.folder).map((c) => c.path);
  if (folders.length) out.push(`It makes the folders: ${folders.join(', ')}`);
  if (p.notes.length) out.push(`For him to know:\n${list(p.notes)}`);
  for (const { id, same } of p.promoted ?? [])
    out.push(`The kit now holds this project's own pack "${id}"${same ? ', the same as the local copy' : ', changed since it left (its check against the official docs)'}: moving onto the kit's copy (dropping "local" from that pack in the answers) is his word.`);
  if (p.conflicts.length)
    out.push(`Conflicts, for his decision (apply writes markers into a Markdown file; any other file takes the kit's other changes and keeps the project's lines where the two conflict, the kit's lines it did not take listed here. Resolve each before the commit; the project check refuses committed markers):\n${list(p.conflicts.map((c) => c.text))}`);
  if (p.refusals.length) out.push(`What stops it (nothing can be applied until each is resolved):\n${list(p.refusals)}`);
  if (p.size !== null && p.size !== undefined) out.push(`The rule book Codex reads at the root: ${p.size} bytes as stored, of ${SIZE_LIMIT - SIZE_MARGIN} allowed.`);
  const files = p.changes.filter((c) => !c.folder);
  const added = files.filter((c) => c.before === null).length;
  const removed = files.filter((c) => c.after === null).length;
  const changed = files.length - added - removed;
  out.push(
    files.length || folders.length
      ? `plan ${p.id}: ${added} to add, ${changed} to change, ${removed} to remove. ${p.refusals.length ? 'Nothing can be applied until each is resolved.' : `Apply it, with the same options, by: ${cli} apply ${project} ${p.id}`}`
      : `plan ${p.id}: nothing to change; the project holds what the kit writes.`,
  );
  return out.join('\n\n');
}
