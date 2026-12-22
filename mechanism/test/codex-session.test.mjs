/**
 * The Codex session reader (`.claude/skills/recover/read-codex-session.mjs`), held to what
 * `/recover codex` relies on: it finds the right folder's newest session however Codex wrote the
 * path, keeps the user's and the agent's words and drops what Codex injected, and says when the
 * last turn never finished. Every rollout here is synthetic, written to a temporary folder.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';
import {
  clip,
  entryOf,
  findSessions,
  formatSession,
  lastEventMs,
  limitsOf,
  mainSession,
  normalizeFolder,
  readSession,
  resolvePath,
} from '../../.claude/skills/recover/read-codex-session.mjs';

const READER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '.claude', 'skills', 'recover', 'read-codex-session.mjs');
const BS = '\\';
const winPath = (...parts) => parts.join(BS);

const at = (minute) => `2026-11-03T16:${String(minute).padStart(2, '0')}:00.000Z`;
const secondsAt = (minute) => Date.parse(at(minute)) / 1000;
const meta = (cwd, id, extra = {}) => ({
  timestamp: at(0),
  type: 'session_meta',
  payload: { id, cwd, timestamp: at(0), originator: 'codex_exec', ...extra },
});
const started = (minute) => ({ timestamp: at(minute), type: 'event_msg', payload: { type: 'task_started' } });
const completed = (minute) => ({ timestamp: at(minute), type: 'event_msg', payload: { type: 'task_complete' } });
const say = (minute, role, text) => ({
  timestamp: at(minute),
  type: 'response_item',
  payload: { type: 'message', role, content: [{ type: role === 'assistant' ? 'output_text' : 'input_text', text }] },
});

/** A shallow match: every key of `expected` deep-equals the same key of `actual`. */
function like(actual, expected) {
  assert.ok(actual, `expected an entry like ${JSON.stringify(expected)}, got ${actual}`);
  for (const [key, value] of Object.entries(expected)) assert.deepEqual(actual[key], value, `entry.${key}`);
}

const scratch = mkdtempSync(path.join(os.tmpdir(), 'codex-session-'));
after(() => rmSync(scratch, { recursive: true, force: true }));

function rollout(home, name, events, mtimeSeconds) {
  const dir = path.join(home, 'sessions', '2026', '11', '03');
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  writeFileSync(file, events.map((e) => JSON.stringify(e)).join('\n') + '\n');
  if (mtimeSeconds) utimesSync(file, mtimeSeconds, mtimeSeconds);
  return file;
}

describe('normalizeFolder', () => {
  test('reads a Windows path with the long-path prefix as the same folder', () => {
    const plain = winPath('C:', 'Users', 'me', 'project');
    const prefixed = BS + BS + '?' + BS + plain;
    assert.equal(normalizeFolder(prefixed, 'win32'), normalizeFolder(plain, 'win32'));
    assert.equal(normalizeFolder(plain, 'win32'), 'c:/users/me/project');
  });

  test("reads Git Bash's /c/... form and a trailing slash as the same folder", () => {
    assert.equal(normalizeFolder('/c/Users/me/project/', 'win32'), 'c:/users/me/project');
    assert.equal(normalizeFolder('C:/', 'win32'), 'c:/');
  });

  test('keeps case where the file system does', () => {
    assert.equal(normalizeFolder('/home/Me/project/', 'linux'), '/home/Me/project');
  });
});

describe('resolvePath', () => {
  test("reads Git Bash's /c/... form as the drive on Windows, not as a folder on the current drive", () => {
    assert.equal(normalizeFolder(resolvePath('/c/Users/me/project', 'win32'), 'win32'), 'c:/users/me/project');
    assert.equal(resolvePath('C:/Users/me/project/', 'win32'), winPath('C:', 'Users', 'me', 'project'));
  });

  test('leaves an absolute path alone elsewhere', () => {
    assert.equal(resolvePath('/c/work/project', 'linux'), '/c/work/project');
  });
});

describe('entryOf', () => {
  test("keeps the user's and the agent's words", () => {
    like(entryOf(say(1, 'user', 'finish the task')), { kind: 'user', text: 'finish the task' });
    like(entryOf(say(2, 'assistant', 'on it')), { kind: 'agent', text: 'on it' });
  });

  test('drops what Codex injected as a user message, and developer messages', () => {
    assert.equal(entryOf(say(1, 'user', '<environment_context>\n  <cwd>x</cwd>')), null);
    assert.equal(entryOf(say(1, 'user', '# AGENTS.md instructions for C:/x\n\nrules')), null);
    assert.equal(entryOf(say(1, 'developer', 'mode: default')), null);
  });

  test('keeps one copy of each message (the event_msg repeats the response_item)', () => {
    assert.equal(entryOf({ timestamp: at(1), type: 'event_msg', payload: { type: 'user_message', message: 'finish the task' } }), null);
  });

  test('reads both kinds of tool call and both shapes of output', () => {
    like(entryOf({ timestamp: at(3), type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: '{"cmd":"git status"}' } }), {
      kind: 'call',
      name: 'shell',
      text: '{"cmd":"git status"}',
    });
    like(entryOf({ timestamp: at(3), type: 'response_item', payload: { type: 'custom_tool_call', name: 'exec', input: 'run()' } }), {
      kind: 'call',
      name: 'exec',
      text: 'run()',
    });
    like(
      entryOf({
        timestamp: at(4),
        type: 'response_item',
        payload: {
          type: 'custom_tool_call_output',
          output: [
            { type: 'input_text', text: 'Script completed' },
            { type: 'input_text', text: 'clean' },
          ],
        },
      }),
      { kind: 'output', text: 'Script completed\nclean' },
    );
    like(entryOf({ timestamp: at(4), type: 'response_item', payload: { type: 'function_call_output', output: 'clean' } }), { kind: 'output', text: 'clean' });
  });

  test('marks a compaction and an aborted turn, and skips encrypted reasoning', () => {
    like(entryOf({ timestamp: at(5), type: 'compacted', payload: { message: '' } }), { kind: 'compacted' });
    like(entryOf({ timestamp: at(6), type: 'event_msg', payload: { type: 'turn_aborted', reason: 'interrupted' } }), { kind: 'aborted', text: 'interrupted' });
    assert.equal(entryOf({ timestamp: at(6), type: 'response_item', payload: { type: 'reasoning', summary: [], encrypted_content: 'gAAA' } }), null);
  });
});

describe('limitsOf', () => {
  test('names each window and how much of it was used', () => {
    assert.deepEqual(
      limitsOf({
        primary: { used_percent: 97, window_minutes: 300, resets_at: 1793000000 },
        secondary: { used_percent: 41, window_minutes: 10080 },
      }),
      ['5-hour window 97% used, resets 2026-10-26 07:33', '7-day window 41% used'],
    );
  });
});

describe('clip', () => {
  test('folds whitespace and cuts with an ellipsis', () => {
    assert.equal(clip('a\n  b   c', 3, true), 'a b…');
    assert.equal(clip('short', 10), 'short');
  });
});

describe('readSession', () => {
  const home = path.join(scratch, 'read');
  const file = rollout(home, 'rollout-cut.jsonl', [
    meta('C:/work/project', 's-cut'),
    { timestamp: at(0), type: 'turn_context', payload: { model: 'test-model', collaboration_mode: { settings: { reasoning_effort: 'high' } } } },
    started(1),
    say(1, 'user', 'move the helper into scripts/'),
    say(2, 'assistant', 'moving it'),
    completed(3),
    started(4),
    say(4, 'user', 'now add the handoff command'),
    ...Array.from({ length: 5 }, (_, i) => ({
      timestamp: at(5 + i),
      type: 'response_item',
      payload: { type: 'function_call', name: 'shell', arguments: `step ${i}` },
    })),
    { timestamp: at(10), type: 'event_msg', payload: { type: 'token_count', rate_limits: { primary: { used_percent: 100, window_minutes: 300 } } } },
  ]);
  // A session killed mid-write leaves its last line cut.
  writeFileSync(file, '{"timestamp":"2026-11-03T16:11', { flag: 'a' });

  test('says the last turn never finished, and what the limits read', async () => {
    const session = await readSession(file, { tail: 3 });
    assert.equal(session.turns, 2);
    assert.equal(session.turnOpen, true);
    assert.deepEqual(session.limits, ['5-hour window 100% used']);
    assert.equal(session.model, 'test-model');
    assert.equal(session.effort, 'high');
    assert.equal(session.unreadable, 1);
  });

  test("keeps the user's last words whole even when they fall outside the tail", async () => {
    const session = await readSession(file, { tail: 3 });
    assert.deepEqual(
      session.entries.map((e) => e.text),
      ['step 2', 'step 3', 'step 4'],
    );
    assert.equal(session.total, 8);
    assert.equal(session.lastUser.text, 'now add the handoff command');
    const text = formatSession(session, 'Helper move');
    assert.ok(text.includes('"Helper move"'));
    assert.ok(text.includes('**the last turn never finished**'));
    assert.ok(text.includes('now add the handoff command'));
  });

  test('reads the model of a session imported from another agent', async () => {
    const imported = rollout(home, 'rollout-imported.jsonl', [
      meta('C:/work/project', 's-imported'),
      { timestamp: at(0), type: 'event_msg', payload: { type: 'thread_settings_applied', thread_settings: { model: 'test-model', reasoning_effort: 'xhigh' } } },
      started(1),
      say(1, 'user', 'carry on'),
      completed(2),
    ]);
    const session = await readSession(imported);
    assert.equal(session.model, 'test-model');
    assert.equal(session.effort, 'xhigh');
    assert.equal(session.turnOpen, false);
  });

  test("reads the last event's time from the file's end, past a cut last line", () => {
    assert.equal(lastEventMs(file), Date.parse(at(10)));
  });
});

describe('findSessions', () => {
  const home = path.join(scratch, 'find');
  const project = winPath('C:', 'Users', 'me', 'project');
  const older = rollout(home, 'rollout-a.jsonl', [meta(project, 's-old'), say(1, 'user', 'old')], secondsAt(20));
  const newer = rollout(home, 'rollout-b.jsonl', [meta(BS + BS + '?' + BS + project, 's-new'), say(1, 'user', 'new')], secondsAt(30));
  rollout(home, 'rollout-c.jsonl', [meta(winPath('C:', 'Users', 'me', 'project-worktree'), 's-worktree')], secondsAt(40));
  writeFileSync(path.join(home, 'session_index.jsonl'), JSON.stringify({ id: 's-new', thread_name: 'Handoff command' }) + '\n');

  test("lists only that folder's sessions, newest first, whichever way the path was written", async () => {
    const found = await findSessions('C:/Users/me/project', { home, platform: 'win32' });
    assert.deepEqual(
      found.map((s) => s.file),
      [newer, older],
    );
    assert.equal(found[0].name, 'Handoff command');
  });

  test('finds nothing for a folder no session worked in', async () => {
    assert.deepEqual(await findSessions('C:/Users/me/elsewhere', { home, platform: 'win32' }), []);
  });
});

describe('which session is the newest', () => {
  // On Windows a rollout's mtime was measured hours behind its last event, and Codex's
  // auto-review writes its own session (a "guardian" sub-agent) in the worker's folder.
  const folder = '/work/project-worktree';
  const workerEvents = [meta(folder, 's-worker', { source: 'exec' }), started(1), say(1, 'user', 'do the task'), say(50, 'assistant', 'still working')];
  const reviewerEvents = [
    meta(folder, 's-reviewer', { source: { subagent: { other: 'guardian' } }, parent_thread_id: 's-worker' }),
    say(10, 'user', 'assess the planned action'),
    say(11, 'assistant', '{"outcome":"allow"}'),
  ];

  test('orders by the last event when the file was written later than its mtime says', async () => {
    const home = path.join(scratch, 'newest-lag');
    const worker = rollout(home, 'rollout-worker.jsonl', workerEvents, secondsAt(1));
    const other = rollout(home, 'rollout-other.jsonl', [meta(folder, 's-other'), say(10, 'user', 'an earlier task')], secondsAt(12));
    const found = await findSessions(folder, { home, platform: 'linux' });
    assert.deepEqual(
      found.map((s) => s.file),
      [worker, other],
    );
  });

  test("reads the worker's own session, not a sub-agent's, and marks the sub-agent's", async () => {
    const home = path.join(scratch, 'newest-subagent');
    const worker = rollout(home, 'rollout-worker.jsonl', workerEvents, secondsAt(1));
    const reviewer = rollout(home, 'rollout-reviewer.jsonl', reviewerEvents, secondsAt(59));
    const found = await findSessions(folder, { home, platform: 'linux' });
    assert.deepEqual(
      found.map((s) => [s.file, s.subagent]),
      [
        [reviewer, 'guardian'],
        [worker, null],
      ],
    );
    assert.equal(mainSession(found).file, worker);
    assert.equal(mainSession(found.slice(0, 1)).file, reviewer, 'with only sub-agent sessions, the newest of them');
    const text = formatSession(await readSession(reviewer));
    assert.ok(text.includes("A sub-agent's session (guardian) of session s-worker"));
  });
});

describe('archived and compressed sessions', { skip: typeof zlib.zstdCompressSync !== 'function' && 'this Node has no zstd' }, () => {
  // `codex archive` moves a rollout to archived_sessions/, flat; older rollouts are
  // zstd-compressed (`.jsonl.zst`). A run cut short is often archived before anyone reads it.
  const home = path.join(scratch, 'archived');
  const worktree = winPath('C:', 'Users', 'me', 'project-task');
  const archived = path.join(home, 'archived_sessions', 'rollout-old.jsonl.zst');
  let live;
  before(() => {
    live = rollout(home, 'rollout-live.jsonl', [meta(worktree, 's-live'), say(1, 'user', 'live')], secondsAt(20));
    mkdirSync(path.dirname(archived), { recursive: true });
    const events = [meta(worktree, 's-archived'), say(1, 'user', 'the archived run'), say(2, 'assistant', 'BLOCKED: no preview code')];
    writeFileSync(archived, zlib.zstdCompressSync(Buffer.from(events.map((e) => JSON.stringify(e)).join('\n') + '\n')));
    utimesSync(archived, secondsAt(30), secondsAt(30));
  });

  test('lists archived sessions beside live ones, marked, newest first', async () => {
    const found = await findSessions('C:/Users/me/project-task', { home, platform: 'win32' });
    assert.deepEqual(
      found.map((s) => [s.file, s.archived]),
      [
        [archived, true],
        [live, false],
      ],
    );
  });

  test('reads a compressed rollout like a plain one', async () => {
    const session = await readSession(archived);
    assert.equal(session.meta.id, 's-archived');
    const texts = session.entries.map((e) => e.text);
    assert.ok(texts.includes('the archived run'));
    assert.ok(texts.includes('BLOCKED: no preview code'));
  });
});

describe('the command line', () => {
  const home = path.join(scratch, 'cli');
  const folder = path.join(scratch, 'cli-folder');
  mkdirSync(folder, { recursive: true });
  const file = rollout(home, 'rollout-cli.jsonl', [meta(folder, 's-cli'), started(1), say(1, 'user', 'the one task'), say(2, 'assistant', 'done it'), completed(3)]);
  const run = (...args) => {
    try {
      return { code: 0, out: execFileSync(process.execPath, [READER, ...args], { env: { ...process.env, CODEX_HOME: home }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) };
    } catch (error) {
      return { code: error.status, out: String(error.stdout), err: String(error.stderr) };
    }
  };

  test('prints the newest session of a folder, and lists them', () => {
    const shown = run('--cwd', folder, '--tail', '5');
    assert.equal(shown.code, 0);
    assert.ok(shown.out.startsWith('# Codex session s-cli'));
    assert.ok(shown.out.includes('**agent:** done it'));
    const listed = run('--cwd', folder, '--list');
    assert.equal(listed.code, 0);
    assert.ok(listed.out.includes(file));
  });

  test('fails with a plain message, not a stack trace, on a bad path or option', () => {
    for (const [args, code] of [
      [['--file', path.join(scratch, 'missing.jsonl')], 1],
      [['--cwd', path.join(scratch, 'nowhere')], 1],
      [['--tail', '0'], 2],
      [['--bogus'], 2],
    ]) {
      const result = run(...args);
      assert.equal(result.code, code, args.join(' '));
      assert.ok(result.err.trim().length > 0, `${args.join(' ')} says why`);
      assert.ok(!/\n\s+at /.test(result.err), `${args.join(' ')} prints no stack trace`);
    }
  });
});
