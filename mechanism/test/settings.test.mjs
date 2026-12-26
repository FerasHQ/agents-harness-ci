import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildOutputs } from '../lib/compose.mjs';
import { DEFAULT_SETTINGS, levelsInWords, renderSettings, resolveSettings } from '../lib/settings.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

test('the defaults are the ones rules/settings.md names', () => {
  assert.deepEqual(resolveSettings({}), DEFAULT_SETTINGS);
});

test('the rendered example of rules/settings.md, sentence by sentence', () => {
  const text = renderSettings({
    replies: { language: 'message', arabic: true },
    branches: { working: 'dev', release: ['staging', 'main'] },
    roles: ['game designer'],
  });
  const lines = text.split('\n');
  assert.equal(lines[0], '# Project settings');
  assert.match(lines[2], /^- Replies: in the language of his message .* Arabic replies follow the Arabic language pack\.$/);
  assert.ok(lines.includes('- Approval: a go covers the round, and the outward acts it names.'));
  assert.ok(lines.includes('- Owner of the outcome: the developer (his own product).'));
  assert.ok(lines.includes('- Agents act in this repository only; never on remote servers unless a round grants it.'));
  assert.ok(lines.some((l) => l.startsWith('- Branches: work on dev; dev → staging → main, each promotion a fast-forward. A worker pushes only its own branch.')));
  assert.ok(lines.includes('- Locked decisions: none.'));
  assert.ok(lines.includes('- Project roles: game designer.'));
  assert.ok(lines.some((l) => l.startsWith('- Standing constraints: none.')));
  assert.ok(lines.includes('- Agents: Claude Code leads; Codex works.'));
  assert.ok(lines.includes('- Digits: Latin digits in every locale; Arabic-Indic input is normalised.'));
});

test('every non-default value renders its own sentence', () => {
  const text = renderSettings({
    replies: { language: 'English', arabic: false },
    approval: { mode: 'gated', word: 'approved' },
    owner: 'client',
    act: 'repository-and-machine',
    branches: null,
    lockedDecisions: ['Postgres stays'],
    constraints: ['free tools only'],
    agents: { lead: 'Codex', workers: [] },
    digits: 'native',
  });
  assert.match(text, /- Replies: always in English\./);
  assert.doesNotMatch(text, /Arabic language pack/);
  assert.match(text, /wait for his word "approved"/);
  assert.match(text, /Owner of the outcome: a client; .* never here\./);
  assert.match(text, /in this repository and on his machine/);
  assert.match(text, /Branches: none; this project does not use git: the rules on commits, branches, pushes, worktrees and the commit gate do not apply, the handover is read against the files, and one agent works at a time\./);
  assert.match(text, /Locked decisions: Postgres stays\./);
  assert.match(text, /Standing constraints: free tools only\./);
  assert.match(text, /Agents: Codex alone; it leads and may use its own subagents as workers\./);
  assert.match(text, /each locale's own digits/);
});

test("G9: the project's levels are settings of it (grants, buttons, refused): told in plain words, given to the guard with the lead they are for, each act named in one at most, and refused, naming what may be named, when one is none of them", () => {
  const said = (settings) => levelsInWords(settings);
  const branches = { working: 'dev', release: ['staging', 'main'] };
  const hosted = 'hosted databases, storage, functions and secrets';
  const plugin = 'a Claude Code plugin in the project';
  // The defaults: the recurring acts on his word, production with his button.
  assert.deepEqual([resolveSettings({}).grants, resolveSettings({}).buttons, resolveSettings({}).refused], [[], [], []]);
  assert.deepEqual(said({ branches }), {
    word: ['pushing dev, forward only', 'deleting a remote branch already on dev', 'promoting dev to staging'],
    button: ['promoting staging to main', 'tags', 'another remote', hosted, plugin],
    refused: [],
  });
  assert.deepEqual(said({ branches, grants: ['tags', 'reset-hard'], buttons: ['push', 'cmd:gh pr merge'], refused: ['promote:main', 'remotes'] }), {
    word: ['deleting a remote branch already on dev', 'promoting dev to staging', 'tags', 'git reset --hard (lifted here)'],
    button: ['pushing dev, forward only', hosted, plugin, '`gh pr merge`'],
    refused: ['promoting staging to main', 'another remote'],
  });
  assert.deepEqual(said({ branches: null }).word, [], 'no lines, no acts of theirs');
  // A lead that shows no button says the same: his number is his yes there (P5).
  assert.deepEqual(said({ branches, agents: { lead: 'Codex', workers: ['Claude Code'] } }), said({ branches }));
  // A lead the kit holds nothing for is promised nothing.
  const other = renderSettings({ agents: { lead: 'Gemini CLI', workers: ['Codex'] } });
  assert.doesNotMatch(other, /choices\.mjs/);
  assert.match(other, /- Outward acts: each on his word; no guard of the kit's holds Gemini CLI, and every other agent leaves them to it or to him, but a worker's commit and push of its own branch\./);
  // As text, the same: a shell passes it whole, a command's words with it.
  assert.deepEqual(resolveSettings({ branches, grants: 'push, promote:staging' }).grants, ['push', 'promote:staging']);
  assert.deepEqual(resolveSettings({ buttons: 'cmd:vercel --prod,tags' }).buttons, ['cmd:vercel --prod', 'tags']);
  for (const [levels, why] of [
    [{ grants: ['pull'] }, /grants names "pull", which is none of the acts a level may name \(push, delete-merged, tags, remotes, hosted, plugins, promote:main, force-push,[^)]*, or cmd:<its first words>\)/],
    [{ grants: ['promote:staging'] }, /promote:main/],
    [{ refused: ['promote:'] }, /refused names "promote:"/],
    [{ grants: ['push', 'push'] }, /levels name push twice \(grants and grants\)/],
    [{ grants: ['push'], refused: ['push'] }, /levels name push twice \(grants and refused\): an act has one level/],
    [{ grants: ['cmd:vercel --prod'] }, /a command the project names takes his button or is refused, so it goes in buttons or refused/],
    [{ buttons: ['cmd:'] }, /buttons names "cmd:"/],
    [{ grants: {} }, /grants must list acts/],
    [{ refused: [1] }, /refused must list acts/],
    [{ buttons: null }, /buttons must list acts/],
  ])
    assert.throws(() => resolveSettings(levels), why, JSON.stringify(levels));
  assert.throws(() => resolveSettings({ branches: null, grants: ['push'] }), /grants names "push"/, 'no lines, no line acts');
  // What the guard reads: the levels, and the lead they are for.
  const guard = (settings) => JSON.parse(buildOutputs(KIT, { settings, packs: [] }).files['.harness/guard.json']);
  assert.deepEqual(guard({ branches, grants: ['tags'], refused: ['promote:main'] }), { working: 'dev', release: ['staging', 'main'], lead: 'claude', grants: ['tags'], buttons: [], refused: ['promote:main'], packs: [] });
  assert.equal(guard({ agents: { lead: 'Codex', workers: ['Claude Code'] } }).lead, 'codex');
  assert.equal(guard({ agents: { lead: 'Gemini CLI', workers: [] } }).lead, null, 'a lead the kit does not know is given nothing');
  assert.match(buildOutputs(KIT, { settings: {}, packs: [] }).block, /- Outward acts: what passes on his word, takes his button or is refused is told as each session starts;/);
  // An update that brings them to a project whose answers name none says what they will be, before he applies it.
  const root = mkdtempSync(path.join(os.tmpdir(), 'levels-'));
  try {
    const notes = (answers) => buildOutputs(KIT, answers, { projectRoot: root }).notes.join('\n');
    assert.doesNotMatch(notes({ settings: {}, packs: [] }), /levels:/, 'a first composition: he approves its answers');
    mkdirSync(path.join(root, '.harness'));
    writeFileSync(path.join(root, '.harness', 'guard.json'), JSON.stringify({ working: 'dev', release: ['main'], packs: [] }));
    assert.match(
      notes({ settings: {}, packs: [] }),
      /levels: this project's answers name none, so the kit's defaults hold\. On his word, with nothing to click: pushing dev, forward only; deleting a remote branch already on dev\. His word, then his button, last in the round: promoting dev to main; tags; another remote;[^.]*\. They are defaults: he changes them in the conversation at any time, for the project, a round or a case \(node \.harness\/choices\.mjs\)\./,
    );
    for (const key of ['grants', 'buttons', 'refused']) assert.doesNotMatch(notes({ settings: { [key]: [] }, packs: [] }), /this project's answers name none/, `they name ${key}`);
    writeFileSync(path.join(root, '.harness', 'guard.json'), JSON.stringify({ working: 'dev', release: ['main'], packs: [], lead: 'claude', grants: [] }));
    assert.doesNotMatch(notes({ settings: {}, packs: [] }), /this project's answers name none/, 'it has them already');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("G15: an act at his button's level comes last in its round, after the round's report, as the rule book says and each session's start repeats", () => {
  const core = readFileSync(path.join(KIT, 'rules', 'core.md'), 'utf8').replaceAll('\r\n', '\n').replace(/\n +/g, ' ');
  assert.match(core, /An act that takes his button comes last in the round, after its report is written/);
  assert.match(readFileSync(path.join(KIT, 'mechanism', 'project', 'choices.mjs'), 'utf8'), /His word, then \$\{yes\}, last in the round after its report:/);
});

test('bad settings are refused with the setting named', () => {
  assert.throws(() => resolveSettings({ colour: 'blue' }), /Unknown setting: colour/);
  assert.throws(() => resolveSettings({ approval: { mode: 'gated' } }), /approval\.word/);
  assert.throws(() => resolveSettings({ owner: 'friend' }), /owner must be/);
  assert.throws(() => resolveSettings({ branches: { working: 'dev', release: [] } }), /branches\.release/);
  assert.throws(() => resolveSettings({ digits: 'roman' }), /digits/);
});
