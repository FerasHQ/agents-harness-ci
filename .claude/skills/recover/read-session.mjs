#!/usr/bin/env node
// Reads a Claude Code session log (JSONL) and prints a short transcript for recovery.
// Read-only. Prints typed prompts, assistant text and tool names; never tool results.
//
//   node read-session.mjs --dir <session log directory> [--tail 50] [--prompts 5] [--summary]
//   node read-session.mjs --file <session.jsonl> ...
//
// --dir picks the newest top-level .jsonl (subagent logs live in subfolders and are skipped).
// --tail counts conversation entries, not raw lines: most raw lines are app metadata.
// --summary prints the latest compact summary in full instead of the transcript.

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : fallback;
};
const has = (name) => args.includes(name);

function newestLog(dir) {
  if (!fs.existsSync(dir)) return undefined;
  const logs = fs
    .readdirSync(dir)
    .filter((n) => n.endsWith('.jsonl'))
    .map((n) => ({ file: path.join(dir, n), t: fs.statSync(path.join(dir, n)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  return logs[0]?.file;
}

const file = opt('--file') ?? (opt('--dir') ? newestLog(opt('--dir')) : undefined);
if (!file || !fs.existsSync(file)) {
  console.error('No session log found. Pass --dir <directory> or --file <path>.');
  process.exit(1);
}
const tail = Number(opt('--tail', 50));
const promptCount = Number(opt('--prompts', 5));
const width = Number(opt('--width', 300));

const clip = (s, n = width) => {
  const flat = String(s).replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n)}…` : flat;
};
const textOf = (content) =>
  typeof content === 'string'
    ? content
    : Array.isArray(content)
      ? content.filter((p) => p.type === 'text').map((p) => p.text).join('\n')
      : '';
const toolLine = (part) => {
  const input = part.input ?? {};
  const hint =
    input.description ?? input.file_path ?? input.command ?? input.pattern ?? input.url ??
    input.prompt ?? Object.keys(input).join(', ');
  return `${part.name}: ${clip(hint, 160)}`;
};

const raw = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
const events = [];
for (const [i, line] of raw.entries()) {
  try {
    events.push({ line: i + 1, ...JSON.parse(line) });
  } catch {
    // A partial last line while the session is still writing: skip it.
  }
}

let lastPrompt;
const compacts = [];
const entries = [];
const prompts = [];
for (const e of events) {
  if (e.type === 'last-prompt' && e.lastPrompt) lastPrompt = e.lastPrompt;
  if (e.type === 'user') {
    const content = e.message?.content;
    if (Array.isArray(content) && content.some((p) => p.type === 'tool_result')) continue;
    if (e.isCompactSummary) {
      compacts.push(e);
      entries.push({ ts: e.timestamp, who: 'compact', text: '(compact summary; see --summary)' });
      continue;
    }
    const text = textOf(content);
    const command = text.match(/<command-name>(.*?)<\/command-name>/);
    if (command) {
      entries.push({ ts: e.timestamp, who: 'command', text: command[1] });
      continue;
    }
    const output = text.match(/^\s*<local-command-(stdout|stderr)>([\s\S]*?)<\/local-command-\1>/);
    if (output) {
      entries.push({ ts: e.timestamp, who: 'command output', text: clip(output[2], 160) });
      continue;
    }
    if (/^\s*<local-command-caveat>/.test(text)) continue;
    if (e.origin?.kind === 'peer') {
      entries.push({ ts: e.timestamp, who: `agent ${e.origin.name ?? e.origin.from}`, text: clip(text, 160) });
      continue;
    }
    const typed = e.origin ? e.origin.kind === 'human' : !e.isMeta;
    if (typed && text.trim()) {
      prompts.push({ ts: e.timestamp, text });
      entries.push({ ts: e.timestamp, who: 'user', text: clip(text, 1000) });
    }
  } else if (e.type === 'assistant') {
    for (const part of e.message?.content ?? []) {
      if (part.type === 'text' && part.text.trim()) {
        entries.push({ ts: e.timestamp, who: 'assistant', text: clip(part.text) });
      } else if (part.type === 'tool_use') {
        entries.push({ ts: e.timestamp, who: 'tool', text: toolLine(part) });
      }
    }
  }
}

if (has('--summary')) {
  const latest = compacts.at(-1);
  console.log(latest ? textOf(latest.message?.content) : 'No compact summary in this session.');
  process.exit(0);
}

const stamps = events.map((e) => e.timestamp).filter(Boolean);
const short = (ts) => (ts ? ts.slice(0, 19).replace('T', ' ') : '?');
console.log(`# Session ${path.basename(file)}`);
console.log(`- file: ${file} (${(fs.statSync(file).size / 1e6).toFixed(1)} MB, ${raw.length} lines, ${entries.length} conversation entries)`);
console.log(`- span: ${short(stamps[0])} -> ${short(stamps.at(-1))} UTC`);
console.log(`- last prompt (the app's own record): ${lastPrompt ? clip(lastPrompt, 1000) : 'none recorded'}`);
console.log(
  `- compact summaries: ${compacts.length}` +
    (compacts.length ? `, latest at ${short(compacts.at(-1).timestamp)} (line ${compacts.at(-1).line}); --summary prints it` : ''),
);
console.log(`\n## Last ${Math.min(promptCount, prompts.length)} typed prompts (newest last)`);
for (const p of promptCount > 0 ? prompts.slice(-promptCount) : []) console.log(`[${short(p.ts)}] ${clip(p.text, 1000)}`);
console.log(`\n## Last ${Math.min(tail, entries.length)} entries (newest last)`);
for (const x of tail > 0 ? entries.slice(-tail) : []) console.log(`[${short(x.ts)}] ${x.who}: ${x.text}`);
