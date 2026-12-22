/**
 * Promotion: a project's own pack (`docs/agents/packs/<id>/`, in the kit's pack shape) becomes a
 * kit pack (`rules/stacks/<id>/`) for every later project. It runs from a kit session, on a
 * development clone of the kit, and only reads the project. The checks below refuse the copy;
 * after it, the agent re-checks the pack's technical rules against the official docs, he
 * reviews, and the commit and push wait for his word (`rules/packs.md`, `rules/core.md`).
 */

import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { readJsonFile } from './answers.mjs';
import { boundaries, boundsRefusals, entriesUnder, icaseOf, isTracked, linkRefusals, storedLinks } from './bounds.mjs';
import { buildOutputs, CODEX_LIMIT, LOCAL_PACKS_DIR, LOCK_FILE, listPacks, readPackDir, RULES_DIR, trackedPackNames } from './compose.mjs';
import { readSetup } from './enforce.mjs';
import { markdownRefs, normalize } from './markdown.mjs';

/** The most a pack's always-loaded block may take (the kit's largest is under 2 KB). */
export const PACK_BLOCK_BUDGET = 2560;
/** What a project's own part of AGENTS.md keeps (as in the kit's size test). */
export const PROJECT_RESERVE = 6 * 1024;
const GENERAL_REFS = ['AGENTS.md', 'CLAUDE.md', 'README.md'];

const git = (cwd, args) => {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};

/** Words that would name the source project inside the pack: its folder and repository names. */
export function sourceNames(projectRoot) {
  const names = new Set([path.basename(path.resolve(projectRoot))]);
  const origin = git(projectRoot, ['remote', 'get-url', 'origin']);
  const m = /[:/]([^/:]+)\/([^/]+?)(?:\.git)?$/.exec(origin);
  if (m) names.add(m[2]);
  return [...names].filter((n) => n.length >= 3);
}

/**
 * The checks a pack passes before it may be copied into the kit. Returns `{ problems, pack }`;
 * an empty `problems` means it may be copied.
 */
export function checkPack(kit, source, id) {
  const kitRoot = realpathSync.native(kit);
  const projectRoot = realpathSync.native(source);
  const problems = [];
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id)) return { problems: [`"${id}" is not a pack id: lowercase letters, digits and hyphens.`], pack: null };
  const dir = path.join(projectRoot, ...LOCAL_PACKS_DIR.split('/'), id);
  const folder = `${LOCAL_PACKS_DIR}/${id}`;
  // Never through a link, on disk anywhere on the way or as git stores one (mode 120000), checked
  // before a byte of the pack is read (C30, C46).
  const bounds = boundaries(projectRoot, icaseOf(projectRoot));
  const linked = linkRefusals(projectRoot, [folder]);
  if (!linked.length) linked.push(...linkRefusals(projectRoot, entriesUnder(projectRoot, folder)));
  linked.push(...storedLinks(projectRoot, bounds, folder));
  // The project's lock, which names the kit's own rule files: no link on its way, on disk or as git
  // stores it, and read only as git tracks it, quoting nothing of it in a refusal.
  linked.push(...boundsRefusals(projectRoot, [LOCK_FILE], bounds).refusals);
  if (linked.length) return { problems: [...new Set(linked)], pack: null };
  let learned;
  try {
    learned = lessons(projectRoot);
  } catch (error) {
    return { problems: [error.message], pack: null };
  }
  if (!existsSync(dir)) return { problems: [`${folder}/ does not exist in the project.`], pack: null };
  // The pack as git tracks it, as the plan reads it (C46): a draft, or a file the project's rules
  // ignore, is never read and never copied into the kit.
  const tracked = trackedPackNames(projectRoot, id);
  if (!tracked.length) return { problems: [`${LOCAL_PACKS_DIR}/${id}/ holds no file git tracks: commit the pack first; the kit promotes it as the project composes it.`], pack: null };
  let pack;
  try {
    pack = readPackDir(dir, `${LOCAL_PACKS_DIR}/${id}`, tracked);
  } catch (error) {
    return { problems: [error.message], pack: null };
  }
  if (Object.hasOwn(listPacks(kitRoot), id)) problems.push(`The kit already holds a pack "${id}": changing a kit pack is an ordinary kit round, not a promotion.`);
  if (!pack.files['versions.md']) problems.push(`${pack.label}/versions.md is missing: a pack records what it was checked against, and when.`);
  try {
    readSetup(pack);
  } catch (error) {
    problems.push(error.message);
  }

  const texts = Object.fromEntries(Object.keys(pack.files).map((name) => [name, normalize(readFileSync(path.join(dir, name), 'utf8'))]));
  if (texts['versions.md'] && !/\b\d{4}-\d{2}-\d{2}\b/.test(texts['versions.md'])) problems.push(`${pack.label}/versions.md names no date: a pack's check is dated.`);
  const names = sourceNames(projectRoot);
  for (const [name, text] of Object.entries(texts)) {
    for (const ref of markdownRefs(text)) {
      if (ref.startsWith('.') || ref.includes('/') || GENERAL_REFS.includes(ref)) continue;
      if (!Object.hasOwn(pack.files, ref)) problems.push(`${pack.label}/${name} cites \`${ref}\`, which is not in the pack.`);
    }
    for (const word of names) {
      if (new RegExp(`(^|[^A-Za-z0-9_-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-z0-9_-])`, 'i').test(text))
        problems.push(`${pack.label}/${name} names "${word}", the project it comes from: the kit names no project.`);
    }
    if (/[A-Za-z]:[\\/]|\/Users\/|\/home\//.test(text)) problems.push(`${pack.label}/${name} holds a machine path: a pack is general.`);
    if (text.includes(LOCAL_PACKS_DIR)) problems.push(`${pack.label}/${name} cites ${LOCAL_PACKS_DIR}/, a place only in this project.`);
  }

  try {
    const alone = buildOutputs(kitRoot, { settings: { replies: { language: 'message', arabic: true } }, packs: [{ id, local: true }] }, { projectRoot });
    const begin = alone.block.indexOf(`\n## ${pack.title}`);
    const end = begin >= 0 ? alone.block.indexOf('\n## ', begin + 4) : -1;
    const own = begin >= 0 ? alone.block.slice(begin + 1, end >= 0 ? end : alone.block.length) : '';
    if (Buffer.byteLength(own, 'utf8') > PACK_BLOCK_BUDGET) problems.push(`The pack's block is ${Buffer.byteLength(own, 'utf8')} bytes, over the ${PACK_BLOCK_BUDGET} a pack may take: move details into its area files.`);
    if (Buffer.byteLength(alone.block, 'utf8') + PROJECT_RESERVE > CODEX_LIMIT) problems.push("Composed alone, the pack leaves less than the project's reserve under Codex's limit.");
  } catch (error) {
    problems.push(`The pack does not compose: ${error.message}`);
  }
  return { problems, pack, lessons: learned };
}

/**
 * The project's own rule files (not the kit's): candidates for an ordinary kit round. The rule
 * files git tracks, and the lock only as git tracks it, read through the kit's JSON reader, which
 * names a broken one and quotes nothing of it (C46): a draft is never read.
 */
export function lessons(projectRoot) {
  const lockFile = path.join(projectRoot, ...LOCK_FILE.split('/'));
  const generated = existsSync(lockFile) && isTracked(projectRoot, LOCK_FILE) ? readJsonFile(lockFile, LOCK_FILE).generated ?? {} : {};
  return git(projectRoot, ['ls-files', '-z', '--', `${RULES_DIR}/`])
    .split('\0')
    .filter((rel) => rel && !rel.slice(RULES_DIR.length + 1).includes('/') && rel.endsWith('.md') && !Object.hasOwn(generated, rel));
}

/**
 * Copies a project's pack into a development clone of the kit (`into`), after its checks.
 * Refuses the machine's cache: the cache is read-only. Returns `{ copied, lessons }`.
 */
export function promote(kitRoot, source, id, { into: clone = kitRoot } = {}) {
  // Both on their real paths, as git names their files.
  const projectRoot = realpathSync.native(source);
  const into = realpathSync.native(clone);
  if (git(into, ['config', '--local', '--get', 'harness.cache']) === 'true') throw new Error("That clone is the machine's kit cache, which is read-only: promote into a development clone of the kit.");
  // The destination, before a byte of its packs is read or anything written there: no link on
  // the way of its packs' folder or anything in it, on disk or as git stores one, and no other
  // repository (a submodule, a nested one) where the pack would land (C46, C30, C41).
  const stacks = 'rules/stacks';
  const destination = boundaries(into, icaseOf(into));
  const refused = linkRefusals(into, [stacks]);
  if (!refused.length) refused.push(...linkRefusals(into, entriesUnder(into, stacks)), ...storedLinks(into, destination, stacks));
  const targets = [`${stacks}/${id}`, ...trackedPackNames(projectRoot, id).map((name) => `${stacks}/${id}/${name}`)];
  refused.push(...boundsRefusals(into, targets, destination).refusals);
  if (refused.length) throw new Error(`Nothing was read or written in the kit:\n${[...new Set(refused)].map((r) => `- ${r}`).join('\n')}`);
  // Every check, the project's lock and its lessons included, before the first copy: a refusal
  // leaves no part of a copy behind.
  const { problems, pack, lessons: learned } = checkPack(into, projectRoot, id);
  if (problems.length) throw new Error(`Nothing was copied:\n- ${problems.join('\n- ')}`);
  const target = path.join(into, 'rules', 'stacks', id);
  mkdirSync(target, { recursive: true });
  const copied = [];
  for (const name of Object.keys(pack.files)) {
    const again = boundsRefusals(into, [`${stacks}/${id}/${name}`], destination).refusals;
    if (again.length) throw new Error(`The promotion stopped before rules/stacks/${id}/${name}: ${again[0]} What it copied before is in the kit's git diff.`);
    copyFileSync(path.join(pack.dir, name), path.join(target, name));
    copied.push(`rules/stacks/${id}/${name}`);
  }
  return { copied, lessons: learned };
}
