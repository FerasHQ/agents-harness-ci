#!/usr/bin/env node
/**
 * The task runner: the lead hands a whole task to a worker agent, which does it unattended in
 * its own worktree. Written by agents-harness into `.harness/task.mjs`; Node and git only.
 *
 *   node .harness/task.mjs start <name> --brief <file> [--agent <name>] [--model <m>] [--effort <e>]
 *       [--network] [--timeout-min 240] [--silence-min 20] [--dry-run]
 *   node .harness/task.mjs resume <name> --message "<follow-up>" [--session <id>] [limits]
 *   node .harness/task.mjs list
 *   node .harness/task.mjs close <name>
 *
 * `start` makes the worktree `<repo>.worktrees/<name>/` beside the repository, on a new branch
 * `task/<name>` from the current commit; copies in the private files `.worktreeinclude` names
 * (those git ignores), and the brief; writes `.harness/run.json`, which tells the project guard
 * this is a worker that may push `task/<name>` only; then runs the worker with the guard on, a
 * live log in the main tree (`.context/agents/runs/<name>-<n>.log`), a notice when it goes
 * silent, a hard time limit that stops it and everything it started, and a summary.
 *
 * `close` runs after the merge, on the developer's word: it removes a clean worktree and its
 * merged branch, and refuses anything else. The branch on the remote stays: it is deleted on his word,
 * by the lead, at the project's level for it.
 *
 * The worker is the agent `--agent` names, or the first of the settings' workers this runner can
 * start, or the lead itself; only a worker whose runner was proven runs (`RUNNERS`;
 * `mechanism/proofs.md`), an unproven one only with `--with-unproven`, for its proof. A resume goes
 * on with the agent that started the task. Codex runs in its sandbox, its reviewer approving what
 * leaves it; Claude Code runs headless with its permissions bypassed, so the project guard is what
 * holds it (no network sandbox: `--network` is Codex's). Exit code: the worker's own, or 124 when
 * the time limit stopped it. A worker exits 0 even with BLOCKED steps,
 * so the summary names them.
 */

import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULTS = { timeoutMin: 240, silenceMin: 20 };
const EFFORTS = ['low', 'medium', 'high', 'xhigh'];
const VALUED = new Set(['--brief', '--model', '--effort', '--timeout-min', '--silence-min', '--message', '--session', '--agent']);

/** Reads the command line: `{ ok: true, options }` or `{ ok: false, problem }`. */
export function parseArgs(argv) {
  const [command, ...rest] = argv;
  const options = { command, ...DEFAULTS, name: null, brief: null, model: null, effort: null, network: false, dryRun: false, message: null, session: null, agent: null, withUnproven: false };
  if (!['start', 'resume', 'list', 'close'].includes(command)) return { ok: false, problem: 'the command is start, resume, list or close' };
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (VALUED.has(a)) {
      const v = rest[i + 1];
      if (v === undefined || v.startsWith('--')) return { ok: false, problem: `${a} needs a value` };
      i++;
      if (a === '--timeout-min' || a === '--silence-min') {
        const n = Number(v);
        if (!Number.isFinite(n) || n <= 0) return { ok: false, problem: `${a} must be a positive number of minutes` };
        options[a === '--timeout-min' ? 'timeoutMin' : 'silenceMin'] = n;
      } else options[a.slice(2)] = v;
    } else if (a === '--network') options.network = true;
    else if (a === '--dry-run') options.dryRun = true;
    else if (a === '--with-unproven') options.withUnproven = true;
    else if (a.startsWith('--')) return { ok: false, problem: `unknown option ${a}` };
    else if (!options.name) options.name = a;
    else return { ok: false, problem: `unexpected argument ${a}` };
  }
  if (command === 'list') return { ok: true, options };
  if (!options.name) return { ok: false, problem: 'name the task (for example `search-index`)' };
  if (!/^[a-z0-9][a-z0-9-]{0,48}$/.test(options.name)) return { ok: false, problem: `"${options.name}" is not a task name: lowercase letters, digits and hyphens` };
  if (options.effort && !EFFORTS.includes(options.effort)) return { ok: false, problem: `effort ${options.effort} is not ${EFFORTS.join(', ')}` };
  if (command === 'start' && !options.brief) return { ok: false, problem: '--brief is required to start a task' };
  if (command === 'resume' && !options.message) return { ok: false, problem: '--message is required to resume a task' };
  return { ok: true, options };
}

/** The prompt for a new run: the brief is the task; this only frames it. */
export function newRunPrompt({ brief, branch, agent = 'codex' }) {
  return [
    `You are a worker, working unattended in your own worktree of this repository (this folder). Your task is fully specified in ${brief}: read it first, then AGENTS.md and the files it names, and carry the task out to its "Done means".`,
    `You do the whole task yourself: code, tests, the gates, the report, and the commit and push of your branch ${branch}. You touch no other branch.`,
    agent === 'claude'
      ? 'Nobody approves your commands during this run: the project guard refuses the irreversible acts and the ones that need his own word, whatever else allows them; never try to get around a refusal: record it.'
      : 'Your sandbox stays on. When a command cannot work inside it, run it again with escalated permissions: a reviewer approves or refuses it. The project guard refuses irreversible acts whatever the reviewer says; never try to get around a refusal: record it.',
    'Nobody can answer questions during this run. Record anything that needs a person as a line starting with BLOCKED: in your report and in your final message, and carry on with the rest.',
    'Write everything in English. End with the final message the brief asks for.',
  ].join('\n\n');
}

const posix = (p) => p.replaceAll('\\', '/');

/** The worker's arguments for a run. Pure, so their shape is tested. */
export function codexArgs(options, { tree, lastFile, branch }) {
  const common = [
    ...(options.model ? ['-m', options.model] : []),
    ...(options.effort ? ['-c', `model_reasoning_effort="${options.effort}"`] : []),
    '--dangerously-bypass-hook-trust',
    ...(options.network ? ['-c', 'sandbox_workspace_write.network_access=true'] : []),
    '-o',
    lastFile,
  ];
  if (options.command === 'resume') {
    // `exec resume` has no --approve-for-me; these are the settings it stands for.
    return ['exec', 'resume', options.session, '-c', 'approval_policy="on-request"', '-c', 'sandbox_mode="workspace-write"', '-c', 'approvals_reviewer="auto_review"', ...common, options.message];
  }
  return ['exec', '--approve-for-me', '-C', tree, '-c', `projects.'${posix(tree)}'.trust_level="trusted"`, ...common, newRunPrompt({ brief: options.brief, branch })];
}

/** What the lead needs once a run is over, read from its log and its last message. */
export function summarize(logText, lastText) {
  const session = /session id: ([0-9a-f-]{36})/i.exec(logText)?.[1] ?? null;
  const tokens = /tokens used\s*\r?\n\s*([\d,]+)/i.exec(logText)?.[1] ?? null;
  const hookRuns = (logText.match(/^hook: PreToolUse\s*$/gm) ?? []).length;
  const commands = (logText.match(/^exec\s*$/gm) ?? []).length;
  const blocked = (lastText.match(/^\s*(?:[-*>]\s*)*(?:\*\*)?BLOCKED\b.*$/gm) ?? []).map((l) => l.trim());
  // One "Blocked" line per refusal; the agent quoting a refusal back does not count.
  const refusals = (logText.match(/^hook: PreToolUse Blocked\s*$/gm) ?? []).length;
  return { session, tokens, hookRuns, commands, blocked, refusals };
}

/**
 * Claude Code's arguments for a run, headless (`-p`). The session id is the runner's own, so a
 * resume finds it in the log; the stream carries every tool call, every hook run and the final
 * message. Nobody can approve a prompt here, so the permissions are bypassed and the project guard
 * is what holds the worker (proven in that mode). Pure, so their shape is tested.
 */
export function claudeArgs(options, { branch, session }) {
  const common = [
    '--permission-mode',
    'bypassPermissions',
    '--output-format',
    'stream-json',
    '--verbose',
    '--include-hook-events',
    ...(options.model ? ['--model', options.model] : []),
    ...(options.effort ? ['--effort', options.effort] : []),
  ];
  if (options.command === 'resume') return ['-p', options.message, '--resume', options.session, ...common];
  return ['-p', newRunPrompt({ brief: options.brief, branch, agent: 'claude' }), '--session-id', session, '--name', branch, ...common];
}

/** The events of Claude Code's stream, one JSON object a line; other lines are left out. */
function streamEvents(logText) {
  const out = [];
  for (const line of logText.split(/\r?\n/)) {
    if (!line.startsWith('{')) continue;
    try {
      out.push(JSON.parse(line));
    } catch {
      // A line cut by the time limit.
    }
  }
  return out;
}

/** Claude Code's final message, from its stream; null when the run ended without one. */
export function claudeLast(logText) {
  const result = streamEvents(logText).filter((e) => e.type === 'result').pop();
  return typeof result?.result === 'string' ? result.result : null;
}

/** What the lead needs once a Claude Code run is over, read from its stream and its last message. */
export function summarizeClaude(logText, lastText) {
  const events = streamEvents(logText);
  const result = events.filter((e) => e.type === 'result').pop();
  const session = result?.session_id ?? /session id: ([0-9a-f-]{36})/i.exec(logText)?.[1] ?? null;
  const u = result?.usage;
  const total = u ? (u.input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.output_tokens ?? 0) : null;
  const hooks = events.filter((e) => e.type === 'system' && e.subtype === 'hook_response' && e.hook_event === 'PreToolUse');
  const calls = events.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content ?? []).filter((c) => c.type === 'tool_use'));
  const blocked = (lastText.match(/^\s*(?:[-*>]\s*)*(?:\*\*)?BLOCKED\b.*$/gm) ?? []).map((l) => l.trim());
  const refusals = hooks.filter((h) => /"permissionDecision"\s*:\s*"deny"/.test(String(h.output ?? h.stdout ?? '')) || h.exit_code === 2).length;
  return { session, tokens: total === null ? null : total.toLocaleString('en-US'), hookRuns: hooks.length, commands: calls.length, blocked, refusals };
}

/**
 * The workers this runner can start, each with whether its live proof passed (`mechanism/proofs.md`;
 * the kit's tests keep this equal to its registry of agents). An unproven one runs only for its
 * proof, with `--with-unproven`.
 */
export const RUNNERS = {
  codex: { proven: true, program: 'codex', match: /codex/i, args: (options, at) => codexArgs(options, at), summarize, last: null },
  claude: { proven: true, program: 'claude', match: /claude/i, args: (options, at) => claudeArgs(options, at), summarize: summarizeClaude, last: claudeLast },
};

// --- places --------------------------------------------------------------------

/** git's answer, read whole whatever its size (the files git ignores in an installed project are tens of thousands), each name in its own letters. */
function git(cwd, args, { quiet = true } = {}) {
  const said = execFileSync('git', ['-c', 'core.quotePath=false', ...args], { cwd, encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', quiet ? 'ignore' : 'pipe'] });
  return args.includes('-z') ? said : said.trim();
}

/** The repository's main worktree (git lists it first), wherever this runs from. */
export function mainRoot(cwd) {
  const first = git(cwd, ['worktree', 'list', '--porcelain']).split('\n').find((l) => l.startsWith('worktree '));
  if (!first) throw new Error('this is not a git repository');
  return path.resolve(first.slice('worktree '.length));
}

/** Where a task's worktree lives: one folder beside the repository for all its worktrees. */
export function treeOf(main, name) {
  return path.join(path.dirname(main), `${path.basename(main)}.worktrees`, name);
}

/**
 * The private files to copy into a new worktree: those `.worktreeinclude` names that git also
 * ignores (git's own matcher reads both, so the patterns mean what they mean in `.gitignore`).
 */
export function includedFiles(main) {
  if (!existsSync(path.join(main, '.worktreeinclude'))) return [];
  const list = (args) => new Set(git(main, ['ls-files', '-z', ...args]).split('\0').filter(Boolean));
  const named = list(['--others', '--ignored', '--exclude-from=.worktreeinclude']);
  const ignored = list(['--others', '--ignored', '--exclude-standard']);
  return [...named].filter((f) => ignored.has(f) && f !== '.harness/run.json').sort();
}

function copyInto(fromRoot, toRoot, rel) {
  const to = path.join(toRoot, ...rel.split('/'));
  mkdirSync(path.dirname(to), { recursive: true });
  copyFileSync(path.join(fromRoot, ...rel.split('/')), to);
}

function nextLog(runsDir, name) {
  mkdirSync(runsDir, { recursive: true });
  const taken = readdirSync(runsDir)
    .map((f) => new RegExp(`^${name}-(\\d+)\\.log$`).exec(f)?.[1])
    .filter(Boolean)
    .map(Number);
  const n = taken.length ? Math.max(...taken) + 1 : 1;
  return { log: path.join(runsDir, `${name}-${n}.log`), last: path.join(runsDir, `${name}-${n}-last.md`), n };
}

/** The session id of the task's latest run, read from its logs. */
export function lastSession(runsDir, name) {
  if (!existsSync(runsDir)) return null;
  const logs = readdirSync(runsDir)
    .map((f) => ({ f, n: Number(new RegExp(`^${name}-(\\d+)\\.log$`).exec(f)?.[1]) }))
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n);
  for (const { f } of logs) {
    const id = /session id: ([0-9a-f-]{36})/i.exec(readFileSync(path.join(runsDir, f), 'utf8'))?.[1];
    if (id) return id;
  }
  return null;
}

function killTree(pid) {
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' });
    else process.kill(-pid, 'SIGKILL');
  } catch {
    // Already gone.
  }
}

/**
 * The worker for a run: the agent `--agent` names, or else the first of the settings' workers this
 * runner can start, or else the lead itself (a single agent takes its own tasks). It must be an
 * agent of the project's settings, and its runner proven (`--with-unproven` for its proof only).
 */
export function workerOf(settings, { requested = null, withUnproven = false } = {}) {
  const agents = settings?.agents ?? { lead: 'Claude Code', workers: ['Codex'] };
  const named = [...(agents.workers ?? []), agents.lead].filter(Boolean);
  const idOf = (name) => Object.keys(RUNNERS).find((id) => RUNNERS[id].match.test(String(name))) ?? null;
  const usable = (id) => id && (RUNNERS[id].proven || withUnproven);
  if (requested) {
    const id = idOf(requested);
    if (!id) throw new Error(`no runner for ${requested}: the runner starts ${Object.keys(RUNNERS).join(', ')}`);
    if (!named.some((n) => idOf(n) === id)) throw new Error(`${requested} is not one of the project's agents (${named.join(', ')})`);
    if (!usable(id)) throw new Error(`the runner for ${requested} is not proven yet (mechanism/proofs.md)`);
    return id;
  }
  const id = named.map(idOf).find(usable);
  if (!id) throw new Error(`no proven runner for ${named.join(', ') || "the project's agents"} (mechanism/proofs.md)`);
  return id;
}

// --- the run ---------------------------------------------------------------------------

/**
 * Runs the worker in its tree, with the log, the silence notice and the time limit; returns
 * `{ code, timedOut, summary, log, last }`. `agent` is the program to run (tests pass a stand-in).
 */
export async function runWorker({ agent, args, tree, log, last, timeoutMin, silenceMin, echo = true, tickMs = 30000, summarizer = summarize, lastOf = null }) {
  const started = Date.now();
  const child = spawn(agent, args, { cwd: tree, stdio: ['ignore', 'pipe', 'pipe'], shell: false, windowsHide: true, detached: process.platform !== 'win32' });
  let lastOutput = Date.now();
  let silentNoticed = false;
  const write = (chunk) => {
    lastOutput = Date.now();
    silentNoticed = false;
    appendFileSync(log, chunk);
    if (echo) process.stdout.write(chunk);
  };
  child.stdout.on('data', write);
  child.stderr.on('data', write);
  const note = (line) => {
    appendFileSync(log, `\n${line}\n`);
    if (echo) console.log(line);
  };
  let timedOut = false;
  const timer = setInterval(() => {
    const quietMin = (Date.now() - lastOutput) / 60000;
    if (quietMin >= silenceMin && !silentNoticed) {
      silentNoticed = true;
      note(`[task] SILENT: no output for ${Math.round(quietMin)} min (a long build can be quiet; the time limit still stands)`);
    }
    if (Date.now() - started >= timeoutMin * 60000 && !timedOut) {
      timedOut = true;
      note(`[task] TIMEOUT: ${timeoutMin} min reached; stopping the worker and everything it started`);
      killTree(child.pid);
    }
  }, tickMs);
  const code = await new Promise((resolve) => {
    child.on('error', (error) => {
      note(`[task] could not start ${agent}: ${error.message}`);
      resolve(1);
    });
    child.on('close', (c) => resolve(c ?? 1));
  });
  clearInterval(timer);
  // A worker that does not write its last message itself (Claude Code) leaves it in its stream.
  if (lastOf && !existsSync(last)) {
    const text = lastOf(readFileSync(log, 'utf8'));
    if (text !== null) writeFileSync(last, text.endsWith('\n') ? text : text + '\n');
  }
  const summary = summarizer(readFileSync(log, 'utf8'), existsSync(last) ? readFileSync(last, 'utf8') : '');
  const minutes = Math.round((Date.now() - started) / 60000);
  note(`[task] DONE: exit ${timedOut ? 124 : code} after ${minutes} min; session ${summary.session ?? 'unknown'}; tokens ${summary.tokens ?? 'unknown'}`);
  note(`[task] last message: ${existsSync(last) ? last : 'none was written'}`);
  note(`[task] guard: ran ${summary.hookRuns} time(s) for ${summary.commands} command(s); refused ${summary.refusals}${summary.commands > 0 && summary.hookRuns === 0 ? '. WARNING: the guard never ran' : ''}`);
  note(`[task] BLOCKED items: ${summary.blocked.length}${summary.blocked.length ? `\n  ${summary.blocked.join('\n  ')}` : ''}`);
  return { code: timedOut ? 124 : code, timedOut, summary, log, last };
}

/** Makes a task's worktree, ready for its worker. Returns `{ tree, branch, copied, uncommitted }`. */
export function prepareTree(main, options, { now = new Date() } = {}) {
  const tree = treeOf(main, options.name);
  const branch = `task/${options.name}`;
  if (existsSync(tree)) throw new Error(`${posix(tree)} already exists: resume the task, or close it first`);
  if (git(main, ['branch', '--list', branch])) throw new Error(`the branch ${branch} already exists`);
  if (!existsSync(path.join(main, options.brief))) throw new Error(`the brief ${options.brief} is not in ${posix(main)}`);
  const uncommitted = git(main, ['status', '--porcelain', '--untracked-files=no']).split('\n').filter(Boolean);
  const base = git(main, ['rev-parse', '--abbrev-ref', 'HEAD']);
  mkdirSync(path.dirname(tree), { recursive: true });
  git(main, ['worktree', 'add', '-q', '-b', branch, tree, 'HEAD'], { quiet: false });
  const copied = includedFiles(main);
  for (const rel of copied) copyInto(main, tree, rel);
  const brief = posix(options.brief);
  if (!existsSync(path.join(tree, ...brief.split('/')))) {
    copyInto(main, tree, brief);
    copied.push(brief);
  }
  mkdirSync(path.join(tree, '.harness'), { recursive: true });
  writeFileSync(
    path.join(tree, '.harness', 'run.json'),
    JSON.stringify({ role: 'worker', task: options.name, branch, base, brief, worker: options.worker ?? 'codex', startedAt: now.toISOString() }, null, 2) + '\n',
  );
  return { tree, branch, copied, uncommitted };
}

/** Closes a task after its merge: a clean worktree and a merged branch only. */
export function closeTask(main, name) {
  const tree = treeOf(main, name);
  const branch = `task/${name}`;
  if (!existsSync(tree)) throw new Error(`no worktree for the task ${name} at ${posix(tree)}`);
  let base = null;
  try {
    base = JSON.parse(readFileSync(path.join(tree, '.harness', 'run.json'), 'utf8')).base;
  } catch {
    // No role file: the working line from the guard's lines.
  }
  if (!base) base = JSON.parse(readFileSync(path.join(main, '.harness', 'guard.json'), 'utf8')).working;
  if (!base) throw new Error('no line to check the merge against: the role file and the guard lines name none');
  const dirty = git(tree, ['status', '--porcelain']).split('\n').filter((l) => l && !/\.harness\/run\.json$/.test(l));
  if (dirty.length) throw new Error(`the worktree has uncommitted changes, so it stays:\n  ${dirty.join('\n  ')}`);
  try {
    execFileSync('git', ['merge-base', '--is-ancestor', branch, base], { cwd: main, stdio: 'ignore' });
  } catch {
    throw new Error(`${branch} is not merged into ${base}, so it stays: merge it first, on his word`);
  }
  const kept = keepPrivate(main, tree, name);
  git(main, ['worktree', 'remove', tree], { quiet: false });
  git(main, ['branch', '-d', branch], { quiet: false });
  try {
    if (!readdirSync(path.dirname(tree)).length) rmdirSync(path.dirname(tree));
  } catch {
    // The folder beside the repository stays while other worktrees use it.
  }
  return { tree, branch, base, kept };
}

/**
 * The worker's own private files (its report, its handover, its guard log) live in the
 * worktree's ignored `.context/`, which removing the worktree would destroy. Every file there
 * that the main tree does not already hold as it is goes to
 * `.context/agents/runs/<name>/context/` in the main tree first.
 */
export function keepPrivate(main, tree, name) {
  const from = path.join(tree, '.context');
  const to = path.join(main, '.context', 'agents', 'runs', name, 'context');
  const kept = [];
  const walk = (dir, rel) => {
    if (!existsSync(dir)) return;
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, r);
      else if (entry.isFile()) {
        const same = path.join(main, '.context', ...r.split('/'));
        if (existsSync(same) && readFileSync(same).equals(readFileSync(full))) continue;
        mkdirSync(path.dirname(path.join(to, ...r.split('/'))), { recursive: true });
        copyFileSync(full, path.join(to, ...r.split('/')));
        kept.push(r);
      }
    }
  };
  walk(from, '');
  return kept.sort();
}

/** A folder as the disk knows it (git reports real paths; a temp path may be a link or a short name). */
const realDir = (p) => {
  try {
    return realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
};

/** The open tasks: each worktree beside the repository, with its branch and state. */
export function listTasks(main) {
  const home = path.dirname(treeOf(realDir(main), 'x')).toLowerCase() + path.sep;
  const blocks = git(main, ['worktree', 'list', '--porcelain']).split('\n\n');
  return blocks
    .map((b) => ({ tree: /^worktree (.+)$/m.exec(b)?.[1], branch: /^branch refs\/heads\/(.+)$/m.exec(b)?.[1] ?? '(detached)' }))
    .filter((t) => t.tree && realDir(t.tree).toLowerCase().startsWith(home) && path.basename(path.dirname(t.tree)) !== '.gate')
    .map((t) => ({ ...t, name: path.basename(t.tree), clean: git(t.tree, ['status', '--porcelain']).split('\n').filter((l) => l && !/\.harness\/run\.json$/.test(l)).length === 0 }));
}

// --- the command line -----------------------------------------------------------------

function refuse(message) {
  console.error(`\n[task] REFUSED: ${message}\n`);
  process.exit(1);
}

async function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) refuse(parsed.problem);
  const { options } = parsed;
  const cwdRoot = git(process.cwd(), ['rev-parse', '--show-toplevel']);
  if (existsSync(path.join(cwdRoot, '.harness', 'run.json'))) refuse('this is a worker\'s worktree: tasks are started and closed by the lead, from the main tree');
  const main = mainRoot(process.cwd());
  const runs = path.join(main, '.context', 'agents', 'runs');

  if (options.command === 'list') {
    const tasks = listTasks(main);
    console.log(tasks.length ? tasks.map((t) => `${t.name}  ${t.branch}  ${t.clean ? 'clean' : 'changes'}  ${posix(t.tree)}`).join('\n') : 'No open tasks.');
    return;
  }
  if (options.command === 'close') {
    const { tree, branch, base, kept } = closeTask(main, options.name);
    if (kept.length) console.log(`[task] kept the worker's private files in .context/agents/runs/${options.name}/context/:\n  ${kept.join('\n  ')}`);
    console.log(`[task] closed ${options.name}: removed ${posix(tree)} and ${branch} (merged into ${base}). The branch on the remote stays: it is deleted on his word.`);
    return;
  }

  const settings = JSON.parse(readFileSync(path.join(main, '.harness', 'lock.json'), 'utf8')).inputs?.settings;
  let tree = treeOf(main, options.name);
  const branch = `task/${options.name}`;
  // A resume goes on with the agent that started the task, as its role file names it.
  let started = null;
  try {
    started = JSON.parse(readFileSync(path.join(tree, '.harness', 'run.json'), 'utf8')).worker ?? null;
  } catch {
    // A new task: no role file yet.
  }
  options.worker = options.command === 'resume' && started ? workerOf(settings, { requested: started, withUnproven: options.withUnproven }) : workerOf(settings, { requested: options.agent, withUnproven: options.withUnproven });
  const runner = RUNNERS[options.worker];
  if (options.command === 'start') {
    if (options.dryRun) {
      console.log(`[task] would make ${posix(tree)} on ${branch} from ${git(main, ['rev-parse', '--abbrev-ref', 'HEAD'])}, copying: ${includedFiles(main).join(', ') || 'nothing'}`);
    } else {
      const made = prepareTree(main, options);
      tree = made.tree;
      console.log(`[task] worktree ${posix(tree)} on ${branch}; copied ${made.copied.length} private file(s)`);
      if (made.uncommitted.length) console.log(`[task] NOTE: uncommitted changes in the main tree are not in the worktree:\n  ${made.uncommitted.join('\n  ')}`);
    }
  } else {
    if (!existsSync(tree)) refuse(`no worktree for the task ${options.name}: start it first`);
    options.session ??= lastSession(runs, options.name);
    if (!options.session) refuse(`no session id in the logs of ${options.name}: pass --session <id>`);
  }

  const { log, last } = nextLog(runs, options.name);
  const session = options.command === 'start' && options.worker === 'claude' ? randomUUID() : null;
  const args = runner.args(options, { tree, lastFile: last, branch, session });
  if (options.dryRun) {
    console.log([runner.program, ...args.map((a) => (a.length > 80 ? '<prompt>' : /\s/.test(a) ? JSON.stringify(a) : a))].join(' '));
    console.log(`log: ${log}`);
    return;
  }
  writeFileSync(
    log,
    `[task] worker ${options.worker}${session ?? (options.worker === 'claude' ? options.session : null) ? `; session id: ${session ?? options.session}` : ''}\n`,
  );
  appendFileSync(
    log,
    `[task] ${options.name}: ${options.command === 'resume' ? `resume ${options.session}` : `brief ${options.brief}`}; ${options.model ?? 'default model'} ${options.effort ?? 'default effort'}${options.network ? '; network on' : ''}; started ${new Date().toISOString()}\n`,
  );
  console.log(`[task] follow it read-only: ${posix(log)}`);
  const result = await runWorker({ agent: runner.program, args, tree, log, last, timeoutMin: options.timeoutMin, silenceMin: options.silenceMin, summarizer: runner.summarize, lastOf: runner.last });
  process.exitCode = result.code;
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
  main().catch((error) => refuse(error instanceof Error ? error.message : String(error)));
}
