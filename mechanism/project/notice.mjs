#!/usr/bin/env node
/**
 * The kit's note at the start of a session (R1): when the kit has moved past the version this
 * project holds, it says so, with the command that shows what would change; and what the lead needs
 * to go on: the handover's age, author, topic and next step, a clone whose kit hooks are not wired,
 * a git too old for them. Written by agents-harness into `.harness/notice.mjs`; Node and git only.
 * Claude Code and Codex run it as a SessionStart hook (`--agent claude|codex`); after a compact or a
 * clear (Claude Code's `source`) it says the rest, not the update.
 *
 * It never blocks and never fails a session: no lock, no network, a slow remote (5 seconds) or any
 * error means silence. It asks the remote at most once a day (the answer is kept in
 * `.context/agents/notice.json`); without the network it reads the machine's kit cache
 * (`~/.harness/kit`) when that clone is of the same kit. The project's lock says which channel it
 * follows: every change pushed to `main`, or the releases only.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DAY_MS = 20 * 60 * 60 * 1000;

/**
 * The environment the notice's git runs in, as the kit's own git does: the calling session's git
 * places, settings, traces and redirects dropped, no prompt, no trace written, git's words in
 * English, so it reads the cache and the remote as they are, and writes nothing.
 */
const quietEnv = () => {
  const out = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', LANGUAGE: 'C' };
  for (const key of Object.keys(out)) if (/^GIT_(CONFIG|DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|PREFIX|QUARANTINE_PATH|CEILING_DIRECTORIES|DISCOVERY_ACROSS_FILESYSTEM|REDIRECT_STD(IN|OUT|ERR)|CONFIG_(PARAMETERS|COUNT|KEY_\d+|VALUE_\d+)|TRACE.*|REFLOG_ACTION)$/i.test(key)) delete out[key];
  return { ...out, GIT_TRACE2: '0', GIT_TRACE2_EVENT: '0', GIT_TRACE2_PERF: '0' };
};
const git = (args, cwd) =>
  execFileSync('git', ['-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', ...args], { cwd, encoding: 'utf8', timeout: 5000, stdio: ['ignore', 'pipe', 'ignore'], env: quietEnv() }).trim();

/** The latest release among tag names (`vMAJOR.MINOR.PATCH`), by version, or null. */
export function latestRelease(names) {
  const parsed = names.map((t) => ({ t, v: /^v(\d+)\.(\d+)\.(\d+)$/.exec(t)?.slice(1).map(Number) })).filter((x) => x.v);
  parsed.sort((a, b) => b.v[0] - a.v[0] || b.v[1] - a.v[1] || b.v[2] - a.v[2]);
  return parsed[0]?.t ?? null;
}

/** The kit's latest on its channel, as `{ commit, version }`, from the remote; null when it cannot say. */
export function remoteLatest(origin, channel, run = git) {
  try {
    if (channel === 'release') {
      const lines = run(['ls-remote', '--tags', origin, 'v*']).split('\n').filter(Boolean);
      const byTag = new Map();
      for (const line of lines) {
        const [sha, ref] = line.split('\t');
        const name = ref.replace(/^refs\/tags\//, '').replace(/\^\{\}$/, '');
        if (!byTag.has(name) || ref.endsWith('^{}')) byTag.set(name, sha);
      }
      const version = latestRelease([...byTag.keys()]);
      return version ? { commit: byTag.get(version), version } : null;
    }
    const line = run(['ls-remote', origin, 'refs/heads/main']).split('\n').find(Boolean);
    return line ? { commit: line.split('\t')[0], version: null } : null;
  } catch {
    return null;
  }
}

/** The machine's kit cache, when it is a clone of this kit: its commit, and its release when it is one. */
export function cacheLatest(origin, home = os.homedir(), run = git) {
  const cache = path.join(home, '.harness', 'kit');
  if (!existsSync(path.join(cache, '.git'))) return null;
  try {
    const at = run(['remote', 'get-url', 'origin'], cache).replace(/^(https?:\/\/)[^@/]+@/i, '$1');
    if (at.replace(/\.git$/, '') !== String(origin).replace(/\.git$/, '')) return null;
    // Its release: a tag on it as the origin names it, once a refresh fetched the origin's names (a
    // fetch leaves FETCH_HEAD, a clone does not; a tag he made in the clone is his); until then, the
    // tags the clone came with, as the install's record names them (a machine without the record:
    // those the clone holds).
    const fetched = existsSync(path.join(cache, '.git', 'FETCH_HEAD')) || run(['for-each-ref', '--count=1', '--format=%(refname)', 'refs/remotes/origin/tags'], cache) !== '';
    let came = null;
    if (!fetched) {
      try {
        const tags = JSON.parse(readFileSync(path.join(home, '.harness', 'install.json'), 'utf8')).tags;
        if (tags && typeof tags === 'object' && !Array.isArray(tags)) came = tags;
      } catch {
        // No record to read: the tags the clone holds.
      }
    }
    const names = run(['for-each-ref', '--points-at', 'HEAD', '--format=%(refname) %(objectname)', fetched ? 'refs/remotes/origin/tags' : 'refs/tags'], cache)
      .split('\n')
      .map((line) => line.trim().split(' '))
      .filter(([ref]) => ref)
      .map(([ref, object]) => [ref.replace(/^refs\/(tags|remotes\/origin\/tags)\//, ''), object])
      .filter(([name, object]) => came === null || came[name] === object)
      .map(([name]) => name);
    const version = latestRelease(names);
    return { commit: run(['rev-parse', 'HEAD'], cache), version };
  } catch {
    return null;
  }
}

/** The notice for a project's kit against the kit's latest, or null when the project is current. */
export function noticeText(kit, latest, agent) {
  if (!kit?.commit || !latest?.commit) return null;
  const channel = kit.channel === 'release' ? 'release' : 'main';
  if (channel === 'release' ? !latest.version || latest.version === kit.version : latest.commit === kit.commit) return null;
  const was = channel === 'release' ? kit.version ?? kit.commit.slice(0, 7) : kit.commit.slice(0, 7);
  const now = channel === 'release' ? latest.version : latest.commit.slice(0, 7);
  const command = agent === 'codex' ? '$harness-update' : '/harness-update';
  return `The kit has moved past this project's version (${was} -> ${now}). Run ${command} when it suits you: it shows what would change first, and changes nothing until he approves.`;
}

/** The notice for the project at `root`, asking the remote at most once a day. */
export function check(root, { agent = 'claude', home = os.homedir(), now = Date.now(), run = git } = {}) {
  const lockFile = path.join(root, '.harness', 'lock.json');
  if (!existsSync(lockFile)) return null;
  const kit = JSON.parse(readFileSync(lockFile, 'utf8')).kit ?? null;
  if (!kit?.origin || !kit?.commit) return null;
  const memo = path.join(root, '.context', 'agents', 'notice.json');
  let latest = null;
  try {
    const kept = JSON.parse(readFileSync(memo, 'utf8'));
    if (kept.origin === kit.origin && kept.channel === (kit.channel ?? 'main') && now - kept.at < DAY_MS) latest = kept.latest;
  } catch {
    // Not asked yet today.
  }
  if (!latest) {
    latest = remoteLatest(kit.origin, kit.channel ?? 'main', run) ?? cacheLatest(kit.origin, home, run);
    if (latest && existsSync(path.join(root, '.context'))) {
      try {
        mkdirSync(path.dirname(memo), { recursive: true });
        writeFileSync(memo, JSON.stringify({ at: now, origin: kit.origin, channel: kit.channel ?? 'main', latest }) + '\n');
      } catch {
        // Asked again next time.
      }
    }
  }
  return noticeText(kit, latest, agent);
}

/** The handover's author, time, topic and the first line of its next step, or null where there is none. */
export function handoverOf(root) {
  const file = path.join(root, '.context', 'handover.md');
  let text;
  try {
    text = readFileSync(file, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
  } catch {
    // None, or none to read (a folder by that name): nothing to say of it.
    return null;
  }
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? '';
  // A value as YAML writes it, quoted or not.
  const field = (name) => new RegExp(`^${name}:[ \\t]*(.+)$`, 'm').exec(front)?.[1]?.trim().replace(/^(["'])(.*)\1$/, '$2') || null;
  // The section's lines up to the next heading, its first line that is no heading.
  const section = /^## What's next[ \t]*\n([\s\S]*?)(?=^#{1,2} |(?![\s\S]))/m.exec(text)?.[1] ?? '';
  const next = section.split('\n').map((line) => line.trim()).find((line) => line && !line.startsWith('#') && !line.startsWith('```')) ?? null;
  return { writtenAt: field('written_at'), writtenBy: field('written_by'), topic: field('topic'), next: next && next.replace(/^(\d+[.)]|[-*])\s+/, '').replace(/[.\s]+$/, '') };
}

/** A span in words: minutes, hours or days. */
export function ageOf(ms) {
  const minutes = Math.max(0, Math.round(ms / 60000));
  if (minutes < 90) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hours`;
  return `${Math.round(hours / 24)} days`;
}

const clipped = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** The git this machine runs, as `[major, minor]`, or null when it cannot say. */
export function gitVersionOf(run = git) {
  try {
    const m = /(\d+)\.(\d+)/.exec(run(['--version']));
    return m ? [Number(m[1]), Number(m[2])] : null;
  } catch {
    return null;
  }
}

/**
 * The note's lines for the lead of the project at `root` (R1): its handover, its kit hooks' wiring,
 * its git. None for a worker, whose brief is its state. `hooks`: the wiring as `hooks.mjs` reads it
 * (`{ wired }`, or null outside a work tree); `waived`: whether the project waived the kit's hooks.
 */
export function noteLines(root, { now = Date.now(), version = null, hooks = null, waived = false } = {}) {
  if (existsSync(path.join(root, '.harness', 'run.json'))) return [];
  const lines = [];
  const handover = handoverOf(root);
  if (handover) {
    const at = Date.parse(handover.writtenAt ?? '');
    const when = Number.isNaN(at) ? 'at a time it does not say' : `${ageOf(now - at)} ago`;
    const by = handover.writtenBy ? ` by ${handover.writtenBy}` : '';
    const topic = handover.topic ? `, on "${handover.topic}"` : '';
    const next = handover.next ? `; its next step: ${clipped(handover.next, 240)}` : '';
    const old = Number.isNaN(at) || now - at > 24 * 60 * 60 * 1000 ? ' It is more than a day old, or its time is unreadable: check it against git status before acting on it.' : '';
    lines.push(`The handover (.context/handover.md) was written ${when}${by}${topic}${next}.${old}`);
  }
  if (hooks && hooks.wired === false && !waived) lines.push("This clone's git hooks are not wired, so nothing checks a commit or a push here: node .harness/hooks.mjs install.");
  if (version && (version[0] < 2 || (version[0] === 2 && version[1] < 54)))
    lines.push(`git ${version.join('.')} is older than 2.54, which runs no hook set in git's settings: where the kit's hooks stand beside another's, they do not run. Update git.`);
  return lines;
}

/** What a hook was handed on its input: Claude Code's `source` (startup, resume, clear, compact), or nothing. */
function sourceOf() {
  try {
    if (process.stdin.isTTY) return null;
    return JSON.parse(readFileSync(0, 'utf8') || '{}').source ?? null;
  } catch {
    return null;
  }
}

async function main() {
  const at = process.argv.indexOf('--agent');
  const agent = at >= 0 ? String(process.argv[at + 1] ?? 'claude') : 'claude';
  const source = sourceOf();
  let root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  try {
    root = git(['rev-parse', '--show-toplevel'], root) || root;
  } catch {
    // Not a repository: the folder itself.
  }
  // A worker's brief is all it is told: neither the lead's state nor the kit's update.
  if (existsSync(path.join(root, '.harness', 'run.json'))) return;
  let text = null;
  // The update only as a session starts: after a compact or a clear, the rest.
  if (!['clear', 'compact'].includes(source)) {
    try {
      text = check(root, { agent });
    } catch {
      text = null;
    }
  }
  let lines = [];
  try {
    const { hookState, waivesHooks } = await import('./hooks.mjs');
    lines = noteLines(root, { version: gitVersionOf(), hooks: hookState(root), waived: waivesHooks(root) });
  } catch {
    lines = [];
  }
  if (!text && !lines.length) return;
  // He sees what he may act on; the agent is told all of it.
  const seen = [text, ...lines.filter((line) => !line.startsWith('The handover'))].filter(Boolean).join(' ');
  const told = [text ? `${text} Tell him this in one line at the start of your first reply.` : null, ...lines].filter(Boolean).join('\n');
  process.stdout.write(JSON.stringify({ ...(seen ? { systemMessage: seen } : {}), hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: told } }));
}

/** Whether this file runs as the command itself, its path compared as the file system resolves it (a linked folder on the way). */
function runAsItself(url) {
  try {
    return realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(url);
  }
}

if (process.argv[1] && runAsItself(import.meta.url)) main().catch(() => {});
