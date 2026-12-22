#!/usr/bin/env node
/**
 * The gate of the kit's own `main`, which machines follow. In the kit's development clone only; no
 * project receives it.
 *
 *   node .github/main-gate.mjs install    wire this clone's pre-push hook (`npm ci` runs it: "prepare")
 *   node .github/main-gate.mjs pre-push   refuse a push of `main` to a commit CI did not pass whole
 *   npm run ci                            what each workflow made of the commit `main` stands on; exit 1 when one is red
 *
 * The workflows are those of the commit's own `.github/workflows/`, never a list kept here: a fourth
 * one that nobody read had been red for two pushes. GitHub is asked through `gh`. None of them runs again
 * because `main` moved: the run on the trial branch is the one that speaks for the commit.
 *
 * Where `.github/public-copy.json` names a public copy of the kit (`.github/public-copy.mjs` pushes the
 * kit's files there, with none of its history, and GitHub runs public repositories' workflows at no cost),
 * a run there on a commit holding the very same files (the same tree, as git names it) speaks for the
 * commit as one here does.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const MARK = "agents-harness: the kit's own main";
const FOLDER = '.github/workflows/';
/** The record of the runs, written after them: a commit of it alone goes by the commit it stands on. */
const RECORD = 'mechanism/proofs.md';
const ZERO = /^0+$/;
/** The ends of a run that say nothing of the commit. */
const SILENT = ['cancelled', 'skipped'];
/** What starts a run of the commit itself. A pull request's is filed under the commit too, and runs its merge into another branch. */
const OF_THE_COMMIT = ['workflow_dispatch', 'schedule', 'push'];

const git = (root, ...args) => execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** The public copy `.github/public-copy.json` names (`owner/name`), or null where there is none. */
export function publicCopy(root) {
  try {
    const repo = JSON.parse(readFileSync(path.join(root, '.github', 'public-copy.json'), 'utf8')).repository;
    return typeof repo === 'string' && /^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : null;
  } catch {
    return null;
  }
}

/**
 * The runs GitHub holds for a question (`head_sha=…`, `branch=…`), as `{ path, event, status, conclusion, number, started, sha }`: `started`, when its latest attempt began.
 * `repo`: the public copy's, where it is asked there; this clone's own otherwise.
 */
export function askGitHub(root, query, repo = null) {
  const r = spawnSync('gh', ['api', '--paginate', `repos/${repo ?? '{owner}/{repo}'}/actions/runs?per_page=100&${query}`, '--jq', '.workflow_runs[] | {path, event, status, conclusion, number: .id, started: .run_started_at, sha: .head_sha}'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) throw new Error(`GitHub did not answer (gh: ${(r.error?.message ?? r.stderr ?? '').trim().split('\n')[0]})`);
  return r.stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

/** The commits of the public copy's `main`, each with its tree: `{ sha, tree }`. */
export function askCopy(root, repo) {
  const r = spawnSync('gh', ['api', '--paginate', `repos/${repo}/commits?sha=main&per_page=100`, '--jq', '.[] | {sha, tree: .commit.tree.sha}'], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) throw new Error(`GitHub did not answer about the public copy ${repo} (gh: ${(r.error?.message ?? r.stderr ?? '').trim().split('\n')[0]})`);
  return r.stdout.split('\n').filter(Boolean).map((line) => JSON.parse(line));
}

/**
 * The runs that speak for one commit: its own here, and those of the public copy on a commit holding the
 * same files. `ask` and `copy` stand in for GitHub in the tests.
 */
function runsOf(root, judged, { ask = askGitHub, copy = askCopy } = {}) {
  const runs = ask(root, `head_sha=${judged}`);
  const repo = publicCopy(root);
  if (!repo) return runs;
  const tree = git(root, 'rev-parse', `${judged}^{tree}`).trim();
  for (const twin of copy(root, repo).filter((c) => c.tree === tree)) runs.push(...ask(root, `head_sha=${twin.sha}`, repo));
  return runs;
}

/** The workflow files a commit holds. */
export const workflowsOf = (root, commit) => git(root, 'ls-tree', '--name-only', '-z', commit, FOLDER).split('\0').filter((file) => /\.ya?ml$/.test(file));

/** The commits whose runs speak for this one: itself, then those below it while each changes the record alone. */
export function judgedCommits(root, commit) {
  const out = [commit];
  for (;;) {
    const [, ...parents] = git(root, 'rev-list', '--parents', '-n', '1', out.at(-1)).trim().split(' ');
    if (parents.length !== 1 || git(root, 'diff', '--name-only', '-z', parents[0], out.at(-1)).split('\0').filter(Boolean).join() !== RECORD) return out;
    out.push(parents[0]);
  }
}

/**
 * The run that speaks for a workflow (its path without the ref GitHub may add): the one begun last (one
 * run again begins again, under its old number) that came
 * to an end of its own; where none did, the newest there is. One cancelled, as a later push cancels
 * them, says nothing of the commit.
 */
function newest(runs, file) {
  const own = runs.filter((run) => OF_THE_COMMIT.includes(run.event) && String(run.path).split('@')[0] === file).sort((a, b) => String(b.started).localeCompare(String(a.started)));
  return own.find((run) => run.status === 'completed' && !SILENT.includes(run.conclusion)) ?? own[0];
}
const passed = (run) => run?.status === 'completed' && run.conclusion === 'success';
const word = (run) => (!run ? 'never ran on it' : run.status !== 'completed' ? `is ${run.status}` : `ended in ${run.conclusion}`);

/** Why `main` may not move to this commit; an empty list where it may. `copy`: GitHub's answer about the public copy, in the tests. */
export function refusalsFor(root, commit, ask = askGitHub, copy = askCopy) {
  let problems = [];
  for (const judged of judgedCommits(root, commit)) {
    problems = refusalsOf(root, judged, ask, copy);
    if (!problems.length) break;
  }
  return problems;
}

function refusalsOf(root, judged, ask, copy) {
  const files = workflowsOf(root, judged);
  if (!files.length) return [`${judged.slice(0, 7)} holds no workflow, so nothing shows that it was tested.`];
  let runs;
  try {
    runs = runsOf(root, judged, { ask, copy });
  } catch (error) {
    return [`${error.message}: main waits until it says what CI made of ${judged.slice(0, 7)}.`];
  }
  const how = publicCopy(root)
    ? `push its files to the public copy and run them there (node .github/public-copy.mjs push ${judged.slice(0, 7)})`
    : `push the commit to a branch, run it there (gh workflow run <file> --ref <branch>)`;
  return files
    .map((file) => [file, newest(runs, file)])
    .filter(([, run]) => !passed(run))
    .map(([file, run]) => `${file} ${word(run)} (${judged.slice(0, 7)}): ${how.replace('<file>', path.posix.basename(file))}, and push main once it passed.`);
}

/** Is this address the public copy's? A push there is what tests the commit, not `main` moving. */
const isCopy = (root, url) => {
  const repo = publicCopy(root);
  return Boolean(repo && url) && new RegExp(`github\\.com[:/]${repo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\.git)?/?$`, 'i').test(url);
};

/** What the pre-push answers: 0 lets the push through. `input` is what git hands it, a line a ref; `url`, where the push goes. */
export function prePush(root, input, { ask = askGitHub, copy = askCopy, say = console.error, url = null } = {}) {
  if (isCopy(root, url)) return 0;
  const problems = [];
  for (const line of input.split(/\r?\n/).filter((l) => l.trim())) {
    const [, local, ref, remote] = line.trim().split(/\s+/);
    if (ref !== 'refs/heads/main') continue;
    if (ZERO.test(local)) problems.push('main is never deleted: machines follow it.');
    else {
      if (!ZERO.test(remote) && spawnSync('git', ['-C', root, 'merge-base', '--is-ancestor', remote, local], { stdio: 'ignore' }).status !== 0) problems.push('main only moves forward, from what GitHub holds: fetch, then push again.');
      problems.push(...refusalsFor(root, local, ask, copy));
    }
  }
  if (problems.length) say(`Push refused by the kit's own gate (.github/main-gate.mjs):\n${problems.map((p) => `- ${p}`).join('\n')}`);
  return problems.length ? 1 : 0;
}

/** The commit `main` stands on at GitHub, which this clone must hold to read its workflows. */
function mainOf(root) {
  const r = spawnSync('git', ['-C', root, 'ls-remote', '--exit-code', 'origin', 'refs/heads/main'], { encoding: 'utf8' });
  if (r.error || r.status !== 0) throw new Error(`GitHub did not say where main stands (git ls-remote: ${(r.error?.message ?? r.stderr ?? '').trim().split('\n')[0]})`);
  const commit = r.stdout.split(/\s/)[0];
  if (spawnSync('git', ['-C', root, 'cat-file', '-e', `${commit}^{commit}`], { stdio: 'ignore' }).status !== 0) throw new Error(`main stands on ${commit.slice(0, 7)} at GitHub, which this clone does not hold: git fetch, then ask again`);
  return commit;
}

/**
 * What each workflow made of the commit `main` stands on, a line each, and whether one is red. The runs of
 * that commit speak for it, whatever branch they were on; one that no run passed on came around the gate,
 * and is red. A run on `main` begun since (a weekly one, the world having moved) has the last word where
 * it failed, even on the commit `main` stood on then.
 */
export function state(root, ask = askGitHub, copy = askCopy) {
  const commit = mainOf(root);
  const own = judgedCommits(root, commit).flatMap((judged) => runsOf(root, judged, { ask, copy }));
  // (The public copy's runs on the same files, a weekly one on its main among them, are in `own` already.)
  const onMain = ask(root, 'branch=main');
  const lines = workflowsOf(root, commit).map((file) => {
    const last = newest(own, file);
    const since = last && newest(onMain.filter((run) => String(run.started) > String(last.started)), file);
    const run = since?.status === 'completed' && !['success', ...SILENT].includes(since.conclusion) ? since : last;
    return { bad: !passed(run), text: `${passed(run) ? 'ok   ' : 'RED  '} ${file}: ${run ? `${word(run)} on ${run.sha.slice(0, 7)} (run ${run.number})` : `never ran on ${commit.slice(0, 7)}, where main stands`}` };
  });
  return { red: lines.some((l) => l.bad), text: lines.map((l) => l.text).join('\n') };
}

/** Wires this clone's pre-push; a hook that is not this one is left as it is, and named. */
export function install(root) {
  const hooks = path.resolve(root, git(root, 'rev-parse', '--git-path', 'hooks').trim());
  const file = path.join(hooks, 'pre-push');
  if (existsSync(file) && !readFileSync(file, 'utf8').includes(MARK)) return `a pre-push hook of another's stands at ${file}: left as it is, so main is not held here.`;
  mkdirSync(hooks, { recursive: true });
  writeFileSync(file, `#!/bin/sh\n# ${MARK} (.github/main-gate.mjs). Written by \`npm ci\`.\nif [ ! -f .github/main-gate.mjs ]; then\n  if grep -q ' refs/heads/main '; then echo 'main is held by .github/main-gate.mjs, which the commit checked out here lacks: check out one that has it, then push main.' >&2; exit 1; fi\n  exit 0\nfi\nexec node .github/main-gate.mjs pre-push "$@"\n`);
  chmodSync(file, 0o755);
  return null;
}

if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(import.meta.url))) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const command = process.argv[2];
  if (command === 'install') {
    const note = install(root);
    console.log(`The kit's own main: ${note ?? 'held in this clone by its pre-push hook.'}`);
  } else if (command === 'pre-push') process.exit(prePush(root, readFileSync(0, 'utf8'), { url: process.argv[4] ?? null }));
  else if (command === 'state') {
    try {
      const { red, text } = state(root);
      console.log(text);
      process.exitCode = red ? 1 : 0;
    } catch (error) {
      console.error(`What CI made of main is not known: ${error.message}.`);
      process.exitCode = 1;
    }
  } else {
    console.error('Usage: node .github/main-gate.mjs install | pre-push | state');
    process.exit(2);
  }
}
