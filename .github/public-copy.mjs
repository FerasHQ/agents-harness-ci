#!/usr/bin/env node
/**
 * The kit's public copy, for its tests: GitHub runs a public repository's workflows at no cost, a
 * private one's from a monthly allowance. In the kit's development clone only; no project receives it.
 *
 *   node .github/public-copy.mjs push [<commit>]    the commit's files to the copy's main, then its workflows started there
 *   node .github/public-copy.mjs check [<commit>]   what push would send, checked, sending nothing
 *
 * The copy holds the kit's files and none of its history: each commit there holds one commit's tree
 * (the very same files, as git names them), on top of the copy's last, with a message naming the commit
 * it copies. `.github/main-gate.mjs` then takes a passing run there for that commit.
 *
 * Nothing private leaves: what git ignores (the private context) is in no commit, and the names listed
 * in the private context's `agents/public-deny.txt` (one a line, matched in any case) stop a push in which
 * any file names one. That list lives where it does so that the kit names no project.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { publicCopy, workflowsOf } from './main-gate.mjs';

const DENY = '.context/agents/public-deny.txt';

const git = (root, args, env = {}) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, ...env } }).trim();

/** The names the private context keeps from the copy, or none where it lists none. */
export function deniedNames(root) {
  const file = path.join(root, ...DENY.split('/'));
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

/** Each place in the commit's files that names one of these, as `path:line`; nothing named, nothing found. */
export function namedIn(root, commit, names) {
  if (!names.length) return [];
  const r = spawnSync('git', ['-C', root, 'grep', '-I', '-n', '-i', '-F', ...names.flatMap((n) => ['-e', n]), commit, '--'], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.status === 1) return [];
  if (r.status !== 0) throw new Error(`git grep failed: ${r.stderr.trim()}`);
  // `<commit>:<path>:<line>:<text>`: the place only, so the name itself is not printed again.
  return r.stdout.split('\n').filter(Boolean).map((line) => line.slice(commit.length + 1).split(':').slice(0, 2).join(':'));
}

/** What a push would send: `{ commit, tree, workflows, refusals }`, sending nothing. */
export function check(root, ref = 'HEAD') {
  const refusals = [];
  const repo = publicCopy(root);
  if (!repo) refusals.push('.github/public-copy.json names no public copy ("repository": "owner/name").');
  const commit = git(root, ['rev-parse', '--verify', `${ref}^{commit}`]);
  const tree = git(root, ['rev-parse', `${commit}^{tree}`]);
  const names = deniedNames(root);
  if (!names.length) refusals.push(`${DENY} lists no name to keep out of the copy: write the names that must never be public there, one a line, before the first push.`);
  const found = namedIn(root, commit, names);
  if (found.length) refusals.push(`These files name what the private context keeps out of the copy (${DENY}): ${found.join(', ')}. Take the name out in a commit of its own, then push that.`);
  return { repo, commit, tree, workflows: workflowsOf(root, commit), refusals };
}

/** The copy's main at GitHub, fetched into this clone's objects, or null where it has none yet. */
function copyHead(root, url) {
  const r = spawnSync('git', ['-C', root, 'ls-remote', url, 'refs/heads/main'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`the public copy did not answer (git ls-remote: ${r.stderr.trim().split('\n')[0]})`);
  const sha = r.stdout.split(/\s/)[0];
  if (!sha) return null;
  git(root, ['fetch', '-q', '--no-tags', url, 'refs/heads/main']);
  return sha;
}

/** Sends the commit's files to the copy's main, and starts each workflow there. Returns what it did, in words. */
export function push(root, ref = 'HEAD', { run = (cmd, args) => spawnSync(cmd, args, { encoding: 'utf8' }) } = {}) {
  const shown = check(root, ref);
  if (shown.refusals.length) throw new Error(`Nothing was sent:\n${shown.refusals.map((r) => `- ${r}`).join('\n')}`);
  const url = `https://github.com/${shown.repo}.git`;
  const head = copyHead(root, url);
  const said = [];
  let sent = head;
  if (head && git(root, ['rev-parse', `${head}^{tree}`]) === shown.tree) said.push(`The copy's main holds these files already (${head.slice(0, 7)}).`);
  else {
    const subject = git(root, ['log', '-1', '--format=%s', shown.commit]);
    const who = Object.fromEntries(['AUTHOR_NAME:%an', 'AUTHOR_EMAIL:%ae', 'AUTHOR_DATE:%aI'].map((p) => [`GIT_${p.split(':')[0]}`, git(root, ['log', '-1', `--format=${p.split(':')[1]}`, shown.commit])]));
    const message = `${subject}\n\nThe kit's files at ${shown.commit}, for its tests; its history stays private.`;
    sent = git(root, ['commit-tree', shown.tree, ...(head ? ['-p', head] : []), '-m', message], { ...who, GIT_COMMITTER_NAME: who.GIT_AUTHOR_NAME, GIT_COMMITTER_EMAIL: who.GIT_AUTHOR_EMAIL });
    const pushed = spawnSync('git', ['-C', root, 'push', '-q', url, `${sent}:refs/heads/main`], { encoding: 'utf8' });
    if (pushed.status !== 0) throw new Error(`The copy refused the push: ${pushed.stderr.trim()}`);
    said.push(`Sent: ${sent.slice(0, 7)} on the copy's main holds the files of ${shown.commit.slice(0, 7)}.`);
  }
  // GitHub learns of a workflow pushed a moment ago in a few seconds: each is asked again a few times.
  const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
  for (const file of shown.workflows) {
    let r = run('gh', ['workflow', 'run', path.posix.basename(file), '--ref', 'main', '-R', shown.repo]);
    for (let tries = 1; r.status !== 0 && tries < 4; tries++) {
      pause(5000);
      r = run('gh', ['workflow', 'run', path.posix.basename(file), '--ref', 'main', '-R', shown.repo]);
    }
    said.push(r.status === 0 ? `Started: ${path.posix.basename(file)}.` : `Not started: ${path.posix.basename(file)} (${String(r.stderr ?? '').trim().split('\n')[0]}).`);
  }
  said.push(`What they make of it: npm run ci, once main stands on ${shown.commit.slice(0, 7)}; before that, the gate says it when main is pushed.`);
  return { sent, said };
}

if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const [command, ref = 'HEAD'] = process.argv.slice(2);
  try {
    if (command === 'check') {
      const { repo, commit, tree, workflows, refusals } = check(root, ref);
      console.log(`${commit.slice(0, 7)} (tree ${tree.slice(0, 7)}) for ${repo ?? 'no copy named'}; its workflows: ${workflows.join(', ')}.`);
      if (refusals.length) {
        console.error(refusals.map((r) => `- ${r}`).join('\n'));
        process.exitCode = 1;
      } else console.log('Nothing in it stops a push.');
    } else if (command === 'push') console.log(push(root, ref).said.join('\n'));
    else {
      console.error('Usage: node .github/public-copy.mjs push [<commit>] | check [<commit>]');
      process.exitCode = 2;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
