/**
 * The project's own starter files and the kit's section of its `.gitignore`, as the renderer gives
 * them to the plan (`lib/render.mjs`, `lib/plan.mjs`): a starter file is written only where it is
 * missing, and the section only adds patterns to the project's own lines. Also the packs on offer,
 * and the record of how the stack was chosen, which packs come after.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { listPacks } from './compose.mjs';
import { scratchGit, withScratch } from './merge.mjs';
import { SYSTEM_FILES } from '../project/check.mjs';

export const GITIGNORE_BEGIN = '# >>> agents-harness: private and local files (the kit keeps this section)';
export const GITIGNORE_END = '# <<< agents-harness';
export const CONTEXT_FOLDERS = ['about', 'agents', 'rounds', 'assets', 'archive'];

/** The packs the kit holds: `{ stack: [{ id, title }], nonCode: [id] }`. */
export function packChoices(kitRoot) {
  const packs = listPacks(kitRoot);
  return { stack: Object.entries(packs).map(([id, p]) => ({ id, title: p.title })), nonCode: ['teaching', 'machine-ops'] };
}

/** Where a new project records how it chose its stack (`mechanism/prepare.md`, step 4). */
export const STACK_RECORD = '.context/rounds/stack-decision.md';
/** The head of the audit's report (`formatAudit`): an existing project's record of its stack. */
const AUDIT_HEAD = /^# Audit of .+\n\nRead-only: nothing was changed\.\n/;

/** A Markdown text's `## ` sections, by title. */
function sections(text) {
  const out = new Map();
  for (const part of text.split(/^## /m).slice(1)) {
    const nl = part.indexOf('\n');
    out.set((nl < 0 ? part : part.slice(0, nl)).trim(), nl < 0 ? '' : part.slice(nl + 1));
  }
  return out;
}

/**
 * Why `rel` cannot stand as the record behind a project's packs, or null when it can. The stack
 * is chosen before the packs, for what the project needs: a new project's record holds its needs,
 * two options or more weighed against them, and the choice (`mechanism/prepare.md`, step 4); an
 * existing project's is the audit that found its stack (`mechanism/adopt.md`).
 */
export function stackRecordProblem(projectRoot, rel) {
  const where = `the record of how the stack was chosen (${STACK_RECORD}: the kit's mechanism/prepare.md, step 4), or an existing project's audit (.context/rounds/audit-<date>.md: mechanism/adopt.md)`;
  if (!rel) return `Packs come after ${where}: name it in the answers as "stack".`;
  const file = path.resolve(projectRoot, rel);
  const inside = path.relative(projectRoot, file);
  // The record is named by the answers' field, never by its value (C46).
  if (!inside || inside.startsWith('..') || path.isAbsolute(inside)) return 'The stack record the answers name (stack) must be a file in the project.';
  if (!existsSync(file)) return `The stack record the answers name (stack) does not exist: packs come after ${where}.`;
  const text = readFileSync(file, 'utf8').replace(/\r\n?/g, '\n');
  if (AUDIT_HEAD.test(text)) return null;
  const parts = sections(text);
  const missing = ['Needs', 'Options', 'Choice'].filter((s) => !parts.get(s)?.trim());
  if (missing.length) return `The stack record the answers name (stack) needs ${missing.map((s) => `## ${s}`).join(', ')}, each with its text.`;
  const options = (parts.get('Options').match(/^### \S/gm) ?? []).length;
  if (options < 2) return `The stack record the answers name (stack) weighs ${options} option(s): ## Options holds two or more, each under its own ### heading, with its strengths, its costs and the sources read.`;
  return null;
}

/**
 * A project's own lines of a `.gitignore`: its text without the sections the kit keeps there
 * (each from a `# >>> agents-harness` line through the next `# <<< ` line).
 */
export function ownLines(text) {
  const out = [];
  let inside = false;
  for (const line of (text ?? '').replace(/^﻿/, '').split('\n')) {
    const clean = line.replace(/\r$/, '');
    if (!inside && clean.startsWith('# >>> agents-harness')) inside = true;
    else if (inside) inside = !clean.startsWith('# <<< ');
    else out.push(clean);
  }
  return out.join('\n');
}

/** Which of these paths a project's own `.gitignore` lines ignore, by git's own matcher. */
export function ignoredBy(lines, paths) {
  if (!lines.trim() || !paths.length) return new Set();
  return withScratch((dir) => {
    // The project's own lines alone: no global excludes file or setting of the machine joins them.
    scratchGit(dir, ['init', '-q', '.']);
    writeFileSync(path.join(dir, '.gitignore'), lines + '\n');
    const r = scratchGit(dir, ['check-ignore', '--no-index', '-z', '--stdin'], { input: paths.join('\0') + '\0' });
    if (r.status !== 0 && r.status !== 1) throw new Error(`git check-ignore failed on the project's .gitignore: ${r.stderr.trim()}`);
    return new Set(r.stdout.toString('utf8').split('\0').filter(Boolean));
  });
}

/**
 * The lines the kit keeps in a project's `.gitignore`. Given the project's own lines (`ownLines`),
 * it leaves out each of its re-includes (`!path`) whose path those lines ignore: the kit's section
 * only adds patterns, and never undoes one of the project's.
 */
export function gitignoreSection(envTemplate = '.env.example', own = '') {
  const lines = [
    GITIGNORE_BEGIN,
    '# The private context: personal to the developer, never committed (a folder, a file or a link).',
    '.context',
    "# A worker's role file, written by the task runner in its worktree.",
    '.harness/run.json',
    "# Each agent's local settings and worktrees.",
    '.claude/settings.local.json',
    '.claude/worktrees/',
    '# Env files hold secrets; the template holds every key and no value.',
    '.env',
    '.env.*',
    '*.env',
    `!${envTemplate}`,
    "# What the operating system or an editor writes into any folder by itself, never the project's;",
    "# an editor's settings a team shares stay open to commit (.vscode's shared files, .idea's own).",
    ...SYSTEM_FILES,
    GITIGNORE_END,
  ];
  // A glob re-include is probed with a name it matches.
  const probe = (line) => line.slice(1).replaceAll('*', 'x');
  const ignored = ignoredBy(own, lines.filter((l) => l.startsWith('!')).map(probe));
  return lines.filter((l) => !(l.startsWith('!') && ignored.has(probe(l)))).join('\n') + '\n';
}

/** A text with a marked section put in, or replaced; everything else in it is kept. */
export function withMarked(text, section, begin, end) {
  const t = (text ?? '').replace(/\r\n?/g, '\n');
  const b = t.indexOf(begin);
  const e = b >= 0 ? t.indexOf(end, b) : -1;
  if (b >= 0 && e > b) return t.slice(0, b) + section + t.slice(e + end.length).replace(/^\n/, '');
  return (t && !t.endsWith('\n') ? t + '\n' : t) + (t ? '\n' : '') + section;
}

/** What each new worktree gets copied in: the private context a task needs, never an env file the project did not name. */
export const WORKTREE_INCLUDE = [
  "# Private files copied into each new worktree (only those git ignores): the private context, without its",
  "# archive and the agents' logs. No env file: name here the one a worker's task needs, never one with live keys.",
  '.context/*',
  '!.context/archive/',
  '!.context/agents/',
  '',
].join('\n');

/** The private context's map, written once into a project's `.context/README.md`. */
export function contextReadme() {
  return [
    '# .context: private, never committed',
    '',
    'What is personal to the developer and the working state of this project. Git ignores it. A',
    'committed file may cite an entry of this folder only by one of the top-level names below.',
    '',
    '| Entry | What it holds |',
    '| --- | --- |',
    '| `handover.md` | Where the work stands: read it at session start (`get-handover`), rewrite it before a pause (`set-handover`). |',
    '| `about/` | The developer and the decisions that shaped this project. |',
    "| `agents/` | Tools and logs for working with agents: the guard's log, the task runs (`agents/runs/`). |",
    '| `rounds/` | Briefs, reports and working drafts, and the decision log. |',
    '| `assets/` | Material the rounds use. |',
    '| `archive/` | Finished history, read on demand only. |',
    '',
  ].join('\n');
}
