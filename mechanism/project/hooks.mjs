#!/usr/bin/env node
/**
 * The project's git hooks. Written by agents-harness into `.harness/hooks.mjs`; Node only, no
 * dependencies; the kit's update rewrites it.
 *
 *   node .harness/hooks.mjs install      wire this clone: small files in git's hooks folder, or beside
 *                                        another's hooks, as hooks git configures
 *   node .harness/hooks.mjs pre-commit   the staged files' lint and formatting (lint-staged)
 *   node .harness/hooks.mjs gate [rev]   the project's `check` and the kit's, on a commit (HEAD)
 *   node .harness/hooks.mjs pre-push     the promotion guard, the gate on each pushed commit, then
 *                                        Git LFS's upload when the repository keeps files in LFS
 *
 * The files live in the clone's own hooks folder (git ignores a hook without the executable bit, and a
 * commit made on Windows records none), which any git runs. Where that folder is another's (Husky,
 * lefthook, a hook of the project's), the kit's are hooks of git's own settings in the clone (git 2.54),
 * beside it. So every clone wires itself: the `prepare` script runs `install` on each install, and
 * `.harness/check.mjs` names a clone that is not wired.
 *
 * The gate answers for a commit, not for the folder: it runs in the folder where that is the commit,
 * and otherwise in a worktree of its own. A commit it passed is kept in the clone's git folder and not
 * judged again, so a push made after `gate` waits on nothing.
 *
 * The promotion guard reads the lines in `.harness/guard.json` (the Branches setting): the working
 * line and the release lines only move forward; a release line only to a commit already on the
 * line below it as the remote has it; none of them is deleted. It holds for every push, an agent's or his. An agent's push
 * (its shell's environment says so, or the worker's role file) is held to the project's levels too
 * (`grants`, `buttons`, `refused`: read from its answers, as the guard reads them), and to what is
 * never done and not lifted, whatever words asked for it: the refs and commits git hands the hook are
 * what it judges (`agentRefusals`). An act at the button's level passes for the lead whose guard asked
 * for it before the push.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { besideName, CONFIGS, configText, hooksFolder, replaceWhole, unwired } from './check.mjs';
import { BUTTON_MARK, BUTTONS, HEARS, levelIn, namedBy, readLevels, readRecord } from './guard.mjs';

export const HOOKS = ['pre-commit', 'pre-push'];
export const MARK = 'agents-harness: runs the kit';
const ZERO = /^0+$/;
/** Set in what the gate runs in a worktree of its own. */
const APART = 'HARNESS_GATE_APART';

/** git's answer, whole whatever its size, or null where it fails; a list asked for with `-z` as it is, for a name may begin with a space. */
const git = (root, args) => {
  try {
    const said = execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'ignore'] });
    return args.includes('-z') ? said : said.trim();
  } catch {
    return null;
  }
};

/** The shim git runs for one hook: it hands over to this file, and stands aside without it. */
export const shim = (hook) =>
  [
    '#!/bin/sh',
    `# ${MARK}'s ${hook} hook (.harness/hooks.mjs). Written by \`node .harness/hooks.mjs install\`.`,
    '[ -f .harness/hooks.mjs ] || exit 0',
    `exec node .harness/hooks.mjs ${hook} "$@"`,
    '',
  ].join('\n');

/**
 * Whether git runs the kit's hooks in this clone: `{ dir, wired, problems }` (`dir`, git's hooks folder where
 * it is the repository's own), or null outside a git checkout.
 */
export function hookState(root) {
  if (git(root, ['rev-parse', '--is-inside-work-tree']) !== 'true') return null;
  const problems = HOOKS.map((hook) => [hook, unwired(root, hook)]).filter(([, why]) => why).map(([hook, why]) => `The ${hook} hook ${why}.`);
  return { dir: hooksFolder(root).dir, wired: problems.length === 0, problems };
}

/**
 * Git LFS's own pre-push (`git lfs install` writes it): nothing but the LFS call, which the kit's
 * pre-push makes itself, so the kit's shim may take its place.
 */
export const isLfsPrePush = (text) => {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  return lines.length > 0 && lines.at(-1) === 'git lfs pre-push "$@"' && lines.slice(0, -1).every((l) => l.startsWith('command -v git-lfs'));
};

/** Do the project's answers waive the kit's hooks (`waive.hooks`, with its reason)? */
export function waivesHooks(root) {
  try {
    return Object.hasOwn(JSON.parse(readFileSync(path.join(root, '.harness', 'lock.json'), 'utf8').replace(/^\uFEFF/, '')).inputs?.waive ?? {}, 'hooks');
  } catch {
    return false;
  }
}

/** What git runs for the kit's hook beside another's: it hands over to this file, and stands aside without it. */
const besideCommand = (hook) => `[ -f .harness/hooks.mjs ] || exit 0; node .harness/hooks.mjs ${hook}`;

/**
 * Whose settings the kit's hook goes into: this worktree's own where the repository gives each its own
 * (`extensions.worktreeConfig`), for `core.hooksPath` may differ there from one to the next; else the clone's.
 */
const settingsOf = (root) => (git(root, ['config', '--type=bool', '--get', 'extensions.worktreeConfig']) === 'true' ? '--worktree' : '--local');

/** Takes the kit's hook out of those settings, where it stands there. */
const unsetBeside = (root, hook) => {
  const scope = settingsOf(root);
  if (git(root, ['config', scope, '--get-regexp', `^hook\\.${besideName(hook)}\\.`])) git(root, ['config', scope, '--remove-section', `hook.${besideName(hook)}`]);
};

/**
 * Wires a hook beside another's, which is left as it is: a hook git itself configures, in this clone's own
 * settings. Returns the note that says so, or why it could not be (nothing of it then stays).
 */
function wireBeside(root, hook, theirs, listed) {
  const name = besideName(hook);
  const scope = settingsOf(root);
  for (const [key, value] of [['event', hook], ['command', besideCommand(hook)]])
    if (git(root, ['config', scope, '--get-all', `hook.${name}.${key}`]) !== value) git(root, ['config', scope, '--replace-all', `hook.${name}.${key}`, value]);
  // Asked of git itself: one older than 2.54 takes the settings and runs nothing.
  const lines = String(listed(hook) ?? '').split(/\r?\n/);
  if (lines.some((line) => line.endsWith(`disabled\t${name}`))) return { wired: false, note: `${hook}: another's hook is in place (${theirs}), and the kit's beside it is switched off in git's settings (hook.${name}.enabled, or hook.${hook}.enabled): take that out, or waive "hooks" in the answers for a time, with the reason and its end.` };
  if (lines.includes(name)) return { wired: true, note: `${hook}: wired beside another's (${theirs}), as a hook git configures: hook.${name} in this clone's settings.` };
  unsetBeside(root, hook);
  return { wired: false, note: `${hook}: another's hook is in place (${theirs}), and this git (${git(root, ['version'])?.replace('git version ', '') ?? 'unknown'}) runs none beside it; git 2.54 and later do: update git, then run \`node .harness/hooks.mjs install\`.` };
}

/**
 * Wires the kit's hooks in this clone: its own small files in git's hooks folder, where that is the
 * repository's own and free; beside another's otherwise, whose hook is never written or moved. Returns
 * what it did. `listed` is what git lists for an event.
 */
export function install(start, { listed = null } = {}) {
  // On its real path, as git names its folders.
  const root = existsSync(start) ? realpathSync(start) : start;
  if (git(root, ['rev-parse', '--is-inside-work-tree']) !== 'true') return { written: [], notes: ['Not a git checkout: no hooks wired.'] };
  // The gate's own worktree installs the packages of some commit: what that commit's kit would wire is not this clone's.
  if (process.env[APART]) return { written: [], notes: [] };
  // Waived in the project's answers, they are its own: an install of its packages wires none (the "prepare" script).
  if (waivesHooks(root)) return { written: [], notes: [], waived: true };
  // Only into the repository's own hooks folder, resolved before any hook is read or written (C41).
  const { dir, why } = hooksFolder(root);
  const list = listed ?? ((hook) => git(root, ['hook', 'list', hook]));
  const written = [];
  const notes = [];
  // Each written whole, through a temp folder in git's own (C42).
  const temp = path.resolve(root, git(root, ['rev-parse', '--git-dir']) ?? '.git', 'harness-tmp');
  try {
    if (dir) for (const folder of [dir, temp]) mkdirSync(folder, { recursive: true });
    for (const hook of HOOKS) {
      const file = dir && path.join(dir, hook);
      const stat = file && lstatSync(file, { throwIfNoEntry: false });
      const there = stat?.isFile() ? readFileSync(file, 'utf8') : null;
      const lfs = there !== null && hook === 'pre-push' && isLfsPrePush(there);
      const theirs = !dir ? why : !stat || lfs || there?.includes(MARK) ? null : path.relative(root, file).split(path.sep).join('/');
      if (theirs) {
        const { wired, note } = wireBeside(root, hook, theirs, list);
        if (wired) written.push(hook);
        notes.push(note);
        continue;
      }
      if (lfs) notes.push("pre-push: Git LFS's own hook was replaced; the kit's pre-push runs `git lfs pre-push` itself.");
      replaceWhole(file, Buffer.from(shim(hook), 'utf8'), temp);
      chmodSync(file, 0o755);
      unsetBeside(root, hook);
      written.push(hook);
    }
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  return { written, notes };
}

/** How each package manager installs exactly what its lockfile says: `[lockfile, command]`. */
const INSTALLS = {
  pnpm: [['pnpm-lock.yaml', 'pnpm install --frozen-lockfile --prefer-offline']],
  npm: [
    ['package-lock.json', 'npm ci --prefer-offline --no-audit --no-fund'],
    ['npm-shrinkwrap.json', 'npm ci --prefer-offline --no-audit --no-fund'],
  ],
  yarn: [['yarn.lock', 'yarn install --immutable']],
  bun: [
    ['bun.lock', 'bun install --frozen-lockfile'],
    ['bun.lockb', 'bun install --frozen-lockfile'],
  ],
};

const readPackage = (folder) => {
  try {
    return JSON.parse(readFileSync(path.join(folder, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    return null;
  }
};

/** The package manager the project names (`packageManager`), else the one whose lockfile is there, else npm. */
export function packageManager(root) {
  const name = String(readPackage(root)?.packageManager ?? '').split('@')[0];
  return name || (Object.keys(INSTALLS).find((manager) => INSTALLS[manager].some(([lock]) => existsSync(path.join(root, lock)))) ?? 'npm');
}

/**
 * The environment of what a hook runs. Git hands a hook, in a linked worktree above all, variables that
 * say where its repository is, and every git started from it obeys them: a test that makes a repository
 * of its own would write into this one. They are left out, but for two: the index of a commit made by
 * `-a` or by a path (git keeps it in a file of its own then, the only place that says what is
 * committed), and the settings the environment itself hands every git (`GIT_CONFIG_COUNT`: a sandbox
 * says there that git may work in a folder of another account's). Those of this one command (`git -c`)
 * stay with it.
 */
export function ownEnv(root, env = process.env) {
  const local = new Set((git(root, ['rev-parse', '--local-env-vars']) ?? 'GIT_DIR GIT_WORK_TREE GIT_INDEX_FILE GIT_COMMON_DIR GIT_OBJECT_DIRECTORY GIT_PREFIX').split(/\s+/));
  local.delete('GIT_CONFIG_COUNT');
  // The same file, however its path is spelled (the letters' case on Windows, a link on the way).
  const real = (file) => (existsSync(file) ? realpathSync.native(file) : file);
  const plain = path.resolve(root, git(root, ['rev-parse', '--git-dir']) ?? '.git', 'index');
  if (env.GIT_INDEX_FILE && real(path.resolve(root, env.GIT_INDEX_FILE)) !== real(plain)) local.delete('GIT_INDEX_FILE');
  return Object.fromEntries(Object.entries(env).filter(([name]) => !local.has(name.toUpperCase())));
}

const run = (root, command, extra = {}) => spawnSync(command, { cwd: root, stdio: 'inherit', shell: true, env: { ...ownEnv(root), ...extra } }).status ?? 1;

/** Does the project keep a lint-staged config where lint-staged looks for one: at the root, or in any folder git lists? */
export function usesLintStaged(root) {
  const { files } = CONFIGS['lint-staged-config'];
  const listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...files.map((file) => `:(glob)**/${file}`)]);
  return [...new Set([...files, ...(listed ?? '').split('\0').filter(Boolean)])].some((rel) => {
    try {
      return configText('lint-staged-config', rel, readFileSync(path.join(root, ...rel.split('/')), 'utf8')) !== null;
    } catch {
      return false;
    }
  });
}

/** The `pre-commit` part of a lefthook file: its block in YAML, its key in JSON, its tables in TOML. */
function lefthookPreCommit(file, body) {
  if (file.endsWith('.json')) {
    try {
      return JSON.stringify(JSON.parse(body)['pre-commit'] ?? null, null, 1);
    } catch {
      return '';
    }
  }
  const starts = file.endsWith('.toml') ? /^\[+\s*["']?pre-commit\b/ : /^["']?pre-commit["']?\s*:/;
  const ends = file.endsWith('.toml') ? /^\[/ : /^[^\s#-]/;
  let inside = false;
  return body.split(/\r?\n/).filter((line) => (starts.test(line) ? (inside = true) : ends.test(line) ? (inside = false) : inside)).join('\n');
}

/**
 * Does another's pre-commit hook, which git runs beside the kit's, run lint-staged already? Read from its
 * text and from what its manager's settings say of that event, in the project alone (C41), comments left
 * out. Where they may skip it (a condition, a stage of its own), the answer is no: run twice, never not at all.
 */
export function othersRunLintStaged(root) {
  const custom = git(root, ['config', '--get', 'core.hooksPath']);
  const { dir } = hooksFolder(root);
  const own = (file) => {
    const rel = path.relative(root, file);
    return !rel.startsWith('..') && !path.isAbsolute(rel);
  };
  const text = (file) => {
    try {
      return readFileSync(file, 'utf8');
    } catch {
      return null;
    }
  };
  const says = (body) => {
    const said = (body ?? '').split(/\r?\n/).filter((line) => !line.trim().startsWith('#'));
    return said.some((line) => line.includes('lint-staged')) && !said.some((line) => /(^|[\s{,"'-])(skip|only|exclude_tags|stages|default_stages)["']?\s*[:=]/.test(line));
  };
  const hook = dir ? text(path.join(dir, 'pre-commit')) : null;
  if (hook?.includes(MARK)) return false;
  const files = [];
  // Husky's: the folder it names, and for its version 9 the one above it, where the project's own lines are.
  if (custom && !dir) files.push(...['.', '..'].map((up) => path.resolve(root, custom, up, 'pre-commit')).filter(own));
  if (hook !== null || custom) {
    if (hook === null || /lefthook/.test(hook)) files.push(...['lefthook', '.lefthook'].flatMap((name) => ['yml', 'yaml', 'toml', 'json'].map((ext) => path.join(root, `${name}.${ext}`))));
    if (hook === null || /pre-commit/.test(hook)) files.push(path.join(root, '.pre-commit-config.yaml'));
  }
  return says(hook) || files.some((file) => says(/lefthook\.\w+$/.test(file) ? lefthookPreCommit(file, text(file) ?? '') : text(file)));
}

/** The staged files' lint and formatting, where the project has any and no other hook runs it. */
export function preCommit(root) {
  if (!usesLintStaged(root) || othersRunLintStaged(root)) return 0;
  const pm = packageManager(root);
  // Yarn 1 and Bun run a package's command by `run` alone; npm's and pnpm's `run` know the scripts only.
  return run(root, { npm: 'npm exec --no -- lint-staged', pnpm: 'pnpm exec lint-staged' }[pm] ?? `${pm} run lint-staged`);
}

/** The acts the guard showed his button for, in the command now running (`noteButton` in the guard). */
export function asked(root) {
  try {
    const dir = git(root, ['rev-parse', '--git-dir']);
    const mark = JSON.parse(readFileSync(path.resolve(root, dir, BUTTON_MARK), 'utf8'));
    return new Set(Array.isArray(mark.acts) ? mark.acts : []);
  } catch {
    return new Set();
  }
}

/**
 * The lines from `.harness/guard.json`, its lead, the project's levels (the checkout's, and the guard's
 * record of them, its anchor), what he gave for a round or a case, the branch checked out, and the acts
 * he said yes to in the command now running (his button, or his number):
 * `{ working, release, lead, levels, anchor, given, branch, asked }`.
 */
function lines(root) {
  let data = {};
  try {
    data = JSON.parse(readFileSync(path.join(root, '.harness', 'guard.json'), 'utf8'));
  } catch {
    // No lines: nothing of the lines to hold, and an agent gets the defaults of a project with none.
  }
  const common = git(root, ['rev-parse', '--git-common-dir']);
  const { levels: anchor, given } = readRecord(root, common ? path.resolve(root, common) : null, data);
  return { working: data.working ?? null, release: Array.isArray(data.release) ? data.release : [], lead: data.lead ?? null, levels: readLevels(root, data), anchor, given, branch: git(root, ['rev-parse', '--abbrev-ref', 'HEAD']), asked: asked(root) };
}

const has = (root, sha) => git(root, ['cat-file', '-e', `${sha}^{commit}`]) !== null;
const ancestor = (root, a, b) => {
  try {
    execFileSync('git', ['-C', root, 'merge-base', '--is-ancestor', a, b], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/**
 * Where `branch` stands on the remote, asked of the remote itself (`url`, where the push goes): null
 * where it has none, undefined where it does not answer. Never this clone's own branch, nor its copy of the remote's:
 * the one may hold what the remote does not, the other may be old, or another address's. Git answers
 * with every ref that ends so (`refs/heads/x/refs/heads/dev`): only the one of that whole name counts.
 */
function remoteTip(root, url, branch) {
  const ref = `refs/heads/${branch}`;
  const said = git(root, ['ls-remote', '--heads', url, ref]);
  if (said === null) return undefined;
  return said.split(/\r?\n/).map((line) => line.split(/\s+/)).find(([, name]) => name === ref)?.[0] ?? null;
}

/** Why a push of these refs is refused (an empty list lets it through). `lifted`: the kinds of what is never done the project lifts for this pusher; `url`: where it goes. */
export function refusals(root, remote, input, chain = lines(root), lifted = new Set(), url = remote) {
  const problems = [];
  const all = [chain.working, ...chain.release].filter(Boolean);
  for (const line of String(input).split(/\r?\n/).filter((l) => l.trim())) {
    const [, localSha, remoteRef, remoteSha] = line.trim().split(/\s+/);
    if (!remoteRef?.startsWith('refs/heads/')) continue;
    const name = remoteRef.slice('refs/heads/'.length);
    if (!all.includes(name)) continue;
    if (ZERO.test(localSha)) {
      if (!lifted.has('line-delete', name)) problems.push(`${name} is a line of this project (the Branches setting): it is never deleted.`);
      continue;
    }
    if (!ZERO.test(remoteSha)) {
      if (!has(root, remoteSha)) {
        problems.push(`${remote}'s ${name} has commits this clone lacks: fetch, then push again.`);
        continue;
      }
      if (!ancestor(root, remoteSha, localSha)) {
        if (!lifted.has('line-backward', name)) problems.push(`${name} only moves forward: this push would drop commits it holds.`);
        continue;
      }
    }
    const at = chain.release.indexOf(name);
    if (at >= 0 && !lifted.has('line-backward', name)) {
      const below = at === 0 ? chain.working : chain.release[at - 1];
      const tip = below ? remoteTip(root, url || remote, below) : null;
      if (!below) problems.push(`${name} only moves to a commit already on the line below it.`);
      else if (tip === undefined) problems.push(`${name} only moves to a commit already on ${below}, and ${remote} did not answer where ${below} stands: try the push again.`);
      else if (!tip) problems.push(`${name} only moves to a commit already on ${below}, and ${remote} has no ${below} yet: push ${below} first, then ${name}.`);
      else if (!has(root, tip)) problems.push(`${remote}'s ${below} has commits this clone lacks: fetch, then push again.`);
      else if (!ancestor(root, localSha, tip)) problems.push(`${name} only moves to a commit already on ${below}.`);
    }
  }
  return problems;
}

/**
 * Which agent pushes: the worker whose role file this folder holds (its own branch), else the agent
 * whose shell this is (Claude Code sets CLAUDECODE in it, Codex its sandbox's or its thread's name);
 * null when neither says so: he does, or a program of his.
 */
export function pusher(root, env = process.env) {
  const role = path.join(root, '.harness', 'run.json');
  if (existsSync(role)) {
    try {
      return { worker: true, branch: JSON.parse(readFileSync(role, 'utf8')).branch ?? null };
    } catch {
      return { worker: true, branch: null };
    }
  }
  if (env.CLAUDECODE) return { agent: 'claude' };
  if (Object.keys(env).some((k) => /^CODEX_(SANDBOX|THREAD_ID)/.test(k))) return { agent: 'codex' };
  return null;
}

/** Can this agent show him a yes to give: a button, or a number to type? */
const saysYes = (agent) => BUTTONS.has(agent) || HEARS.has(agent);

/** The project's level for `act` here, `name` being what it touches: what he gave for this round or case, else the narrower of the checkout's and the guard's record. */
const levelHere = (held, act, name) => levelIn(held.levels, held.anchor ?? null, act, held, held.given ?? [], { target: namedBy(act, name, held), branch: held.branch ?? null });

/**
 * Does the project's level for `act` let this pusher take it: the lead, on his word, or with his yes
 * (his button, or his number) given in the command now running, for this act and, for a ref's act
 * (`target`: a tag's or a branch's name, a remote), for that ref or every one (`*`)? `name`, what a
 * kind that is no ref's act touches, for a case of his.
 */
export function through(held, who, act, target, name = target) {
  if (!who || who.worker || who.agent !== held.lead) return false;
  const level = levelHere(held, act, name);
  if (level === 'word') return true;
  if (level !== 'button' || !saysYes(who.agent)) return false;
  const shown = held.asked ?? new Set();
  return target ? shown.has(`${act}@${target}`) || shown.has(`${act}@*`) : shown.has(act);
}

/** Whether he lifted a kind of what is never done for this pusher, for the branch it touches. */
export const liftedFor = (held, who) => ({ has: (kind, name) => through(held, who, kind, undefined, name) });

/** Why an agent's push of these refs is refused (an empty list lets it through). `who` is `pusher`'s answer; `url` is where it goes. */
export function agentRefusals(root, remote, url, input, who, held = lines(root)) {
  if (!who) return [];
  const problems = [];
  const need = (act, what, target) => {
    if (through(held, who, act, target)) return;
    const button = !who.worker && who.agent === held.lead && saysYes(who.agent) && levelHere(held, act, target) === 'button';
    problems.push(
      button
        ? `${what} takes his yes in this project, and the guard was given none for it in this command: push it in a command of its own, plainly spelled, so he is asked ("${act}").`
        : `${what} is not this agent's to do in this project (its level, "${act}"): carry on with the rest of the round, and give him the command to run himself at its end.`,
    );
  };
  const updates = String(input).split(/\r?\n/).filter((l) => l.trim()).map((l) => l.trim().split(/\s+/));
  if (remote !== 'origin' && updates.length) {
    if (who.worker) problems.push(`a worker pushes only to origin (not ${remote}).`);
    else need('remotes', `pushing to the remote ${remote}`, remote);
  }
  for (const [, localSha, remoteRef, remoteSha] of updates) {
    const deletes = ZERO.test(localSha);
    const name = remoteRef?.startsWith('refs/heads/') ? remoteRef.slice('refs/heads/'.length) : null;
    if (who.worker) {
      if (!name || name !== who.branch || deletes) problems.push(`a worker pushes only its own branch${who.branch ? ` (${who.branch})` : ''}, not ${deletes ? 'a deletion of ' : ''}${name ?? remoteRef}.`);
    } else if (!name) {
      if (remoteRef?.startsWith('refs/tags/')) need('tags', `pushing the tag ${remoteRef.slice('refs/tags/'.length)}`, remoteRef.slice('refs/tags/'.length));
      else if (deletes) problems.push(`${remoteRef} is deleted by him alone.`);
    } else if (deletes) {
      // A line's deletion is refused for every push (`refusals`).
      if (name === held.working || held.release.includes(name)) continue;
      need('delete-merged', `deleting ${name} on the remote`, name);
      const tip = held.working ? remoteTip(root, url || remote, held.working) : null;
      if (!tip) problems.push(`${name}: ${remote} could not say where ${held.working ?? 'the working line'} stands, so nothing shows that its commits are on it.`);
      else if (!has(root, tip) || !has(root, remoteSha)) problems.push(`${name}, or ${held.working} at ${remote}, has commits this clone lacks: run git fetch ${remote}, then try again.`);
      else if (!ancestor(root, remoteSha, tip)) problems.push(`${name} at ${remote} holds commits that are not on its ${held.working}: deleting it would lose them. If they are on ${held.working} here, push it first, then delete ${name} in a push of its own.`);
      continue;
    } else if (name === held.working) need('push', `pushing ${name}, the working line`);
    else if (held.release.includes(name)) need(`promote:${name}`, `promoting to ${name}`);
    // Forward only, on every branch an agent pushes; the lines' own moves are held for every push.
    if (name && !deletes && !ZERO.test(remoteSha) && (!has(root, remoteSha) || !ancestor(root, remoteSha, localSha)) && !through(held, who, 'force-push', undefined, name))
      problems.push(`${name}: this push would drop commits ${remote} holds (a forced push): never done here ("force-push").`);
  }
  return problems;
}

/** Does this repository keep files in Git LFS (a `.gitattributes` naming `filter=lfs`)? */
export function usesLfs(root) {
  const listed = git(root, ['ls-files', '-z', '--', '.gitattributes', ':(glob)**/.gitattributes']);
  const files = new Set(['.gitattributes', ...(listed ?? '').split('\0').filter(Boolean)]);
  return [...files].some((rel) => {
    const file = path.join(root, ...rel.split('/'));
    return existsSync(file) && /(^|\s)filter=lfs(\s|$)/m.test(readFileSync(file, 'utf8'));
  });
}

/** The commits the gate passed, in the clone's common git folder: every worktree's alike, and no agent writes there. */
export const GATE_RECORD = 'harness-gate.json';

const commonDir = (root) => {
  const dir = git(root, ['rev-parse', '--git-common-dir']);
  return dir ? path.resolve(root, dir) : null;
};

/** The commits passed, oldest first: `{ commit, node }`. */
function passed(root) {
  try {
    const { commits } = JSON.parse(readFileSync(path.join(commonDir(root), GATE_RECORD), 'utf8'));
    return Array.isArray(commits) ? commits.filter((c) => typeof c?.commit === 'string') : [];
  } catch {
    return [];
  }
}

/** Keeps a commit as passed, the last 500 of them; a record that cannot be written only costs the next push its gate. */
function keepPassed(root, commit) {
  const dir = commonDir(root);
  const temp = path.join(dir, 'harness-tmp', `gate-${process.pid}`);
  try {
    mkdirSync(temp, { recursive: true });
    const commits = [...passed(root).filter((c) => c.commit !== commit), { commit, node: process.version }].slice(-500);
    replaceWhole(path.join(dir, GATE_RECORD), Buffer.from(`${JSON.stringify({ commits })}\n`, 'utf8'), temp);
  } catch (error) {
    console.error(`The gate: what passed could not be kept (${error.message}), so the next push judges it again.`);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
}

/** The gate's commands in a folder: the project's own `check`, then the kit's checks where that does not name them. */
function gateCommands(folder) {
  const check = readPackage(folder)?.scripts?.check;
  const kit = '.harness/check.mjs';
  const out = check ? [`${packageManager(folder)} run check`] : [];
  if (!String(check ?? '').includes(kit) && existsSync(path.join(folder, kit))) out.push(`node ${kit}`);
  return out;
}

const runGate = (folder, extra) => gateCommands(folder).reduce((status, command) => status || run(folder, command, extra), 0);

/**
 * Why the folder is not this commit, `{ why, only }`, or null where it is. `only`: but for files git does
 * not track, one forgotten at the commit perhaps, every file is the commit's.
 */
function unlike(root, commit) {
  if (git(root, ['rev-parse', 'HEAD']) !== commit) return { why: 'another commit is checked out in this folder' };
  const changed = git(root, ['--no-optional-locks', 'status', '--porcelain', '-z', '--untracked-files=no']);
  if (changed === null) return { why: 'git could not say what this folder holds' };
  if (changed) return { why: 'files in this folder hold changes that are not committed' };
  const others = git(root, ['ls-files', '-z', '--others', '--exclude-standard']);
  if (others === null) return { why: 'git could not say what this folder holds' };
  const untracked = others.split('\0').filter(Boolean);
  if (!untracked.length) return null;
  return { only: true, why: `this folder holds files git does not track, which are not in what is pushed: ${untracked.slice(0, 10).join(', ')}${untracked.length > 10 ? `, and ${untracked.length - 10} more` : ''}` };
}

/** The command that installs a folder's packages, null where it has none, undefined where nothing says which. */
export function installCommand(folder) {
  const pkg = readPackage(folder);
  if (!pkg) return null;
  const named = String(pkg.packageManager ?? '');
  const found = (INSTALLS[packageManager(folder)] ?? []).find(([lock]) => existsSync(path.join(folder, lock)));
  // Yarn 1 knows its frozen lockfile by another name.
  if (found?.[0] === 'yarn.lock' && (named ? /^yarn@1\./.test(named) : !existsSync(path.join(folder, '.yarnrc.yml')))) return 'yarn install --frozen-lockfile';
  if (found) return found[1];
  return Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).length || pkg.workspaces ? undefined : null;
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};

/**
 * Judges a commit in a worktree of its own, beside the repository's other worktrees (the same disk, so
 * a package manager links what it has), and takes the worktree away whole, whatever happened. Returns
 * `{ status }`, or `{ why }` where it could not be judged.
 */
function judgeApart(root, commit) {
  const env = ownEnv(root);
  const at = (cwd, ...args) => spawnSync('git', args, { cwd, env, encoding: 'utf8' });
  const first = /^worktree (.+)$/m.exec(at(root, 'worktree', 'list', '--porcelain').stdout ?? '')?.[1];
  if (!first) return { why: 'git did not say where this repository is' };
  const main = path.resolve(first);
  const home = path.join(path.dirname(main), `${path.basename(main)}.worktrees`);
  const own = path.join(home, '.gate');
  const tree = path.join(own, `${commit.slice(0, 10)}-${process.pid}`);
  const clear = (folder) => {
    // Its links are taken away, never followed; git then forgets the worktree.
    rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    at(root, 'worktree', 'prune');
  };
  let made = false;
  try {
    if (lstatSync(own, { throwIfNoEntry: false })?.isSymbolicLink()) return { why: `${own} is a link, and nothing is written or cleared through one` };
    mkdirSync(own, { recursive: true });
    // One a stopped gate left, by the name the gate gives: its process is gone. Anything else there is not the gate's.
    for (const name of readdirSync(own)) {
      const pid = /^[0-9a-f]{10}-(\d+)$/.exec(name)?.[1];
      if (pid && !alive(Number(pid))) clear(path.join(own, name));
    }
    if (existsSync(tree)) return { why: `${tree} is there already` };
    made = true;
    // The files as the commit holds them, whatever line endings this machine asks for; no hook of a checkout runs.
    const added = at(root, '-c', 'core.autocrlf=false', '-c', `core.hooksPath=${path.join(tree, 'no-hooks')}`, 'worktree', 'add', '-q', '--detach', tree, commit);
    if (added.status !== 0) return { why: `git could not make a worktree for it (${String(added.stderr).trim().split('\n').at(-1)})` };
    const install = installCommand(tree);
    if (install === undefined) return { why: 'no lockfile says which packages it needs' };
    if (install && run(tree, install, { [APART]: '1' }) !== 0) return { why: `its packages could not be installed (${install})` };
    return { status: runGate(tree, { [APART]: '1' }) };
  } catch (error) {
    return { why: error.message };
  } finally {
    try {
      if (made) clear(tree);
      for (const folder of [own, home]) if (lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() && !readdirSync(folder).length) rmdirSync(folder);
    } catch (error) {
      console.error(`The gate: its worktree stays at ${tree} (${error.message}): the next gate takes it away.`);
    }
  }
}

/**
 * The gate on one commit: 0 where it passes, or passed before on this Node; in the folder where that is
 * the commit, before the gate and after it, else apart. Apart it starts from the commit, as CI does, so
 * what a project's own check writes as it runs changes nothing of the answer. Where a file git does not
 * track is all that differs and the commit cannot be judged apart, the folder is judged: such a file
 * stops nothing.
 */
export function gate(root, commit, { say = console.error } = {}) {
  const short = commit.slice(0, 10);
  if (passed(root).some((c) => c.commit === commit && c.node === process.version)) {
    say(`The gate: ${short} passed before, so it is not judged again.`);
    return 0;
  }
  let differs = unlike(root, commit);
  if (!differs) {
    const status = runGate(root);
    if (status !== 0) return status;
    differs = unlike(root, commit);
    if (!differs) {
      keepPassed(root, commit);
      return 0;
    }
  }
  const { why, only } = differs;
  say(`The gate: ${short} is judged apart, in a worktree of its own: ${why}.`);
  const apart = judgeApart(root, commit);
  if (apart.why && only) {
    // Not kept as passed: the folder is not the commit.
    say(`The gate could not judge it apart (${apart.why}), so it is judged in this folder, those files with it.`);
    return runGate(root);
  }
  if (apart.why) {
    say(`The gate could not judge ${short}: ${why}, and apart, ${apart.why}. Check ${short} out here with nothing left to commit, then run \`node .harness/hooks.mjs gate\` and push again.`);
    return 1;
  }
  if (apart.status === 0) keepPassed(root, commit);
  else say(`The gate: ${short} does not pass as it is committed.`);
  return apart.status;
}

/**
 * The pre-push: the promotion guard, then the gate on each pushed commit, then Git LFS's upload of the
 * objects they need (when the repository keeps files in LFS), each stopping the push on
 * failure. `lfs` is the command that uploads; it receives the same refs on its input.
 */
export function prePush(root, remote, url, input, { env = process.env, lfs = (args, refs) => spawnSync('git', ['lfs', 'pre-push', ...args], { cwd: root, input: refs, stdio: ['pipe', 'inherit', 'inherit'] }).status ?? 1 } = {}) {
  const held = lines(root);
  const who = pusher(root, env);
  const problems = [...refusals(root, remote, input, held, liftedFor(held, who), url), ...agentRefusals(root, remote, url, input, who, held)];
  if (problems.length) {
    console.error(`Push refused by the project's pre-push hook (.harness/hooks.mjs):\n${problems.map((p) => `- ${p}`).join('\n')}`);
    return 1;
  }
  const pushed = input.split(/\r?\n/).map((l) => l.trim().split(/\s+/)[1]).filter((sha) => sha && !ZERO.test(sha));
  if (!pushed.length) return 0;
  const withLfs = usesLfs(root);
  if (withLfs && git(root, ['lfs', 'version']) === null) {
    console.error("Push refused by the project's pre-push hook: this repository keeps files in Git LFS, and git-lfs is not installed. Install it, then push again.");
    return 1;
  }
  // A tag names its commit; what is no commit has nothing to judge.
  for (const commit of new Set(pushed.map((sha) => git(root, ['rev-parse', '--verify', '--quiet', `${sha}^{commit}`])).filter(Boolean))) {
    const status = gate(root, commit);
    if (status !== 0) return status;
  }
  return withLfs ? lfs([remote, url].filter(Boolean), input) : 0;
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
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const [command, remote = 'origin', url] = process.argv.slice(2);
  if (command === 'install') {
    const { written, notes, waived } = install(root);
    if (waived) console.log("agents-harness hooks: none wired, as the project's answers waive them.");
    if (written.length) console.log(`agents-harness hooks wired: ${written.join(', ')}.`);
    for (const note of notes) console.error(`agents-harness hooks: ${note}`);
  } else if (command === 'pre-commit') process.exit(preCommit(root));
  else if (command === 'gate') {
    const rev = process.argv[3] ?? 'HEAD';
    const commit = git(root, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]);
    if (!commit) console.error(`The gate: git knows no commit by the name ${rev}.`);
    process.exit(commit ? gate(root, commit) : 1);
  } else if (command === 'pre-push') process.exit(prePush(root, remote, url, readFileSync(0, 'utf8')));
  else {
    console.error('Usage: node .harness/hooks.mjs install | pre-commit | gate [<commit>] | pre-push <remote> <url>');
    process.exit(2);
  }
}
