#!/usr/bin/env node
/**
 * The project's own checks of what agents-harness installed here. Written by the kit into
 * `.harness/check.mjs`; it needs Node and nothing else, so it runs on any machine and in CI.
 *
 *   node .harness/check.mjs            run every check; exit 1 when one fails
 *   node .harness/check.mjs --copies   write Claude Code's copies of the project's own rules
 *
 * What it holds:
 * - `AGENTS.md` stays under Codex's 32 KiB (Codex cuts the rest off without a word), holds the
 *   kit's block exactly once, and `CLAUDE.md` imports it.
 * - Nothing the kit generated was edited by hand since it was written: each file, and the block,
 *   matches the hash in `.harness/lock.json`. The project's own text belongs in its own files; an
 *   edit kept on purpose is recorded by the kit's plan and apply, and its updates keep it, except
 *   in the kit's machinery in `.harness/`, which the next plan and apply put back. A script there that
 *   he made the project's own (`own` in its answers, by `.harness/choices.mjs`) is edited freely.
 * - The kit's own text (its block, the files it wrote, its sections) holds no conflict its update
 *   left unresolved, by the update's own labels; the project's own text may show such markers.
 * - The project's own rules in `docs/agents/rules/` that git tracks each have their Claude Code copy
 *   in `.claude/rules/`, and nothing else sits there. A copy is written whole, never through a link.
 * - `.context` (a folder, a file or a link) is ignored by git and holds no tracked file, and
 *   tracked files cite it only by its top-level names.
 * - No env file but the template is tracked by git (`.env`, `.env.<name>`, `<name>.env`), and no
 *   file the operating system or an editor wrote by itself (`SYSTEM_FILES`).
 * - Once the kit's setup ran, its wires hold: the starter files load the kit's enforcers, the
 *   `check` and `prepare` scripts run the kit's checks and wire the hooks, the enforcers' imports
 *   are declared, and this clone's git hooks are the kit's (not checked in CI). A wire the project
 *   drops on purpose is waived in its answers, with the reason.
 * - Each env template holds every key its folder's env files hold, the local ones git does not
 *   track included (C46's exception): only key names are read out of an env file and only key
 *   names are printed, never a value, and never through a link.
 * - It reads nothing through a link, on disk or as git stores one, and names each it meets; what
 *   may carry a file's text into its output or a copy (the project's own rules, the agents' tools,
 *   the MCP servers) it takes only from the files git tracks (C30, C46).
 * - The agents' tools in the project's files (the MCP servers of `.mcp.json` and
 *   `.codex/config.toml`, the plugins `.claude/settings.json` enables, the skills the kit did not
 *   write) each have their row in `docs/agents/tools.md`, and an MCP server a package launcher
 *   starts names that package at an exact version, the one its row records.
 * - Once the kit mirrors them for Codex, `.codex/config.toml`'s section of MCP servers matches
 *   `.mcp.json`.
 */

import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, closeSync, existsSync, fsyncSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Codex reads a chain of rule books, the root's with each folder's below it down to where it runs, up
 * to this many bytes in all, counted as stored, and cuts the rest off without a word (asked of Codex
 * 0.167.0 itself on 2026-12-12: `codex debug prompt-input`, which uses no model).
 */
export const LIMIT = 32 * 1024;

/**
 * Each chain of rule books Codex reads, from the root to a folder holding one: `{ folder, files, bytes }`.
 * An `AGENTS.override.md` is read in place of the `AGENTS.md` beside it. `sizes` maps each file to its bytes.
 */
export function bookChains(sizes) {
  const folderOf = (rel) => rel.slice(0, rel.lastIndexOf('/') + 1);
  const read = (folder) => [`${folder}AGENTS.override.md`, `${folder}AGENTS.md`].find((rel) => sizes.has(rel));
  return [...new Set([...sizes.keys()].map(folderOf))].sort().map((folder) => {
    const parts = folder.split('/').filter(Boolean);
    const files = ['', ...parts.map((_, i) => `${parts.slice(0, i + 1).join('/')}/`)].map(read).filter(Boolean);
    return { folder, files, bytes: files.reduce((sum, rel) => sum + sizes.get(rel), 0) };
  });
}
const ANSWERS = '.harness/answers.json';
const LOCK = '.harness/lock.json';
const RULES = 'docs/agents/rules';
const COPIES = '.claude/rules';
const BLOCK_KEY = 'AGENTS.md#block';
const BEGIN = '<!-- harness:begin';
const END = '<!-- harness:end -->';
const CONTEXT_NAMES = ['README.md', 'handover.md', 'about', 'agents', 'rounds', 'assets', 'archive', 'lane.md'];
/**
 * The markers the kit's update writes around a conflict, by its own labels: "project" on the begin
 * line, "kit ..." on the end line. Another tool's markers (an example a text shows) are not its.
 */
const CONFLICT = /^<{7} project\r?$[\s\S]*?^>{7} kit /m;
const TEMPLATE_NAMES = ['.env.example', '.env.sample', '.env.template'];

/**
 * The files an operating system or an editor writes into a project's folders by itself, never the
 * project's: kept out by the kit's section of each project's `.gitignore`, and refused by this
 * check when git tracks one. From github/gitignore's Global templates (Windows, macOS, Linux,
 * VisualStudioCode, JetBrains), only what the system or the editor writes unasked. An editor's
 * settings a team shares stay open to commit: `.vscode/` keeps its shared files, `.idea/` all but
 * a person's own state.
 */
export const SYSTEM_FILES = [
  'Thumbs.db',
  'Thumbs.db:encryptable',
  'ehthumbs.db',
  'ehthumbs_vista.db',
  '[Dd]esktop.ini',
  '$RECYCLE.BIN/',
  '.DS_Store',
  '.AppleDouble',
  '.LSOverride',
  '._*',
  '.Spotlight-V100',
  '.Trashes',
  '.fseventsd',
  '.TemporaryItems',
  '.DocumentRevisions-V100',
  '__MACOSX/',
  '.directory',
  '.Trash-*',
  '.fuse_hidden*',
  '.nfs*',
  '.vscode/*',
  '!.vscode/settings.json',
  '!.vscode/tasks.json',
  '!.vscode/launch.json',
  '!.vscode/extensions.json',
  '!.vscode/*.code-snippets',
  '.history/',
  '.idea/workspace.xml',
  '.idea/usage.statistics.xml',
  '.idea/shelf/',
  '*.iws',
];

const normalize = (text) => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const sha256 = (text) => 'sha256:' + createHash('sha256').update(normalize(text), 'utf8').digest('hex');

/**
 * The kit's block of an `AGENTS.md` text (LF), from its begin line through its end line, or null
 * when its markers do not stand once each, the begin first. Markers are whole lines, as the plan
 * reads them (C24): a marker's text inside a line is no marker.
 */
function blockSpan(text) {
  const lines = text.split('\n');
  const begins = lines.flatMap((l, i) => (l.startsWith(BEGIN) ? [i] : []));
  const ends = lines.flatMap((l, i) => (l === END ? [i] : []));
  if (begins.length !== 1 || ends.length !== 1 || ends[0] < begins[0]) return null;
  return lines.slice(begins[0], ends[0] + 1).join('\n');
}

/**
 * The kit's own text in a project, region by region: its block of `AGENTS.md` (between its
 * markers); each file it wrote whole (the lock's `generated`), except Claude Code's copies of the
 * project's own skills, whose text is the project's; and each section it keeps in a project's file
 * (from its `# >>> agents-harness` line to its `# <<< ` line). Returns `[path, text]` pairs.
 */
function kitRegions(r, generated, rendered) {
  const read = (p) => {
    const text = r.text(p);
    return text === null ? null : normalize(text);
  };
  const out = [];
  const agents = read('AGENTS.md');
  const block = agents === null ? null : blockSpan(agents);
  if (block) out.push(['AGENTS.md', block]);
  for (const p of Object.keys(generated).sort()) {
    if (p === BLOCK_KEY) continue;
    const skill = /^\.claude\/skills\/([^/]+)\//.exec(p);
    const source = skill && `${SKILLS_SOURCE}/${skill[1]}/SKILL.md`;
    if (source && r.exists(source) && !Object.hasOwn(generated, source)) continue;
    const text = read(p);
    if (text !== null) out.push([p, text]);
  }
  for (const key of Object.keys(rendered).filter((k) => k.endsWith('#section')).sort()) {
    const p = key.slice(0, -'#section'.length);
    const text = read(p);
    let inside = null;
    for (const line of text === null ? [] : text.split('\n')) {
      if (inside === null) {
        if (line.startsWith('# >>> agents-harness')) inside = [line];
      } else {
        inside.push(line);
        if (line.startsWith('# <<< ')) {
          out.push([p, inside.join('\n')]);
          inside = null;
        }
      }
    }
  }
  return out;
}

/** The copy Claude Code loads for one of the project's own rules, or null without frontmatter. */
export function projectCopy(source, name) {
  const text = normalize(source);
  const end = text.startsWith('---\n') ? text.indexOf('\n---\n', 3) : -1;
  if (end < 0 || !/^paths:/m.test(text.slice(0, end))) return null;
  const at = end + 5;
  const note = `<!-- Copied from ${RULES}/${name} by \`node .harness/check.mjs --copies\`. Edit the source, never this copy. -->`;
  return text.slice(0, at) + note + '\n' + text.slice(at);
}

/**
 * git's answer, read whole whatever its size (a large repository's list of files is longer than Node's
 * default). A list of files is asked for with `-z`: without it git writes a name in other letters than
 * ASCII as an escape in quotes, which is no file's name.
 */
function git(root, args) {
  try {
    return { ok: true, out: execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] }) };
  } catch (error) {
    const firstLine = (error.stderr?.toString() ?? '').split('\n').find((l) => l.trim()) ?? '';
    return { ok: false, status: error.status ?? null, out: error.stdout?.toString() ?? '', error: firstLine.trim().replace(/^fatal:\s*/, '') };
  }
}

const envKeys = (text) =>
  new Set(
    normalize(text)
      .split('\n')
      .map((line) => /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line)?.[1])
      .filter(Boolean),
  );

/** The scripts a project may make its own (the guard's `ownable`): this check runs alone, so it says it again. */
const OWNABLE = /^\.harness\/[\w.-]+\.mjs$/;

/** The kit's scripts the project made its own, with the reason (`own` in its answers); an entry that names none of them, or no reason, is a problem. */
function ownScripts(answers, generated, problems) {
  let own = {};
  try {
    own = (answers === null ? null : JSON.parse(normalize(answers)).own) ?? {};
  } catch {
    // Answers that cannot be read own nothing; the kit's own commands say why they cannot.
  }
  const out = new Set();
  for (const [p, why] of Object.entries(typeof own === 'object' && !Array.isArray(own) ? own : {})) {
    if (!Object.hasOwn(generated, p) || !OWNABLE.test(p)) problems.push(`${ANSWERS} makes "${p}" the project's own, which is none of the kit's scripts here.`);
    else if (typeof why !== 'string' || !why.trim()) problems.push(`${ANSWERS} makes ${p} the project's own with no reason: say why, in a sentence.`);
    else out.add(p);
  }
  return out;
}

/** Every problem found, as sentences; an empty list means every check passed. */
export function checkProject(root) {
  const problems = [];
  const at = (p) => path.join(root, ...p.split('/'));
  // Nothing through a link (C30); what may reach the output, as git tracks it (`r.own`, C46).
  const r = readerOf(root);
  const has = (p) => r.has(p);
  const text = (p) => r.text(p);
  const done = (list) => {
    for (const [p, link] of r.links) list.push(`${p} lies under ${link}, a link: the check reads nothing through a link (what it points to may lie outside the project). Put a file of the project's own there.`);
    return list;
  };

  if (!has(LOCK)) return done([`${LOCK} is missing: this project was not prepared by agents-harness.`]);
  const lock = JSON.parse(text(LOCK));
  const generated = lock.generated ?? {};
  // The kit's text of a part: what it last wrote there, or its own rendering, which a conflict
  // resolved to the kit's side holds (C8): either passes, and the next plan records it.
  const kitText = (hash, unit) => hash === generated[unit] || hash === lock.rendered?.[unit];

  // AGENTS.md and CLAUDE.md.
  if (!has('AGENTS.md')) problems.push('AGENTS.md is missing.');
  else {
    const raw = readFileSync(at('AGENTS.md'));
    if (raw.length > LIMIT) problems.push(`AGENTS.md is ${raw.length} bytes, over Codex's ${LIMIT}: Codex would cut the rest off.`);
    const agents = normalize(raw.toString('utf8'));
    const block = blockSpan(agents);
    if (!block) problems.push("AGENTS.md must hold the kit's block exactly once, between its two markers.");
    else if (!kitText(sha256(block + '\n'), BLOCK_KEY))
      problems.push("AGENTS.md: the kit's block was edited by hand. Move the change into the project's own part, outside the block, and put the block back; or keep it: plan and apply record it, and later updates keep it.");
  }
  if (!has('CLAUDE.md') || !normalize(text('CLAUDE.md')).split('\n').includes('@AGENTS.md'))
    problems.push('CLAUDE.md must import the rule book with a line "@AGENTS.md".');

  // What the kit generated; a script he made the project's own (P8) is the project's, with its reason.
  const owned = ownScripts(has(ANSWERS) ? text(ANSWERS) : null, generated, problems);
  for (const [p, hash] of Object.entries(generated)) {
    if (p === BLOCK_KEY || owned.has(p)) continue;
    if (!has(p))
      problems.push(
        p.startsWith('.harness/')
          ? `${p} is missing: plan and apply put it back (the kit's machinery is never left out).`
          : `${p} is missing: put it back, or keep it deleted: plan and apply record that, and later updates leave it out.`,
      );
    else if (!kitText(sha256(text(p)), p))
      problems.push(
        p.startsWith('.harness/')
          ? `${p} was edited by hand. The kit's machinery in .harness/ is the kit's alone (the agents' fence, the project's checks) and never merged: the next plan and apply put the kit's text back. What the edit was for belongs in the project's own files${OWNABLE.test(p) ? `; or, on his word, make the script the project's own: node .harness/choices.mjs own ${p} "why"` : ''}.`
          : `${p} was edited by hand. Move the change into the project's own files and put the kit's text back; or keep it: plan and apply record it, and later updates keep it.`,
      );
  }

  // A conflict the kit's update left in the kit's own text: its block, the files it wrote (not the
  // copies of the project's own skills, which hold the project's text), and its sections.
  for (const [p, region] of kitRegions(r, generated, lock.rendered ?? {}))
    if (CONFLICT.test(region)) problems.push(`${p} holds the markers of a conflict the kit's update left: resolve it (keep what belongs, delete the markers), then commit.`);

  // The project's own rules as git tracks them, and their Claude Code copies (C46).
  const own = ownRules(r, generated);
  const agentsText = has('AGENTS.md') ? normalize(text('AGENTS.md')) : '';
  for (const name of own) {
    const copy = projectCopy(text(`${RULES}/${name}`), name);
    if (copy === null) {
      if (!agentsText.includes(`${RULES}/${name}`))
        problems.push(`${RULES}/${name} has no paths and AGENTS.md never names it, so no agent would find it.`);
    } else if (!has(`${COPIES}/${name}`)) problems.push(`${COPIES}/${name} is missing: run \`node .harness/check.mjs --copies\`.`);
    else if (normalize(text(`${COPIES}/${name}`)) !== copy)
      problems.push(`${COPIES}/${name} differs from its source: edit ${RULES}/${name}, then run \`node .harness/check.mjs --copies\`.`);
  }
  if (r.dir(COPIES)) {
    for (const name of readdirSync(at(COPIES))) {
      const p = `${COPIES}/${name}`;
      if (Object.hasOwn(generated, p) || own.includes(name)) continue;
      if (r.exists(`${RULES}/${name}`)) problems.push(`${p}: its source, ${RULES}/${name}, is not tracked by git, so it has no copy: add it to git, or delete the copy.`);
      else problems.push(`${p} has no source in ${RULES}/: move it there, or delete it.`);
    }
  }

  // The guard's hooks, one per adapter the kit wired (the lock names them).
  // The agents the settings name, or the kit's default agents when they name none.
  const agents = lock.inputs?.settings?.agents ?? DEFAULT_AGENTS;
  const names = Array.isArray(lock.adapters)
    ? lock.adapters
    : [agents.lead ?? 'Claude Code', ...(agents.workers ?? ['Codex'])].map((n) => String(n).toLowerCase());
  for (const [id, file, matchesAll] of [
    ['claude', '.claude/settings.json', (m) => m === undefined || m === '' || m === '*'],
    ['codex', '.codex/hooks.json', (m) => m === undefined || m === '' || m === '*' || m === '.*'],
  ]) {
    if (!names.some((n) => n.includes(id))) continue;
    let data = null;
    try {
      data = has(file) ? JSON.parse(normalize(text(file))) : null;
    } catch {
      problems.push(`${file} is not valid JSON, so ${id}'s guard hook cannot be read.`);
      continue;
    }
    const entries = data?.hooks?.PreToolUse ?? [];
    const ours = entries.find((e) => (e?.hooks ?? []).some((h) => String(h?.command ?? '').includes('.harness/guard.mjs')));
    if (!ours) problems.push(`${file} lacks the guard's PreToolUse hook: the kit's update puts it back.`);
    else if (!matchesAll(ours.matcher)) problems.push(`${file}: the guard's hook must match every tool, not "${ours.matcher}".`);
  }
  if (names.some((n) => n.includes('claude'))) {
    for (const file of ['.claude/settings.json', '.claude/settings.local.json']) {
      try {
        if (has(file) && JSON.parse(normalize(text(file))).disableAllHooks === true)
          problems.push(`${file} sets disableAllHooks, which switches the guard off.`);
      } catch {
        if (file.endsWith('local.json')) problems.push(`${file} is not valid JSON.`);
      }
    }
  }

  // The private context. A repository git cannot read (for example one created by another
  // account, which git refuses as "dubious ownership") fails the check: it is never skipped.
  const inside = git(root, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.ok && existsSync(at('.git')))
    problems.push(`git cannot read this repository${inside.error ? ` (${inside.error})` : ''}, so its checks could not run.`);
  if (inside.ok) {
    if (!git(root, ['check-ignore', '-q', '.harness/run.json']).ok)
      problems.push(".harness/run.json is not ignored by git: it marks a worker's run and is never committed.");
    // The private context, whatever it is (a folder, a file, a link): out of git.
    if (git(root, ['ls-files', '--', '.context']).out.trim())
      problems.push('.context holds files tracked by git: it is private and never committed. Take them out of git (git rm -r --cached .context), then commit.');
    else if (!git(root, ['check-ignore', '-q', '.context']).ok) problems.push('.context is not ignored by git: it is private and never committed.');
    // Only the env template is committed (the kit's rule on environments).
    const template = lock.inputs?.envTemplate ?? '.env.example';
    for (const p of git(root, ['ls-files', '-z']).out.split('\0').filter(Boolean)) {
      const name = p.split('/').pop();
      if (/^(\.env(\..+)?|.+\.env)$/.test(name) && !/\.(example|sample|template)$/.test(name) && p !== template && name !== template)
        problems.push(`${p} is an env file tracked by git: only the template is committed. Move each value to its home (development's to the config module's defaults, a deploy's to its host, a secret to its secret store, a local override to .env.local), then remove the file from git (git rm --cached). Its values are his: an agent moves them only where he lifted the guard's refusal for that file (node .harness/choices.mjs word env-files --on <file>), else he does.`);
    }
    // No file the system or an editor wrote by itself is tracked (git's own matcher reads the list).
    const list = path.join(os.tmpdir(), `harness-system-files-${process.pid}.txt`);
    try {
      writeFileSync(list, SYSTEM_FILES.join('\n') + '\n');
      for (const p of git(root, ['ls-files', '-z', '-c', '-i', `--exclude-from=${list}`]).out.split('\0').filter(Boolean))
        problems.push(`${p} was written by the operating system or an editor, not by the project, and git tracks it: remove it from git (git rm --cached "${p}"); the kit's section of .gitignore keeps it out.`);
    } finally {
      rmSync(list, { force: true });
    }
    const cites = git(root, ['grep', '-z', '-I', '-n', '-o', '-E', '\\.context/[A-Za-z0-9_.-]+', '--', '.', ':!.harness/check.mjs']);
    for (const line of cites.out.split('\n').filter(Boolean)) {
      const [file, at, cited = ''] = line.split('\0');
      const name = cited.slice('.context/'.length);
      if (name && !CONTEXT_NAMES.includes(name))
        problems.push(`${file}:${at} cites .context/${name}: a committed file cites the private context only by its top-level names.`);
    }
  }

  // Each folder's own rule book with those above it; the root's alone is measured above.
  if (inside.ok) {
    const sizes = new Map();
    for (const rel of git(root, ['ls-files', '-co', '--exclude-standard', '-z', '--', ':(glob)**/AGENTS.md', ':(glob)**/AGENTS.override.md']).out.split('\0').filter(Boolean)) if (has(rel)) sizes.set(rel, statSync(at(rel)).size);
    const chains = bookChains(sizes);
    if ((chains.find((c) => c.folder === '')?.bytes ?? 0) <= LIMIT)
      for (const { folder, files, bytes } of chains)
        if (bytes > LIMIT) problems.push(`The rule books Codex reads in ${folder} (${files.join(' + ')}) are ${bytes} bytes, over Codex's ${LIMIT}: Codex would cut the rest off. Move their details into rule files read on demand (${RULES}/).`);
  }

  // The setup's wires (`.harness/lock.json` names those the setup wrote): each starter file still
  // loads the kit's part, the scripts still run its checks and wire the hooks, the hooks are
  // wired in this clone. A wire the project drops on purpose is waived in its answers, with why.
  if (lock.setup) problems.push(...wireProblems(root, lock, inside.ok, r));
  problems.push(...waiverProblems(lock));
  // The kit's check is in every project's gate, so its hooks are in every clone, setup or not.
  if (!(lock.setup?.wires ?? []).includes('hooks') && !Object.hasOwn(lock.inputs?.waive ?? {}, 'hooks')) problems.push(...hookProblems(root, inside.ok));

  // Env templates. A template named with a folder (`apps/web/.env.example`) is a path from the root:
  // each folder's template has its name (C21).
  const template = (lock.inputs?.envTemplate ?? '.env.example').split('/').pop();
  const folder = (r) => {
    const clean = String(r ?? '').replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '').replace(/\/+$/, '');
    return clean && clean !== '.' ? clean + '/' : '';
  };
  const folders = new Set(['', ...(lock.inputs?.packs ?? []).flatMap((p) => p.roots ?? [''])].map(folder));
  for (const folder of folders) {
    const dir = folder ? at(folder) : root;
    if (folder ? !r.dir(folder.replace(/\/$/, '')) : !existsSync(dir)) continue;
    // The local env files, git tracks them or not (C46's exception): their key names alone, never a
    // value, and never through a link.
    const envFiles = readdirSync(dir).filter((n) => /^\.env(\..+)?$/.test(n) && n !== template && !TEMPLATE_NAMES.includes(n));
    if (!envFiles.length) continue;
    const tpl = `${folder}${template}`;
    if (!has(tpl)) {
      problems.push(`${tpl} is missing: ${folder || 'the root'} has env files, and the template must hold every key.`);
      continue;
    }
    const known = envKeys(text(tpl));
    for (const file of envFiles) {
      const missing = [...envKeys(r.text(`${folder}${file}`) ?? '')].filter((k) => !known.has(k));
      if (missing.length) problems.push(`${tpl} lacks keys that ${folder}${file} holds: ${missing.join(', ')}.`);
    }
  }
  problems.push(...toolProblems(root, generated, [agents.lead, ...(agents.workers ?? [])].filter(Boolean), r.own));
  // Codex's copy of the project's MCP servers, once the kit mirrors them (`lock.codexMcp`), from a .mcp.json
  // git tracks: one it does not track is never read, and the kit leaves the section as it is (C11).
  if (lock.codexMcp && !(r.exists('.mcp.json') && !r.tracked('.mcp.json'))) {
    const want = codexMcpSection(r.own.text('.mcp.json'));
    const now = codexMcpPart(text('.codex/config.toml') ?? '').section;
    if (!want.error && (want.section ?? null) !== now)
      problems.push(".codex/config.toml: the kit's section of MCP servers does not match .mcp.json. Plan and apply the kit; never edit the section by hand.");
  }
  return done(problems);
}

/**
 * How the check reads the project (C30, C46): never through a link, on disk or as git stores one
 * (mode 120000), each link met kept to be named; `own` reads only a file git tracks, for what
 * may carry a file's text into the output or into a copy (the project's own rules, the agents'
 * tools, the MCP servers). The rest, C46's exceptions for the check, is read only to compare it
 * with what the kit wrote, or for the key names of a local env file, printing nothing of a value,
 * so the check runs between an apply and its commit as well.
 */
function readerOf(root) {
  const at = (p) => path.join(root, ...p.split('/'));
  const index = git(root, ['ls-files', '-s', '-z']);
  const tracked = new Set();
  const special = new Map();
  for (const entry of index.ok ? index.out.split('\0') : []) {
    const tab = entry.indexOf('\t');
    if (tab < 0) continue;
    const rel = entry.slice(tab + 1);
    tracked.add(rel);
    if (entry.startsWith('120000') || entry.startsWith('160000')) special.set(rel, entry.slice(0, 6));
  }
  const links = new Map();
  const linkOf = (p) => {
    const parts = p.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const rel = parts.slice(0, i).join('/');
      if (special.get(rel) === '120000') return rel;
      let stat;
      try {
        stat = lstatSync(at(rel));
      } catch {
        return null;
      }
      if (stat.isSymbolicLink()) return rel;
    }
    return null;
  };
  const clear = (p) => {
    const link = linkOf(p);
    if (link) links.set(p, link);
    return !link;
  };
  const file = (p) => clear(p) && existsSync(at(p)) && !statSync(at(p)).isDirectory();
  const dir = (p) => clear(p) && existsSync(at(p)) && statSync(at(p)).isDirectory();
  return {
    root,
    tracked: (p) => tracked.has(p),
    trackedIn: (folder) => [...tracked].filter((p) => p.startsWith(`${folder}/`) && !p.slice(folder.length + 1).includes('/')),
    special,
    linkOf,
    links,
    exists: (p) => existsSync(at(p)),
    has: file,
    dir,
    text: (p) => (file(p) ? readFileSync(at(p), 'utf8') : null),
    own: {
      has: (p) => file(p) && tracked.has(p),
      dir,
      text: (p) => (file(p) && tracked.has(p) ? readFileSync(at(p), 'utf8') : null),
    },
  };
}

/** A reader of a folder as it stands (the audit's, and the tools' tests'): every file there, as before the kit is in. */
function plainReader(root) {
  const at = (p) => path.join(root, ...p.split('/'));
  const file = (p) => existsSync(at(p)) && !statSync(at(p)).isDirectory();
  return { has: file, dir: (p) => existsSync(at(p)) && statSync(at(p)).isDirectory(), text: (p) => (file(p) ? readFileSync(at(p), 'utf8') : null) };
}

/** The project's own rule files git tracks (`docs/agents/rules/<name>.md`, not the kit's), on no link: their names. */
function ownRules(r, generated) {
  return r
    .trackedIn(RULES)
    .filter((p) => p.endsWith('.md') && !Object.hasOwn(generated, p) && r.has(p))
    .map((p) => p.slice(RULES.length + 1))
    .sort();
}

/** The kit's section of Codex's project config: the MCP servers of `.mcp.json`, mirrored by the kit. */
export const CODEX_MCP_BEGIN = '# >>> agents-harness: the MCP servers of .mcp.json, mirrored for Codex by compose; edit .mcp.json, never this section';
export const CODEX_MCP_END = '# <<< agents-harness: MCP servers';

/**
 * Codex's project config split into its own part and the kit's section (null without one), the
 * section found by the kit's marker lines whatever their wording in any kit version: from a line
 * that begins `# >>> agents-harness` to the next that begins `# <<< agents-harness`.
 */
export function codexMcpPart(configText) {
  const t = normalize(configText ?? '');
  const lines = t.split('\n');
  const b = lines.findIndex((l) => l.startsWith('# >>> agents-harness'));
  const e = b < 0 ? -1 : lines.findIndex((l, i) => i > b && l.startsWith('# <<< agents-harness'));
  if (b < 0 || e < 0) return { own: t, section: null };
  return { own: [...lines.slice(0, b), ...lines.slice(e + 1)].join('\n'), section: lines.slice(b, e + 1).join('\n') + '\n' };
}

const tomlKey = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k));
const tomlString = (s) => JSON.stringify(String(s));

/**
 * The kit's section for the servers of `.mcp.json` (its text): `{ section, mirrored, skipped }`,
 * section null when there is nothing to mirror; `{ error }` when `.mcp.json` is not JSON. A
 * server with an env or headers is left to set up by hand: `.mcp.json` expands `${VAR}` there,
 * and Codex does not.
 */
export function codexMcpSection(mcpText) {
  let servers;
  try {
    servers = JSON.parse(normalize(mcpText ?? '{}')).mcpServers ?? {};
  } catch {
    return { error: '.mcp.json is not valid JSON.' };
  }
  const lines = [CODEX_MCP_BEGIN];
  const mirrored = [];
  const skipped = [];
  for (const [name, s] of Object.entries(servers).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    const type = s?.type ?? (s?.command ? 'stdio' : null);
    if (Object.keys(s?.env ?? {}).length || Object.keys(s?.headers ?? {}).length) skipped.push(`${name} (its env or headers)`);
    else if (type === 'stdio' && s.command) {
      lines.push('', `[mcp_servers.${tomlKey(name)}]`, `command = ${tomlString(s.command)}`);
      if (s.args?.length) lines.push(`args = [${s.args.map(tomlString).join(', ')}]`);
      mirrored.push(name);
    } else if (['http', 'streamable-http'].includes(type) && s.url) {
      lines.push('', `[mcp_servers.${tomlKey(name)}]`, `url = ${tomlString(s.url)}`);
      mirrored.push(name);
    } else skipped.push(`${name} (a ${type ?? 'server'} Codex does not take from here)`);
  }
  if (!mirrored.length && !skipped.length) return { section: null, mirrored, skipped };
  if (skipped.length) lines.push('', `# Not mirrored, set up by hand where Codex needs them: ${skipped.join(', ')}.`);
  lines.push(CODEX_MCP_END);
  return { section: lines.join('\n') + '\n', mirrored, skipped };
}

/** Where the project records its agents' tools, one row each (the rule book's "The agents' tools are chosen for what the project needs"). */
export const TOOLS_FILE = 'docs/agents/tools.md';
const TOOL_COLUMNS = ['Tool', 'Kind', 'Agents', 'For', 'Source', 'Version', 'Checked'];
const TOOL_KINDS = ['MCP server', 'plugin', 'skill'];

/**
 * Where each agent of the kit's registry keeps its tools in a project (the kit's tests keep this,
 * and `SKILLS_SOURCE`, equal to `lib/agents.mjs`). A project's own skill has one source,
 * `SKILLS_SOURCE`, whoever leads; the kit writes every other agent's copy of it from there.
 */
export const SKILLS_SOURCE = '.agents/skills';
export const AGENT_PLACES = {
  claude: { name: 'Claude Code', match: /claude/i, skills: '.claude/skills', mcp: '.mcp.json' },
  codex: { name: 'Codex', match: /codex/i, skills: '.agents/skills', mcp: '.codex/config.toml' },
};
const placeOf = (name) => Object.keys(AGENT_PLACES).find((id) => AGENT_PLACES[id].match.test(String(name))) ?? null;

/** The rows of the tools record, by tool name, and the problems of the record itself. */
export function toolRows(source) {
  const rows = new Map();
  const problems = [];
  const lines = normalize(source).split('\n').filter((l) => l.trim().startsWith('|'));
  const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim().replace(/^`(.*)`$/, '$1'));
  if (!lines.length || cells(lines[0]).join('|') !== TOOL_COLUMNS.join('|'))
    return { rows, problems: [`${TOOLS_FILE} needs a table headed | ${TOOL_COLUMNS.join(' | ')} |.`] };
  for (const line of lines.slice(1)) {
    const c = cells(line);
    if (c.every((x) => /^:?-+:?$/.test(x))) continue;
    const row = Object.fromEntries(TOOL_COLUMNS.map((k, i) => [k, c[i] ?? '']));
    const empty = TOOL_COLUMNS.filter((k) => !row[k]);
    if (empty.length) problems.push(`${TOOLS_FILE}: the row for "${row.Tool || '?'}" lacks its ${empty.join(', ')}.`);
    else if (!TOOL_KINDS.includes(row.Kind)) problems.push(`${TOOLS_FILE}: the kind of "${row.Tool}" is "${row.Kind}"; it is one of ${TOOL_KINDS.join(', ')}.`);
    else if (!/^\d{4}-\d{2}-\d{2}$/.test(row.Checked)) problems.push(`${TOOLS_FILE}: "${row.Tool}" was checked on "${row.Checked}"; write the date as YYYY-MM-DD.`);
    rows.set(row.Tool, row);
  }
  return { rows, problems };
}

/** The MCP servers of Codex's project config, read without a TOML parser: name, command, args, url. */
export function codexServers(source) {
  const out = [];
  const text = normalize(source);
  const header = /^\[mcp_servers\.(?:"([^"]+)"|([A-Za-z0-9_-]+))\][ \t]*$/gm;
  const value = (body, key) => {
    const m = new RegExp(`^\\s*${key}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|'([^']*)')`, 'm').exec(body);
    return m ? (m[1] ?? m[2]) : undefined;
  };
  let m;
  while ((m = header.exec(text))) {
    const rest = text.slice(m.index + m[0].length);
    const next = rest.search(/^\[/m);
    const body = next < 0 ? rest : rest.slice(0, next);
    const list = /^\s*args\s*=\s*\[([\s\S]*?)\]/m.exec(body);
    const args = list ? [...list[1].matchAll(/"((?:[^"\\]|\\.)*)"|'([^']*)'/g)].map((a) => a[1] ?? a[2]) : [];
    out.push({ name: m[1] ?? m[2], command: value(body, 'command'), args, url: value(body, 'url') });
  }
  return out;
}

/**
 * The package a launcher starts, and its version: `{ spec, version }` (version null when it is
 * not exact), or null when the command is not a package launcher (a script or a binary).
 */
export function launchedPackage(command, args = []) {
  const base = String(command ?? '').split(/[\\/]/).pop().toLowerCase().replace(/\.(cmd|exe|bat|ps1)$/, '');
  // Windows wraps a launcher in `cmd /c`.
  if (base === 'cmd' && /^\/c$/i.test(args[0] ?? '')) return launchedPackage(args[1], args.slice(2));
  let rest = [...args];
  let family = null;
  if (['npx', 'pnpx', 'bunx'].includes(base)) family = 'npm';
  else if (['pnpm', 'yarn'].includes(base) && rest[0] === 'dlx') [family, rest] = ['npm', rest.slice(1)];
  else if (base === 'bun' && rest[0] === 'x') [family, rest] = ['npm', rest.slice(1)];
  else if (base === 'uvx') family = 'pypi';
  else if (base === 'uv' && rest[0] === 'tool' && rest[1] === 'run') [family, rest] = ['pypi', rest.slice(2)];
  else if (base === 'pipx' && rest[0] === 'run') [family, rest] = ['pypi', rest.slice(1)];
  if (!family) return null;
  const named = rest.findIndex((a) => ['-p', '--package', '--from', '--spec'].includes(a));
  const spec = named >= 0 ? rest[named + 1] : rest.find((a) => !a.startsWith('-'));
  if (!spec) return { spec: '(no package)', version: null };
  const exact =
    family === 'npm'
      ? /^(?:@[\w.-]+\/)?[\w.-]+@(\d+\.\d+\.\d+(?:[-+][\w.-]+)?)$/.exec(spec)
      : /^[\w.-]+(?:\[[\w,.-]+\])?(?:==|@)(\d+(?:\.\d+)+(?:[-+.\w]*)?)$/.exec(spec);
  return { spec, version: exact ? exact[1] : null };
}

/**
 * The agents' tools in the project's files: `{ found, problems }`, each found tool with its file,
 * its kind, its name and, for an MCP server, how it starts. The skills the kit wrote (the lock's
 * `generated`) are the kit's, not the project's tools.
 */
export function agentTools(root, generated = {}, reader = plainReader(root)) {
  const at = (p) => path.join(root, ...p.split('/'));
  const read = (p) => reader.text(p);
  const problems = [];
  const found = [];
  const mcp = read('.mcp.json');
  if (mcp !== null) {
    try {
      for (const [name, s] of Object.entries(JSON.parse(normalize(mcp)).mcpServers ?? {}))
        found.push({ file: '.mcp.json', kind: 'MCP server', name, command: s?.command, args: s?.args ?? [], url: s?.url });
    } catch {
      problems.push('.mcp.json is not valid JSON, so its MCP servers cannot be read.');
    }
  }
  const codex = read('.codex/config.toml');
  // The kit's section mirrors .mcp.json, whose servers are counted already.
  if (codex !== null) for (const s of codexServers(codexMcpPart(codex).own)) found.push({ file: '.codex/config.toml', kind: 'MCP server', ...s });
  const settings = read('.claude/settings.json');
  if (settings !== null) {
    try {
      for (const [name, on] of Object.entries(JSON.parse(normalize(settings)).enabledPlugins ?? {}))
        if (on === true) found.push({ file: '.claude/settings.json', kind: 'plugin', name });
    } catch {
      // Settings that are not valid JSON are reported with the guard's hooks.
    }
  }
  const skills = new Map();
  for (const dir of Object.values(AGENT_PLACES).map((p) => p.skills)) {
    if (!reader.dir(dir)) continue;
    for (const entry of readdirSync(at(dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}/SKILL.md`;
      if (!entry.isDirectory() || !reader.has(rel) || Object.hasOwn(generated, rel)) continue;
      if (skills.has(entry.name)) skills.get(entry.name).dirs.push(dir);
      else {
        const tool = { file: `${dir}/${entry.name}/`, kind: 'skill', name: entry.name, dirs: [dir] };
        skills.set(entry.name, tool);
        found.push(tool);
      }
    }
  }
  return { found, problems };
}

/**
 * The agents the kit wires when the settings name none: the kit's own defaults
 * (`lib/settings.mjs`, `DEFAULT_SETTINGS.agents`; a kit test keeps the two equal).
 */
export const DEFAULT_AGENTS = Object.freeze({ lead: 'Claude Code', workers: Object.freeze(['Codex']) });

/**
 * Why a file of one of the project's own skills is left out of its copies, or null: the kit's own
 * rule (`lib/paths.mjs`, `copyLeftOut`), kept here so the check needs nothing of the kit (a kit test
 * keeps the two equal). Its path in the skill (`<name>/<rel>`) holds a "#", a ":", a control
 * character, a part ending in a dot or a space, or a `.git` part, or leaves the skill; or its bytes
 * are not text. `bytes` null judges the name alone.
 */
export function copyLeftOut(rel, bytes = null) {
  const parts = rel.split(/[\\/]/);
  const named =
    rel.includes('#') ||
    /[\u0000-\u001f\u007f]/.test(rel) ||
    rel.includes(':') ||
    rel.includes('\\') ||
    /^[\\/]/.test(rel) ||
    parts.includes('..') ||
    parts.some((part) => /[. ]$/.test(part) || part.toLowerCase() === '.git') ||
    !rel;
  if (named) return 'its name';
  if (bytes === null) return null;
  const text = bytes.toString('utf8');
  return Buffer.from(text, 'utf8').equals(bytes) && !text.includes('\0') ? null : 'not text';
}

/**
 * Which of these paths the repository's own `.gitignore` files would ignore: the ones git tracks,
 * as the working tree holds them, with every `.gitignore` under `within` (a copy's own), in a scratch
 * repository of their own. Never `.git/info/exclude` or a machine's global excludes, so the answer
 * is the same on every machine and in CI (the kit's own rule: `lib/ignore.mjs`, `repoIgnored`).
 */
function repoIgnored(root, paths, within) {
  if (!paths.length) return new Set();
  const listed = git(root, ['ls-files', '-z', '--', ':(glob)**/.gitignore']).out.split('\0').filter(Boolean);
  const below = [];
  const walk = (rel) => {
    const dir = path.join(root, ...rel.split('/'));
    if (!existsSync(dir)) return;
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) walk(`${rel}/${e.name}`);
      else if (e.name === '.gitignore') below.push(`${rel}/${e.name}`);
    }
  };
  walk(within);
  const scratch = mkdtempSync(path.join(os.tmpdir(), 'harness-check-'));
  try {
    const empty = path.join(scratch, '.harness-empty');
    writeFileSync(empty, '');
    for (const rel of new Set([...listed, ...below])) {
      const from = path.join(root, ...rel.split('/'));
      if (!existsSync(from)) continue;
      const to = path.join(scratch, 'tree', ...rel.split('/'));
      mkdirSync(path.dirname(to), { recursive: true });
      writeFileSync(to, readFileSync(from));
    }
    mkdirSync(path.join(scratch, 'tree'), { recursive: true });
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
    Object.assign(env, { GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: empty, GIT_ATTR_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: scratch });
    const run = (args, input) => execFileSync('git', ['-c', `core.excludesFile=${empty}`, ...args], { cwd: path.join(scratch, 'tree'), env, input, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] });
    run(['init', '-q', '.']);
    let out = '';
    try {
      out = run(['check-ignore', '--no-index', '-z', '--stdin'], paths.join('\0') + '\0');
    } catch (error) {
      out = error.stdout?.toString() ?? '';
    }
    return new Set(out.split('\0').filter(Boolean));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/**
 * Whether a skill's copy (`copy`, a folder of the project) holds exactly what its source holds, by
 * the kit's one rule of what a copy holds (C22): of the source, the files git tracks; of the copy,
 * its files; on both sides less a link, two names one letter case apart, a file whose name not every
 * system can hold or whose bytes are not text (`copyLeftOut`), and a path the repository's own
 * ignore rules would ignore at the copy.
 */
function sameSkill(root, source, copy) {
  const at = (rel) => path.join(root, ...rel.split('/'));
  if (!existsSync(at(source)) || !existsSync(at(copy))) return false;
  const name = source.split('/').pop();
  const list = (dir, rel = '') =>
    readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isSymbolicLink() ? [] : e.isDirectory() ? list(dir, `${rel}${e.name}/`) : [`${rel}${e.name}`]));
  const tracked = new Set(git(root, ['ls-files', '-z', '--', `${source}/`]).out.split('\0').filter(Boolean).map((p) => p.slice(source.length + 1)));
  const lower = new Map();
  for (const rel of tracked) lower.set(rel.toLowerCase(), (lower.get(rel.toLowerCase()) ?? 0) + 1);
  const texts = (base, keep) => {
    const out = new Map();
    for (const rel of list(at(base))) {
      if (!keep(rel) || lower.get(rel.toLowerCase()) > 1 || copyLeftOut(`${name}/${rel}`)) continue;
      let bytes;
      try {
        bytes = readFileSync(path.join(at(base), ...rel.split('/')));
      } catch {
        continue;
      }
      if (!copyLeftOut(`${name}/${rel}`, bytes)) out.set(rel, normalize(bytes.toString('utf8')));
    }
    return out;
  };
  const a = texts(source, (rel) => tracked.has(rel));
  const b = texts(copy, () => true);
  const ignored = repoIgnored(root, [...new Set([...a.keys(), ...b.keys()])].map((rel) => `${copy}/${rel}`), copy);
  for (const rel of [...a.keys(), ...b.keys()])
    if (ignored.has(`${copy}/${rel}`)) {
      a.delete(rel);
      b.delete(rel);
    }
  return a.size === b.size && [...a].every(([rel, t]) => b.get(rel) === t);
}

/**
 * Each agent tool in the project's files, recorded, pinned, and in place for every agent its row
 * names (see the header). `agents` are the names the project's settings give; an agent the
 * registry does not hold has no place to check.
 */
export function toolProblems(root, generated = {}, agents = [], reader = plainReader(root)) {
  const { found, problems } = agentTools(root, generated, reader);
  if (!found.length) return problems;
  const mcpNames = (id) => {
    const file = AGENT_PLACES[id].mcp;
    const text = reader.text(file);
    if (text === null) return [];
    try {
      return file.endsWith('.json') ? Object.keys(JSON.parse(normalize(text)).mcpServers ?? {}) : codexServers(text).map((s) => s.name);
    } catch {
      return [];
    }
  };
  const record = reader.text(TOOLS_FILE);
  const { rows, problems: recordProblems } = record === null ? { rows: new Map(), problems: [] } : toolRows(record);
  problems.push(...recordProblems);
  for (const tool of found) {
    const row = rows.get(tool.name);
    const where = `${tool.file}: the ${tool.kind} "${tool.name}"`;
    if (!row) {
      problems.push(`${where} has no row in ${TOOLS_FILE}: record what it is for, its source, its exact version and the date it was checked ("The agents' tools are chosen for what the project needs", in AGENTS.md).`);
      continue;
    }
    if (row.Kind !== tool.kind) problems.push(`${where} is recorded in ${TOOLS_FILE} as a ${row.Kind}.`);
    // The agents it serves: "all" (the project's agents), or names the settings give.
    const named = /^all$/i.test(row.Agents) ? agents : row.Agents.split(/\s*(?:,|\band\b)\s*/).filter(Boolean);
    const strangers = named.filter((n) => !agents.some((a) => a.toLowerCase() === n.toLowerCase()));
    if (agents.length && strangers.length) problems.push(`${TOOLS_FILE}: "${tool.name}" names ${strangers.join(', ')}, which the project's settings do not.`);
    const served = [...new Set(named.map(placeOf).filter(Boolean))];
    if (tool.kind === 'plugin' && named.length !== 1) problems.push(`${TOOLS_FILE}: the plugin "${tool.name}" belongs to one agent; name it in its row.`);
    if (tool.kind === 'skill') {
      // One source whoever leads; the kit writes every other agent's copy from it.
      const outside = tool.dirs.filter((d) => d !== SKILLS_SOURCE);
      if (outside.length)
        problems.push(`${where}: a skill's one source is ${SKILLS_SOURCE}/${tool.name}/, whoever leads. Move it there from ${outside.map((d) => `${d}/${tool.name}/`).join(', ')}, then plan and apply: the kit writes Claude Code's copy from it.`);
      else
        for (const id of served) {
          const dir = AGENT_PLACES[id].skills;
          if (dir !== SKILLS_SOURCE && !(reader.dir(`${SKILLS_SOURCE}/${tool.name}`) && reader.dir(`${dir}/${tool.name}`) && sameSkill(root, `${SKILLS_SOURCE}/${tool.name}`, `${dir}/${tool.name}`)))
            problems.push(`${where}: ${AGENT_PLACES[id].name}'s copy in ${dir}/${tool.name}/ is missing or differs from its source; plan and apply write it again.`);
        }
    }
    if (tool.kind === 'MCP server' && tool.file === '.mcp.json')
      for (const id of served)
        if (AGENT_PLACES[id].mcp !== '.mcp.json' && !mcpNames(id).includes(tool.name))
          problems.push(`${where} is not in ${AGENT_PLACES[id].mcp} for ${AGENT_PLACES[id].name}, which its row names: the kit mirrors it once that part is proven; until then he adds it there, or the row names only the agents that have it.`);
    if (tool.kind !== 'MCP server' || tool.url) continue;
    const pkg = launchedPackage(tool.command, tool.args);
    if (!pkg) continue;
    if (!pkg.version) problems.push(`${where} starts ${pkg.spec} with no exact version: pin it (for example name@1.2.3), never "@latest".`);
    else if (pkg.version !== row.Version) problems.push(`${where} starts version ${pkg.version}, but its row in ${TOOLS_FILE} says ${row.Version}.`);
  }
  return problems;
}

const WIRES = ['eslint-config', 'prettier-config', 'lint-staged-config', 'check-script', 'prepare-script', 'dev-dependencies', 'prettierignore', 'hooks', 'launch'];
const CODE = ['js', 'mjs', 'cjs', 'ts', 'mts', 'cts'];
/**
 * The config of each tool the kit has a part in: `files`, every name the tool reads, in the order it
 * takes them where a folder holds more than one (measured with the versions the packs pin, ESLint
 * 10.13.0, Prettier 3.9.10 and lint-staged 17.6.0, by the kit's `npm run proof:config-order`); `key`, what makes a package file one;
 * `starter`, the one the setup writes; `kit`, the kit's part it loads.
 */
export const CONFIGS = {
  'eslint-config': { tool: 'ESLint', kit: '.harness/enforce/eslint.mjs', starter: 'eslint.config.mjs', files: CODE.map((ext) => `eslint.config.${ext}`) },
  'prettier-config': {
    tool: 'Prettier',
    kit: '.harness/enforce/prettier.mjs',
    starter: 'prettier.config.mjs',
    key: 'prettier',
    files: [
      'package.json',
      'package.yaml',
      ...['', '.json', '.yml', '.yaml', '.json5'].map((ext) => `.prettierrc${ext}`),
      ...['js', 'ts', 'mjs', 'mts', 'cjs', 'cts'].flatMap((ext) => [`.prettierrc.${ext}`, `prettier.config.${ext}`]),
      '.prettierrc.toml',
    ],
  },
  'lint-staged-config': {
    tool: 'lint-staged',
    kit: '.harness/enforce/lint-staged.mjs',
    starter: 'lint-staged.config.mjs',
    key: 'lint-staged',
    files: [
      ...['', '.cjs', '.cts', '.js', '.json', '.mjs', '.mts', '.ts', '.yaml', '.yml'].map((ext) => `.lintstagedrc${ext}`),
      ...['cjs', 'cts', 'js', 'mjs', 'mts', 'ts'].map((ext) => `lint-staged.config.${ext}`),
      'package.json',
      'package.yaml',
      'package.yml',
    ],
  },
};

/**
 * What a file of one of the tool's names gives it: its text, or a package file's key alone; null where
 * it gives nothing. A package file in YAML is read by its lines (the kit has no YAML parser): its key at
 * the start of one, with what is indented under it; one written as JSON, as JSON.
 */
export function configText(wire, file, text) {
  const { key } = CONFIGS[wire];
  if (text === null || !/(^|\/)package\.(json|ya?ml)$/.test(file)) return text;
  try {
    const value = JSON.parse(normalize(text))?.[key];
    return value ? JSON.stringify(value) : null;
  } catch {
    if (file.endsWith('.json')) return null;
    return new RegExp(`^(["']?)${key}\\1[ \\t]*:(.*(?:\\n(?:[ \\t#].*)?)*)`, 'm').exec(normalize(text))?.[2] ?? null;
  }
}

/** The config the tool reads at the project's root, `{ file, text }`, or null. `read` gives a file's text, or null. */
export function configIn(wire, read) {
  for (const file of CONFIGS[wire].files) {
    const text = configText(wire, file, read(file));
    if (text !== null) return { file, text };
  }
  return null;
}

/** Why the kit's part does not hold through this config, with what to do; null where it is loaded. */
export function configProblem(wire, { file, text }) {
  const { tool, kit, starter, key } = CONFIGS[wire];
  const code = CODE.some((ext) => file.endsWith(`.${ext}`));
  // Loaded by its path in a string of the code, its comments left out (a string may hold what opens
  // one: a glob); elsewhere only Prettier loads a module: the one its config names, and nothing else.
  const bare = () => text.replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, string) => string ?? ' ');
  const loaded = code
    ? new RegExp(`(["'\`])[^"'\`\\n]*${kit.replaceAll('.', '\\.')}\\1`).test(bare())
    : tool === 'Prettier' && text.replace(/(^|\s)#.*$/gm, '').trim().replace(/^(["'])(.*)\1$/, '$2') === `./${kit}`;
  if (loaded) return null;
  const waive = `or waive "${wire}" for a time, with the reason and its end.`;
  const name = file.startsWith('package.') ? `the "${key}" key of ${file}` : file;
  if (code) return `${name}, the config ${tool} reads here, does not load ${kit}: import it there, ${waive}`;
  return `${name}, the config ${tool} reads here, cannot load ${kit}: move its options into ${starter}, after the kit's, and remove it, ${waive}`;
}
const HOOK_MARK = 'agents-harness: runs the kit';

/**
 * What is wrong with the answers' waivers (F4): a check that holds a rule is waived for a time, with its
 * reason and its end, a day counted in UTC; only the previews may be waived for good, and a date given
 * them ends them too.
 */
function waiverProblems(lock, now = new Date()) {
  const problems = [];
  const today = now.toISOString().slice(0, 10);
  for (const [name, value] of Object.entries(lock.inputs?.waive ?? {})) {
    if (!WIRES.includes(name)) continue;
    const dated = typeof value === 'object' && value !== null;
    const until = dated ? value.until : undefined;
    const why = dated ? value.why : value;
    if (until === undefined) {
      if (name !== 'launch') problems.push(`The answers waive "${name}" with no end: it holds a rule, so it is waived for a time, his word, with its reason and its end: "${name}": { "why": ${JSON.stringify(String(why ?? ''))}, "until": "YYYY-MM-DD" }.`);
    } else if (typeof until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(until) || Number.isNaN(Date.parse(`${until}T00:00:00Z`)))
      problems.push(`The waiver of "${name}" ends on ${JSON.stringify(until)}, which is no day: "until" takes YYYY-MM-DD.`);
    else if (until <= today) problems.push(`The waiver of "${name}" ended on ${until} (UTC) (${why}): meet the check now, or he gives the waiver a new end, with its reason.`);
  }
  return problems;
}

/** What is wrong with the setup's wires, as sentences; nothing read through a link (`r`, C30). */
function wireProblems(root, lock, inGit, r = readerOf(root)) {
  const problems = [];
  const waive = lock.inputs?.waive ?? {};
  for (const name of Object.keys(waive)) if (!WIRES.includes(name)) problems.push(`The answers waive "${name}", which is not one of the setup's checks (${WIRES.join(', ')}).`);
  const wires = (lock.setup.wires ?? []).filter((w) => !Object.hasOwn(waive, w));
  let pkg = null;
  try {
    pkg = r.has('package.json') ? JSON.parse(normalize(r.text('package.json'))) : null;
  } catch {
    problems.push('package.json is not valid JSON.');
  }
  for (const wire of wires) {
    if (CONFIGS[wire]) {
      const { kit, starter } = CONFIGS[wire];
      const found = configIn(wire, (file) => r.text(file));
      const problem = found ? configProblem(wire, found) : `${starter} is missing: it loads the kit's part (${kit}).`;
      if (problem) problems.push(problem);
    } else if (wire === 'check-script') {
      if (!String(pkg?.scripts?.check ?? '').includes('node .harness/check.mjs')) problems.push('package.json: the "check" script must run `node .harness/check.mjs`, the kit\'s own checks.');
    } else if (wire === 'prepare-script') {
      if (!String(pkg?.scripts?.prepare ?? '').includes('.harness/hooks.mjs install')) problems.push('package.json: the "prepare" script must run `node .harness/hooks.mjs install`, so each clone wires its hooks.');
    } else if (wire === 'dev-dependencies') {
      const declared = { ...(pkg?.dependencies ?? {}), ...(pkg?.devDependencies ?? {}) };
      const missing = (lock.setup.needs ?? []).filter((n) => !Object.hasOwn(declared, n));
      if (missing.length) problems.push(`package.json does not declare what the kit's enforcer files import: ${missing.join(', ')}.`);
    } else if (wire === 'prettierignore') {
      if (!r.has('.prettierignore') || !r.text('.prettierignore').includes('# >>> agents-harness'))
        problems.push(".prettierignore lacks the kit's section, so formatting would rewrite the kit's files: run the kit's setup again.");
    } else if (wire === 'launch') {
      let names = [];
      try {
        names = (JSON.parse(normalize(r.text('.claude/launch.json'))).configurations ?? []).map((c) => c?.name);
      } catch {
        // Missing or unreadable: every app is reported below.
      }
      for (const app of lock.setup.apps ?? []) if (!names.includes(app)) problems.push(`.claude/launch.json has no dev server named "${app}".`);
    } else if (wire === 'hooks') problems.push(...hookProblems(root, inGit));
  }
  return problems;
}

/**
 * The hooks folder git uses here (`--git-path hooks`, which follows `core.hooksPath`), when the kit may
 * read and write in it (C41): inside the repository's own git folder, or the common one its worktrees
 * share, with no link from there down. Otherwise `dir` is null and `why` says whose it is.
 */
export function hooksFolder(root) {
  const ask = (...args) => git(root, args).out.trim();
  const rel = ask('rev-parse', '--git-path', 'hooks');
  if (!rel) return { dir: null, why: 'git named no hooks folder' };
  const dir = path.resolve(root, rel);
  for (const named of [ask('rev-parse', '--git-dir'), ask('rev-parse', '--git-common-dir')]) {
    if (!named) continue;
    const base = path.resolve(root, named);
    const rest = path.relative(base, dir);
    if (rest.startsWith('..') || path.isAbsolute(rest)) continue;
    const parts = rest.split(path.sep).filter(Boolean);
    if (!parts.some((_, i) => lstatSync(path.join(base, ...parts.slice(0, i + 1)), { throwIfNoEntry: false })?.isSymbolicLink())) return { dir, why: null };
  }
  const custom = ask('config', '--get', 'core.hooksPath');
  return { dir: null, why: custom ? `core.hooksPath is "${custom}"` : `the hooks folder (${rel}) lies on a link, or outside this repository's git folder` };
}

/** The name of the kit's hook among those git itself configures (`hook.<name>.command`, git 2.54 and later). */
export const besideName = (hook) => `agents-harness-${hook}`;

/**
 * Why git does not run the kit's hook in this clone, in words, or null where it does: by the kit's own
 * file in git's hooks folder, or beside another's as a hook git configures, as git itself lists them.
 */
export function unwired(root, hook) {
  const { dir } = hooksFolder(root);
  const file = dir && path.join(dir, hook);
  if (file && lstatSync(file, { throwIfNoEntry: false })?.isFile() && readFileSync(file, 'utf8').includes(HOOK_MARK)) return null;
  const listed = git(root, ['hook', 'list', hook]).out.split(/\r?\n/);
  if (listed.includes(besideName(hook))) return null;
  if (listed.some((line) => line.endsWith(`disabled\t${besideName(hook)}`))) return `is switched off in git's settings (hook.${besideName(hook)}.enabled, or hook.${hook}.enabled): take that out`;
  return 'is not wired in this clone: run `node .harness/hooks.mjs install` (a "prepare" script that runs it does so on each install)';
}

/** What keeps the kit's hooks from running in this clone, as sentences; a clone in CI makes no commits or pushes, so there it is not asked. */
function hookProblems(root, inGit) {
  if (!inGit || process.env.CI === 'true') return [];
  return ['pre-commit', 'pre-push'].map((hook) => [hook, unwired(root, hook)]).filter(([, why]) => why).map(([hook, why]) => `The ${hook} hook ${why}.`);
}

/**
 * Writes the copies of the project's own rules; returns their paths. Each comes from a file git
 * tracks, on no link (C46, C30); each goes where no link and no other repository lies on its way
 * (C30, C41), all checked before anything is written; each is written whole (`replaceWhole`, C42).
 * Throws, naming what stops it, before writing anything.
 */
export function writeCopies(root) {
  const at = (p) => path.join(root, ...p.split('/'));
  const r = readerOf(root);
  const lockText = r.text(LOCK);
  const generated = lockText === null ? {} : JSON.parse(lockText).generated ?? {};
  const copies = ownRules(r, generated)
    .map((name) => ({ name, copy: projectCopy(r.text(`${RULES}/${name}`), name) }))
    .filter(({ copy }) => copy !== null);
  const stops = [];
  for (const { name } of copies) {
    const p = `${COPIES}/${name}`;
    const link = r.linkOf(p);
    if (link) stops.push(`${p} lies under ${link}, a link: the check never writes through a link (what it points to may lie outside the project). Put a folder of the project's own there.`);
    const out = boundaryOf(r, p);
    if (out) stops.push(out);
  }
  for (const [p, link] of r.links) if (!stops.some((s) => s.startsWith(p))) stops.push(`${p} lies under ${link}, a link: the check reads nothing through a link.`);
  if (stops.length) throw new Error(`Nothing was written:\n${[...new Set(stops)].map((s) => `- ${s}`).join('\n')}`);
  const written = [];
  const temp = tempFolder(root);
  try {
    for (const { name, copy } of copies) {
      mkdirSync(at(COPIES), { recursive: true });
      replaceWhole(at(`${COPIES}/${name}`), Buffer.from(copy, 'utf8'), temp);
      written.push(`${COPIES}/${name}`);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return written;
}

/**
 * Why a path the check writes would leave the project's own repository (C41), or null: git stores
 * it, or a folder on its way, as a submodule (mode 160000); a folder on its way holds a repository
 * of its own; or it resolves inside the git folder.
 */
function boundaryOf(r, p) {
  const parts = p.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const rel = parts.slice(0, i).join('/');
    if (r.special.get(rel) === '160000') return `${p} lies in ${rel}, a submodule (a repository of its own): the check writes only into the project's own repository.`;
    if (i < parts.length && existsSync(path.join(r.root, ...parts.slice(0, i), '.git')))
      return `${p} lies in ${rel}, which holds a repository of its own (.git): the check writes only into the project's own repository.`;
  }
  const gitDir = git(r.root, ['rev-parse', '--git-dir']);
  if (!gitDir.ok) return null;
  const real = (dir) => (existsSync(dir) ? realpathSync.native(dir) : null);
  const inGit = real(path.resolve(r.root, gitDir.out.trim()));
  for (let i = parts.length; i > 0; i--) {
    const there = real(path.join(r.root, ...parts.slice(0, i)));
    if (!there) continue;
    const rel = path.relative(inGit, there);
    if (inGit && (rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel)))) return `${p} resolves inside the repository's git folder: the check never writes there.`;
    break;
  }
  return null;
}

/** Where a new file waits to be renamed into place: in the repository's git folder (`harness-tmp/`), else beside nothing of git's (none outside git). */
function tempFolder(root) {
  const gitDir = git(root, ['rev-parse', '--git-dir']);
  const dir = gitDir.ok ? path.resolve(root, gitDir.out.trim(), 'harness-tmp') : mkdtempSync(path.join(os.tmpdir(), 'harness-copies-'));
  mkdirSync(dir, { recursive: true });
  return dir;
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * A file written whole, as the kit's own writer writes one (`lib/files.mjs`, `replaceFile`; a kit test
 * keeps the two alike, since the check needs nothing of the kit): every byte to a new file in
 * `tempDir`, flushed, then renamed into its place, the rename tried again while Windows holds the
 * file a moment; a hard link at the path is broken, never written through, and a write that stops
 * leaves the old file or the new one. A new file beside it only when the temp folder lies on another
 * volume (EXDEV). The file keeps its mode where the system has one.
 */
export function replaceWhole(file, bytes, tempDir, { write = writeSync } = {}) {
  const mode = process.platform !== 'win32' && existsSync(file) ? statSync(file).mode & 0o7777 : null;
  const attempt = (dir) => {
    const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now().toString(36)}.harness-new`);
    try {
      const fd = openSync(temp, 'wx');
      try {
        for (let done = 0; done < bytes.length; ) {
          const wrote = write(fd, bytes, done, bytes.length - done);
          if (!(wrote > 0)) throw Object.assign(new Error(`writing ${file} stopped after ${done} of ${bytes.length} bytes`), { code: 'ESHORTWRITE' });
          done += wrote;
        }
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      if (mode !== null) chmodSync(temp, mode);
      for (let tries = 1; ; tries++) {
        try {
          renameSync(temp, file);
          break;
        } catch (error) {
          if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || tries === 5) throw error;
          pause(20 * tries);
        }
      }
    } finally {
      rmSync(temp, { force: true });
    }
  };
  try {
    attempt(tempDir);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    attempt(path.dirname(file));
  }
}

/** Whether this file runs as the command itself, its path compared as the file system resolves it (a linked folder on the way). */
function runAsItself(url) {
  try {
    return realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(url);
  }
}

if (process.argv[1] && runAsItself(import.meta.url)) {
  // The project's root on its real path, as git names its files (C46: the copies come from them).
  const root = realpathSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'));
  if (process.argv.includes('--copies')) {
    try {
      const written = writeCopies(root);
      console.log(written.length ? `Wrote:\n${written.map((p) => `- ${p}`).join('\n')}` : 'No copies to write.');
    } catch (error) {
      console.error(error.message);
      process.exit(1);
    }
  } else {
    const problems = checkProject(root);
    if (problems.length) {
      console.error(`agents-harness check failed:\n${problems.map((p) => `- ${p}`).join('\n')}`);
      process.exit(1);
    }
    console.log('agents-harness check passed.');
  }
}
