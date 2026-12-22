/**
 * The task runner, in throwaway repositories, with a stand-in worker (a small Node script) in
 * place of the real one, whose live run is recorded in mechanism/proofs.md.
 */

import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { WORKTREE_INCLUDE } from '../lib/scaffold.mjs';
import { context } from '../project/guard.mjs';
import { claudeArgs, claudeLast, closeTask, codexArgs, includedFiles, lastSession, listTasks, mainRoot, parseArgs, prepareTree, RUNNERS, runWorker, summarize, summarizeClaude, treeOf, workerOf } from '../project/task.mjs';

const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const sh = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
/** A folder's real path, for comparing: git reports real paths; a temp path may be a link or a short name. */
const same = (p) => realpathSync.native(p).toLowerCase();
const put = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
};

/** A prepared repository on dev, with private files, inside its own parent folder. */
function project() {
  const parent = mkdtempSync(path.join(os.tmpdir(), 'task-test-'));
  made.push(parent);
  const root = path.join(parent, 'app');
  mkdirSync(root);
  sh(root, 'init', '-q', '-b', 'dev');
  put(root, '.gitignore', '.context/\n.harness/run.json\n.env.local\nnode_modules/\n');
  put(root, '.worktreeinclude', '.env.local\n.context/\n');
  put(root, '.harness/guard.json', JSON.stringify({ working: 'dev', release: ['main'], packs: [] }));
  put(root, '.harness/lock.json', JSON.stringify({ inputs: { settings: { agents: { lead: 'Claude Code', workers: ['Codex'] } } } }));
  put(root, 'README.md', 'app\n');
  sh(root, 'add', '-A');
  sh(root, 'commit', '-q', '-m', 'start');
  put(root, '.env.local', 'KEY=not-a-secret\n');
  put(root, '.context/rounds/brief.md', '# Brief\n');
  put(root, '.context/handover.md', 'state\n');
  put(root, 'node_modules/x/index.js', 'x');
  put(root, 'scratch.txt', 'untracked, not ignored\n');
  return root;
}

describe('the command line', () => {
  test('start, resume, list and close read their options', () => {
    assert.deepEqual(parseArgs(['start', 'search-index', '--brief', '.context/rounds/b.md', '--effort', 'high', '--network']).options, {
      command: 'start', timeoutMin: 240, silenceMin: 20, name: 'search-index', brief: '.context/rounds/b.md', model: null, effort: 'high', network: true, dryRun: false, message: null, session: null, agent: null, withUnproven: false,
    });
    assert.equal(parseArgs(['start', 'x', '--brief', 'b', '--agent', 'Claude Code', '--with-unproven']).options.agent, 'Claude Code');
    assert.equal(parseArgs(['resume', 'x', '--message', 'go on']).ok, true);
    assert.equal(parseArgs(['list']).ok, true);
    assert.equal(parseArgs(['close', 'x']).ok, true);
  });
  test('what it refuses to read', () => {
    assert.match(parseArgs(['start', 'x']).problem, /--brief is required/);
    assert.match(parseArgs(['start', 'Bad_Name', '--brief', 'b']).problem, /not a task name/);
    assert.match(parseArgs(['start', 'x', '--brief', 'b', '--effort', 'max']).problem, /effort max/);
    assert.match(parseArgs(['resume', 'x']).problem, /--message is required/);
    assert.match(parseArgs(['start', 'x', '--brief']).problem, /needs a value/);
    assert.match(parseArgs(['start', 'x', '--brief', 'b', '--timeout-min', '0']).problem, /positive/);
    assert.match(parseArgs(['go', 'x']).problem, /start, resume, list or close/);
  });
  test("the worker's arguments for a new run and for a resume", () => {
    const options = parseArgs(['start', 'x', '--brief', '.context/rounds/b.md']).options;
    const args = codexArgs(options, { tree: 'C:\\w\\app.worktrees\\x', lastFile: 'last.md', branch: 'task/x' });
    assert.deepEqual(args.slice(0, 6), ['exec', '--approve-for-me', '-C', 'C:\\w\\app.worktrees\\x', '-c', `projects.'C:/w/app.worktrees/x'.trust_level="trusted"`]);
    assert.ok(args.includes('--dangerously-bypass-hook-trust'));
    assert.ok(!args.includes('-m'), 'no model unless one is named');
    assert.deepEqual(args.slice(-3, -1), ['-o', 'last.md']);
    assert.match(args.at(-1), /\.context\/rounds\/b\.md/);
    assert.match(args.at(-1), /task\/x/);
    const tuned = codexArgs({ ...options, model: 'm1', effort: 'high', network: true }, { tree: 't', lastFile: 'l', branch: 'task/x' });
    assert.ok(tuned.join(' ').includes('-m m1 -c model_reasoning_effort="high"'));
    assert.ok(tuned.includes('sandbox_workspace_write.network_access=true'));
    const resume = codexArgs({ ...parseArgs(['resume', 'x', '--message', 'go on']).options, session: 's1' }, { tree: 't', lastFile: 'l', branch: 'task/x' });
    assert.deepEqual(resume.slice(0, 3), ['exec', 'resume', 's1']);
    assert.equal(resume.at(-1), 'go on');
  });
  test('the summary reads the session, the tokens, the guard and the BLOCKED lines', () => {
    const log = 'session id: 0193e1aa-0000-4000-8000-000000000001\nexec\nhook: PreToolUse\nexec\nhook: PreToolUse\nhook: PreToolUse Blocked\nCommand blocked by PreToolUse hook: x\nthe agent quotes it: Command blocked by PreToolUse hook: x\ntokens used\n12,345\n';
    const s = summarize(log, 'Done.\n- BLOCKED: the store needs his account\n');
    assert.deepEqual(s, { session: '0193e1aa-0000-4000-8000-000000000001', tokens: '12,345', hookRuns: 2, commands: 2, blocked: ['- BLOCKED: the store needs his account'], refusals: 1 });
  });

  test("Claude Code's arguments: headless, its own session id, the stream with the hooks", () => {
    const start = claudeArgs({ command: 'start', brief: '.context/rounds/b.md', model: 'opus', effort: 'high' }, { branch: 'task/x', session: 'sid-1' });
    assert.equal(start[0], '-p');
    assert.match(start[1], /\.context\/rounds\/b\.md/);
    assert.match(start[1], /Nobody approves your commands during this run: the project guard refuses/);
    assert.doesNotMatch(start[1], /sandbox/);
    assert.deepEqual(start.slice(2), ['--session-id', 'sid-1', '--name', 'task/x', '--permission-mode', 'bypassPermissions', '--output-format', 'stream-json', '--verbose', '--include-hook-events', '--model', 'opus', '--effort', 'high']);
    assert.deepEqual(claudeArgs({ command: 'resume', message: 'go on', session: 'sid-1' }, {}).slice(0, 4), ['-p', 'go on', '--resume', 'sid-1']);
  });

  test("Claude Code's summary and last message, read from its stream (the shape a live run wrote)", () => {
    const hook = (decision) => ({ type: 'system', subtype: 'hook_response', hook_event: 'PreToolUse', output: decision ? JSON.stringify({ hookSpecificOutput: { permissionDecision: decision } }) : '', exit_code: 0 });
    const stream = [
      '[task] worker claude; session id: 11111111-2222-4333-8444-555555555555',
      { type: 'system', subtype: 'init', session_id: '11111111-2222-4333-8444-555555555555' },
      { type: 'system', subtype: 'hook_response', hook_event: 'SessionStart', output: '' },
      { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command: 'node --version' } }] } },
      hook(null),
      { type: 'assistant', message: { content: [{ type: 'text', text: 'pushing' }, { type: 'tool_use', name: 'Bash', input: { command: 'git push origin dev' } }] } },
      hook('deny'),
      '{"type":"assistant", cut by the time limit',
      { type: 'result', subtype: 'success', result: 'Done.\n- BLOCKED: dev is his to push\n', session_id: '11111111-2222-4333-8444-555555555555', usage: { input_tokens: 6, cache_creation_input_tokens: 1000, cache_read_input_tokens: 2000, output_tokens: 300 } },
    ].map((l) => (typeof l === 'string' ? l : JSON.stringify(l))).join('\n');
    assert.equal(claudeLast(stream), 'Done.\n- BLOCKED: dev is his to push\n');
    assert.deepEqual(summarizeClaude(stream, claudeLast(stream)), { session: '11111111-2222-4333-8444-555555555555', tokens: '3,306', hookRuns: 2, commands: 2, blocked: ['- BLOCKED: dev is his to push'], refusals: 1 });
    assert.equal(claudeLast('no stream here'), null);
  });

  test("the worker: the one named, else the settings' first worker it can start, else the lead", () => {
    const both = { agents: { lead: 'Claude Code', workers: ['Codex'] } };
    assert.equal(workerOf(both), RUNNERS.codex.proven ? 'codex' : 'claude');
    assert.equal(workerOf({ agents: { lead: 'Codex', workers: [] } }), 'codex', 'a single agent takes its own tasks');
    assert.equal(workerOf(both, { requested: 'Claude Code', withUnproven: true }), 'claude');
    assert.throws(() => workerOf(both, { requested: 'Gemini CLI' }), /no runner for Gemini CLI/);
    assert.throws(() => workerOf({ agents: { lead: 'Codex', workers: [] } }, { requested: 'Claude Code', withUnproven: true }), /not one of the project's agents/);
    assert.throws(() => workerOf({ agents: { lead: 'Gemini CLI', workers: [] } }), /no proven runner for Gemini CLI/);
    const proven = RUNNERS.claude.proven;
    RUNNERS.claude.proven = false;
    try {
      assert.throws(() => workerOf(both, { requested: 'Claude Code' }), /the runner for Claude Code is not proven yet/);
    } finally {
      RUNNERS.claude.proven = proven;
    }
  });
});

describe('the worktree', () => {
  test('beside the repository, on its own branch, with the private files and the role file', () => {
    const root = project();
    assert.equal(same(mainRoot(root)), same(root));
    assert.deepEqual(includedFiles(root), ['.context/handover.md', '.context/rounds/brief.md', '.env.local']);
    const made = prepareTree(root, { name: 'search', brief: '.context/rounds/brief.md' });
    assert.equal(made.tree, treeOf(root, 'search'));
    assert.equal(path.basename(path.dirname(made.tree)), 'app.worktrees');
    assert.equal(sh(made.tree, 'branch', '--show-current'), 'task/search');
    assert.ok(existsSync(path.join(made.tree, '.env.local')));
    assert.ok(existsSync(path.join(made.tree, '.context', 'rounds', 'brief.md')));
    assert.ok(!existsSync(path.join(made.tree, 'scratch.txt')), 'an untracked file git does not ignore stays behind');
    assert.ok(!existsSync(path.join(made.tree, 'node_modules')), 'an ignored file .worktreeinclude does not name stays behind');
    const run = JSON.parse(readFileSync(path.join(made.tree, '.harness', 'run.json'), 'utf8'));
    assert.deepEqual({ role: run.role, branch: run.branch, base: run.base, worker: run.worker }, { role: 'worker', branch: 'task/search', base: 'dev', worker: 'codex' });
    assert.equal(sh(made.tree, 'status', '--porcelain'), '', 'the role file is ignored, so the worktree starts clean');
    const ctx = context(made.tree, { agent: 'codex' });
    assert.equal(ctx.role, 'worker');
    assert.equal(ctx.branch, 'task/search');
    assert.equal(same(ctx.root), same(made.tree));
    assert.throws(() => prepareTree(root, { name: 'search', brief: '.context/rounds/brief.md' }), /already exists/);
    assert.throws(() => prepareTree(root, { name: 'other', brief: 'missing.md' }), /is not in/);
    assert.deepEqual(listTasks(root).map((t) => [t.name, t.branch, t.clean]), [['search', 'task/search', true]]);
  });

  test('T1: a task starts in an installed project, however many files git ignores', () => {
    const root = project();
    // A list longer than the 1 MiB Node gives a child's output: its paths, as an install's, are long.
    const dir = path.join(root, 'node_modules', 'd'.repeat(60));
    mkdirSync(dir, { recursive: true });
    for (let i = 0; i < 6800; i++) writeFileSync(path.join(dir, `${String(i).padStart(5, '0')}${'f'.repeat(75)}`), '');
    assert.deepEqual(includedFiles(root), ['.context/handover.md', '.context/rounds/brief.md', '.env.local']);
    const { copied } = prepareTree(root, { name: 'search', brief: '.context/rounds/brief.md' });
    assert.equal(copied.length, 3);
  });

  test("T2: a new project's worker gets the private context without its archive and the agents' logs, and no env file unless the project names it", () => {
    const root = project();
    put(root, '.gitignore', '.context/\n.harness/run.json\n.env\n.env.*\n*.env\nnode_modules/\n');
    put(root, '.worktreeinclude', WORKTREE_INCLUDE);
    sh(root, 'commit', '-q', '-am', "the kit's seed");
    for (const rel of ['.env', '.env.production', 'apps/server/.env', 'live.env', '.context/README.md', '.context/about/him.md', '.context/rounds/deep/notes.md', '.context/archive/2026/old.md', '.context/agents/guard.log', '.context/agents/runs/x-1.log']) put(root, rel, 'private\n');
    const given = ['.context/README.md', '.context/about/him.md', '.context/handover.md', '.context/rounds/brief.md', '.context/rounds/deep/notes.md'];
    assert.deepEqual(includedFiles(root), given);
    // The brief is copied wherever it lies, its neighbours not.
    put(root, '.context/archive/brief.md', '# Brief\n');
    assert.deepEqual(prepareTree(root, { name: 'old', brief: '.context/archive/brief.md' }).copied, [...given, '.context/archive/brief.md']);
    // An env file a task needs is one line of the project's.
    put(root, '.worktreeinclude', `${WORKTREE_INCLUDE}.env.local\n`);
    assert.deepEqual(includedFiles(root), [...given, '.env.local']);
  });

  test('a brief outside the private files is copied in too', () => {
    const root = project();
    rmSync(path.join(root, '.worktreeinclude'));
    put(root, 'docs/brief.md', '# Brief\n');
    const made = prepareTree(root, { name: 'docs-task', brief: 'docs/brief.md' });
    assert.deepEqual(made.copied, ['docs/brief.md']);
  });

  test('close refuses until the work is merged and committed, then removes both', () => {
    const root = project();
    const { tree } = prepareTree(root, { name: 'fix', brief: '.context/rounds/brief.md' });
    put(tree, 'fix.txt', 'fixed\n');
    put(tree, '.context/rounds/report.md', '# Report\n');
    put(tree, '.context/handover.md', 'state, moved on\n');
    assert.throws(() => closeTask(root, 'fix'), /uncommitted changes/);
    sh(tree, 'add', 'fix.txt');
    sh(tree, 'commit', '-q', '-m', 'fix');
    assert.throws(() => closeTask(root, 'fix'), /not merged into dev/);
    sh(root, 'merge', '-q', '--ff-only', 'task/fix');
    const closed = closeTask(root, 'fix');
    assert.equal(closed.base, 'dev');
    assert.deepEqual(closed.kept, ['handover.md', 'rounds/report.md'], 'the brief, unchanged, is not kept twice');
    assert.equal(readFileSync(path.join(root, '.context', 'agents', 'runs', 'fix', 'context', 'rounds', 'report.md'), 'utf8'), '# Report\n');
    assert.ok(!existsSync(path.dirname(tree)), 'the empty folder beside the repository goes too');
    assert.ok(!existsSync(tree));
    assert.equal(sh(root, 'branch', '--list', 'task/fix'), '');
    assert.throws(() => closeTask(root, 'fix'), /no worktree/);
  });
});

describe('the run', () => {
  const stand = (body) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'task-agent-'));
    made.push(dir);
    const file = path.join(dir, 'agent.mjs');
    writeFileSync(file, body);
    return { dir, file };
  };

  test('a worker that finishes: its log, its last message and the summary', async () => {
    const { dir, file } = stand(
      "import { writeFileSync } from 'node:fs';\nconsole.log('session id: 0193e1aa-0000-4000-8000-000000000002');\nconsole.log('exec');\nconsole.log('hook: PreToolUse');\nconsole.log('tokens used\\n42');\nwriteFileSync(process.argv[2], 'Done.\\nBLOCKED: needs his sign-in\\n');\n",
    );
    const log = path.join(dir, 'x-1.log');
    const last = path.join(dir, 'x-1-last.md');
    writeFileSync(log, '');
    const result = await runWorker({ agent: process.execPath, args: [file, last], tree: dir, log, last, timeoutMin: 5, silenceMin: 5, echo: false, tickMs: 50 });
    assert.equal(result.code, 0);
    assert.equal(result.summary.session, '0193e1aa-0000-4000-8000-000000000002');
    assert.equal(result.summary.hookRuns, 1);
    assert.deepEqual(result.summary.blocked, ['BLOCKED: needs his sign-in']);
    const text = readFileSync(log, 'utf8');
    assert.match(text, /\[task\] DONE: exit 0/);
    assert.match(text, /BLOCKED items: 1/);
    assert.equal(lastSession(dir, 'x'), '0193e1aa-0000-4000-8000-000000000002');
  });

  test('a worker that runs past the time limit is stopped, with what it started', async () => {
    const { dir, file } = stand("console.log('working');\nsetTimeout(() => {}, 60000);\n");
    const log = path.join(dir, 'slow-1.log');
    writeFileSync(log, '');
    const result = await runWorker({ agent: process.execPath, args: [file], tree: dir, log, last: path.join(dir, 'none.md'), timeoutMin: 0.03, silenceMin: 0.002, echo: false, tickMs: 50 });
    assert.equal(result.code, 124);
    assert.equal(result.timedOut, true);
    const text = readFileSync(log, 'utf8');
    assert.match(text, /TIMEOUT/);
    assert.match(text, /SILENT/);
  });

  test('a worker that cannot start is a failure, not a hang', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'task-agent-'));
    made.push(dir);
    const log = path.join(dir, 'gone-1.log');
    writeFileSync(log, '');
    const result = await runWorker({ agent: path.join(dir, 'no-such-program'), args: [], tree: dir, log, last: path.join(dir, 'l.md'), timeoutMin: 1, silenceMin: 1, echo: false, tickMs: 50 });
    assert.equal(result.code, 1);
    assert.match(readFileSync(log, 'utf8'), /could not start/);
  });
});
