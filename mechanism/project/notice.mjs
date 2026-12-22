#!/usr/bin/env node
/**
 * The kit's update notice, at the start of a session: when the kit has moved past the version
 * this project holds, it says so, once, with the command that shows what would change. Written by
 * agents-harness into `.harness/notice.mjs`; Node and git only. Claude Code and Codex run it as a
 * SessionStart hook (`--agent claude|codex`).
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

function main() {
  const at = process.argv.indexOf('--agent');
  const agent = at >= 0 ? String(process.argv[at + 1] ?? 'claude') : 'claude';
  let text = null;
  try {
    let root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
    try {
      root = git(['rev-parse', '--show-toplevel'], root) || root;
    } catch {
      // Not a repository: the folder itself.
    }
    text = check(root, { agent });
  } catch {
    text = null;
  }
  if (!text) return;
  process.stdout.write(JSON.stringify({ systemMessage: text, hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: `${text} Tell him this in one line at the start of your first reply.` } }));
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
