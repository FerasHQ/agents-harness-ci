/**
 * The composer and the project's checks, end to end in throwaway folders. Each check is proven
 * by planting the violation it exists to catch and watching it fail.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { ADAPTERS, BEGIN, buildOutputs, END, findBlock, reroot, cleanRoot } from '../lib/compose.mjs';
import { apply, plan } from '../lib/plan.mjs';
import { checkProject, writeCopies } from '../project/check.mjs';
import { jam, UNJAMMABLE } from './jam.mjs';
import { commitAll, compose as composeIn, KIT, removed } from './composed.mjs';

const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const INPUTS = {
  settings: { replies: { language: 'message', arabic: true } },
  packs: [{ id: 'nextjs', roots: ['apps/web'] }, { id: 'supabase' }, { id: 'web-ui', roots: ['apps/web'] }],
  stack: '.context/rounds/stack-decision.md',
};
const RECORD = '# The stack\n\n## Needs\n\n- A web app.\n\n## Options\n\n### Next.js\n\nIts strengths, costs and sources.\n\n### Astro\n\nIts strengths, costs and sources.\n\n## Choice\n\nNext.js.\n';

/** What a prepared project's .gitignore holds for the kit. */
const IGNORED = '.context/\n.harness/run.json\n';

/** A folder in git with an ignored .context/ holding the record of its stack. */
function folder() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'harness-test-'));
  made.push(root);
  execFileSync('git', ['init', '-q'], { cwd: root });
  writeFileSync(path.join(root, '.gitignore'), IGNORED);
  mkdirSync(path.join(root, '.context', 'rounds'), { recursive: true });
  writeFileSync(path.join(root, '.context', 'rounds', 'stack-decision.md'), RECORD);
  return root;
}

/** A prepared project in a throwaway folder: git, an ignored .context/, the kit composed in. */
async function project(inputs = INPUTS) {
  const root = folder();
  await compose(root, inputs);
  return root;
}

/** The tests wire every adapter, proven or not, since they test the code that wires them. */
const compose = (root, inputs, { withUnproven = true } = {}) => composeIn(root, inputs, { withUnproven });

const file = (root, rel) => path.join(root, ...rel.split('/'));
const problemsOf = (root) => checkProject(root).join('\n');

test('a freshly composed project passes every check', async () => {
  const root = await project();
  assert.deepEqual(checkProject(root), []);
  assert.equal(readFileSync(file(root, 'CLAUDE.md'), 'utf8'), '@AGENTS.md\n');
  const agents = readFileSync(file(root, 'AGENTS.md'), 'utf8');
  assert.ok(agents.startsWith(`# ${path.basename(root)}\n\n${BEGIN}`));
  assert.ok(agents.includes('Applies to `apps/web/`'));
  const copy = readFileSync(file(root, '.claude/rules/nextjs.ui-and-forms.md'), 'utf8');
  assert.match(copy, /^---\npaths:\n {2}- "apps\/web\/src\/\*\*\/\*\.tsx"/);
});

test('paths move under the pack root, except the ones that name the repository root', () => {
  assert.equal(cleanRoot('./apps/web/'), 'apps/web/');
  assert.equal(cleanRoot(''), '');
  assert.throws(() => cleanRoot('../elsewhere', 'packs[0].roots[0]'), (error) => /The answers: packs\[0\]\.roots\[0\] is not a folder inside the project/.test(error.message) && !error.message.includes('elsewhere'));
  assert.equal(reroot('src/**', 'apps/web/'), 'apps/web/src/**');
  assert.equal(reroot('.github/**', 'apps/web/'), '.github/**');
  assert.equal(reroot('.mcp.json', 'apps/web/'), '.mcp.json');
});

test('planted: a generated file edited by hand; the update keeps the edit and records it', async () => {
  const root = await project();
  appendFileSync(file(root, 'docs/agents/rules/nextjs.versions.md'), '\nA local change.\n');
  assert.match(problemsOf(root), /nextjs\.versions\.md was edited by hand/);
  await compose(root, INPUTS);
  assert.match(readFileSync(file(root, 'docs/agents/rules/nextjs.versions.md'), 'utf8'), /A local change\.\n$/);
  assert.deepEqual(checkProject(root), []);
});

test("planted: the kit's block in AGENTS.md edited by hand, or its markers broken", async () => {
  const root = await project();
  const p = file(root, 'AGENTS.md');
  const text = readFileSync(p, 'utf8');
  writeFileSync(p, text.replace('## Core rules', '## Core rules, my way'));
  assert.match(problemsOf(root), /block was edited by hand/);
  writeFileSync(p, text + `\n${END}\n`);
  assert.match(problemsOf(root), /exactly once/);
});

test("the project's own part of AGENTS.md is kept through a recompose", async () => {
  const root = await project();
  const p = file(root, 'AGENTS.md');
  const text = readFileSync(p, 'utf8').replace(BEGIN, `## What this is\n\nA test project.\n\n${BEGIN}`) + '\n## Commands\n\n- `npm test`\n';
  writeFileSync(p, text);
  await compose(root, { ...INPUTS, settings: { ...INPUTS.settings, roles: ['tester'] } });
  const after = readFileSync(p, 'utf8');
  assert.ok(after.includes('## What this is\n\nA test project.\n\n'));
  assert.ok(after.endsWith('\n## Commands\n\n- `npm test`\n'));
  assert.match(findBlock(after).text, /Project roles: tester\./);
  assert.deepEqual(checkProject(root), []);
});

test('planted: AGENTS.md over 32 KiB', async () => {
  const root = await project();
  appendFileSync(file(root, 'AGENTS.md'), 'x'.repeat(32 * 1024));
  assert.match(problemsOf(root), /over Codex's 32768/);
});

test('planted: CLAUDE.md that does not import AGENTS.md', async () => {
  const root = await project();
  writeFileSync(file(root, 'CLAUDE.md'), '# Claude\n');
  assert.match(problemsOf(root), /CLAUDE\.md must import/);
});

test("planted: a generated file deleted, and a stray file in Claude Code's rules", async () => {
  const root = await project();
  rmSync(file(root, '.claude/rules/supabase.database.md'));
  writeFileSync(file(root, '.claude/rules/mine.md'), '---\npaths:\n  - "x/**"\n---\n# Mine\n');
  const problems = problemsOf(root);
  assert.match(problems, /supabase\.database\.md is missing/);
  assert.match(problems, /\.claude\/rules\/mine\.md has no source/);
});

test("the project's own rules get their copies, and a stale copy is caught", async () => {
  const root = await project();
  writeFileSync(file(root, 'docs/agents/rules/brand.md'), '---\npaths:\n  - "src/brand/**"\n---\n\n# Brand\n\n- A rule.\n');
  // A rule not added yet is a draft: it gets no copy, and nothing of it is read (C46).
  assert.deepEqual(writeCopies(root), []);
  execFileSync('git', ['add', 'docs/agents/rules/brand.md'], { cwd: root });
  assert.match(problemsOf(root), /\.claude\/rules\/brand\.md is missing/);
  assert.deepEqual(writeCopies(root), ['.claude/rules/brand.md']);
  assert.deepEqual(checkProject(root), []);
  appendFileSync(file(root, 'docs/agents/rules/brand.md'), '- Another rule.\n');
  assert.match(problemsOf(root), /brand\.md differs from its source/);
  writeFileSync(file(root, 'docs/agents/rules/notes.md'), '# Notes\n');
  execFileSync('git', ['add', 'docs/agents/rules/notes.md'], { cwd: root });
  assert.match(problemsOf(root), /notes\.md has no paths and AGENTS\.md never names it/);
});

test('planted: .context/ not ignored, and a deep citation of it', async () => {
  const root = await project();
  writeFileSync(file(root, '.gitignore'), 'node_modules/\n');
  assert.match(problemsOf(root), /\.context is not ignored/);
  writeFileSync(file(root, '.gitignore'), IGNORED);
  writeFileSync(file(root, 'README.md'), 'See .context/handover.md and .context/rounds-old.md.\n');
  execFileSync('git', ['add', 'README.md'], { cwd: root });
  const problems = problemsOf(root);
  assert.doesNotMatch(problems, /handover\.md/);
  assert.match(problems, /README\.md:1 cites \.context\/rounds-old\.md/);
});

test('planted: an env key missing from its template, a local env file git does not track included; values never printed', async () => {
  const root = await project();
  mkdirSync(file(root, 'apps/web'), { recursive: true });
  writeFileSync(file(root, 'apps/web/.env.local'), 'NEXT_PUBLIC_URL=https://example.test\nSECRET_TOKEN=do-not-print-me\n');
  // A local env file, as it must be: git does not track it. Its key names are read, never a value (C46).
  assert.equal(execFileSync('git', ['ls-files', '--', 'apps/web/.env.local'], { cwd: root, encoding: 'utf8' }), '');
  assert.match(problemsOf(root), /apps\/web\/\.env\.example is missing/);
  writeFileSync(file(root, 'apps/web/.env.example'), 'NEXT_PUBLIC_URL=\n');
  const problems = problemsOf(root);
  assert.match(problems, /lacks keys that apps\/web\/\.env\.local holds: SECRET_TOKEN/);
  assert.doesNotMatch(problems, /do-not-print-me|example\.test/);
  writeFileSync(file(root, 'apps/web/.env.example'), 'NEXT_PUBLIC_URL=\nSECRET_TOKEN=\n');
  assert.deepEqual(checkProject(root), []);
});

test('Windows line endings in a checkout do not count as a hand edit', async () => {
  const root = await project();
  const p = file(root, 'docs/agents/rules/nextjs.versions.md');
  writeFileSync(p, readFileSync(p, 'utf8').replace(/\n/g, '\r\n'));
  const a = file(root, 'AGENTS.md');
  writeFileSync(a, readFileSync(a, 'utf8').replace(/\n/g, '\r\n'));
  assert.deepEqual(checkProject(root), []);
});

test('a pack taken out: its files are removed, unless one was edited by hand, which stays for his word', async () => {
  const root = await project();
  const fewer = { ...INPUTS, packs: INPUTS.packs.filter((p) => p.id !== 'supabase') };
  const result = await compose(root, fewer);
  assert.ok(removed(result).includes('docs/agents/rules/supabase.database.md'));
  assert.ok(!existsSync(file(root, '.claude/rules/supabase.database.md')));
  assert.deepEqual(checkProject(root), []);

  const again = await project();
  appendFileSync(file(again, 'docs/agents/rules/supabase.versions.md'), 'mine\n');
  const kept = await compose(again, fewer);
  assert.match(kept.notes.join('\n'), /supabase\.versions\.md: the kit no longer writes it, but the project edited it, so it stays/);
  assert.ok(existsSync(file(again, 'docs/agents/rules/supabase.versions.md')));
});

test("an existing AGENTS.md without markers keeps its text: the plan adds the kit's block at its end", async () => {
  const root = folder();
  writeFileSync(path.join(root, 'AGENTS.md'), '# Mine\n\nMy rules.\n');
  commitAll(root);
  const p = await plan(KIT, root, { answers: INPUTS, allowDirty: true });
  assert.equal(readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), '# Mine\n\nMy rules.\n', 'the plan writes nothing');
  assert.ok(!existsSync(path.join(root, '.harness')));
  await apply(KIT, root, p.id, { answers: INPUTS, allowDirty: true });
  assert.ok(readFileSync(path.join(root, 'AGENTS.md'), 'utf8').startsWith(`# Mine\n\nMy rules.\n\n${BEGIN}`));
});

test('bad inputs are refused before anything is written', () => {
  assert.throws(() => buildOutputs(KIT, { packs: [{ id: 'cobol' }] }), /The answers: packs\[0\]\.id names no stack pack the kit holds \(astro, /);
  assert.throws(() => buildOutputs(KIT, { packs: [{ id: 'nextjs' }, { id: 'nextjs' }] }), /The answers: packs\[1\]\.id names a stack pack listed before it/);
  assert.throws(() => buildOutputs(KIT, { nonCode: [{ id: 'poetry' }] }), /The answers: nonCode\[0\]\.id names no non-code pack the kit holds/);
  assert.throws(() => buildOutputs(KIT, { colour: 'blue' }), /Unknown input: colour/);
});

test('the composed rules cite no kit path', () => {
  const { block, files } = buildOutputs(KIT, INPUTS);
  for (const text of [block, ...Object.values(files)]) assert.doesNotMatch(text, /`rules\//);
});

test("the guard's hooks are merged into each agent's settings, keeping the project's own", async () => {
  const root = folder();
  mkdirSync(path.join(root, '.claude'));
  const own = { permissions: { allow: ['Bash(npm test)'] }, hooks: { PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'node fmt.mjs' }] }], PostToolUse: [] } };
  writeFileSync(path.join(root, '.claude', 'settings.json'), JSON.stringify(own));
  await compose(root, INPUTS);
  const claude = JSON.parse(readFileSync(file(root, '.claude/settings.json'), 'utf8'));
  assert.deepEqual(claude.permissions, own.permissions);
  assert.equal(claude.hooks.PreToolUse.length, 2);
  assert.match(claude.hooks.PreToolUse[0].hooks[0].command, /\.harness\/guard\.mjs'.* -- --agent claude$/);
  assert.equal(claude.hooks.PreToolUse[0].matcher, '*');
  assert.deepEqual(claude.hooks.PreToolUse[1], own.hooks.PreToolUse[0]);
  const codex = JSON.parse(readFileSync(file(root, '.codex/hooks.json'), 'utf8'));
  assert.match(codex.hooks.PreToolUse[0].hooks[0].command, /\.harness\/guard\.mjs'.* -- --agent codex$/);
  assert.deepEqual(JSON.parse(readFileSync(file(root, '.harness/guard.json'), 'utf8')), { working: 'dev', release: ['main'], lead: 'claude', grants: [], buttons: [], refused: [], packs: ['nextjs', 'supabase', 'web-ui'] });
  assert.deepEqual(checkProject(root), []);

  await compose(root, INPUTS);
  assert.equal(JSON.parse(readFileSync(file(root, '.claude/settings.json'), 'utf8')).hooks.PreToolUse.length, 2, 'a recompose adds no second entry');

  const alone = { ...INPUTS, settings: { ...INPUTS.settings, agents: { lead: 'Claude Code', workers: [] } } };
  await compose(root, alone);
  assert.equal(JSON.parse(readFileSync(file(root, '.codex/hooks.json'), 'utf8')).hooks, undefined, "Codex's hook is taken out when Codex leaves the settings");
  assert.deepEqual(checkProject(root), []);
});

test("planted: the guard's hook removed, hooks switched off, the role file not ignored; the update puts the hook back", async () => {
  const root = await project();
  const settings = file(root, '.claude/settings.json');
  writeFileSync(settings, JSON.stringify({ hooks: {} }));
  assert.match(problemsOf(root), /\.claude\/settings\.json lacks the guard's PreToolUse hook/);
  writeFileSync(settings, JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR"/.harness/guard.mjs --agent claude' }] }] } }));
  assert.match(problemsOf(root), /must match every tool/);
  writeFileSync(settings, JSON.stringify({ hooks: {} }));
  await compose(root, INPUTS);
  assert.match(readFileSync(settings, 'utf8'), /\.harness\/guard\.mjs/, 'put back');
  writeFileSync(file(root, '.claude/settings.local.json'), JSON.stringify({ disableAllHooks: true }));
  assert.match(problemsOf(root), /settings\.local\.json sets disableAllHooks/);
  rmSync(file(root, '.claude/settings.local.json'));
  rmSync(file(root, '.codex/hooks.json'));
  assert.match(problemsOf(root), /\.codex\/hooks\.json lacks the guard's PreToolUse hook/);
  await compose(root, INPUTS);
  writeFileSync(file(root, '.gitignore'), '.context/\n');
  assert.match(problemsOf(root), /\.harness\/run\.json is not ignored/);
});

test("an agent's settings that are not JSON are never overwritten", async () => {
  const root = await project();
  const settings = file(root, '.claude/settings.json');
  writeFileSync(settings, '{ broken');
  await assert.rejects(compose(root, INPUTS), /\.claude\/settings\.json is not strict JSON/);
  assert.equal(readFileSync(settings, 'utf8'), '{ broken');
});

test('an adapter whose live proof has not passed ships disabled', async (t) => {
  // Both adapters are proven today: Claude Code's is marked unproven here, as a new agent's is.
  ADAPTERS.claude.proven = false;
  t.after(() => (ADAPTERS.claude.proven = true));
  const root = folder();
  await compose(root, INPUTS, { withUnproven: false });
  const lock = JSON.parse(readFileSync(file(root, '.harness/lock.json'), 'utf8'));
  assert.deepEqual(lock.adapters, ['codex']);
  assert.ok(!existsSync(file(root, '.claude/settings.json')));
  assert.match(readFileSync(file(root, '.codex/hooks.json'), 'utf8'), /--agent codex/);
  assert.deepEqual(checkProject(root), []);
  await compose(root, INPUTS, { withUnproven: true });
  assert.deepEqual(JSON.parse(readFileSync(file(root, '.harness/lock.json'), 'utf8')).adapters, ['claude', 'codex']);
  assert.deepEqual(checkProject(root), []);
  await compose(root, INPUTS, { withUnproven: false });
  assert.equal(JSON.parse(readFileSync(file(root, '.claude/settings.json'), 'utf8')).hooks, undefined);
  assert.deepEqual(checkProject(root), []);
});

test('planted: a repository git cannot read fails the check instead of skipping it', async () => {
  const root = await project();
  rmSync(file(root, '.git'), { recursive: true, force: true });
  writeFileSync(file(root, '.git'), 'not a git directory\n');
  assert.match(problemsOf(root), /git cannot read this repository/);
});

test('an apply stopped by a refused write finishes when planned and applied again', async (t) => {
  const root = await project();
  const lines = file(root, '.harness/guard.json');
  const more = { ...INPUTS, packs: [...INPUTS.packs, { id: 'web-i18n', roots: ['apps/web'] }] };
  // The write refused as the composer's tests refuse one: on POSIX, where a rename replaces a
  // read-only file, its folder read-only too (the first of the plan's writes there stops it).
  const undo = jam(root, '.harness/guard.json');
  if (!undo) return t.skip(UNJAMMABLE);
  try {
    await assert.rejects(compose(root, more), /The apply stopped at \.harness\/[^ ]+ .*plan and apply again: they finish it/);
  } finally {
    undo();
  }
  await compose(root, more);
  assert.deepEqual(checkProject(root), []);
  assert.match(readFileSync(lines, 'utf8'), /web-i18n/);
});
