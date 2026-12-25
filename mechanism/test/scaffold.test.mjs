/**
 * A new project, the way prepare makes it: the answers checked, the starter files, the composer
 * and the checks, in a throwaway folder. The answers and the starter files are written by the
 * plan's apply, like everything else the kit writes.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { buildOutputs, KIT_SKILLS, KIT_SUBAGENTS } from '../lib/compose.mjs';
import { entrySkill } from '../lib/install.mjs';
import { plan } from '../lib/plan.mjs';
import { GITIGNORE_BEGIN, packChoices } from '../lib/scaffold.mjs';
import { checkProject } from '../project/check.mjs';
import { compose, KIT } from './composed.mjs';

const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const folder = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'scaffold-test-'));
  made.push(dir);
  execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: dir });
  return dir;
};
const ANSWERS = { settings: { replies: { language: 'message', arabic: true } }, packs: [] };
const read = (root, rel) => readFileSync(path.join(root, ...rel.split('/')), 'utf8');

test('the packs on offer are the ones the kit holds', () => {
  const { stack, nonCode } = packChoices(KIT);
  assert.ok(stack.length >= 14);
  assert.ok(stack.some((p) => p.id === 'nextjs' && p.title === 'Next.js'));
  assert.deepEqual(nonCode, ['teaching', 'machine-ops']);
});

test('the plan checks the answers before anything is written, and the apply writes them', async () => {
  const root = folder();
  await assert.rejects(plan(KIT, root, { answers: { packs: [{ id: 'cobol' }] }, allowDirty: true }), /The answers: packs\[0\]\.id names no stack pack the kit holds/);
  await assert.rejects(plan(KIT, root, { answers: { settings: { colour: 'blue' } }, allowDirty: true }), /Unknown setting/);
  assert.ok(!existsSync(path.join(root, '.harness')));
  await compose(root, ANSWERS);
  assert.deepEqual(JSON.parse(read(root, '.harness/answers.json')), ANSWERS);
  assert.deepEqual(JSON.parse(read(root, '.harness/lock.json')).inputs, ANSWERS);
});

test("the starter files are written once, and the project's own lines are kept", async () => {
  const root = folder();
  writeFileSync(path.join(root, '.gitignore'), 'node_modules/\n');
  const first = await compose(root, ANSWERS);
  for (const rel of ['.gitignore', '.worktreeinclude', '.context/README.md']) assert.ok(first.changes.some((c) => c.path === rel), rel);
  const ignore = read(root, '.gitignore');
  assert.ok(ignore.startsWith('node_modules/\n'));
  for (const line of ['.context', '.harness/run.json', '.claude/settings.local.json', '.claude/worktrees/', '.env', '.env.*', '*.env', '!.env.example']) assert.ok(ignore.split('\n').includes(line), line);
  for (const dir of ['about', 'agents', 'rounds', 'assets', 'archive']) assert.ok(statSync(path.join(root, '.context', dir)).isDirectory());
  const second = await compose(root, ANSWERS);
  assert.deepEqual(second.changes, []);
  assert.equal(read(root, '.gitignore').split(GITIGNORE_BEGIN).length - 1, 1);
  await compose(root, { ...ANSWERS, envTemplate: '.env.sample' });
  assert.ok(read(root, '.gitignore').includes('!.env.sample'));
  for (const f of ['.context/x', '.env.local', '.harness/run.json']) execFileSync('git', ['check-ignore', '-q', f], { cwd: root });
  assert.throws(() => execFileSync('git', ['check-ignore', '-q', '.env.sample'], { cwd: root, stdio: 'ignore' }), 'the env template stays tracked');
});

test("a new project, start to finish: the check passes, and each agent's folder holds the kit's text for it", async () => {
  const root = folder();
  await compose(root, ANSWERS);
  assert.deepEqual(checkProject(root), []);
  const files = (dir, rel = '') => readdirSync(path.join(dir, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(dir, `${rel}${e.name}/`) : [`${rel}${e.name}`]));
  for (const name of KIT_SKILLS) {
    for (const place of ['.claude/skills', '.agents/skills']) {
      const kitDir = path.join(KIT, ...place.split('/'), name);
      if (!existsSync(kitDir)) {
        assert.ok(!existsSync(path.join(root, ...place.split('/'), name)), `${place}/${name}: the kit keeps no text for it there, so none is written`);
        continue;
      }
      for (const rel of files(kitDir)) {
        const kit = read(KIT, `${place}/${name}/${rel}`).replace(/\r\n?/g, '\n');
        assert.equal(read(root, `${place}/${name}/${rel}`), kit, `${place}/${name}/${rel}`);
      }
    }
  }
  assert.ok(!existsSync(path.join(root, '.agents', 'skills', 'recover', 'read-session.mjs')), "recover's readers are Claude Code's alone");
  for (const rel of KIT_SUBAGENTS) assert.ok(existsSync(path.join(root, ...rel.split('/'))), rel);
  assert.ok(existsSync(path.join(root, '.claude', 'skills', 'recover', 'read-codex-session.mjs')));
  appendFileSync(path.join(root, '.claude', 'skills', 'set-handover', 'SKILL.md'), '\nlocal change\n');
  assert.match(checkProject(root).join('\n'), /set-handover\/SKILL\.md was edited by hand/);
});

const RECORD = '.context/rounds/stack-decision.md';
const DECISION = [
  '# The stack',
  '',
  '## Needs',
  '',
  '- A web client that works offline.',
  '',
  '## Options',
  '',
  '### Vite with TypeScript',
  '',
  'Its strengths, its costs, the sources read.',
  '',
  '### A framework with server rendering',
  '',
  'Its strengths, its costs, the sources read.',
  '',
  '## Choice',
  '',
  'Vite with TypeScript, for the offline client; approved on 2026-11-15.',
  '',
].join('\n');
const record = (root, text) => {
  mkdirSync(path.join(root, '.context', 'rounds'), { recursive: true });
  writeFileSync(path.join(root, ...RECORD.split('/')), text);
};

test('phase 2: the packs are added and the project composes again', async () => {
  const root = folder();
  await compose(root, ANSWERS);
  record(root, DECISION);
  await compose(root, { ...ANSWERS, software: true, packs: [{ id: 'vite-ts' }, { id: 'web-ui' }], stack: RECORD });
  assert.deepEqual(checkProject(root), []);
  assert.ok(existsSync(path.join(root, 'docs', 'agents', 'rules', 'vite-ts.client.md')));
  assert.match(read(root, 'AGENTS.md'), /## Vite \+ TypeScript/);
});

test('packs come after the stack record, which weighs two options or more', async () => {
  const root = folder();
  const planned = (answers) => plan(KIT, root, { answers, allowDirty: true });
  const one = { ...ANSWERS, software: true, packs: [{ id: 'vite-ts' }] };
  await assert.rejects(planned(one), /vite-ts: Packs come after the record of how the stack was chosen/);
  await assert.rejects(planned({ ...one, stack: RECORD }), /The stack record the answers name \(stack\) does not exist/);
  await assert.rejects(planned({ ...one, stack: '../elsewhere.md' }), /The answers: stack leaves the project/);
  await assert.rejects(planned({ ...one, stack: 7 }), /Input "stack" must name the record/);
  record(root, DECISION.replace('## Needs\n\n- A web client that works offline.\n\n', ''));
  await assert.rejects(planned({ ...one, stack: RECORD }), /needs ## Needs, each with its text/);
  record(root, DECISION.replace('Vite with TypeScript, for the offline client; approved on 2026-11-15.\n', ''));
  await assert.rejects(planned({ ...one, stack: RECORD }), /needs ## Choice/);
  record(root, DECISION.replace('### A framework with server rendering\n\nIts strengths, its costs, the sources read.\n\n', ''));
  await assert.rejects(planned({ ...one, stack: RECORD }), /weighs 1 option\(s\)/);
  assert.ok(!existsSync(path.join(root, '.harness')), 'nothing is written while it refuses');
  record(root, DECISION);
  await compose(root, { ...one, stack: RECORD });
  // The packs it holds need no record again (a clone elsewhere has no .context/); a new one does.
  rmSync(path.join(root, ...RECORD.split('/')));
  await compose(root, one);
  await assert.rejects(planned({ ...one, packs: [{ id: 'vite-ts' }, { id: 'web-ui' }] }), /^Error: web-ui: Packs come after/);
});

test('before the stack is chosen, nothing the agent reads names a stack pack', () => {
  const names = packChoices(KIT).stack.flatMap((p) => [p.id, p.title]);
  const phase1 = buildOutputs(KIT, ANSWERS);
  const read = {
    'the entry skill': entrySkill(KIT, 'harness-prepare'),
    'mechanism/prepare.md': readFileSync(path.join(KIT, 'mechanism', 'prepare.md'), 'utf8'),
    "the kit's block in AGENTS.md": phase1.block,
    ...Object.fromEntries(Object.entries(phase1.files).filter(([rel]) => rel.endsWith('.md'))),
  };
  for (const [where, text] of Object.entries(read))
    for (const name of names) {
      const word = new RegExp(`(^|[^\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\w-])`, 'i');
      assert.doesNotMatch(text, word, `${where} names the pack "${name}"`);
    }
});

test("the project's own .gitignore keeps out what a system or an editor writes, and keeps an editor's shared settings open", async () => {
  const root = folder();
  await compose(root, ANSWERS);
  for (const f of ['Thumbs.db', 'sub/desktop.ini', 'sub/.DS_Store', '.vscode/mine.json', '.idea/workspace.xml', '._x'])
    execFileSync('git', ['check-ignore', '-q', f], { cwd: root });
  for (const f of ['.vscode/settings.json', '.vscode/launch.json', '.vscode/extensions.json', '.idea/codeStyles/Project.xml', 'src/app.ts'])
    assert.throws(() => execFileSync('git', ['check-ignore', '-q', f], { cwd: root, stdio: 'ignore' }), f);
});

test('planted: a file a system or an editor wrote, tracked by git, fails the check', async () => {
  const root = folder();
  await compose(root, ANSWERS);
  assert.deepEqual(checkProject(root), []);
  mkdirSync(path.join(root, 'images'), { recursive: true });
  writeFileSync(path.join(root, 'images', 'Thumbs.db'), 'x');
  mkdirSync(path.join(root, '.vscode'), { recursive: true });
  writeFileSync(path.join(root, '.vscode', 'settings.json'), '{}');
  execFileSync('git', ['add', '-f', 'images/Thumbs.db', '.vscode/settings.json'], { cwd: root });
  const problems = checkProject(root).join('\n');
  assert.match(problems, /images\/Thumbs\.db was written by the operating system or an editor, not by the project, and git tracks it/);
  assert.doesNotMatch(problems, /\.vscode\/settings\.json/, "an editor's shared settings may be tracked");
  execFileSync('git', ['rm', '-q', '--cached', 'images/Thumbs.db'], { cwd: root });
  assert.deepEqual(checkProject(root), []);
});
