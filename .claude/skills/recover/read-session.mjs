#!/usr/bin/env node
// Reads a Claude Code session log (JSONL) and prints a short transcript for recovery.
// Read-only. Prints typed prompts, assistant text and tool names; never tool results.
//
//   node read-session.mjs --root <folder> [--list] [--tail 50] [--prompts 5] [--summary]
//   node read-session.mjs --dir <session log directory> ...
//   node read-session.mjs --file <session.jsonl> ...
//
// --root finds the sessions of a folder and of every folder below it (a session opened in a subfolder
// has a log directory of its own), each by the folder its log records, never by the directory's name
// alone: a sibling project whose name starts the same is not this one. It reads the newest; --list
// names each instead. --dir picks the newest top-level .jsonl of one directory (subagent logs live in
// subfolders and are skipped). --tail counts conversation entries, not raw lines: most raw lines are
// app metadata. --summary prints the latest compact summary in full instead of the transcript.
//
// The log is read line by line, keeping only what is printed, whatever its length (R6); every line
// printed goes through the redactor beside this file (R5), which masks secrets of the forms it knows.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { splitLines } from './lines.mjs';
import { redact } from './redact.mjs';

/** Claude Code's folder of its projects' logs: `~/.claude/projects`, or the one `CLAUDE_CONFIG_DIR` names. */
export const projectsDir = (env = process.env) => path.join(env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'projects');

/** A folder given on the command line, absolute; on Windows, Git Bash's /c/... reads as C:/... */
export const resolveFolder = (given, platform = process.platform) => {
  const p = String(given);
  if (platform !== 'win32') return path.resolve(p);
  const drive = /^\/([a-zA-Z])(\/|$)/.exec(p);
  return path.resolve(drive ? `${drive[1]}:/${p.slice(3)}` : p);
};

/** The name Claude Code gives a folder's log directory: its absolute path, each character not a letter or a digit a dash. */
export const slugOf = (folder) => resolveFolder(folder).replace(/[^a-zA-Z0-9]/g, '-');

/** A folder as compared: resolved, one kind of slash, and on Windows any case. */
const norm = (p, platform = process.platform) => {
  const out = path.resolve(String(p)).replace(/\\/g, '/').replace(/\/+$/, '');
  return platform === 'win32' ? out.toLowerCase() : out;
};
/** Is `inner` the folder `outer` or below it? */
export const within = (inner, outer, platform = process.platform) => {
  const a = norm(inner, platform);
  const b = norm(outer, platform);
  return a === b || a.startsWith(`${b}/`);
};

/** The top-level logs of a directory, newest first. */
function logsOf(dir) {
  try {
    return fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.jsonl'))
      .map((n) => ({ file: path.join(dir, n), t: fs.statSync(path.join(dir, n)).mtimeMs }))
      .sort((a, b) => b.t - a.t);
  } catch {
    return [];
  }
}

/** Every line of a file, one at a time, however long: never the whole file at once. */
async function* linesOf(file) {
  yield* splitLines(fs.createReadStream(file, { encoding: 'utf8' }));
}

/** The folder a log records its session working in: the first entry that names one. */
export async function folderOf(file) {
  for await (const line of linesOf(file)) {
    if (!line.includes('"cwd"')) continue;
    try {
      const cwd = JSON.parse(line).cwd;
      if (typeof cwd === 'string' && cwd) return cwd;
    } catch {
      // A line cut short: the next.
    }
  }
  return null;
}

/**
 * Is a folder below `root` another checkout: one of Claude Code's worktrees (`.claude/worktrees/`), or, where it
 * is still there, one whose git root is not `root` (a worktree, a repository inside)? Its sessions are its own.
 */
function anotherCheckout(folder, root) {
  if (within(folder, path.join(root, '.claude', 'worktrees'))) return true;
  if (within(folder, root) && norm(folder) === norm(root)) return false;
  try {
    const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 5000 }).trim();
    return Boolean(top) && norm(top) !== norm(root);
  } catch {
    return false;
  }
}

/**
 * The sessions of `root` and of the folders below it, newest first: `{ file, folder, t }`. Only the log
 * directories whose name could be such a folder's are opened (on Windows in any case), and each log is kept only
 * where the folder it records is `root` or below it, in this checkout.
 */
export async function sessionsBelow(given, { projects = projectsDir(), platform = process.platform } = {}) {
  const root = resolveFolder(given, platform);
  const fold = (name) => (platform === 'win32' ? name.toLowerCase() : name);
  const slug = fold(slugOf(root));
  let dirs = [];
  try {
    dirs = fs.readdirSync(projects, { withFileTypes: true }).filter((e) => e.isDirectory() && (fold(e.name) === slug || fold(e.name).startsWith(`${slug}-`)));
  } catch {
    return [];
  }
  const found = [];
  const checkouts = new Map();
  const apart = (folder) => {
    if (!checkouts.has(norm(folder))) checkouts.set(norm(folder), anotherCheckout(folder, root));
    return checkouts.get(norm(folder));
  };
  for (const dir of dirs)
    for (const log of logsOf(path.join(projects, dir.name))) {
      const folder = await folderOf(log.file);
      if (folder && within(folder, root, platform) && !apart(folder)) found.push({ ...log, folder });
    }
  return found.sort((a, b) => b.t - a.t);
}

// Masked before it is cut, so a secret cut short is not printed in part.
const clipTo = (width) => (s, n = width) => {
  // Only as much as can be printed is read, with room for a secret that crosses the cut.
  const flat = redact(String(s).slice(0, n * 2 + 512)).replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n)}…` : flat;
};
const textOf = (content) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.filter((p) => p.type === 'text').map((p) => p.text).join('\n')
      : '';

/**
 * What a log holds, read line by line and kept only as far as it is printed: the app's own record of the
 * last prompt, the compact summaries (the latest whole), the last `prompts` typed prompts and the last
 * `tail` conversation entries, the first and last times, and the counts.
 */
export async function readLog(file, { tail = 50, prompts: promptCount = 5, width = 300 } = {}) {
  const clip = clipTo(width);
  const toolLine = (part) => {
    const input = part.input ?? {};
    const hint = input.description ?? input.file_path ?? input.command ?? input.pattern ?? input.url ?? input.prompt ?? Object.keys(input).join(', ');
    return `${part.name}: ${clip(hint, 160)}`;
  };
  const out = { folder: null, lastPrompt: null, compacts: 0, latestCompact: null, prompts: [], entries: [], entryCount: 0, lines: 0, first: null, last: null };
  const keep = (list, item, most) => {
    list.push(item);
    if (list.length > most) list.shift();
  };
  const entry = (item) => {
    out.entryCount += 1;
    keep(out.entries, item, Math.max(tail, 0));
  };
  for await (const line of linesOf(file)) {
    out.lines += 1;
    let e;
    try {
      e = JSON.parse(line);
    } catch {
      // A partial last line while the session is still writing: skip it.
      continue;
    }
    if (typeof e.cwd === 'string' && e.cwd) out.folder ??= e.cwd;
    if (e.timestamp) {
      out.first ??= e.timestamp;
      out.last = e.timestamp;
    }
    if (e.type === 'last-prompt' && e.lastPrompt) out.lastPrompt = e.lastPrompt;
    if (e.type === 'user') {
      const content = e.message?.content;
      if (Array.isArray(content) && content.some((p) => p.type === 'tool_result')) continue;
      if (e.isCompactSummary) {
        out.compacts += 1;
        out.latestCompact = { ts: e.timestamp, line: out.lines, text: textOf(content) };
        entry({ ts: e.timestamp, who: 'compact', text: '(compact summary; see --summary)' });
        continue;
      }
      const text = textOf(content);
      const command = text.match(/<command-name>(.*?)<\/command-name>/);
      if (command) {
        entry({ ts: e.timestamp, who: 'command', text: command[1] });
        continue;
      }
      const output = text.match(/^\s*<local-command-(stdout|stderr)>([\s\S]*?)<\/local-command-\1>/);
      if (output) {
        entry({ ts: e.timestamp, who: 'command output', text: clip(output[2], 160) });
        continue;
      }
      if (/^\s*<local-command-caveat>/.test(text)) continue;
      if (e.origin?.kind === 'peer') {
        entry({ ts: e.timestamp, who: `agent ${e.origin.name ?? e.origin.from}`, text: clip(text, 160) });
        continue;
      }
      const typed = e.origin ? e.origin.kind === 'human' : !e.isMeta;
      if (typed && text.trim()) {
        keep(out.prompts, { ts: e.timestamp, text: clip(text, 1000) }, Math.max(promptCount, 0));
        entry({ ts: e.timestamp, who: 'user', text: clip(text, 1000) });
      }
    } else if (e.type === 'assistant') {
      for (const part of e.message?.content ?? []) {
        if (part.type === 'text' && part.text.trim()) entry({ ts: e.timestamp, who: 'assistant', text: clip(part.text) });
        else if (part.type === 'tool_use') entry({ ts: e.timestamp, who: 'tool', text: toolLine(part) });
      }
    }
  }
  if (out.lastPrompt) out.lastPrompt = clip(out.lastPrompt, 1000);
  return out;
}

/** The report of one log, as text, each line through the redactor. */
export function report(file, log, { tail = 50, prompts: promptCount = 5 } = {}) {
  const short = (ts) => (ts ? String(ts).slice(0, 19).replace('T', ' ') : '?');
  const lines = [
    `# Session ${path.basename(file)}`,
    `- file: ${file} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB, ${log.lines} lines, ${log.entryCount} conversation entries)`,
    `- folder: ${log.folder ?? 'not recorded'}`,
    `- span: ${short(log.first)} -> ${short(log.last)} UTC`,
    `- last prompt (the app's own record): ${log.lastPrompt ?? 'none recorded'}`,
    `- compact summaries: ${log.compacts}` + (log.latestCompact ? `, latest at ${short(log.latestCompact.ts)} (line ${log.latestCompact.line}); --summary prints it` : ''),
    '',
    `## Last ${Math.min(promptCount, log.prompts.length)} typed prompts (newest last)`,
    ...(promptCount > 0 ? log.prompts : []).map((p) => `[${short(p.ts)}] ${p.text}`),
    '',
    `## Last ${Math.min(tail, log.entries.length)} entries (newest last)`,
    ...(tail > 0 ? log.entries : []).map((x) => `[${short(x.ts)}] ${x.who}: ${x.text}`),
  ];
  return `${lines.map(redact).join('\n')}\n`;
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
  };
  const has = (name) => args.includes(name);
  const tail = Number(opt('--tail', 50));
  const prompts = Number(opt('--prompts', 5));
  const width = Number(opt('--width', 300));
  let file = opt('--file');
  if (!file && opt('--root')) {
    const found = await sessionsBelow(opt('--root'), { projects: opt('--projects', projectsDir()) });
    if (has('--list')) {
      if (!found.length) console.log(`No Claude Code session worked in ${opt('--root')} or below it.`);
      for (const s of found) console.log(redact(`- ${new Date(s.t).toISOString().slice(0, 16).replace('T', ' ')} UTC  ${s.folder}  ${s.file}`));
      return;
    }
    file = found[0]?.file;
  } else if (!file && opt('--dir')) file = logsOf(opt('--dir'))[0]?.file;
  if (!file || !fs.existsSync(file)) {
    console.error('No session log found. Pass --root <folder>, --dir <directory> or --file <path>.');
    process.exitCode = 1;
    return;
  }
  const log = await readLog(file, { tail, prompts, width });
  if (has('--summary')) {
    process.stdout.write(`${redact(log.latestCompact ? log.latestCompact.text : 'No compact summary in this session.')}\n`);
    return;
  }
  process.stdout.write(report(file, log, { tail, prompts }));
}

/** Whether this file runs as the command itself. */
function runAsItself() {
  try {
    return fs.realpathSync(path.resolve(process.argv[1])) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (process.argv[1] && runAsItself()) await main();
