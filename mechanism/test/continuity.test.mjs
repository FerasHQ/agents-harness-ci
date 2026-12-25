/**
 * Continuity, phase 1 step 5 (`mechanism/situations.md`, R1 to R7): the note at a session's start, the skills' check
 * of where they run, Codex's own recovery, Claude Code's auto memory off, and recovery that prints no secret it knows,
 * reads any length and finds a session opened below the folder.
 */

import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENTS } from '../lib/agents.mjs';
import { kitSkillFiles } from '../lib/compose.mjs';
import { mergeJson } from '../lib/merge.mjs';
import { claudeProjectDir, render } from '../lib/render.mjs';
import { judge } from '../project/guard.mjs';
import { noteLines } from '../project/notice.mjs';
import { findSessions } from '../../.claude/skills/recover/read-codex-session.mjs';
import { redact } from '../../.claude/skills/recover/redact.mjs';
import { sessionsBelow, slugOf } from '../../.claude/skills/recover/read-session.mjs';
import { commitAll, compose, KIT } from './composed.mjs';

const RECOVER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.claude', 'skills', 'recover');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const tmp = (prefix) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const handover = (root, writtenAt, next = '1. Finish the reader.') => {
  mkdirSync(path.join(root, '.context'), { recursive: true });
  writeFileSync(path.join(root, '.context', 'handover.md'), `---\nwritten_at: ${writtenAt}\nwritten_by: codex (gpt-6.1-sol)\ntopic: reader-fix\n---\n\n## On progress\n\nNothing.\n\n## What's next\n\n${next}\n\n## What the user last asked\n\n> a private request\n`);
};
const NOW = Date.parse('2026-12-25T12:00:00Z');

test('R1: each session starts with what the lead needs to go on, and nothing else', async () => {
  const root = tmp('continuity-note-');
  assert.deepEqual(noteLines(root, { now: NOW, version: [2, 55], hooks: { wired: true } }), [], 'nothing to say, nothing said');
  handover(root, '2026-12-25T09:00:00Z');
  const [line] = noteLines(root, { now: NOW, version: [2, 55], hooks: { wired: true } });
  assert.equal(line, 'The handover (.context/handover.md) was written 3 hours ago by codex (gpt-6.1-sol), on "reader-fix"; its next step: Finish the reader.');
  assert.doesNotMatch(line, /private request/, 'never his last words');
  handover(root, '2026-12-23T09:00:00Z');
  assert.match(noteLines(root, { now: NOW })[0], /written 2 days ago .* more than a day old.*check it against git status/);
  handover(root, 'soon');
  assert.match(noteLines(root, { now: NOW })[0], /at a time it does not say.*its time is unreadable/);
  // As YAML may write it: quoted values; an empty next step before the next heading; a folder by its name.
  writeFileSync(path.join(root, '.context', 'handover.md'), "---\r\nwritten_at: \"2026-12-25T09:00:00Z\"\r\nwritten_by: 'claude'\r\ntopic: \"reader-fix\"\r\n---\r\n\r\n## What's next\r\n## What the user last asked\r\n\r\n> his words\r\n");
  assert.deepEqual(noteLines(root, { now: NOW }), ['The handover (.context/handover.md) was written 3 hours ago by claude, on "reader-fix".']);
  writeFileSync(path.join(root, '.context', 'handover.md'), "---\nwritten_at: 2026-12-25T09:00:00Z\n---\n\n## What's next\n\n### First\n```bash\nnpm test\n```\n");
  assert.match(noteLines(root, { now: NOW })[0], /its next step: npm test\.$/);
  rmSync(path.join(root, '.context'), { recursive: true });
  mkdirSync(path.join(root, '.context', 'handover.md'), { recursive: true });
  assert.deepEqual(noteLines(root, { now: NOW, version: [2, 53] }).map((l) => l.slice(0, 12)), ['git 2.53 is '], 'a folder by that name: the rest still said');
  // The hooks and git, where they would stop the kit's checks; not where the project waived them.
  rmSync(path.join(root, '.context'), { recursive: true });
  assert.deepEqual(noteLines(root, { now: NOW, hooks: { wired: false } }), ["This clone's git hooks are not wired, so nothing checks a commit or a push here: node .harness/hooks.mjs install."]);
  assert.deepEqual(noteLines(root, { now: NOW, hooks: { wired: false }, waived: true }), []);
  assert.match(noteLines(root, { now: NOW, version: [2, 53] })[0], /^git 2\.53 is older than 2\.54/);
  assert.deepEqual(noteLines(root, { now: NOW, version: [2, 54] }), []);
  // A worker's brief is its state: nothing of the lead's.
  handover(root, '2026-12-25T09:00:00Z');
  mkdirSync(path.join(root, '.harness'), { recursive: true });
  writeFileSync(path.join(root, '.harness', 'run.json'), '{}');
  assert.deepEqual(noteLines(root, { now: NOW, hooks: { wired: false } }), []);

  // Codex's entry is as it was (it trusts a hook by its text); Claude Code's runs after a compact or a clear too.
  assert.deepEqual(AGENTS.codex.notice.entry, { matcher: 'startup|resume', hooks: [{ type: 'command', command: 'node .harness/notice.mjs --agent codex', timeout: 15 }] });
  assert.equal(AGENTS.claude.notice.entry.matcher, 'startup|resume|clear|compact');

  // In a composed project: after a compact, the handover's line and not the update; a broken handover breaks nothing.
  const project = tmp('continuity-project-');
  git(project, 'init', '-q', '-b', 'dev');
  await compose(project, { settings: { replies: { language: 'message', arabic: true } }, packs: [] });
  handover(project, new Date(Date.now() - 3 * 3600000).toISOString());
  const run = (source) => spawnSync(process.execPath, ['.harness/notice.mjs', '--agent', 'claude'], { cwd: project, input: JSON.stringify({ source }), encoding: 'utf8' });
  const compacted = run('compact');
  assert.equal(compacted.status, 0);
  const told = JSON.parse(compacted.stdout).hookSpecificOutput.additionalContext;
  assert.match(told, /^The handover \(\.context\/handover\.md\) was written 3 hours ago/);
  assert.doesNotMatch(compacted.stdout, /kit has moved past/);
  assert.equal(JSON.parse(compacted.stdout).systemMessage, undefined, 'the handover is for the agent: nothing shown to him');
  writeFileSync(path.join(project, '.context', 'handover.md'), Buffer.from([0xff, 0xfe, 0x00, 0x2d, 0x2d]));
  assert.equal(run('startup').status, 0);
  // A worker is told nothing: neither the lead's state nor the kit's update.
  handover(project, new Date().toISOString());
  writeFileSync(path.join(project, '.harness', 'run.json'), '{}');
  const worker = run('startup');
  assert.deepEqual([worker.status, worker.stdout], [0, '']);
});

test('R2: the handover and recovery skills check where they run, and say what a subfolder means', () => {
  const files = kitSkillFiles(KIT);
  for (const rel of ['.claude/skills/get-handover/SKILL.md', '.claude/skills/recover/SKILL.md']) {
    assert.match(files[rel], /git rev-parse --show-prefix/, rel);
    assert.match(files[rel], /below\s+the project's root, where the project's hooks \(the guard among them\) do not run on Claude\s+Code/, rel);
  }
  // Codex's follow them.
  assert.match(files['.agents/skills/get-handover/SKILL.md'], /\.claude\/skills\/get-handover\/SKILL\.md/);
  assert.match(files['.agents/skills/recover/SKILL.md'], /\.claude\/skills\/recover\/SKILL\.md` for where you run/);
});

test('R3: Codex has a recovery of its own, and every command the recovery skills give passes the guard', () => {
  const files = kitSkillFiles(KIT);
  const codex = files['.agents/skills/recover/SKILL.md'];
  assert.match(codex, /^---\nname: recover\n/);
  assert.match(codex, /\.claude\/agents\/session-recovery\.md` for the procedure and the report: Codex has no\s+subagent, so do that procedure yourself, read-only/);
  assert.match(codex, /read-session\.mjs --root "<root>"/);
  assert.match(codex, /read-codex-session\.mjs --cwd "<folder>" --below/);
  assert.match(files['.agents/skills/get-handover/SKILL.md'], /\$recover/);
  assert.doesNotMatch(files['.agents/skills/get-handover/SKILL.md'], /that skill is Claude Code's/);
  // Each command they give, for the lead on both agents and for a worker.
  const root = tmp('continuity-guard-');
  git(root, 'init', '-q', '-b', 'dev');
  const base = { cwd: root, root, tempDirs: [tmp('continuity-temp-')], lines: { working: 'dev', release: ['main'] }, packs: [], mode: 'default', branch: null, levels: { grants: [], buttons: [], refused: [] }, commands: [] };
  const who = [
    { ...base, agent: 'claude', lead: 'claude', role: 'lead' },
    { ...base, agent: 'codex', lead: 'codex', role: 'lead' },
    { ...base, agent: 'codex', lead: 'claude', role: 'worker', branch: 'task/x' },
  ];
  const at = root.replaceAll('\\', '/');
  for (const command of [
    'git rev-parse --show-prefix',
    'git rev-parse --show-toplevel',
    `node .claude/skills/recover/read-session.mjs --root "${at}" --list`,
    `node .claude/skills/recover/read-session.mjs --root "${at}" --tail 50`,
    `node .claude/skills/recover/read-session.mjs --root "${at}" --summary`,
    `node .claude/skills/recover/read-codex-session.mjs --cwd "${at}" --below --tail 50`,
    `node "${at}/.claude/skills/recover/read-session.mjs" --root "${at}" --tail 50`,
    `git -C "${at}" status --short --branch`,
    `git -C "${at}" log --oneline -5`,
  ])
    for (const ctx of who) assert.equal(judge({ tool_name: ctx.agent === 'claude' ? 'Bash' : 'shell', tool_input: { command } }, ctx).verdict, 'allow', `${ctx.agent} ${ctx.role}: ${command}`);
  for (const ctx of who) assert.equal(judge({ tool_name: 'Read', tool_input: { file_path: path.join(root, '.context', 'handover.md') } }, ctx).verdict, 'allow', `${ctx.agent} ${ctx.role}: the handover`);
});

test("R4: Claude Code's auto memory is off in every project, the project's to change, and what it held is counted", async () => {
  assert.deepEqual(AGENTS.claude.memory, { proven: true, settings: { autoMemoryEnabled: false } });
  assert.equal(AGENTS.codex.memory, undefined, "Codex's memories are off by default: nothing is written");
  const { json } = render({ kitRoot: KIT, answers: { settings: {}, packs: [] } });
  assert.equal(json['.claude/settings.json'].autoMemoryEnabled, false);
  assert.doesNotMatch(JSON.stringify(json['.codex/hooks.json']), /memor/i);
  // Set back, or taken out, by the project: kept through an update, and at a first composition.
  const base = { autoMemoryEnabled: false, hooks: {} };
  assert.equal(mergeJson({ ...base, autoMemoryEnabled: true }, base, base).value.autoMemoryEnabled, true);
  assert.equal(Object.hasOwn(mergeJson({ hooks: {} }, base, base).value, 'autoMemoryEnabled'), false);
  assert.equal(mergeJson({ autoMemoryEnabled: true }, undefined, base).value.autoMemoryEnabled, true);
  const project = tmp('continuity-memory-');
  git(project, 'init', '-q', '-b', 'dev');
  await compose(project, { settings: { replies: { language: 'message', arabic: true } }, packs: [] });
  const file = path.join(project, '.claude', 'settings.json');
  const settings = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(settings.autoMemoryEnabled, false);
  writeFileSync(file, `${JSON.stringify({ ...settings, autoMemoryEnabled: true }, null, 2)}\n`);
  commitAll(project, 'memory back on, his word');
  await compose(project, null);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).autoMemoryEnabled, true, 'kept by the next update');
  // A memory folder that already holds files: counted once, with where what is true belongs.
  const home = tmp('continuity-home-');
  const adopted = tmp('continuity-adopted-');
  git(adopted, 'init', '-q', '-b', 'dev');
  // The plan reads the project at its real path, as git names it (a temp folder may come by a short name, RUNNER~1).
  const memory = path.join(claudeProjectDir(realpathSync.native(adopted), home), 'memory');
  mkdirSync(memory, { recursive: true });
  for (const name of ['MEMORY.md', 'a-fact.md']) writeFileSync(path.join(memory, name), 'x');
  const first = await compose(adopted, { settings: { replies: { language: 'message', arabic: true } }, packs: [] }, { home });
  assert.match(first.notes.join('\n'), /auto memory is off in this project from this apply \(autoMemoryEnabled: false\), so it no longer reads its memory folder here, .*, which holds 2 files: move what is still true into the project's records/);
  assert.equal(slugOf(adopted), path.basename(claudeProjectDir(adopted, home)), "the reader and the composer name it Claude Code's way");
  // The project takes the key out: the kit's record held it, so nothing is said again, and it stays out.
  const own = path.join(adopted, '.claude', 'settings.json');
  const { autoMemoryEnabled: _off, ...rest } = JSON.parse(readFileSync(own, 'utf8'));
  writeFileSync(own, `${JSON.stringify(rest, null, 2)}\n`);
  commitAll(adopted, 'his settings');
  const again = await compose(adopted, null, { home });
  assert.doesNotMatch(again.notes.join('\n'), /auto memory is off/);
  assert.equal(Object.hasOwn(JSON.parse(readFileSync(own, 'utf8')), 'autoMemoryEnabled'), false);
  const held = tmp('continuity-held-');
  git(held, 'init', '-q', '-b', 'dev');
  mkdirSync(path.join(held, '.claude'), { recursive: true });
  writeFileSync(path.join(held, '.claude', 'settings.json'), '{ "autoMemoryEnabled": true }\n');
  const heldMemory = path.join(claudeProjectDir(realpathSync.native(held), home), 'memory');
  mkdirSync(heldMemory, { recursive: true });
  writeFileSync(path.join(heldMemory, 'MEMORY.md'), 'x');
  const adoption = await compose(held, { settings: { replies: { language: 'message', arabic: true } }, packs: [] }, { home });
  assert.doesNotMatch(adoption.notes.join('\n'), /auto memory is off/, 'its own key, its own choice');
  // Its proof, on the agent.
  assert.match(readFileSync(path.join(KIT, 'package.json'), 'utf8'), /"proof:continuity": "node mechanism\/proof\/continuity-proof\.mjs"/);
});

test('R5: recovery prints no secret it can recognise, in any line either reader prints', () => {
  const secrets = ['sk-proj-abcdefghijklmnopqrstuvwx12', 'ghp_abcdefghijklmnopqrstuvwxyz0123456789', 's3cr3tpass', 'abcdefghijklmnopqrstuvwxyz012345', 'hunter2hunter2', 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'];
  const said = [
    `export OPENAI_API_KEY=${secrets[0]}`,
    `the token is ${secrets[1]}`,
    `git push https://bob:${secrets[2]}@github.com/o/r.git`,
    `curl -H "Authorization: Bearer ${secrets[3]}" https://api.example.invalid`,
    `$env:DB_PASSWORD = "${secrets[4]}"`,
    `a cookie ${secrets[5]}`,
  ];
  for (const [i, text] of said.entries()) assert.ok(!redact(text).includes(secrets[i]), text);
  for (const text of ['token_count: 5', 'API_KEY=$API_KEY', 'API_KEY=${API_KEY}', 'the password is in the vault', 'git push origin dev', 'const token = getToken();', 'password: string', '"max_tokens": 128000', 'credentials: include', 'tokenizer: cl100k_base', 'src/auth/tokens.ts:120: x', 'login(user: string, password: string) {', 'AutoField(primary_key=True)', 'password: str', 'PWD=/c/Users/x', 'bypass: always', 'foreign_key: :author_id', 'sort_key: "createdAt"', 'const token = await getToken()', 'apiKey = process.env.API_KEY', 'token: this.token', 'passwords: []'])
    assert.equal(redact(text), text, text);
  for (const [text, secret] of [
    ['redis://:pa55word@cache:6379', 'pa55word'],
    ['{"Authorization": "Basic dXNlcjpwYXNzd29yZA=="}', 'dXNlcjpwYXNzd29yZA=='],
    ["{'Authorization': 'Basic dXNlcjpwYXNzd29yZA=='}", 'dXNlcjpwYXNzd29yZA=='],
    ['DB_PASS=correcthorse', 'correcthorse'],
    ['STRIPE_KEY=whsec_abcdef123456', 'whsec_abcdef123456'],
    ['PASSWORD=$ecretP4ss!', '$ecretP4ss!'],
    ['postgres://app:Ab/cd+ef==@db/x', 'Ab/cd+ef=='],
    ['-----BEGIN PGP PRIVATE KEY BLOCK-----\nlQOYBF0abcdefghijklmnopqrst\n-----END PGP PRIVATE KEY BLOCK-----', 'lQOYBF0abcdefghijklmnopqrst'],
  ])
    assert.ok(!redact(text).includes(secret), text);
  // A key cut off before its end masks itself and its key lines, never what follows them.
  const cut = redact('cat id_ed25519\n-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQ\nAAAAMwAAAAtzc2gtZWQy\n\nuser: Do NOT migrate; roll back to v2 first.');
  assert.doesNotMatch(cut, /b3BlbnNz|AAAAMwAA/);
  assert.match(cut, /Do NOT migrate; roll back to v2 first\./);
  // In time proportional to the text, whatever runs it holds.
  for (const long of ['a.'.repeat(100000), `${'A'.repeat(50)}-_`.repeat(4000)]) {
    const started = Date.now();
    redact(long);
    assert.ok(Date.now() - started < 3000, `${long.length} characters in ${Date.now() - started} ms`);
  }
  // Through the Claude Code reader: prompts, the app's last prompt, assistant text, tool lines, the compact summary.
  const dir = tmp('continuity-secret-');
  const log = path.join(dir, 's.jsonl');
  const events = [
    { type: 'user', timestamp: '2026-12-25T10:00:00Z', cwd: dir, message: { content: said[0] } },
    { type: 'assistant', timestamp: '2026-12-25T10:01:00Z', message: { content: [{ type: 'text', text: said[1] }, { type: 'tool_use', name: 'Bash', input: { command: said[2] } }] } },
    { type: 'user', timestamp: '2026-12-25T10:02:00Z', isCompactSummary: true, message: { content: said[3] } },
    { type: 'user', timestamp: '2026-12-25T10:03:00Z', message: { content: said[4] } },
    { type: 'last-prompt', lastPrompt: said[5] },
    // A token the reader's clip would cut short is masked before it is cut.
    { type: 'assistant', timestamp: '2026-12-25T10:04:00Z', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: `${'x'.repeat(150)} ${secrets[1]}` } }] } },
  ];
  writeFileSync(log, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  const reader = (...args) => execFileSync(process.execPath, [path.join(RECOVER, 'read-session.mjs'), '--file', log, ...args], { encoding: 'utf8' });
  const printed = reader() + reader('--summary');
  assert.match(printed, /\[redacted\]/);
  for (const secret of secrets) assert.ok(!printed.includes(secret), `the Claude Code reader printed ${secret}`);
  assert.doesNotMatch(printed, /ghp_[A-Za-z0-9]/, 'nor part of one');
  // Through the Codex reader: the user's words, the agent's, a thread's name.
  const home = tmp('continuity-codex-');
  const day = path.join(home, 'sessions', '2026', '12', '25');
  mkdirSync(day, { recursive: true });
  const rollout = path.join(day, 'rollout-2026-12-25T10-00-00-a.jsonl');
  const at = (minute) => `2026-12-25T10:0${minute}:00.000Z`;
  writeFileSync(rollout, [
    { timestamp: at(0), type: 'session_meta', payload: { id: 'a', cwd: dir, timestamp: at(0), originator: 'codex_exec' } },
    { timestamp: at(1), type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: said[0] }] } },
    { timestamp: at(2), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: said[2] }] } },
    { timestamp: at(3), type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: `${'y'.repeat(1490)} ${secrets[1]}` }] } },
  ].map((e) => JSON.stringify(e)).join('\n') + '\n');
  writeFileSync(path.join(home, 'session_index.jsonl'), `${JSON.stringify({ id: 'a', thread_name: `deploy with ${secrets[1]}` })}\n`);
  const codex = execFileSync(process.execPath, [path.join(RECOVER, 'read-codex-session.mjs'), '--file', rollout], { encoding: 'utf8', env: { ...process.env, CODEX_HOME: home } });
  const listed = execFileSync(process.execPath, [path.join(RECOVER, 'read-codex-session.mjs'), '--cwd', dir, '--list'], { encoding: 'utf8', env: { ...process.env, CODEX_HOME: home } });
  for (const secret of secrets) assert.ok(!(codex + listed).includes(secret), `the Codex reader printed ${secret}`);
  assert.doesNotMatch(codex, /ghp_[A-Za-z0-9]/, 'nor part of one');
});

test('R6: recovery reads a history of any length line by line, keeping only what it prints', () => {
  const dir = tmp('continuity-long-');
  const log = path.join(dir, 'long.jsonl');
  const huge = 'x'.repeat(6 * 1024 * 1024);
  const lines = [JSON.stringify({ type: 'assistant', timestamp: '2026-12-25T09:00:00Z', message: { content: [{ type: 'text', text: huge }] } })];
  for (let i = 0; i < 30000; i++) lines.push(JSON.stringify({ type: 'user', timestamp: '2026-12-25T10:00:00Z', message: { content: `prompt ${i}` } }));
  writeFileSync(log, lines.join('\n') + '\n');
  const out = execFileSync(process.execPath, [path.join(RECOVER, 'read-session.mjs'), '--file', log, '--tail', '2', '--prompts', '1'], { encoding: 'utf8' });
  assert.match(out, /30001 lines, 30001 conversation entries/);
  assert.match(out, /## Last 1 typed prompts \(newest last\)\n\[2026-12-25 10:00:00\] prompt 29999\n/);
  assert.match(out, /\] user: prompt 29998\n\[[^\]]+\] user: prompt 29999\n$/);
  // A line separator JSON leaves raw inside a string (U+2028) cuts no entry in two.
  const separated = path.join(dir, 'separated.jsonl');
  writeFileSync(separated, [
    JSON.stringify({ type: 'user', timestamp: '2026-12-25T10:00:00Z', message: { content: 'first\u2028half and\u2029more' } }),
    JSON.stringify({ type: 'user', timestamp: '2026-12-25T10:01:00Z', isCompactSummary: true, message: { content: 'the summary\u2028goes on' } }),
  ].join('\n') + '\n');
  assert.match(readFileSync(separated, 'utf8'), /\u2028/, 'written raw, as JSON leaves it');
  const whole = execFileSync(process.execPath, [path.join(RECOVER, 'read-session.mjs'), '--file', separated], { encoding: 'utf8' });
  assert.match(whole, /2 lines, 2 conversation entries/);
  assert.match(execFileSync(process.execPath, [path.join(RECOVER, 'read-session.mjs'), '--file', separated, '--summary'], { encoding: 'utf8' }), /^the summary\u2028goes on\n$/);
  // Read as a stream, never whole.
  const source = readFileSync(path.join(RECOVER, 'read-session.mjs'), 'utf8');
  assert.doesNotMatch(source, /readFileSync/);
  assert.match(source, /createReadStream/);
});

test('R7: recovery finds a session opened below the folder by the folder its log records, never by a name alike', async () => {
  const projects = tmp('continuity-projects-');
  const root = path.join(tmp('continuity-root-'), 'app');
  const log = (dirName, cwd, minutes) => {
    const dir = path.join(projects, dirName);
    mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${dirName.slice(-6)}.jsonl`);
    writeFileSync(file, `${JSON.stringify({ type: 'user', timestamp: '2026-12-25T10:00:00Z', cwd, message: { content: `in ${cwd}` } })}\n`);
    const at = (Date.now() - (60 - minutes) * 60000) / 1000;
    utimesSync(file, at, at);
    return file;
  };
  const atRoot = log(slugOf(root), root, 10);
  const below = log(slugOf(path.join(root, 'apps', 'web')), path.join(root, 'apps', 'web'), 20);
  // A sibling whose folder's name starts the same, and is newest: not this project's.
  log(slugOf(`${root}-ci`), `${root}-ci`, 30);
  // One of Claude Code's worktrees below the root is another checkout, newest of all: not this one's.
  log(slugOf(path.join(root, '.claude', 'worktrees', 'side')), path.join(root, '.claude', 'worktrees', 'side'), 40);
  const found = await sessionsBelow(root, { projects });
  assert.deepEqual(found.map((s) => s.file), [below, atRoot]);
  if (process.platform === 'win32') {
    assert.deepEqual((await sessionsBelow(root.toUpperCase(), { projects })).map((s) => s.file), [below, atRoot], 'any case');
    const bash = root.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (m, d) => `/${d.toLowerCase()}`);
    assert.deepEqual((await sessionsBelow(bash, { projects })).map((s) => s.file), [below, atRoot], "Git Bash's /c/... form");
  }
  const listed = execFileSync(process.execPath, [path.join(RECOVER, 'read-session.mjs'), '--root', root, '--projects', projects, '--list'], { encoding: 'utf8' });
  assert.equal(listed.trim().split('\n').length, 2);
  assert.match(listed, new RegExp(path.join(root, 'apps', 'web').replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')));
  assert.doesNotMatch(listed, /app-ci/);
  const read = execFileSync(process.execPath, [path.join(RECOVER, 'read-session.mjs'), '--root', root, '--projects', projects, '--tail', '1'], { encoding: 'utf8' });
  assert.match(read, /user: in .*web/, 'the newest of the project, below it');
  assert.match(read, /^- folder: .*web$/m, 'and the folder it worked in, named');
  // The Codex reader, with --below.
  const home = tmp('continuity-codex-below-');
  const day = path.join(home, 'sessions', '2026', '12', '25');
  mkdirSync(day, { recursive: true });
  writeFileSync(path.join(day, 'rollout-2026-12-25T10-00-00-b.jsonl'), `${JSON.stringify({ timestamp: '2026-12-25T10:00:00.000Z', type: 'session_meta', payload: { id: 'b', cwd: path.join(root, 'apps', 'web'), timestamp: '2026-12-25T10:00:00.000Z' } })}\n`);
  assert.equal((await findSessions(root, { home })).length, 0, 'the folder alone');
  assert.equal((await findSessions(root, { home, below: true })).length, 1, 'and below it');
  assert.equal((await findSessions(`${root}-c`, { home, below: true })).length, 0, 'never a name alike');
});
