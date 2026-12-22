#!/usr/bin/env node
/**
 * The discussion-mode trial: a prompt-submission hook that hears his words. Written by
 * agents-harness into `.harness/mode.mjs` when the settings switch the trial on; Node only.
 *
 * His discussion words ("for discussion", «للنقاش», «لا تنفذ» and the like) put the project in
 * discussion mode; his go words («نفذ», «ابدأ», "approve", "go ahead", "commit") end it. The
 * mode lives in the private context (`.context/agents/mode.json`), and the guard reads it: while
 * it is on, edits outside the private context and the git acts that change history are refused.
 * Discussion words win when a message holds both. Every change is logged in
 * `.context/agents/mode.log`, so the trial can be measured.
 */

import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DISCUSSION = [
  /\bfor discussion\b/i,
  /\bread[- ]only\b/i,
  /\bdiscuss (?:it |this )?first\b/i,
  /\bdo(?:n'?t| not) (?:build|implement|change|edit|execute|write)\b/i,
  /للنقاش/,
  /لا\s+(?:تنفذ|تنفّذ|تعدل|تعدّل|تبن|تبني|تكتب)/,
  /نقاش\s+فقط/,
  /ناقش(?:ني)?\s+(?:أولا|أولاً|اولا)/,
];
export const GO = [
  /^\s*(?:approve|approved|go(?: ahead)?|start|build it|implement it|do it|commit)\b/i,
  /(?:^|[\s،,.:؛])(?:نفذ|نفّذ|ابدأ|إبدأ|اعتمد|موافق)(?:$|[\s،,.!؟:؛])/,
];

/** What a message does to the mode: 'discussion', 'go', or null. */
export function hear(prompt) {
  const text = String(prompt ?? '');
  if (DISCUSSION.some((r) => r.test(text))) return 'discussion';
  if (GO.some((r) => r.test(text))) return 'go';
  return null;
}

export const MODE_FILE = ['.context', 'agents', 'mode.json'];

/** Applies a message to the project's mode; returns the mode after it ('discussion' or null). */
export function apply(root, prompt, { agent = 'unknown', now = new Date() } = {}) {
  const privateDir = path.join(root, '.context');
  if (!existsSync(privateDir)) return null;
  const file = path.join(root, ...MODE_FILE);
  const heard = hear(prompt);
  const before = existsSync(file) ? 'discussion' : null;
  if (heard === 'discussion' && !before) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ mode: 'discussion', since: now.toISOString(), agent }, null, 2) + '\n', 'utf8');
  } else if (heard === 'go' && before) rmSync(file);
  const after = heard === 'discussion' ? 'discussion' : heard === 'go' ? null : before;
  if (after !== before) {
    try {
      appendFileSync(path.join(privateDir, 'agents', 'mode.log'), `${now.toISOString()} ${agent} ${after ?? 'go'}: ${String(prompt).replace(/\s+/g, ' ').slice(0, 200)}\n`);
    } catch {
      // The mode stands whether or not it could be logged.
    }
  }
  return after;
}

function main() {
  const agentAt = process.argv.indexOf('--agent');
  const agent = agentAt >= 0 ? String(process.argv[agentAt + 1] ?? 'unknown') : 'unknown';
  let event = {};
  try {
    event = JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    return;
  }
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const prompt = event.prompt ?? event.user_prompt ?? event.input ?? '';
  const mode = apply(root, prompt, { agent });
  if (mode === 'discussion') {
    const context = 'Discussion mode is on (the project guard holds it): discuss and draft in .context/ only; no edits elsewhere and no commits, pushes or other history changes until his go word.';
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: context } }));
  }
}

/** Whether this file runs as the command itself, its path compared as the file system resolves it (a linked folder on the way). */
function runAsItself(url) {
  try {
    return realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(url);
  }
}

if (process.argv[1] && runAsItself(import.meta.url)) main();
