#!/usr/bin/env node
// Reads a Codex session's log (a "rollout") and prints a short transcript for recovery, so
// another agent can pick up work a Codex session left half done (a usage limit cut it, the app
// closed). Read-only. Prints Markdown; times are UTC.
//
//   node read-codex-session.mjs                  newest session of this folder
//   node read-codex-session.mjs --cwd <folder>   newest session of another folder (a worktree)
//   --below      the folder's sessions and those of every folder below it (a session opened in a subfolder)
//   node read-codex-session.mjs --list           every session of the folder, newest first
//   node read-codex-session.mjs --file <path>    one rollout, by its path
//   --tail <n>   how many entries to print (default 60)
//
// Codex keeps one rollout per session under ~/.codex/sessions/YYYY/MM/DD/ (or
// $CODEX_HOME/sessions/) and moves it to archived_sessions/ when archived; older ones are
// zstd-compressed (.jsonl.zst). One JSON event per line; the first (session_meta) names the
// folder the session worked in, and --cwd matches on it (on Windows: any case, either slash,
// the \\?\ prefix and Git Bash's /c/... form). A rollout can pass 100 MB and one line several MB
// (a compaction carries the whole history it replaced), so the file is streamed and reduced to
// the user's words, the agent's messages, each tool call with a clipped piece of its output,
// compactions, aborted turns and the last usage-limit reading (whether a limit stopped it).
// Every line it prints goes through the redactor beside it (`redact.mjs`), which masks secrets of
// the forms it knows.
// "Newest" is by the last event, and skips sub-agent sessions (Codex's auto-review runs as one in
// the same folder); --list shows them, marked, and --file reads one.
//
// From Git Bash, give a folder with forward slashes (C:/Users/...): a backslash can be eaten.

import { closeSync, createReadStream, existsSync, openSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pipeline } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import zlib from 'node:zlib';
import { splitLines } from './lines.mjs';
import { redact } from './redact.mjs';

const NL = '\n';
export const DEFAULT_TAIL = 60;
const CLIP = { user: 4000, agent: 1500, thinking: 400, call: 300, output: 240 };
const USAGE = 'Usage: node read-codex-session.mjs [--cwd <folder> [--below] | --file <path>] [--list] [--tail <n>]';

/** `~/.codex`, or the folder `$CODEX_HOME` names. */
export function codexHome(env = process.env) {
  return env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

/** A folder as one comparable string: forward slashes, no trailing slash; on Windows, no long-path prefix and lower case. */
export function normalizeFolder(folder, platform = process.platform) {
  let p = String(folder).split('\\').join('/');
  if (p.startsWith('//?/UNC/')) p = '//' + p.slice(8);
  else if (p.startsWith('//?/')) p = p.slice(4);
  if (platform === 'win32') {
    const drive = p.match(/^\/([a-zA-Z])(\/|$)/);
    if (drive) p = `${drive[1]}:/${p.slice(3)}`;
    p = p.toLowerCase();
  }
  while (p.length > 1 && p.endsWith('/') && !/^[a-zA-Z]:\/$/.test(p)) p = p.slice(0, -1);
  return p;
}

export function sameFolder(a, b, platform = process.platform) {
  return normalizeFolder(a, platform) === normalizeFolder(b, platform);
}

/** Is folder `a` the folder `b` or below it (R7)? */
export function withinFolder(a, b, platform = process.platform) {
  const inner = normalizeFolder(a, platform);
  const outer = normalizeFolder(b, platform);
  return inner === outer || inner.startsWith(outer.endsWith('/') ? outer : `${outer}/`);
}

/** A path given on the command line, made absolute; on Windows, Git Bash's /c/... reads as C:/... */
export function resolvePath(given, platform = process.platform) {
  let p = String(given);
  if (platform !== 'win32') return path.posix.resolve(p);
  const drive = p.match(/^\/([a-zA-Z])(\/|$)/);
  if (drive) p = `${drive[1]}:/${p.slice(3)}`;
  return path.win32.resolve(p);
}

/** `text`, its whitespace folded when `oneLine`, cut to `max` characters. */
export function clip(text, max, oneLine = false) {
  // Masked before it is cut, so a secret cut short is not printed in part.
  // Only as much as can be printed is read, with room for a secret that crosses the cut.
  let t = redact(String(text ?? '').slice(0, max * 2 + 512));
  if (oneLine) t = t.replace(/\s+/g, ' ');
  t = t.trim();
  return t.length > max ? t.slice(0, max) + '…' : t;
}

/** A file's lines, streamed; a `.zst` rollout is decompressed on the way. Closing it closes the file. */
export function lines(file) {
  const source = createReadStream(file);
  let input = source;
  if (file.endsWith('.zst')) {
    if (typeof zlib.createZstdDecompress !== 'function') {
      source.destroy();
      throw new Error(`${file} is zstd-compressed, and Node ${process.version} cannot decompress it (Node 22.15 or later can).`);
    }
    input = pipeline(source, zlib.createZstdDecompress(), () => {});
  }
  input.setEncoding('utf8');
  // Split on "\n" alone: readline would also split a line on the U+2028 JSON leaves raw in a string.
  const iterator = splitLines(input);
  return {
    [Symbol.asyncIterator]: () => iterator,
    close: () => {
      source.destroy();
      input.destroy();
    },
  };
}

export function time(at) {
  const value = String(at ?? '');
  const parsed = new Date(value);
  return (Number.isNaN(parsed.getTime()) ? value : parsed.toISOString()).slice(0, 16).replace('T', ' ');
}

function textOf(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part === 'string' ? part : (part?.text ?? '')))
      .filter(Boolean)
      .join(NL);
  }
  if (content && typeof content === 'object') {
    return textOf(content.content ?? content.output ?? JSON.stringify(content));
  }
  return '';
}

/** Context Codex injects as a "user" message (the environment, AGENTS.md, an app's page), which the user never typed. */
function isInjected(text) {
  return /^\s*<[\w-]+[\s>]/.test(text) || /^\s*# AGENTS\.md instructions/.test(text);
}

/**
 * One rollout event as a transcript entry `{ at, kind, text, name? }`, or null when the event is
 * bookkeeping or repeats another (Codex writes the user's and the agent's words both as
 * `response_item` and as `event_msg`; the `response_item` is kept).
 */
export function entryOf(event) {
  const at = event?.timestamp ?? '';
  const p = event?.payload ?? {};
  if (event?.type === 'compacted') return { at, kind: 'compacted', text: textOf(p.message) };
  if (event?.type === 'event_msg') {
    if (p.type === 'turn_aborted') return { at, kind: 'aborted', text: String(p.reason ?? '') };
    if (p.type === 'error' || p.type === 'stream_error') return { at, kind: 'error', text: String(p.message ?? '') };
    return null;
  }
  if (event?.type !== 'response_item') return null;

  if (p.type === 'message') {
    const text = textOf(p.content);
    if (p.role === 'user') return !text.trim() || isInjected(text) ? null : { at, kind: 'user', text };
    if (p.role === 'assistant') return text.trim() ? { at, kind: 'agent', text } : null;
    return null;
  }
  if (p.type === 'reasoning') {
    const text = textOf(p.summary);
    return text.trim() ? { at, kind: 'thinking', text } : null;
  }
  if (typeof p.type === 'string' && p.type.endsWith('_call_output')) return { at, kind: 'output', text: textOf(p.output) };
  if (typeof p.type === 'string' && p.type.endsWith('_call')) {
    const input = p.arguments ?? p.input ?? p.action ?? '';
    return { at, kind: 'call', name: String(p.name ?? p.type), text: typeof input === 'string' ? input : JSON.stringify(input) };
  }
  return null;
}

/** "5-hour window" / "7-day window" for a limit's `window_minutes`. */
function windowName(minutes) {
  if (!Number.isFinite(minutes)) return 'a window';
  return minutes % 1440 === 0 ? `${minutes / 1440}-day window` : `${Math.round(minutes / 60)}-hour window`;
}

/** The usage limits of one `token_count` event, as short phrases. */
export function limitsOf(rateLimits) {
  if (!rateLimits || typeof rateLimits !== 'object') return [];
  return ['primary', 'secondary']
    .map((key) => rateLimits[key])
    .filter((limit) => limit && Number.isFinite(limit.used_percent))
    .map((limit) => {
      const resets = Number.isFinite(limit.resets_at)
        ? `, resets ${new Date(limit.resets_at * 1000).toISOString().slice(0, 16).replace('T', ' ')}`
        : '';
      return `${windowName(limit.window_minutes)} ${limit.used_percent}% used${resets}`;
    });
}

/** The `session_meta` payload on a rollout's first line, or null. */
export async function sessionMeta(file) {
  let reader;
  try {
    reader = lines(file);
    for await (const line of reader) {
      const event = JSON.parse(line);
      return event?.type === 'session_meta' ? (event.payload ?? null) : null;
    }
    return null;
  } catch {
    return null;
  } finally {
    reader?.close();
  }
}

/** Reads a whole rollout: its header facts, the last `tail` entries, and the last thing the user typed (kept whole even outside the tail). */
export async function readSession(file, { tail = DEFAULT_TAIL } = {}) {
  const session = {
    file,
    meta: null,
    model: null,
    effort: null,
    firstAt: null,
    lastAt: null,
    turns: 0,
    turnOpen: false,
    limits: [],
    lastUser: null,
    entries: [],
    total: 0,
    unreadable: 0,
  };
  for await (const line of lines(file)) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      // A session killed mid-write leaves a cut last line.
      session.unreadable += 1;
      continue;
    }
    if (event.timestamp) {
      session.firstAt ??= event.timestamp;
      session.lastAt = event.timestamp;
    }
    const p = event.payload ?? {};
    if (event.type === 'session_meta') session.meta ??= p;
    if (event.type === 'turn_context') {
      session.model = p.model ?? session.model;
      session.effort = p.collaboration_mode?.settings?.reasoning_effort ?? p.effort ?? session.effort;
    }
    if (event.type === 'event_msg') {
      // A session imported from another agent has no turn_context; its settings arrive here.
      if (p.type === 'thread_settings_applied' && p.thread_settings) {
        session.model ??= p.thread_settings.model ?? null;
        session.effort ??= p.thread_settings.reasoning_effort ?? null;
      }
      if (p.type === 'task_started') {
        session.turns += 1;
        session.turnOpen = true;
      }
      if (p.type === 'task_complete' || p.type === 'turn_aborted') session.turnOpen = false;
      if (p.type === 'token_count' && p.rate_limits) {
        const limits = limitsOf(p.rate_limits);
        if (limits.length) session.limits = limits;
      }
    }
    const entry = entryOf(event);
    if (!entry) continue;
    session.total += 1;
    if (entry.kind === 'user') session.lastUser = entry;
    session.entries.push(entry);
    if (session.entries.length > tail) session.entries.shift();
  }
  return session;
}

function rolloutFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return rolloutFiles(full);
    return /^rollout-.*\.jsonl(\.zst)?$/.test(entry.name) ? [full] : [];
  });
}

/** Thread names by session id, from Codex's `session_index.jsonl`. */
async function threadNames(home) {
  const names = new Map();
  const index = path.join(home, 'session_index.jsonl');
  if (!existsSync(index)) return names;
  for await (const line of lines(index)) {
    try {
      const row = JSON.parse(line);
      if (row?.id && row.thread_name) names.set(row.id, row.thread_name);
    } catch {
      // A row Codex was still writing; the rest of the index is still good.
    }
  }
  return names;
}

/**
 * The time of a plain rollout's last event, read from the file's end (every line starts with
 * `{"timestamp":"`), or NaN. A file's mtime is not enough: on Windows it was measured
 * (2026-11-11, Codex CLI 0.167.0) hours behind the last event of rollouts Codex had written.
 */
export function lastEventMs(file) {
  if (file.endsWith('.zst')) return NaN;
  const size = statSync(file).size;
  const fd = openSync(file, 'r');
  try {
    for (const want of [64 * 1024, 1024 * 1024, 16 * 1024 * 1024]) {
      const len = Math.min(size, want);
      const buf = Buffer.alloc(len);
      readSync(fd, buf, 0, len, size - len);
      const starts = [...buf.toString('utf8').matchAll(/(?:^|\n)\{"timestamp":"([^"]+)"/g)];
      // A match at the window's own start may be the middle of a line, unless that is the file's start.
      const usable = len === size ? starts : starts.filter((m) => m.index > 0 || m[0].startsWith('\n'));
      if (usable.length) return Date.parse(usable.at(-1)[1]);
      if (len === size) break;
    }
    return NaN;
  } finally {
    closeSync(fd);
  }
}

/** The kind of sub-agent a session is (Codex's auto-review runs as one, `guardian`, in the same folder), or null. */
function subagentOf(meta) {
  const sub = meta?.source?.subagent;
  if (!sub) return null;
  return typeof sub === 'string' ? sub : String(sub.other ?? Object.keys(sub)[0] ?? 'subagent');
}

/** Every rollout whose session worked in `folder`, newest first (by its last event, or the file's last write when that is later). */
export async function findSessions(folder, { home = codexHome(), platform = process.platform, below = false } = {}) {
  const names = await threadNames(home);
  const found = [];
  // `codex archive` moves a rollout to archived_sessions/, flat and compressed; a session cut
  // short is often archived before it is read.
  const files = [
    ...rolloutFiles(path.join(home, 'sessions')).map((file) => ({ file, archived: false })),
    ...rolloutFiles(path.join(home, 'archived_sessions')).map((file) => ({ file, archived: true })),
  ];
  for (const { file, archived } of files) {
    const meta = await sessionMeta(file);
    if (!meta?.cwd || !(below ? withinFolder : sameFolder)(meta.cwd, folder, platform)) continue;
    const id = meta.id ?? meta.session_id ?? null;
    const lastMs = Math.max(statSync(file).mtimeMs, lastEventMs(file) || 0);
    found.push({ file, id, name: names.get(id) ?? null, startedAt: meta.timestamp ?? null, lastMs, archived, subagent: subagentOf(meta), folder: meta.cwd });
  }
  return found.sort((a, b) => b.lastMs - a.lastMs);
}

/** The session to read when none is named: the newest that is not a sub-agent's, else the newest. */
export function mainSession(sessions) {
  return sessions.find((s) => !s.subagent) ?? sessions[0];
}

function entryLine(entry) {
  const at = `[${time(entry.at)}]`;
  switch (entry.kind) {
    case 'user':
      return `${at} **user:** ${clip(entry.text, CLIP.user)}`;
    case 'agent':
      return `${at} **agent:** ${clip(entry.text, CLIP.agent)}`;
    case 'thinking':
      return `${at} thinking: ${clip(entry.text, CLIP.thinking, true)}`;
    case 'call':
      return `${at} call \`${entry.name}\`: ${clip(entry.text, CLIP.call, true)}`;
    case 'output':
      return `${at}   → ${clip(entry.text, CLIP.output, true)}`;
    case 'compacted':
      return `${at} **[context compacted]** ${clip(entry.text, CLIP.agent)}`;
    case 'aborted':
      return `${at} **[turn aborted]** ${entry.text}`;
    case 'error':
      return `${at} **[error]** ${clip(entry.text, CLIP.agent)}`;
    default:
      return `${at} ${entry.kind}: ${clip(entry.text, CLIP.output, true)}`;
  }
}

/** A read session as Markdown: the facts first, then the tail. */
export function formatSession(session, name = null) {
  const meta = session.meta ?? {};
  const out = [
    `# Codex session ${meta.id ?? '(no id)'}${name ? ` — "${name}"` : ''}`,
    '',
    `- File: ${session.file}`,
    `- Folder: ${meta.cwd ?? 'unknown'}`,
    `- Started ${time(meta.timestamp ?? session.firstAt)} · last event ${time(session.lastAt)} (UTC)`,
    `- Model: ${session.model ?? 'unknown'}${session.effort ? `, effort ${session.effort}` : ''}`,
    `- Turns: ${session.turns}; ${
      session.turnOpen ? '**the last turn never finished** (cut mid-turn: a limit, a crash or a closed app)' : 'the last one finished'
    }`,
    `- Usage limits at the last reading: ${session.limits.length ? session.limits.join('; ') : 'none recorded'}`,
  ];
  const subagent = subagentOf(meta);
  if (subagent) out.push(`- A sub-agent's session (${subagent}) of session ${meta.parent_thread_id ?? meta.session_id ?? 'unknown'}`);
  if (session.unreadable) out.push(`- Unreadable lines skipped: ${session.unreadable}`);
  out.push(
    '',
    '## The last thing the user typed',
    '',
    session.lastUser ? `[${time(session.lastUser.at)}] ${session.lastUser.text.trim()}` : '(none found)',
    '',
    `## The last ${session.entries.length} of ${session.total} entries`,
    '',
    ...session.entries.map(entryLine),
    '',
  );
  return out.join(NL);
}

function fail(message, code = 1) {
  process.stderr.write(message + NL);
  process.exitCode = code;
}

async function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        cwd: { type: 'string' },
        below: { type: 'boolean', default: false },
        file: { type: 'string' },
        list: { type: 'boolean', default: false },
        tail: { type: 'string', default: String(DEFAULT_TAIL) },
      },
    }));
  } catch (error) {
    return fail(`${error.message}${NL}${USAGE}`, 2);
  }
  const tail = Number(values.tail);
  if (!Number.isInteger(tail) || tail < 1) return fail(`--tail must be a whole number above 0, not "${values.tail}".`, 2);
  const home = codexHome();

  if (values.file) {
    const file = resolvePath(values.file);
    if (!existsSync(file) || !statSync(file).isFile()) return fail(`No rollout file at ${file}.`);
    const session = await readSession(file, { tail });
    const names = await threadNames(home);
    process.stdout.write(redact(formatSession(session, names.get(session.meta?.id))));
    return;
  }

  const folder = values.cwd ? resolvePath(values.cwd) : process.cwd();
  const sessions = await findSessions(folder, { home, below: values.below });
  if (typeof zlib.createZstdDecompress !== 'function') {
    process.stderr.write(`Node ${process.version} cannot read compressed (.jsonl.zst) rollouts; they were skipped (Node 22.15 or later can).${NL}`);
  }
  if (!sessions.length) {
    return fail(`No Codex session worked in ${folder}${values.below ? ' or below it' : ''} (looked in ${path.join(home, 'sessions')} and ${path.join(home, 'archived_sessions')}).`);
  }
  if (values.list) {
    for (const s of sessions) {
      const when = new Date(s.lastMs).toISOString().slice(0, 16).replace('T', ' ');
      const marks = `${s.archived ? '(archived)  ' : ''}${s.subagent ? `(sub-agent: ${s.subagent})  ` : ''}`;
      process.stdout.write(redact(`- ${when} UTC  ${marks}${s.name ? `"${s.name}"  ` : ''}${values.below ? `${s.folder}  ` : ''}${s.file}${NL}`));
    }
    return;
  }
  const chosen = mainSession(sessions);
  process.stdout.write(redact(formatSession(await readSession(chosen.file, { tail }), chosen.name)));
}

function isMain() {
  if (!process.argv[1]) return false;
  try {
    return sameFolder(realpathSync(process.argv[1]), fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    await main();
  } catch (error) {
    fail(`Could not read the Codex session: ${error.message}`);
  }
}
