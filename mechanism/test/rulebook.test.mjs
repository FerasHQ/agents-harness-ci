/**
 * The rule book and the procedures, phase 1 step 6 (`mechanism/situations.md`, B1 to B8): room in every rule book,
 * the rule for two rules that contradict, the known limits written in, one place for each fact, procedures that name
 * only what the command line has and run end to end, and the machine setting reaching the guard.
 */

import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { parseValue } from '../lib/answers.mjs';
import { COMMANDS } from '../lib/cli.mjs';
import { buildOutputs, listPacks, resolveInputs } from '../lib/compose.mjs';
import { renderSettings } from '../lib/settings.mjs';
import { judge, levelOf } from '../project/guard.mjs';
import { KIT } from './composed.mjs';

const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const tmp = (prefix) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const read = (rel) => readFileSync(path.join(KIT, ...rel.split('/')), 'utf8').replace(/\r\n/g, '\n');
const LARGEST = ['nextjs', 'supabase', 'web-ui', 'web-i18n', 'storage-media', 'r3f', 'landing'];
const compose = (packs, settings = { replies: { language: 'message', arabic: true } }) => buildOutputs(KIT, { settings, packs: packs.map((id) => ({ id })) });
const PROCEDURES = ['mechanism/prepare.md', 'mechanism/prepare-after-stack.md', 'mechanism/adopt.md', 'mechanism/update.md'];

test('B1: every rule book fits the room Codex reads with room to spare, its details found by the index', () => {
  const { block } = compose(LARGEST);
  const room = 32768 - 6 * 1024 - Buffer.byteLength(block, 'utf8');
  assert.ok(room >= 768, `the largest composition leaves ${room} bytes`);
  // Each pack's area files are cited in its block, so the index names only its decision guides and versions.
  const packs = listPacks(KIT);
  for (const [id, pack] of Object.entries(packs)) {
    const one = compose([id]).block;
    const start = one.indexOf(`## ${pack.title} pack`);
    const end = one.indexOf('\n## ', start + 3);
    const own = one.slice(start, end < 0 ? undefined : end);
    for (const [name, kind] of Object.entries(pack.files)) if (kind === 'area') assert.ok(own.includes(`${id}.${name}`), `${id}: ${name} cited in its block`);
  }
  const index = block.slice(block.indexOf('## Rules on demand'));
  assert.match(index, /- Each pack's decision guides and versions, `docs\/agents\/rules\/<pack>\.decision-guides\.md` and `<pack>\.versions\.md`: nextjs, supabase, web-ui, web-i18n, storage-media, r3f, landing\./);
  assert.doesNotMatch(index, /nextjs\.<name>\.md/, 'no list of a pack whose block cites its areas');
  assert.match(compose(['astro']).block, /: astro \(versions only\)\./);
});

test('B2: an agent that meets two rules that contradict never chooses between them silently', () => {
  const { block } = compose([]);
  assert.match(block, /- \*\*Two rules that contradict:\*\* never choose between them silently\. Quote both to him, do only\s+what neither forbids until he answers; his answer is the project's rule, recorded as decisions\s+are\. Where a rule of the kit's is wrong, say so, so the kit can be fixed too\./);
  assert.doesNotMatch(block, /never worked around in the project/);
});

test("B3: the kit's known limits are written where every agent reads them", () => {
  for (const inputs of [{ settings: {}, packs: [] }, { settings: {}, software: false, nonCode: [{ id: 'teaching' }] }]) {
    const out = buildOutputs(KIT, inputs);
    const limits = out.files['docs/agents/rules/limits.md'];
    assert.ok(limits, 'every project gets the file');
    for (const fact of [/below the project's root runs without its hooks/, /Codex's hooks fail open/, /older than 2\.54/, /no operating-system sandbox on native Windows/, /reads text, one command at a time/, /waiver by name rests on his review/])
      assert.match(limits, fact);
    assert.match(out.block, /- The kit's known limits, read before relying on the guard, a hook or a sandbox: `docs\/agents\/rules\/limits\.md`\./);
  }
});

test('B4: the rule book says what the kit does, and each fact once', () => {
  const { block } = compose(['web-ui']);
  assert.match(block, /Env files are refused to agents until he lifts it \(`env-files`\)\./);
  // One accessibility standard, one sentence on a worker's commit and push.
  assert.doesNotMatch(block, /WCAG 2\.1/);
  assert.match(block, /WCAG 2\.2 AA/);
  assert.match(block, /A worker commits and pushes its own branch, and no other;/);
  assert.doesNotMatch(block, /A brief may grant a worker's commit/);
  assert.doesNotMatch(block, /Current facts come from the source/, 'said once, in "Never guess"');
  assert.match(block, /Fetch prices, availability, versions and release state at the moment/);
  // A title cited is a rule's lead or a heading.
  const leads = new Set([...['rules/core.md', 'rules/agents.md', 'rules/engineering.md', 'rules/working-with-the-developer.md'].flatMap((f) => [...read(f).matchAll(/^- \*\*([^*]+?)[:;,.]?\*\*/gm)].map((m) => m[1].replace(/[:;,.]$/, '')))]);
  for (const file of ['rules/settings.md', 'rules/core.md', ...PROCEDURES])
    for (const m of read(file).matchAll(/(?:see|says \(|in) "([A-Z][^"]{6,80})"/g)) assert.ok(leads.has(m[1]) || /^#+ /m.test(m[1]), `${file} cites "${m[1]}"`);
  // Each setting says how it changes; the example is what the kit renders.
  assert.match(renderSettings({}), /A constraint he states once holds until he lifts it, kept in the project's part of this file\./);
  assert.throws(() => resolveInputs({ settings: { act: 'repository' }, software: false, nonCode: [{ id: 'machine-ops' }] }, listPacks(KIT)), /the machine-ops pack works on his machine/);
  const example = /## Rendered example\n\n```\n## Project settings\n([\s\S]*?)\n```/.exec(read('rules/settings.md'))[1];
  const rendered = renderSettings({ replies: { language: 'message', arabic: true }, branches: { working: 'dev', release: ['staging', 'main'] }, roles: ['game designer'] }).split('\n').filter((l) => l.startsWith('- ')).join('\n');
  assert.equal(example, rendered);
  // How the agents' tools are found lives on demand; the rule names it.
  const tools = buildOutputs(KIT, { settings: {}, packs: [] }).files['docs/agents/rules/tools.md'];
  assert.match(tools, /Found by a web search each time, never from a list/);
  assert.match(block, /found and weighed as `docs\/agents\/rules\/tools\.md` says/);
});

test('B5: every command, option and file a procedure names exists as the command line has it', () => {
  const machine = Object.entries(COMMANDS).filter(([, c]) => !c.args.some((a) => /^[[<]project\]?>?$/.test(a))).map(([name]) => name);
  let seen = 0;
  for (const file of PROCEDURES) {
    const text = read(file);
    for (const m of text.matchAll(/`([^`\n]+)`/g)) {
      const words = m[1].trim().split(/\s+/);
      const [name] = words;
      if (!Object.hasOwn(COMMANDS, name) || (words.length === 1 && !machine.includes(name))) continue;
      seen++;
      const spec = COMMANDS[name];
      const takesProject = spec.args[0] === '<project>' || spec.args[0] === '[project]';
      if (takesProject && spec.args[0] === '<project>') assert.equal(words[1], '.', `${file}: \`${m[1]}\` runs on the project's root`);
      if (!takesProject) assert.notEqual(words[1], '.', `${file}: \`${m[1]}\` takes no folder`);
      for (const option of words.filter((w) => w.startsWith('--'))) assert.ok(Object.hasOwn(spec.options, option.split('=')[0]), `${file}: \`${m[1]}\`: ${option} is an option of ${name}`);
      // A JSON value, in the form Windows PowerShell 5.1 hands over whole.
      const value = m[1].slice(m[1].indexOf(words[2] ?? '') + (words[2] ?? '').length).trim();
      if (name === 'answer' && /[[{]/.test(value) && !/<json>/.test(value)) assert.match(value, /^'[[{].*\\".*'$/, `${file}: \`${m[1]}\` quotes its JSON for PowerShell 5.1`);
    }
    // A script of the project's a procedure runs is one the kit writes.
    for (const m of text.matchAll(/node \.harness\/([\w-]+)\.mjs/g)) assert.ok(existsSync(path.join(KIT, 'mechanism', 'project', `${m[1]}.mjs`)), `${file}: .harness/${m[1]}.mjs`);
  }
  assert.ok(seen > 20, `${seen} commands read`);
  // A value stripped of its quotes on the way, and an answer of the wrong shape, are refused, saying which.
  assert.throws(() => parseValue('{web:5173}'), /is not JSON: in Windows PowerShell 5\.1 a JSON value goes in single quotes/);
  assert.equal(parseValue('true'), true);
  assert.throws(() => resolveInputs({ packs: '{id:nextjs}' }, listPacks(KIT)), /Input "packs" must be a list/);
  assert.throws(() => resolveInputs({ settings: [] }, listPacks(KIT)), /Input "settings" must be an object/);
});

test('B6: the procedures for a project with no pack, new, adopted and updated, run end to end as written', () => {
  const harness = (cwd, ...args) => spawnSync(process.execPath, [path.join(KIT, 'mechanism', 'bin', 'harness.mjs'), ...args], { cwd, encoding: 'utf8', timeout: 180000 });
  const ok = (r, what) => assert.equal(r.status, 0, `${what}\n${r.stdout}\n${r.stderr}`);
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  const commit = (cwd, message) => {
    git(cwd, 'add', '-A');
    git(cwd, 'commit', '-q', '--no-verify', '-m', message);
  };
  const planId = (r) => /apply \. ([0-9a-f]{16})/.exec(r.stdout)?.[1];
  // New (prepare.md, steps 1 to 3): the answers in the private context, the plan, its apply, the hooks, the check.
  const fresh = tmp('procedure-new-');
  git(fresh, 'init', '-q', '-b', 'dev');
  mkdirSync(path.join(fresh, '.context', 'rounds'), { recursive: true });
  writeFileSync(path.join(fresh, '.context', 'rounds', 'prepare-answers.json'), JSON.stringify({ settings: { replies: { language: 'message', arabic: true } }, packs: [], profile: 'default' }));
  const first = harness(fresh, 'plan', '.', '--answers', '.context/rounds/prepare-answers.json', '--allow-dirty');
  ok(first, 'plan');
  ok(harness(fresh, 'apply', '.', planId(first), '--answers', '.context/rounds/prepare-answers.json', '--allow-dirty'), 'apply');
  ok(spawnSync(process.execPath, ['.harness/hooks.mjs', 'install'], { cwd: fresh, encoding: 'utf8' }), 'hooks install');
  ok(harness(fresh, 'check', '.'), 'check');
  commit(fresh, 'the kit');
  // An answer as the procedure gives it (the shell hands the JSON whole), then plan and apply again.
  ok(harness(fresh, 'answer', '.', 'settings.ports', '{"web":5173}'), 'answer');
  const again = harness(fresh, 'plan', '.', '--allow-dirty');
  ok(again, 'plan again');
  commit(fresh, 'the answer');
  const second = harness(fresh, 'plan', '.', '--allow-dirty');
  ok(harness(fresh, 'apply', '.', planId(second), '--allow-dirty'), 'apply again');
  ok(harness(fresh, 'check', '.'), 'check again');
  assert.match(readFileSync(path.join(fresh, 'AGENTS.md'), 'utf8'), /web on port 5173/);
  commit(fresh, 'the ports');
  // Updated (update.md, steps 2 to 5), the kit unchanged: the plan writes nothing, the check passes.
  const update = harness(fresh, 'plan', '.', '--allow-dirty');
  ok(update, 'update plan');
  ok(harness(fresh, 'check', '.'), 'update check');
  // Adopted (adopt.md, steps 1, 3 and 4): the audit, the answers' start, the review, the plan and its apply.
  const old = tmp('procedure-adopt-');
  git(old, 'init', '-q', '-b', 'dev');
  writeFileSync(path.join(old, 'AGENTS.md'), '# The project\n\nIts own rules.\n');
  writeFileSync(path.join(old, 'notes.md'), 'notes\n');
  commit(old, 'the project');
  ok(harness(old, 'audit', '.'), 'audit');
  mkdirSync(path.join(old, '.context', 'rounds'), { recursive: true });
  writeFileSync(path.join(old, '.context', 'rounds', 'adopt-answers.json'), JSON.stringify({ packs: [] }));
  const review = harness(old, 'review', '.', '--answers', '.context/rounds/adopt-answers.json');
  ok(review, 'review');
  writeFileSync(path.join(old, '.context', 'rounds', 'adopt-answers.json'), JSON.stringify({ settings: { replies: { language: 'message', arabic: true } }, packs: [] }));
  const adopt = harness(old, 'plan', '.', '--answers', '.context/rounds/adopt-answers.json', '--allow-dirty');
  ok(adopt, 'adopt plan');
  ok(harness(old, 'apply', '.', planId(adopt), '--answers', '.context/rounds/adopt-answers.json', '--allow-dirty'), 'adopt apply');
  assert.match(readFileSync(path.join(old, 'AGENTS.md'), 'utf8'), /^# The project\n\nIts own rules\.\n[\s\S]*<!-- harness:begin/, "the project's own part first");
  ok(spawnSync(process.execPath, ['.harness/hooks.mjs', 'install'], { cwd: old, encoding: 'utf8' }), 'adopt hooks install');
  ok(harness(old, 'check', '.'), 'adopt check');
  // The step that needs what only a pack brings says so.
  assert.match(read('mechanism/prepare-after-stack.md'), /a project it wrote none for \(its packs have no setup yet, or it has none\) runs `check \.`/);
});

test("B7: a project whose agents act on his machine too writes outside its folder on his word; the agents' own tools stay refused", () => {
  const none = { grants: [], buttons: [], refused: [] };
  assert.equal(levelOf(none, 'outside', { working: 'dev', release: ['main'], machine: true }), 'word');
  assert.equal(levelOf(none, 'outside', { working: 'dev', release: ['main'] }), 'refused');
  assert.equal(levelOf(none, 'machine-tools', { machine: true }), 'refused');
  assert.equal(levelOf({ ...none, refused: ['outside'] }, 'outside', { machine: true }), 'refused', 'a level he names wins');
  const lines = (act) => JSON.parse(buildOutputs(KIT, { settings: { act }, packs: [] }).files['.harness/guard.json']);
  assert.equal(lines('repository-and-machine').machine, true);
  assert.equal(lines('repository').machine, undefined);
  // In the guard's judgement of the lead's call.
  const root = tmp('machine-repo-');
  execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: root });
  const outside = path.join(tmp('machine-outside-'), 'tool.cfg').replaceAll('\\', '/');
  const ctx = { cwd: root, root, tempDirs: [], lines: { working: 'dev', release: ['main'], machine: true }, packs: [], agent: 'claude', mode: 'default', lead: 'claude', role: 'lead', branch: null, levels: none, commands: [] };
  assert.equal(judge({ tool_name: 'Bash', tool_input: { command: `rm -f ${outside}` } }, ctx).verdict, 'allow');
  assert.equal(judge({ tool_name: 'Bash', tool_input: { command: `rm -f ${outside}` } }, { ...ctx, lines: { working: 'dev', release: ['main'] } }).verdict, 'deny');
  assert.equal(judge({ tool_name: 'Bash', tool_input: { command: `rm -f ${outside}` } }, { ...ctx, role: 'worker', branch: 'task/x' }).verdict, 'deny', 'never a worker');
});

test('B8: an independent review of the composed core rule book, for each combination of the settings, finds no contradiction left', () => {
  const proofs = read('mechanism/proofs.md');
  const row = proofs.split('\n').find((line) => line.startsWith('| The contradiction review of the composed rule book'));
  assert.ok(row, 'its run is recorded in the proofs');
  assert.match(row, /combinations/);
  assert.match(row, /\| passed \|/);
});
