/**
 * What the kit puts on a machine, how its copy there stays current, and how it leaves the machine
 * as it found it (`mechanism/situations.md`, "The install").
 *
 * - `install`: checks the tools first (git 2.54 or later; npm, the GitHub CLI and git-lfs reported,
 *   only git run), then marks the kit's own clone at `~/.harness/kit` as the machine's cache, with
 *   the channel it follows, and writes the entry skills `harness-prepare` and `harness-update` for
 *   each agent (Claude Code reads `~/.claude/skills/`, Codex reads `~/.agents/skills/`; both
 *   measured 2026-11-12), holding the kit's path and no rules; one he edited is left as it is. Its
 *   record (`~/.harness/install.json`) names the folders it made, the text it wrote in each skill
 *   and the tags the clone came with. It writes nothing else, and nothing through a link: no
 *   setting of git or of any other tool (a kit test holds install, refresh and uninstall to the
 *   kit's own folders). `installPlan` says what it will write, for the command line to show first.
 * - `refresh`: moves the cache to its channel's latest, so only committed and pushed kit content
 *   ever reaches a project, whole or not at all, one refresh at a time. It refuses a clone that is
 *   not marked as the cache (a development clone keeps its branch), one not at the cache's place,
 *   and one holding work of its own; a move a refresh could not finish, it puts right first.
 * - `rewriteSkills`: rewrites the entry skills the kit wrote whose text the kit changed, when they
 *   are still as it wrote them; the command line runs it after each refresh, from the kit the
 *   refresh moved to.
 * - `uninstall`: removes what the install made, as `uninstallPlan` showed it, or nothing: the entry
 *   skills it wrote, the cache (only the kit's, marked, holding no work of its own), the record, the
 *   folders it made when empty. His own profile, his edits, a skill the kit did not write, anything
 *   behind a link and a cache holding work of its own stay, named.
 *
 * Every git it runs is the cache's alone: the calling session's git variables never reach it, no
 * hook runs (the cache's own, nor one git's settings name), no optional lock is taken, no fsmonitor
 * daemon is started, and git's automatic upkeep is never left running (I4, I16).
 */

import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { closeSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replaceFile } from './files.mjs';

export const ENTRY_SKILL = 'harness-prepare';
/** The entry skills: each names the procedure it follows in the kit, and when to use it. */
export const ENTRY_SKILLS = {
  'harness-prepare': {
    procedure: 'prepare.md',
    description:
      'Prepare this project with agents-harness (the rules, the guard, the task runner, the checks and the project skills) after a short conversation with the developer on its settings and stack. Use it in a new or empty project folder, or to bring an existing project onto the kit.',
  },
  'harness-update': {
    procedure: 'update.md',
    description:
      "Update a project prepared with agents-harness to the kit's latest pushed version: show what changed, compose it in after the developer's review, run the checks. Use it when the kit has changed, or when the developer asks to update the project's rules.",
  },
};
const MARK_TEXT = 'agents-harness entry skill: written by `harness.mjs install`; rerun it to update.';
const SKILL_MARK = `<!-- ${MARK_TEXT} -->`;
/**
 * Codex's own word beside each of its entry skills, in the file Codex reads it from: the skill runs
 * only when called by name, never of an agent's own accord (I22). Claude Code's is in the skill's
 * frontmatter (`disable-model-invocation`).
 */
const POLICY_FILE = 'agents/openai.yaml';
export const policyText = (name) => `# ${MARK_TEXT}\n# Codex runs this skill only when it is called by name ($${name}), never of its own accord.\npolicy:\n  allow_implicit_invocation: false\n`;

/**
 * The kit's first commit, and its public copy's (Q14: the copy holds the kit's files and none of its
 * history, on a root of its own): a clone whose history holds either is the kit, or a fork of it (I3).
 */
export const KIT_FIRST_COMMIT = ['597f55f78c37fc17dd25db8111db29169ad13290', '4d96f57cad89325b0722497d1036d4716267843a'];
/** Does this history hold one of the kit's first commits (`first`, one or a list)? git's own words where it held none. */
function holdsKit(folder, ref, first) {
  let err = '';
  for (const commit of [first].flat()) {
    const r = git(folder, ['merge-base', '--is-ancestor', commit, ref]);
    if (r.status === 0) return { ok: true };
    err = r.err ?? err;
  }
  return { ok: false, err };
}
/** The oldest git the kit runs on: older git ignores the configured hooks its gates rely on (I2). */
export const NEED_GIT = [2, 54];
/** Which kit a cache follows: `main`, every pushed change (the default), or `release`, the latest release. */
export const CHANNELS = ['main', 'release'];
export const CHANNEL_WORDS = { main: 'every change pushed to main', release: 'releases only' };

/** Files the system writes in a folder of its own accord: never the cache's own work (I4, I17). */
const SYSTEM_FILES = new Set(['.DS_Store', 'Thumbs.db', 'desktop.ini', '.directory']);
/**
 * What a write of the kit's that stopped part way leaves beside its file: the whole file written
 * first under a name of its own (`files.mjs`, and the profile's in `profile.mjs`), or a lock set
 * aside to be read (by an earlier kit). The kit's, never his (I17, I18).
 */
const KIT_LEFTOVER = /^\..+\.[0-9a-f]{12}\.harness-new$|^harness-refresh\.lock\.\d+-[0-9a-f]{8}\.stale$|^profile\.md\.\d+-\d+\.new$/;
/** A file in one of the kit's folders that is no one's work: the system's, or the kit's leftover. */
const leftover = (name) => SYSTEM_FILES.has(name) || KIT_LEFTOVER.test(name);
const RECORD = 'install.json';
const REFRESH_LOCK = 'harness-refresh.lock';
/** The kit's uninstall as it stands alone: its files, and the folder in ~/.harness it is left in to finish a removal once the cache, and its command line with it, are gone (I20). */
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FINISHER_SOURCES = ['install.mjs', 'files.mjs', 'merge.mjs'];
/** The oldest Node the kit runs on, as `package.json`'s engines and `bin/harness.mjs` say it (a test holds the three equal): the kit's uninstall left in ~/.harness checks it too (I1). */
const NODE_NEED = 22;
const FINISH = 'finish';
const FINISHER_ENTRY = `#!/usr/bin/env node
// The kit's uninstall, left in ~/.harness to finish a removal that stopped half way once the kit's
// own command line went with its cache. It checks the Node it runs on first, in words any Node that
// runs ES modules reads, before anything of the kit loads; then it checks again what is the kit's,
// as the uninstall does, and removes that alone: run it with --yes, or in a terminal to be asked.
const NEED = ${NODE_NEED};
const found = process.versions.node;
const args = process.argv.slice(2);
// Its options only: one it does not know is named, and nothing is removed on a guess.
const unknown = args.filter(function (a) {
  return a !== '--yes' && a !== '--with-profile';
});
if (Number(found.split('.')[0]) < NEED) {
  console.error('The kit needs Node ' + NEED + ' or later; this is Node ' + found + '. Install a current Node (nodejs.org), then run it again.');
  process.exitCode = 1;
} else if (unknown.length) {
  console.error('Unknown option ' + unknown.map(function (a) { return '"' + a + '"'; }).join(', ') + ': this uninstall takes --yes and --with-profile. Nothing was removed.');
  process.exitCode = 2;
} else {
  Promise.all([import('node:path'), import('node:readline/promises'), import('node:url'), import('./install.mjs')])
    .then(function (loaded) {
      const path = loaded[0];
      const kit = loaded[3];
      const home = kit.homeAsNamed(path.resolve(path.dirname(loaded[2].fileURLToPath(import.meta.url)), '..', '..'));
      const rl = process.stdin.isTTY ? loaded[1].createInterface({ input: process.stdin, output: process.stdout }) : null;
      const ask = rl ? function (q) { return rl.question(q); } : null;
      return kit.uninstallCommand({ home: home, yes: args.includes('--yes'), withProfile: args.includes('--with-profile'), ask: ask }).finally(function () {
        if (rl) rl.close();
      });
    })
    .then(
      function (code) {
        process.exitCode = code;
      },
      function (stopped) {
        console.error(stopped && stopped.message ? stopped.message : String(stopped));
        process.exitCode = 1;
      },
    );
}
`;
/** The note a refresh leaves in the cache's git folder while it moves the checkout (I4). */
const MOVE = 'harness-move.json';
/** The code that runs a move, kept beside its note while the move may stop half way (I4). */
const SETTLE = 'harness-settle';
/** Where a refresh runs the kit it would move to, apart, before the cache moves (I4): the kit's own while it is there. */
const CHECK = 'harness-check';
/** How long a refresh's lock, or its gate, may be empty while it is written (I14). */
const WRITING_MS = 5000;
/** The name the kit gives, in the cache, the commit it last put the cache at: never taken for his work (I4, I17). */
const KIT_AT = 'refs/harness/at';
/** The only folders the install ever makes, as its record may name them (I18). */
const MAKES = new Set(['.claude', '.claude/skills', '.agents', '.agents/skills', ...Object.keys(ENTRY_SKILLS).flatMap((n) => [`.claude/skills/${n}`, `.agents/skills/${n}`, `.agents/skills/${n}/agents`])]);
/** The settings a clone gets of itself, or a fork's clone (git lowers their names); any other is the cache's own (I17). */
const CLONE_SETTINGS =
  /^(core\.(repositoryformatversion|filemode|bare|logallrefupdates|symlinks|ignorecase|precomposeunicode)|remote\.origin\.(url|fetch|promisor|partialclonefilter|tagopt|gh-resolved)|remote\.upstream\.(url|fetch|gh-resolved)|branch\.[^.]+\.(remote|merge|rebase)|extensions\.\w+|harness\.(cache|channel)|lfs\.repositoryformatversion)$/i;
/** git's variables that name another repository, index or object store: never passed on (I16); nor are the calling session's own settings (GIT_CONFIG_PARAMETERS and the like, below). */
const GIT_PLACES = ['GIT_CONFIG', 'GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_ALTERNATE_OBJECT_DIRECTORIES', 'GIT_COMMON_DIR', 'GIT_NAMESPACE', 'GIT_PREFIX', 'GIT_QUARANTINE_PATH', 'GIT_CEILING_DIRECTORIES', 'GIT_DISCOVERY_ACROSS_FILESYSTEM', 'GIT_REDIRECT_STDIN', 'GIT_REDIRECT_STDOUT', 'GIT_REDIRECT_STDERR'];
/** A hooks folder that can never be there, under the Node program's own file: no hook of the cache runs (I4). */
const NO_HOOKS = path.join(process.execPath, 'no-hooks');
/**
 * What every git the kit runs is told: no hooks folder, no fsmonitor daemon, no signature checked
 * (no gpg runs), none of git's automatic upkeep (nor any command his settings name for it), and,
 * should one come all the same, done before git returns, never left running (I4, I16); and paths
 * past Windows' limit read as any other (a deep home: there, git would not see its own files, I20).
 */
const QUIET = ['-c', `core.hooksPath=${NO_HOOKS}`, '-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', '-c', 'maintenance.auto=false', '-c', 'gc.auto=0', '-c', 'gc.autoDetach=false', '-c', 'maintenance.autoDetach=false', '-c', 'core.longpaths=true'];

const posix = (p) => p.replaceAll('\\', '/');
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const firstLine = (text) => String(text ?? '').split('\n').find((l) => l.trim())?.trim() ?? 'nothing';
/** A list said in a line: the first ten, then how many more. */
const some = (items) => (items.length > 10 ? `${items.slice(0, 10).join(', ')} and ${items.length - 10} more` : items.join(', '));
/**
 * The environment the kit's git runs in: the calling session's places for git dropped, no prompt,
 * no optional lock, git's words in English (the kit reads them so, whatever language the system
 * speaks), and no trace written, whether the calling session's or one his settings name (only
 * these variables turn the latter off; a `-c` does not).
 */
export const gitEnv = (env) => {
  const out = { ...env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C', LANGUAGE: 'C' };
  for (const key of Object.keys(out)) if (GIT_PLACES.includes(key.toUpperCase()) || /^GIT_(CONFIG_(PARAMETERS|COUNT|KEY_\d+|VALUE_\d+)|TRACE.*|REFLOG_ACTION)$/i.test(key)) delete out[key];
  Object.assign(out, { GIT_TRACE2: '0', GIT_TRACE2_EVENT: '0', GIT_TRACE2_PERF: '0' });
  return out;
};
/** One run of git, in the kit's environment, `extra` laid over it last. */
const spawnGit = (cwd, args, env, input, extra = {}) => {
  const r = spawnSync('git', [...QUIET, '-C', cwd, ...args], { encoding: 'utf8', env: { ...gitEnv(env), ...extra }, input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], timeout: 120000, windowsHide: true });
  return { status: r.status, out: (r.stdout ?? '').trim(), raw: r.stdout ?? '', err: (r.stderr ?? '').trim() || (r.error ? r.error.message : '') };
};
/**
 * The variables that switch off, for one run of git, every hook git's settings name for a folder
 * (`hook.<name>.command`, git 2.54 and later): git's own, so a name holding "=" is read whole, and
 * the only ones of their kind, the calling session's dropped (I4, I16).
 */
let hookNames = new Map();
/** A new step of the kit's: git's settings read again for their hooks. */
const freshHooks = () => {
  hookNames = new Map();
};
const hooksOff = (cwd, env) => {
  // Read once a step, for each folder and the settings git reads there; any git, however it only
  // reads, may write the index or a name, and so fire a hook (git diff refreshes the index).
  const key = [cwd, env.GIT_CONFIG_GLOBAL, env.GIT_CONFIG_SYSTEM, env.GIT_CONFIG_NOSYSTEM, env.HOME, env.USERPROFILE, env.XDG_CONFIG_HOME].join('\0');
  if (!hookNames.has(key)) hookNames.set(key, [...new Set(spawnGit(cwd, ['config', '--name-only', '--get-regexp', '^hook\\.'], env).out.split('\n').map((k) => /^hook\.(.+)\.[^.]+$/i.exec(k.trim())?.[1]).filter(Boolean))]);
  const names = hookNames.get(key);
  const extra = names.length ? { GIT_CONFIG_COUNT: String(names.length) } : {};
  names.forEach((name, i) => {
    extra[`GIT_CONFIG_KEY_${i}`] = `hook.${name}.enabled`;
    extra[`GIT_CONFIG_VALUE_${i}`] = 'false';
  });
  return extra;
};
/** git in a folder, every hook git's settings name switched off: `{ status, out, raw, err }` (`raw` as git wrote it), never a throw. `input` is its standard input. */
const git = (cwd, args, env = process.env, input) => spawnGit(cwd, args, env, input, hooksOff(cwd, env));
/** What git said it could not read, beside a success (a path too long for Windows, a folder it may not open), or null: what it listed then is not all there is (I4, I17). Its notes on line endings are not of that kind. */
const warning = (err) => String(err ?? '').split('\n').map((l) => l.trim()).find((l) => /^(warning|error):/i.test(l) && !/(CRLF|LF) will be replaced by/.test(l)) ?? null;
const real = (p) => {
  try {
    return realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
};
const same = (a, b) => (process.platform === 'win32' ? real(a).toLowerCase() === real(b).toLowerCase() : real(a) === real(b));
const inside = (p, folder) => {
  const a = process.platform === 'win32' ? real(p).toLowerCase() : real(p);
  const b = process.platform === 'win32' ? real(folder).toLowerCase() : real(folder);
  return a === b || a.startsWith(`${b}${path.sep}`);
};
/**
 * The home a file of the kit's lies in, named as the environment names it when that is the same
 * folder (I20): a home reached through a link or by a short name keeps that name, as every other
 * command of the kit takes it, so git's paths are never longer than theirs (on its real path, past
 * Windows' limit, git does not see its own files).
 */
export function homeAsNamed(located, given = os.homedir()) {
  return given && same(given, located) ? given : located;
}
/** A folder of its own: there, a directory, and not a link (a junction among them). */
const realFolder = (p) => {
  try {
    const s = lstatSync(p);
    return s.isDirectory() && !s.isSymbolicLink();
  } catch {
    return false;
  }
};

/** The machine's kit folder, and its cache: `~/.harness/kit`, where the update notice reads it. */
export const harnessFolder = (home = os.homedir()) => path.join(home, '.harness');
export const cacheFolder = (home = os.homedir()) => path.join(harnessFolder(home), 'kit');

/**
 * The first folder or file on the way from the home to a path (the home itself not counted) that
 * is a link, a junction among them, or null (I16). A path outside the home is its own answer.
 */
export function linkOnTheWay(home, target) {
  const rel = path.relative(home, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return target;
  let at = home;
  for (const part of rel.split(path.sep)) {
    at = path.join(at, part);
    let s;
    try {
      s = lstatSync(at);
    } catch {
      return null;
    }
    if (s.isSymbolicLink()) return at;
  }
  return null;
}

/**
 * The entry skills' files on a machine: each skill, for each agent's skills folder, and beside
 * Codex's its policy file, written before the skill, so the skill is never there without it (I22).
 */
function skillTargets(home) {
  const at = (name, agent, dir, file, kind) => ({ name, agent, kind, rel: `${dir}/skills/${name}/${file}`, dir: path.join(home, dir, 'skills'), file: path.join(home, dir, 'skills', name, ...file.split('/')) });
  return Object.keys(ENTRY_SKILLS).flatMap((name) => [at(name, 'Claude Code', '.claude', 'SKILL.md', 'skill'), at(name, 'Codex', '.agents', POLICY_FILE, 'policy'), at(name, 'Codex', '.agents', 'SKILL.md', 'skill')]);
}
/** What the kit writes at a target: the entry skill's text, or Codex's policy beside it. */
const textOf = (t, kitRoot) => (t.kind === 'policy' ? policyText(t.name) : entrySkill(kitRoot, t.name));

/**
 * An entry skill's text: where the kit is, and what to follow. The same for every agent. Its
 * frontmatter is YAML whatever the description holds (I6), and keeps it from Claude Code's agent:
 * it runs only when called by name (I22).
 */
export function entrySkill(kitRoot, name = ENTRY_SKILL) {
  return skillText(kitRoot, name, (v) => JSON.stringify(v), true);
}
/**
 * The entry skill's texts the kit wrote before, each still the kit's when unedited (I15, I22):
 * before its frontmatter was quoted, and before it kept the skill from the agent.
 */
const formerSkills = (kitRoot, name) => [skillText(kitRoot, name, (v) => v, false), skillText(kitRoot, name, (v) => JSON.stringify(v), false)];
function skillText(kitRoot, name, quote, onlyCalled) {
  const kit = posix(kitRoot);
  const { procedure, description } = ENTRY_SKILLS[name];
  return [
    '---',
    `name: ${quote(name)}`,
    `description: ${quote(description)}`,
    ...(onlyCalled ? ['disable-model-invocation: true'] : []),
    '---',
    '',
    SKILL_MARK,
    '',
    `# ${name}`,
    '',
    `The kit is at \`${kit}\`: the machine's read-only copy of its repository. Never edit it.`,
    '',
    `1. Refresh it: \`node "${kit}/mechanism/bin/harness.mjs" refresh\`. If it refuses, stop and tell`,
    '   the developer why.',
    `2. Follow \`${kit}/mechanism/${procedure}\` in this project, step by step. Its commands run as`,
    `   \`node "${kit}/mechanism/bin/harness.mjs" <command> .\` from this project's root.`,
    '',
  ].join('\n');
}

const isFile = (file) => {
  try {
    return lstatSync(file).isFile();
  } catch {
    return false;
  }
};
const writtenByKit = (file) => isFile(file) && readFileSync(file, 'utf8').includes(MARK_TEXT);
/** The kit's path an entry skill names. */
const kitNamed = (text) => /The kit is at `([^`]+)`/.exec(text)?.[1] ?? null;

/** One run of git, for the check: its output, or null when it is not found or fails. Only git is run (I2). */
function probe(command, args, env) {
  const r = spawnSync(command, args, { encoding: 'utf8', env: gitEnv(env), timeout: 15000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  return r.status === 0 ? `${r.stdout ?? ''}${r.stderr ?? ''}` : null;
}

/** Whether a program is on the PATH, found and never run: the GitHub CLI writes a file of its own the first time it runs (I2). */
export function onPath(name, env = process.env) {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  const dirs = String((key && env[key]) || '').split(path.delimiter).filter(Boolean);
  const ext = Object.keys(env).find((k) => k.toUpperCase() === 'PATHEXT');
  const exts = process.platform === 'win32' ? String((ext && env[ext]) || '.COM;.EXE;.BAT;.CMD').split(';').filter(Boolean) : [''];
  for (const dir of dirs)
    for (const e of exts) {
      try {
        if (statSync(path.join(dir, name + e.toLowerCase())).isFile()) return true;
      } catch {
        // Not here.
      }
    }
  return false;
}

/**
 * The tools the kit needs on a machine (I2): `problems` stop the install (git missing, or older
 * than 2.54); `notes` are reported and the install goes on, each with what needs the tool. Only
 * git is run; npm and the GitHub CLI are looked for on the PATH.
 */
export function tools({ env = process.env, run = probe, which = onPath } = {}) {
  const problems = [];
  const notes = [];
  const v = /git version (\d+)\.(\d+)(?:\.(\d+))?/.exec(run('git', ['--version'], env) ?? '');
  const need = NEED_GIT.join('.');
  if (!v) problems.push(`git is not found: the kit needs git ${need} or later on the PATH.`);
  else if (Number(v[1]) < NEED_GIT[0] || (Number(v[1]) === NEED_GIT[0] && Number(v[2]) < NEED_GIT[1]))
    problems.push(`git ${v.slice(1).filter(Boolean).join('.')} is older than ${need}: older git ignores the configured hooks the kit's gates rely on. Install git ${need} or later, then run the install again.`);
  if (!which('npm', env)) notes.push("npm is not found: the packs' setup installs a project's dev dependencies with it.");
  if (!which('gh', env)) notes.push('The GitHub CLI (gh) is not found: preparing a project creates its GitHub repository with it.');
  if (run('git', ['lfs', 'version'], env) === null) notes.push('git-lfs is not found: a project that keeps files in Git LFS needs it to push.');
  return { problems, notes };
}

/**
 * The changes a clone holds to files git tracks there, by path (a rename by its new path), each
 * with git's two letters for it in `entries`: `ok` false when git cannot read them, `warned` what
 * git said it could not read.
 */
function trackedChanges(kitRoot) {
  const r = git(kitRoot, ['status', '--porcelain', '-z', '--untracked-files=no']);
  if (r.status !== 0) return { ok: false, paths: [], entries: [], err: r.err };
  const raw = r.raw.split('\0');
  const entries = [];
  for (let i = 0; i < raw.length; i++) {
    if (raw[i].length < 4) continue;
    entries.push({ status: raw[i].slice(0, 2), path: raw[i].slice(3) });
    if (/^[RC]/.test(raw[i])) i++;
  }
  return { ok: true, paths: entries.map((e) => e.path), entries, warned: warning(r.err) };
}

/** The files git is told not to look at (skip-worktree, assume-unchanged): a change to them is hidden from it (I4, I17). */
function unwatched(kitRoot) {
  const r = git(kitRoot, ['ls-files', '-v', '-z']);
  if (r.status !== 0) return { ok: false, paths: [], err: r.err };
  return { ok: true, paths: r.raw.split('\0').filter((e) => /^(S |[a-z] )/.test(e)).map((e) => e.slice(2)) };
}

/**
 * The commits a clone holds that its origin does not, from every branch, tag and stash; with
 * `reflog`, also those its own git made (a commit, a merge, a rebase, a cherry-pick) that only a
 * reflog still holds. A reflog's moves (the clone, a checkout, a reset, a refresh) make no commit:
 * what they moved to is the origin's, a main pushed over since among it, and so is the commit the
 * kit last put the cache at, by its name for it, and so are the tags the clone came with
 * (`cameWith`, the record's), a release withdrawn since among them (I4, I17).
 */
function ownCommits(kitRoot, { reflog = false, cameWith = null } = {}) {
  const kits = git(kitRoot, ['rev-parse', '--verify', '--quiet', KIT_AT]).status === 0 ? [KIT_AT] : [];
  const named = Object.values(cameWith ?? {}).filter((o) => /^[0-9a-f]{40,64}$/.test(o));
  const there = named.length ? git(kitRoot, ['cat-file', '--batch-check=%(objectname)'], process.env, named.map((o) => `${o}\n`).join('')).out.split('\n').filter((l) => /^[0-9a-f]{40,64}$/.test(l)) : [];
  const theirs = there.map((o) => `^${o}\n`).join('');
  const r = git(kitRoot, ['rev-list', 'HEAD', '--all', '--stdin', '--not', '--remotes', ...kits], process.env, theirs);
  if (r.status !== 0) return { ok: false, commits: [], err: r.err };
  const commits = r.out.split('\n').filter(Boolean);
  if (!reflog) return { ok: true, commits };
  const heads = git(kitRoot, ['for-each-ref', '--format=%(refname)', 'refs/heads']).out.split('\n').filter(Boolean);
  const logs = git(kitRoot, ['log', '-g', '--format=%H%x00%gs', 'HEAD', ...heads, '--']);
  if (logs.status !== 0) return { ok: false, commits: [], err: logs.err };
  const made = new Set(
    logs.out
      .split('\n')
      .map((line) => line.split('\0'))
      .filter(([sha, subject]) => /^[0-9a-f]{40,64}$/.test(sha) && /^(commit|merge|rebase|cherry-pick|revert|am|pull)\b/i.test(subject ?? ''))
      .map(([sha]) => sha),
  );
  if (!made.size) return { ok: true, commits };
  const only = git(kitRoot, ['rev-list', '--stdin', '--not', '--remotes', ...kits], process.env, [...made].map((sha) => `${sha}\n`).join('') + theirs);
  if (only.status !== 0) return { ok: false, commits: [], err: only.err };
  return { ok: true, commits: [...new Set([...commits, ...only.out.split('\n').filter(Boolean)])] };
}

/** The hooks a clone's git folder holds, by name, each with its text's hash (I17). */
function hooksOf(folder) {
  const dir = path.join(folder, '.git', 'hooks');
  try {
    return Object.fromEntries(readdirSync(dir).filter((n) => isFile(path.join(dir, n))).map((n) => [n, sha256(readFileSync(path.join(dir, n)))]));
  } catch {
    return {};
  }
}

/**
 * A clone's own settings beyond those every clone has (`CLONE_SETTINGS`), each as `key=value`,
 * sorted, or null when git cannot list them: his git template's config gives every clone some (I17).
 */
function settingsOf(folder) {
  const r = git(folder, ['config', '--local', '--list', '-z']);
  if (r.status !== 0) return null;
  return [
    ...new Set(
      r.raw
        .split('\0')
        .filter(Boolean)
        .map((entry) => {
          const at = entry.indexOf('\n');
          return at < 0 ? [entry, ''] : [entry.slice(0, at), entry.slice(at + 1)];
        })
        .filter(([key]) => !CLONE_SETTINGS.test(key))
        .map(([key, value]) => `${key.toLowerCase()}=${value}`),
    ),
  ].sort();
}

/** A clone's tags by name, each with the object it names (`refs/tags`, or the origin's as the refresh fetched them), or null when git cannot list them. */
/**
 * The tags a cache came with, as the install's record names them and the clone still holds them, for
 * a cache at its place (`<home>/.harness/kit`); null for any other clone, or a record naming none
 * (I12, I17). Before a refresh has fetched the origin's names, the kit's release is read among these.
 */
export function cameWithTags(kitRoot) {
  if (path.basename(kitRoot) !== 'kit' || path.basename(path.dirname(kitRoot)) !== '.harness') return null;
  const record = readRecord(path.dirname(path.dirname(kitRoot)));
  return record.tags === null ? null : new Set(Object.keys(cameWithOf(record, tagsOf(kitRoot) ?? {})));
}
function tagsOf(kitRoot, prefix = 'refs/tags') {
  const r = git(kitRoot, ['for-each-ref', `--format=%(refname:strip=${prefix.split('/').length}) %(objectname)`, prefix]);
  return r.status === 0 ? Object.fromEntries(r.out.split('\n').filter(Boolean).map((line) => line.split(' '))) : null;
}

/** Is a folder a git clone of its own: this account's, its top level, and its git folder and the one it shares, all inside it? */
function cloneOfItsOwn(folder) {
  const top = git(folder, ['rev-parse', '--show-toplevel']);
  if (top.status !== 0 && /dubious ownership/i.test(top.err)) return { ok: false, why: 'owner' };
  if (top.status !== 0 || !same(top.out, folder)) return { ok: false, why: 'copy' };
  const own = path.join(folder, '.git');
  const dir = git(folder, ['rev-parse', '--absolute-git-dir']).out;
  const common = git(folder, ['rev-parse', '--path-format=absolute', '--git-common-dir']).out;
  if (!realFolder(own) || !dir || !common || !same(dir, own) || !same(common, own)) return { ok: false, why: 'worktree', at: common || dir };
  return { ok: true };
}

/** What lies inside a clone that git lists as nothing of its own, by path (I4, I17): the links in it (a junction among them), and the repositories inside it. */
function insideClone(folder) {
  const links = [];
  const nested = [];
  const walk = (dir, rel) => {
    let names;
    try {
      names = readdirSync(dir);
    } catch {
      return;
    }
    for (const name of names) {
      if (rel === '' && name === '.git') continue;
      const childRel = rel ? `${rel}/${name}` : name;
      let s;
      try {
        s = lstatSync(path.join(dir, name));
      } catch {
        continue;
      }
      if (s.isSymbolicLink()) links.push(childRel);
      else if (name === '.git') nested.push(rel);
      else if (s.isDirectory()) walk(path.join(dir, name), childRel);
    }
  };
  walk(folder, '');
  return { links, nested };
}

/** The links under a folder (a junction among them), by path from it: git would write through them. */
function linksUnder(dir) {
  const found = [];
  const walk = (at, rel) => {
    let names;
    try {
      names = readdirSync(at);
    } catch {
      return;
    }
    for (const name of names) {
      const childRel = rel ? `${rel}/${name}` : name;
      let s;
      try {
        s = lstatSync(path.join(at, name));
      } catch {
        continue;
      }
      if (s.isSymbolicLink()) found.push(childRel);
      else if (s.isDirectory()) walk(path.join(at, name), childRel);
    }
  };
  walk(dir, '');
  return found;
}

/** The line that makes the machine's kit clone, from a clone's origin when it names one. */
const cloneLine = (origin, home) => `git clone --origin origin ${origin || "<the kit's address on GitHub>"} "${posix(cacheFolder(home))}"`;
/** A clone's origin, a credential in an HTTPS address dropped (an SSH address keeps its user, which its line needs). */
const originOf = (kitRoot) => git(kitRoot, ['remote', 'get-url', 'origin']).out.replace(/^(https?:\/\/)[^@/]+@/i, '$1');

/** Is a file of a clone held open by a program that lets no one read it (git then takes it as changed)? Only Windows holds files so. */
function heldOpen(kitRoot, rel) {
  if (process.platform !== 'win32') return false;
  try {
    closeSync(openSync(path.join(kitRoot, ...rel.split('/')), 'r'));
    return false;
  } catch (error) {
    return ['EBUSY', 'EPERM', 'EACCES'].includes(error.code);
  }
}

/**
 * Why a folder cannot be the machine's cache by its place, or null (I3, I16): the kit's own clone
 * at `~/.harness/kit`, reached through no link, a clone of its own (its git folder inside it, this
 * account's), keeping its objects and every part of its git folder itself. The install and every
 * refresh check it.
 */
function placeProblem(kitRoot, home, env = process.env) {
  const folder = cacheFolder(home);
  const linked = linkOnTheWay(home, folder);
  if (linked) return `${posix(linked)} is a link: the kit's cache is a folder of this home's own, never reached through a link. Remove the link, then make the clone with: ${cloneLine(cloneOfItsOwn(kitRoot).ok ? originOf(kitRoot) : '', home)}`;
  if (!existsSync(folder) || !same(kitRoot, folder)) {
    const there = existsSync(folder)
      ? ` The machine's kit folder is there already: run the install from it: node "${posix(folder)}/mechanism/bin/harness.mjs" install`
      : ` Make it with: ${cloneLine(cloneOfItsOwn(kitRoot).ok ? originOf(kitRoot) : '', home)}`;
    const shell = process.platform === 'win32' && env.HOME && !same(env.HOME, home) ? ` This shell's HOME (${posix(env.HOME)}) is not the home Node and the agents use (${posix(home)}): the kit's folder is in the latter.` : '';
    return `${posix(kitRoot)} is not the machine's kit folder (${posix(folder)}): the kit's cache is its own clone there, apart from any clone the kit is worked on in.${there}${shell}`;
  }
  const own = cloneOfItsOwn(kitRoot);
  if (!own.ok && own.why === 'owner') return `git refuses ${posix(kitRoot)} as another account's (it says: dubious ownership): the kit's cache is a clone this account makes. Remove it, then make the clone with: ${cloneLine('', home)}`;
  if (!own.ok && own.why === 'copy') return `${posix(kitRoot)} is a copy without git: a copy cannot follow the kit's changes. Remove it, then make the clone with: ${cloneLine('', home)}`;
  if (!own.ok) return `${posix(kitRoot)} is a worktree, or its git folder lies elsewhere (${posix(own.at ?? '')}): the cache is a clone of its own. Remove it (for a worktree, git worktree remove), then make the clone with: ${cloneLine('', home)}`;
  const borrowed = path.join(kitRoot, '.git', 'objects', 'info', 'alternates');
  if (existsSync(borrowed)) return `${posix(kitRoot)} borrows the objects of another repository (${posix(borrowed)}): the cache keeps its own, so that removing that one never breaks it. Remove it, then make the clone with: ${cloneLine(originOf(kitRoot), home)}`;
  if (git(kitRoot, ['config', '--local', '--get', 'remote.origin.promisor']).out === 'true' || git(kitRoot, ['config', '--local', '--get', 'extensions.partialclone']).out)
    return `${posix(kitRoot)} is a partial clone: it fetches its objects as it needs them, so does not keep them itself. Remove it, then make the clone with: ${cloneLine(originOf(kitRoot), home)}`;
  const linkedGit = linksUnder(path.join(kitRoot, '.git'));
  if (linkedGit.length) return `${posix(path.join(kitRoot, '.git', ...linkedGit[0].split('/')))} is a link: the cache keeps its git folder in itself, never reached through a link, so that git writes nothing outside the kit's folders. Remove it, then make the clone with: ${cloneLine(originOf(kitRoot), home)}`;
  return null;
}

/**
 * Why a folder cannot be the machine's cache, or null (I3, I4, I16): at its place (`placeProblem`);
 * a full clone, its history holding the kit's first commit, with an origin and its main; no
 * refresh stopped half way in it; holding no work of its own.
 */
/**
 * The folder of a working clone on this machine (one with a checkout, such as his development
 * clone) that an origin names by its path or its file address, or null: a bare repository (a mirror)
 * and an address on a network are no working clone (I3).
 */
function workingClone(kitRoot, origin) {
  let at = null;
  if (/^file:\/\//i.test(origin)) {
    try {
      at = fileURLToPath(origin);
    } catch {
      return null;
    }
  } else if (/^[a-z]:[\\/]/i.test(origin) || !/^[a-z][a-z0-9+.-]*:\/\/|^[^/\\]+:/i.test(origin)) at = path.resolve(kitRoot, origin);
  if (!at || !existsSync(at)) return null;
  return git(at, ['rev-parse', '--is-bare-repository']).out === 'false' ? at : null;
}

function cacheProblem(kitRoot, home, firstCommit, env = process.env) {
  const place = placeProblem(kitRoot, home, env);
  if (place) return place;
  if (git(kitRoot, ['rev-parse', '--is-shallow-repository']).out === 'true')
    return `${posix(kitRoot)} is a shallow clone: the kit knows its versions by their history. Fetch the rest of it with: git -C "${posix(kitRoot)}" fetch --unshallow`;
  const origin = originOf(kitRoot);
  if (!origin) return `${posix(kitRoot)} has no origin: the refresh takes the kit's changes from it. Remove it, then make the clone with: ${cloneLine('', home)}`;
  const working = workingClone(kitRoot, origin);
  if (working)
    return `${posix(kitRoot)} is cloned from ${posix(working)}, a working clone on this machine: what is committed there and not pushed would reach your projects through it. Remove it, then make the clone from the kit's repository on GitHub: ${cloneLine('', home)}`;
  if (git(kitRoot, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main']).status !== 0)
    return `${posix(kitRoot)} has no origin/main: remove it, then make the clone with: ${cloneLine(origin, home)}`;
  if (!holdsKit(kitRoot, 'HEAD', firstCommit).ok)
    return `${posix(kitRoot)} is a clone of another repository (${origin}): its history does not hold the kit's first commit. Remove it, then make the clone with: ${cloneLine('', home)}`;
  if (readMove(kitRoot)) return `a refresh of the kit's cache stopped half way (${posix(moveNote(kitRoot))}): run node "${posix(kitRoot)}/mechanism/bin/harness.mjs" refresh, which puts it right first, then install again`;
  return workProblem(kitRoot, home);
}

/**
 * The cache's own work that stops the install and the refresh (I4): a changed tracked file, a file
 * git is told not to look at, a link inside it, a commit of its own, or git unable to say, or
 * saying it could not read all of it. A file a program holds open is named as such, never as his
 * change. The tags the clone came with are the origin's (the record names them).
 */
function workProblem(kitRoot, home) {
  const changed = trackedChanges(kitRoot);
  if (!changed.ok) return `git cannot read the kit's cache (${firstLine(changed.err)}): keep what matters in it elsewhere, then clone it again`;
  const busy = changed.paths.filter((rel) => heldOpen(kitRoot, rel));
  if (busy.length && busy.length === changed.paths.length) return `a program holds files of the kit's cache open (${some(busy)}), so git cannot read them: the cache stays as it was. Close it, then try again.`;
  if (changed.paths.length) return `the kit's cache holds changes to files the kit tracks (${some(changed.paths)}): it is read-only. Keep what matters elsewhere, then restore them (git -C "${posix(kitRoot)}" restore .) or clone it again`;
  if (changed.warned) return `the kit's cache holds what git cannot read (${changed.warned}): it may be work of its own. Keep what matters elsewhere, then clone it again`;
  const hidden = unwatched(kitRoot);
  if (hidden.ok && hidden.paths.length) return `the kit's cache holds files git is told not to look at (${some(hidden.paths)}): a change to them would be hidden. Keep what matters elsewhere, then clone it again`;
  const trees = git(kitRoot, ['worktree', 'list', '--porcelain']);
  if (trees.status !== 0) return `git cannot read the kit's cache (${firstLine(trees.err)}): keep what matters in it elsewhere, then clone it again`;
  const elsewhere = [...trees.out.matchAll(/^worktree (.+)$/gm)].map((m) => m[1]).filter((p) => !same(p, kitRoot));
  if (elsewhere.length) return `the kit's cache holds worktrees of its own (${some(elsewhere.map(posix))}): it is read-only. Keep what matters elsewhere, remove them (git worktree remove), then try again`;
  const { links } = insideClone(kitRoot);
  if (links.length) return `the kit's cache holds links of its own (${some(links)}): git would write through them, outside the kit. Keep what matters elsewhere, remove them, then try again`;
  const commits = ownCommits(kitRoot, { cameWith: cameWithOf(readRecord(home), tagsOf(kitRoot)) });
  if (!commits.ok) return `git cannot read the kit's cache (${firstLine(commits.err)}): keep what matters in it elsewhere, then clone it again`;
  if (commits.commits.length) return `the kit's cache holds commits of its own (${some(commits.commits.map((c) => c.slice(0, 7)))}): it is read-only. Keep them elsewhere if they matter, then clone it again`;
  return null;
}

/** Is this clone marked as the machine's cache? */
export const isCache = (kitRoot) => git(kitRoot, ['config', '--local', '--get', 'harness.cache']).out === 'true';

/** The channel a cache follows: `main` unless it is marked to follow the releases. */
export function channelOf(kitRoot) {
  const set = git(kitRoot, ['config', '--local', '--get', 'harness.channel']).out;
  return CHANNELS.includes(set) ? set : 'main';
}

/**
 * Everything the install checks before it shows, asks or writes (I2, I3, I7, I16): the tools, the
 * clone, and the entry skills' places. Throws, nothing written; returns the notes to report and
 * what is set: whether the clone is marked already, and its channel.
 */
export function preflight({ kitRoot, home = os.homedir(), env = process.env, firstCommit = KIT_FIRST_COMMIT, run = probe, which = onPath }) {
  freshHooks();
  const { problems, notes } = tools({ env, run, which });
  if (problems.length) throw new Error(`${problems.join('\n')}\nNothing was installed.`);
  const problem = cacheProblem(kitRoot, home, firstCommit, env);
  if (problem) throw new Error(`${problem}\nNothing was installed.`);
  for (const { file } of skillTargets(home)) {
    const linked = linkOnTheWay(home, file);
    if (linked) throw new Error(`${posix(linked)} is a link: the install writes the entry skills into this home's own folders, never through a link. Make it a folder of its own, or remove the link, then install again.\nNothing was installed.`);
    // A file where a folder of the entry skill goes: his, named, and nothing written (I7).
    for (let dir = path.dirname(file); inside(dir, home) && !same(dir, home); dir = path.dirname(dir)) {
      if (existsSync(dir) && !realFolder(dir)) throw new Error(`${posix(dir)} is a file, where the kit's entry skill goes: nothing was installed. Keep it elsewhere if it matters, remove it, then install again.`);
    }
    if (existsSync(file) && !isFile(file)) throw new Error(`${posix(file)} is a folder, not the kit's entry skill: nothing was installed.`);
    if (existsSync(file) && !writtenByKit(file)) throw new Error(`${posix(file)} exists and was not written by the kit: nothing was installed.`);
  }
  // A refresh, or another step that writes the entry skills, holding the cache: refused before
  // anything is asked or written, his profile among it (I8, I14).
  lockFor(kitRoot, 'the install', 'Nothing was installed.').release();
  const marked = isCache(kitRoot);
  return { notes, marked, channel: marked ? channelOf(kitRoot) : null };
}

/**
 * The install's record, never read through a link (I15, I17, I18, I20): the folders it made under
 * the home, only those it can make (null for an install made before the record, whose folders are
 * found by what they hold), the text it wrote in each entry skill, the tags the clone came with
 * (null when not known), and the removals of the cache under way, each by its name, the identity
 * of the folder set aside, and, once its checkout is gone, that of its git folder, which is going.
 */
function readRecord(home) {
  const empty = { made: null, skills: {}, tags: null, removing: [], hooks: null, settings: null, finish: null };
  const file = path.join(harnessFolder(home), RECORD);
  if (linkOnTheWay(home, file)) return empty;
  let r;
  try {
    r = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return empty;
  }
  if (!r || typeof r !== 'object' || Array.isArray(r)) return empty;
  const skills = r.skills && typeof r.skills === 'object' ? Object.fromEntries(Object.entries(r.skills).filter(([k, v]) => typeof v === 'string' && skillTargets(home).some((t) => t.rel === k))) : {};
  const tags = r.tags && typeof r.tags === 'object' && !Array.isArray(r.tags) ? Object.fromEntries(Object.entries(r.tags).filter(([, v]) => typeof v === 'string' && /^[0-9a-f]{40,64}$/.test(v))) : null;
  // A removal whose folder is no longer there (he took it away himself, or the process ended before
  // the cache was set aside) has nothing left to finish (I20).
  const there = (name) => {
    try {
      lstatSync(path.join(harnessFolder(home), name));
      return true;
    } catch {
      return false;
    }
  };
  const removing = [];
  for (const e of Array.isArray(r.removing) ? r.removing : [r.removing]) {
    const entry = typeof e === 'string' ? { name: e, id: null } : e && typeof e === 'object' ? { name: e.name, id: typeof e.id === 'string' ? e.id : null, ...(typeof e.git === 'string' ? { git: e.git } : {}) } : null;
    if (entry && typeof entry.name === 'string' && /^kit\.removing-\d+$/.test(entry.name) && !removing.some((x) => x.name === entry.name) && there(entry.name)) removing.push(entry);
  }
  const hashes = (value, names) => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).filter(([k, v]) => typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) && (!names || names.includes(k)))) : null);
  const settings = Array.isArray(r.settings) ? r.settings.filter((s) => typeof s === 'string') : null;
  return { made: Array.isArray(r.made) ? r.made.filter((p) => MAKES.has(p)) : null, skills, tags, removing, hooks: hashes(r.hooks), settings, finish: hashes(r.finish, [...FINISHER_SOURCES, 'uninstall.mjs']) };
}
const writeRecord = (home, record) => {
  const file = path.join(harnessFolder(home), RECORD);
  const linked = linkOnTheWay(home, file);
  if (linked) throw new Error(`${posix(linked)} is a link: the kit writes its record through none`);
  // A record that does not know the folders the install made (one before the record) stays so (I18).
  const body = { ...(record.made === null ? {} : { made: [...new Set(record.made)].sort() }), skills: record.skills, ...(record.tags ? { tags: record.tags } : {}), ...(record.removing.length ? { removing: record.removing } : {}), ...(record.hooks ? { hooks: record.hooks } : {}), ...(record.settings ? { settings: record.settings } : {}), ...(record.finish && Object.keys(record.finish).length ? { finish: record.finish } : {}) };
  replaceFile(file, Buffer.from(`${JSON.stringify(body, null, 2)}\n`, 'utf8'), path.dirname(file));
};
/**
 * Is an entry skill as the kit wrote it (I7, I15, I17)? The kit's text as it stands, for the cache
 * at its own place, is the kit's whatever the record says (a run that stopped after writing a skill
 * and before its record). Else by the record's word when it holds one for that skill; else (an
 * install before the record, or a record not read through a link) when it is a text the kit wrote
 * before (`formerSkills`): one naming another kit (a clone of his) is his edit. Codex's policy beside
 * a skill names no kit: the kit's when it is the kit's text, or by the record's word (I22).
 */
const asWritten = (record, t, now, home) => {
  if (t.kind === 'policy') return now === policyText(t.name) || (record.skills[t.rel] !== undefined && record.skills[t.rel] === sha256(now));
  const kit = kitNamed(now);
  const ours = kit !== null && same(kit, cacheFolder(home));
  if (ours && now === entrySkill(kit, t.name)) return true;
  if (record.skills[t.rel] !== undefined) return record.skills[t.rel] === sha256(now);
  return ours && formerSkills(kit, t.name).includes(now);
};

/**
 * The tags the clone came with, as it holds them still (I17): the record's. A clone the record knows
 * no tags of (an install before it) has none proven yet: its tags are his until a refresh sees the
 * kit's GitHub hold them, and records them. A name the record gives that the clone does not hold as
 * named excuses nothing.
 */
function cameWithOf(record, local) {
  const named = record.tags ?? {};
  return Object.fromEntries(Object.entries(named).filter(([name, object]) => local?.[name] === object));
}

/**
 * The folders an install made before its record existed, found by what they hold (I18): an entry
 * skill's folder holding its skill as the kit wrote it and nothing else; the agent's skills folder
 * holding such folders alone; the agent's folder holding that alone.
 */
function legacyMade(home) {
  const holds = (dir, ok) => {
    try {
      const names = readdirSync(dir);
      return names.length > 0 && names.every(ok);
    } catch {
      return false;
    }
  };
  const out = [];
  for (const agent of ['.claude', '.agents']) {
    const skills = path.join(home, agent, 'skills');
    if (linkOnTheWay(home, skills)) continue;
    // Codex's skill may hold its policy too, in a folder of its own: written by a refresh since (I22).
    const policy = (n) => agent === '.agents' && realFolder(path.join(skills, n, 'agents')) && holds(path.join(skills, n, 'agents'), (g) => g === 'openai.yaml' && writtenByKit(path.join(skills, n, 'agents', g)));
    const own = Object.keys(ENTRY_SKILLS).filter((n) => realFolder(path.join(skills, n)) && holds(path.join(skills, n), (f) => (f === 'SKILL.md' && writtenByKit(path.join(skills, n, f))) || (f === 'agents' && policy(n))));
    out.push(...own.flatMap((n) => [`${agent}/skills/${n}`, ...(policy(n) ? [`${agent}/skills/${n}/agents`] : [])]));
    if (own.length && holds(skills, (n) => own.includes(n))) {
      out.push(`${agent}/skills`);
      if (holds(path.join(home, agent), (n) => n === 'skills')) out.push(agent);
    }
  }
  return out;
}

/** Notes for an agent whose own folder its variable moves: its skills may be read elsewhere (I9). */
function movedFolders(env, home) {
  const out = [];
  if (env.CLAUDE_CONFIG_DIR) out.push(`CLAUDE_CONFIG_DIR is set (${posix(env.CLAUDE_CONFIG_DIR)}): Claude Code may read its skills from there, not from ${posix(path.join(home, '.claude', 'skills'))}, where the install wrote them.`);
  if (env.CODEX_HOME) out.push(`CODEX_HOME is set (${posix(env.CODEX_HOME)}): Codex may read its skills from there, not from ${posix(path.join(home, '.agents', 'skills'))}, where the install wrote them.`);
  return out;
}

/**
 * What the install will write, each with why, for the command line to show before anything is
 * written (I8, I10): the record, each entry skill (one he edited since the kit wrote it is left as
 * it is: I7), and the cache's marks.
 */
export function installPlan({ kitRoot, home = os.homedir(), channel }) {
  freshHooks();
  const record = readRecord(home);
  const writes = [{ path: posix(path.join(harnessFolder(home), RECORD)), why: "the install's record: the folders it made, the text it wrote in each entry skill and the tags the clone came with, so that the refresh and the uninstall know them" }];
  for (const t of skillTargets(home)) {
    const text = textOf(t, kitRoot);
    const now = isFile(t.file) ? readFileSync(t.file, 'utf8') : null;
    const edited = now !== null && now !== text && !asWritten(record, t, now, home);
    const calls = t.agent === 'Codex' ? '$harness-prepare and $harness-update' : '/harness-prepare and /harness-update';
    const why = t.kind === 'policy' ? `Codex's word beside its entry skill, so that Codex runs $${t.name} only when called by name, never of its own accord` : `${t.agent}'s entry skill, so that ${calls} reach the kit, run only when called by name`;
    writes.push({ path: posix(t.file), why: `${why}${edited ? "; edited since the kit wrote it, left as it is (remove it, and the install writes the kit's text)" : ''}`, edited, target: t });
  }
  writes.push({ path: `${posix(kitRoot)} (its git config, and ${KIT_AT})`, why: `marks it as the machine's kit cache, following ${CHANNEL_WORDS[channel]}, so that the refresh knows it, and names the commit it is at, so that what the kit put there is never taken for work of his` });
  return { writes, folders: [...new Set(skillTargets(home).map((t) => `${t.agent}: ${posix(t.dir)}`))] };
}

/**
 * Installs the kit on this machine: the install's record, the entry skills (but one he edited)
 * and the clone marked as the cache with its channel, after `preflight` (given as `checked`, or
 * run here). Returns `{ written: [{ path, why }], notes, folders }`. A write that fails stops it,
 * naming what it wrote; run again, it finishes (I11).
 */
export function install({ kitRoot, home = os.homedir(), env = process.env, channel, firstCommit = KIT_FIRST_COMMIT, run = probe, which = onPath, checked = null }) {
  freshHooks();
  if (!CHANNELS.includes(channel)) throw new Error(`the channel is ${CHANNELS.join(' or ')}, not "${channel}"`);
  // Checked again just before anything is written, when it was checked before the question: the
  // cache may hold work of his made while the install waited on its answer (I4, I8).
  const fresh = preflight({ kitRoot, home, env, firstCommit, run, which });
  const { notes, marked } = checked ? { ...fresh, notes: checked.notes } : fresh;
  const plan = installPlan({ kitRoot, home, channel });
  const targets = skillTargets(home);
  // The record first: the folders the install is about to make, beside those it made before (an
  // install before the record: found by what they hold), and, at its first install, the tags the
  // clone came with: a tag made since is his (I17, I18).
  const record = readRecord(home);
  if (record.made === null) record.made = legacyMade(home);
  for (const { file } of targets) for (let dir = path.dirname(file); dir !== home && !existsSync(dir); dir = path.dirname(dir)) record.made.push(posix(path.relative(home, dir)));
  record.made = record.made.filter((p) => MAKES.has(p));
  if (!marked) {
    record.tags = tagsOf(kitRoot) ?? {};
    record.hooks = hooksOf(kitRoot);
    record.settings = settingsOf(kitRoot);
  } else recordCameWith(kitRoot, record);
  // One writer of the entry skills at a time: the install takes the cache's lock, as the refresh,
  // the entry skills' rewrite and the uninstall do (I14, I22).
  const lock = lockFor(kitRoot, 'the install', 'The entry skills, the record and the marks wait for it.');
  const written = [];
  let at = path.join(harnessFolder(home), RECORD);
  try {
    writeRecord(home, record);
    written.push(plan.writes[0]);
    for (const w of plan.writes.slice(1, -1)) {
      if (w.edited) continue;
      at = w.target.file;
      const text = textOf(w.target, kitRoot);
      mkdirSync(path.dirname(w.target.file), { recursive: true });
      replaceFile(w.target.file, Buffer.from(text, 'utf8'), path.dirname(w.target.file));
      record.skills[w.target.rel] = sha256(text);
      writeRecord(home, record);
      written.push(w);
    }
    at = path.join(kitRoot, '.git', 'config');
    for (const [key, value] of [['harness.cache', 'true'], ['harness.channel', channel]]) {
      const r = git(kitRoot, ['config', '--local', key, value], env);
      if (r.status !== 0) throw new Error(r.err);
    }
    // The commit it is at, which holds no work of his (checked first), named the kit's.
    const named = git(kitRoot, ['update-ref', '-m', 'harness install', KIT_AT, 'HEAD'], env);
    if (named.status !== 0) throw new Error(named.err);
    written.push(plan.writes.at(-1));
  } catch (error) {
    const done = written.length ? written.map((w) => `\n- ${w.path}`).join('') : ' nothing';
    throw new Error(`The install stopped at ${posix(at)}: ${error.message}\nWritten before it stopped:${done}\nRun the install again: it finishes it.`);
  } finally {
    lock.release();
  }
  return { written, notes: [...notes, ...movedFolders(env, home)], folders: plan.folders };
}

/**
 * The cache's lock, for a step that writes or removes the entry skills (I14, I22): one at a time, a
 * refresh among them, so Codex's skill is never left without its policy; refused, by name, while
 * another holds it a moment longer.
 */
function lockFor(kitRoot, what, after, wait = 2000) {
  try {
    return refreshLock(path.join(kitRoot, '.git', REFRESH_LOCK), { wait });
  } catch (error) {
    if (error.code) throw error;
    throw new Error(`a refresh of the kit is running, or another of its steps that writes the entry skills: run ${what} again once it has finished. ${after} The lock: ${error.message}`);
  }
}

/**
 * A cache an earlier install marked, its record knowing none of the hooks or settings it came with:
 * those git's template gives every clone, as the template holds them now (its sample hooks, the
 * settings in its config), are what it came with, recorded so, and a git whose samples change after
 * never makes them read as his; any other hook or setting stays his (I17). Returns whether the
 * record changed.
 */
function recordCameWith(kitRoot, record) {
  let changed = false;
  if (record.hooks === null) {
    const template = templateHooks(kitRoot);
    record.hooks = Object.fromEntries(Object.entries(hooksOf(kitRoot)).filter(([n, h]) => template.has(n) && sha256(template.get(n)) === h));
    changed = true;
  }
  if (record.settings === null) {
    const template = templateSettings(kitRoot);
    const now = settingsOf(kitRoot);
    if (now) {
      record.settings = now.filter((s) => template.has(s));
      changed = true;
    }
  }
  return changed;
}

/** What git says when it cannot do its part, sorted (I14): the network, a lock another git process holds, a full disk, access, or else git's own words. */
const NETWORK = /could not resolve host(name)?|failed to connect|connection (timed out|refused|reset|was reset|was aborted|closed by remote)|network is unreachable|no route to host|operation timed out|timed out|could not resolve proxy|etimedout/i;
const LOCKED = /cannot lock ref|unable to create '[^']*\.lock'|\.lock': file exists|another git process/i;
const DISK = /no space left on device|disk (is )?full|quota exceeded/i;
const ACCESS = /permission denied \(publickey|authentication failed|repository not found|requested url returned error: 40[134]|does not appear to be a git repository|could not read username|access denied/i;
const lockNamed = (said) => /'([^']+\.lock)'/.exec(said)?.[1] ?? null;
function reachProblem(kitRoot, said) {
  const where = originOf(kitRoot);
  if (NETWORK.test(said)) return `The kit's repository (${where}) cannot be reached: no network, or GitHub is down. The cache stays as it was; refresh again once the network is back.`;
  if (LOCKED.test(said)) {
    const lock = lockNamed(said);
    return `another git process holds the cache${lock ? ` (${posix(lock)})` : ''}: the cache stays as it was. Refresh again in a moment; if it says this again, a git process that stopped left the lock behind: close the other sessions, then remove ${lock ? posix(lock) : 'it'}.`;
  }
  if (DISK.test(said)) return 'the disk is full: the cache stays as it was. Make room, then refresh again.';
  if (ACCESS.test(said)) return `The kit's repository (${where}) refused the cache, or cannot be found there: no access with this machine's git login, or the address moved. The cache stays as it was. git said: ${firstLine(said)}`;
  return `git could not fetch the kit from ${where}: ${firstLine(said)}. The cache stays as it was.`;
}

/** A git step tried again a moment later while another git process holds a lock it needs (I14). */
function lockedRetry(step) {
  for (let attempt = 1; ; attempt++) {
    const r = step();
    if (r.status === 0 || !LOCKED.test(r.err) || NETWORK.test(r.err) || attempt === 3) return r;
    pause(1000 * attempt);
  }
}

const moveNote = (kitRoot) => path.join(kitRoot, '.git', MOVE);
const settleCopy = (kitRoot) => path.join(kitRoot, '.git', SETTLE);
/**
 * Keeps the code that runs a move in the cache's git folder before the move starts (I4): a move that
 * stops with the kit's own files part old, part new leaves code the command line cannot load, which
 * then puts the move right with this copy first (`settleFirst`). It goes with the move's note.
 */
function keepSettle(kitRoot) {
  const dir = settleCopy(kitRoot);
  try {
    mkdirSync(dir, { recursive: true });
    for (const name of FINISHER_SOURCES) replaceFile(path.join(dir, name), readFileSync(path.join(HERE, name)), dir);
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw new Error(`the kit cannot keep the code that moves its cache in ${posix(dir)} (${firstLine(error.message)}). The cache stays as it was.`);
  }
}
/** A move done, or put right: its note gone, then the code kept for it. */
function moveDone(kitRoot) {
  rmSync(moveNote(kitRoot), { force: true });
  rmSync(settleCopy(kitRoot), { recursive: true, force: true });
}
/** The note of a move under way in the cache (I4): `{ from, to }`, `{ bad: true }` when it cannot be read, or null when there is none. */
function readMove(kitRoot) {
  const file = moveNote(kitRoot);
  if (!existsSync(file)) return null;
  try {
    const m = JSON.parse(readFileSync(file, 'utf8'));
    return /^[0-9a-f]{40,64}$/.test(m?.from) && /^[0-9a-f]{40,64}$/.test(m?.to) ? { from: m.from, to: m.to } : { bad: true };
  } catch {
    return { bad: true };
  }
}

/**
 * Puts the cache back at the commit a move started from (I4): HEAD and the index first, then each
 * file the move wrote (as the commit it went to holds it), from the index, and the files it added,
 * removed with the folders they leave empty. A file as neither commit holds it is his and stays,
 * for the work check to name. Never writes a file a program holds; `{ ok, err, his }`, `his` the
 * files staged as neither commit holds them: then nothing is put back.
 */
function putBack(kitRoot, { from, to }) {
  // The index as the move left it: each entry as one of the two commits holds it. One as neither is
  // his, staged since the move stopped: nothing is put back over it (I4).
  const staged = (commit) => {
    const r = git(kitRoot, ['diff', '--cached', '--name-only', '-z', '--no-renames', commit, '--']);
    return r.status === 0 ? r.raw.split('\0').filter(Boolean) : null;
  };
  const fromStaged = staged(from);
  const toStaged = staged(to);
  if (!fromStaged || !toStaged) return { ok: false, err: 'git cannot compare the index with the commits of the move' };
  const later = new Set(toStaged);
  const stagedHis = fromStaged.filter((rel) => later.has(rel));
  if (stagedHis.length) return { ok: false, his: stagedHis, kind: 'staged', err: '' };
  const reset = lockedRetry(() => git(kitRoot, ['reset', '-q', '--mixed', from]));
  if (reset.status !== 0) return { ok: false, err: reset.err };
  const differ = (commit) => {
    const r = git(kitRoot, ['diff', '--name-only', '-z', '--no-renames', '--no-ext-diff', commit, '--']);
    return r.status === 0 ? r.raw.split('\0').filter(Boolean) : null;
  };
  const fromSide = differ(from);
  const toSide = differ(to);
  if (!fromSide || !toSide) return { ok: false, err: 'git cannot compare the cache with the commits of the move' };
  const toDiffers = new Set(toSide);
  // A file the move was writing when it stopped (a crash, Ctrl+C: git takes the old file away, then
  // writes the new one) is gone, empty, or the start of one of the two commits' texts: the move's
  // own, put back with the rest; any other file as neither commit holds it is his (I4).
  const ours = fromSide.filter((rel) => !toDiffers.has(rel) || cutShort(kitRoot, rel, [from, to]));
  // The files the move added, as the commit it went to holds them: the move's own.
  const added = git(kitRoot, ['diff', '--name-only', '-z', '--no-renames', '--diff-filter=A', from, to]).raw.split('\0').filter(Boolean);
  const stray = git(kitRoot, ['ls-files', '--others', '-z']).raw.split('\0').filter(Boolean);
  const strayNames = new Set(stray);
  const present = added.filter((rel) => strayNames.has(rel));
  const made = new Set();
  if (present.length) {
    const blobs = new Map(git(kitRoot, ['ls-tree', '-r', '-z', to]).raw.split('\0').filter(Boolean).map((e) => [e.slice(e.indexOf('\t') + 1), e.split(/\s/)[2]]));
    const hashed = git(kitRoot, ['hash-object', '--stdin-paths'], process.env, present.map((rel) => `${rel}\n`).join('')).out.split('\n');
    present.forEach((rel, i) => {
      if ((hashed[i] && hashed[i] === blobs.get(rel)) || cutShort(kitRoot, rel, [to])) made.add(rel);
    });
  }
  // A folder the move made where the commit it started from has a file, holding files of his: git
  // would remove them putting the file back; his, so nothing is put back (I4).
  const inFolders = ours.filter((rel) => realFolder(path.join(kitRoot, ...rel.split('/')))).flatMap((rel) => stray.filter((f) => f.startsWith(`${rel}/`) && !made.has(f)));
  // A file where the commit it started from has a folder (the move turned one into a file): git
  // would remove it putting the folder back. The move's own goes first, below; one of his is his,
  // so nothing is put back (I4).
  const where = [...new Set(ours.flatMap((rel) => rel.split('/').slice(0, -1).map((_, i, parts) => parts.slice(0, i + 1).join('/'))))];
  const inTheWay = where.filter((rel) => isFile(path.join(kitRoot, ...rel.split('/'))) && !made.has(rel));
  if (inFolders.length || inTheWay.length) return { ok: false, his: [...inFolders, ...inTheWay], kind: 'files', err: '' };
  // The files the move added go first, so a folder the move turned into a file comes back whole.
  for (const rel of made) {
    const file = path.join(kitRoot, ...rel.split('/'));
    rmSync(file, { force: true });
    for (let dir = path.dirname(file); inside(dir, kitRoot) && !same(dir, kitRoot); dir = path.dirname(dir)) {
      try {
        rmdirSync(dir);
      } catch {
        break;
      }
    }
  }
  if (ours.length) {
    const r = lockedRetry(() => git(kitRoot, ['--literal-pathspecs', 'checkout', '-q', '--pathspec-from-file=-', '--pathspec-file-nul'], process.env, ours.join('\0')));
    if (r.status !== 0) return { ok: false, err: r.err };
  }
  return { ok: true };
}

/**
 * Is a file of the cache one git was writing, as one of these commits holds it, when its move
 * stopped (I4): gone, empty, or the start of that text as git writes it out (its line endings and
 * filters applied)?
 */
function cutShort(kitRoot, rel, commits) {
  let now;
  try {
    now = readFileSync(path.join(kitRoot, ...rel.split('/')));
  } catch (error) {
    return error.code === 'ENOENT';
  }
  if (!now.length) return true;
  return commits.some((commit) => {
    const r = spawnSync('git', [...QUIET, '-C', kitRoot, 'cat-file', '--filters', `${commit}:${rel}`], { env: { ...gitEnv(process.env), ...hooksOff(kitRoot, process.env) }, maxBuffer: 1 << 30, timeout: 120000, windowsHide: true });
    return r.status === 0 && Buffer.isBuffer(r.stdout) && now.length < r.stdout.length && r.stdout.subarray(0, now.length).equals(now);
  });
}

/** Work of his in the cache after a refresh stopped half way (changes staged, files where the move changed its folders): never put back over (I4). */
const afterStopProblem = (back) =>
  back.kind === 'files'
    ? `the kit's cache holds files of his where a refresh that stopped half way changed its folders (${some(back.his)}): nothing is put back over them. Keep what matters elsewhere and remove them, then refresh again`
    : `the kit's cache holds changes staged after a refresh stopped half way (${some(back.his)}): it is read-only, so nothing is put back over them. Keep what matters elsewhere, then clone it again`;

/**
 * Moves the cache's checkout to a commit, whole (I4): its note written first, so a move stopped
 * half way is put right by the next refresh. git may leave a file it could not replace (a program
 * holds it open) and still say it succeeded, so the result is checked; one not whole is put back to
 * the commit it was at, and what stopped it is named. A file of his that git ignores is never
 * overwritten.
 */
function moveTo(kitRoot, ref, from) {
  const target = git(kitRoot, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).out;
  if (!target) throw new Error(`git cannot find ${ref} in the kit's cache. The cache stays as it was.`);
  if (target === from) {
    // There already: HEAD detached at it, so no branch the refresh moves takes HEAD with it (I12);
    // a HEAD git cannot set (a program holds it) stops the refresh, the cache as it was.
    if (git(kitRoot, ['symbolic-ref', '-q', 'HEAD']).status === 0) {
      const detached = lockedRetry(() => git(kitRoot, ['update-ref', '--no-deref', '-m', 'harness refresh', 'HEAD', target]));
      if (detached.status !== 0) throw new Error(`git could not set the cache's HEAD at ${target.slice(0, 7)} (${firstLine(detached.err)}): a program may hold ${posix(path.join(kitRoot, '.git', 'HEAD'))}. The cache stays as it was; close what holds it, then refresh again.`);
    }
    git(kitRoot, ['update-ref', '-m', 'harness refresh', KIT_AT, target]);
    return;
  }
  keepSettle(kitRoot);
  replaceFile(moveNote(kitRoot), Buffer.from(`${JSON.stringify({ from, to: target })}\n`, 'utf8'), path.dirname(moveNote(kitRoot)));
  const checkout = () => lockedRetry(() => git(kitRoot, ['checkout', '-q', '--no-overwrite-ignore', '--detach', target]));
  let r = checkout();
  // Only what the system wrote in the way (a .DS_Store in a folder the kit turns into a file): no
  // one's work, so taken away, and the move made again; git refused it before it moved anything (I4).
  const way = r.status !== 0 && /working tree files would be (overwritten|removed)|would lose untracked files in them/.test(r.err) ? [...r.err.matchAll(/^\t(.+)$/gm)].map((m) => m[1].trim()) : [];
  // What git does not track there, ignored or not: the system's alone, or someone's work.
  const untracked = (rel) => [...git(kitRoot, ['ls-files', '-z', '--others', '--', rel]).raw.split('\0'), ...git(kitRoot, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--', rel]).raw.split('\0')].filter(Boolean);
  const strays = [...new Set(way.flatMap(untracked))];
  if (way.length && strays.length && strays.every((rel) => SYSTEM_FILES.has(path.posix.basename(rel)))) {
    try {
      for (const rel of strays) rmSync(path.join(kitRoot, ...rel.split('/')), { force: true });
      r = checkout();
    } catch {
      // Named below, as git said it.
    }
  }
  const head = git(kitRoot, ['rev-parse', 'HEAD']).out;
  const changed = trackedChanges(kitRoot);
  if (r.status === 0 && head === target && changed.ok && !changed.paths.length && !/^error:/m.test(r.err)) {
    moveDone(kitRoot);
    git(kitRoot, ['update-ref', '-m', 'harness refresh', KIT_AT, target]);
    return;
  }
  const moved = head !== from || !changed.ok || changed.paths.length > 0;
  const inTheWay = r.status !== 0 && /working tree files would be (overwritten|removed)|would lose untracked files in them/.test(r.err) ? [...r.err.matchAll(/^\t(.+)$/gm)].map((m) => m[1].trim()) : [];
  const held = [...new Set([...[...r.err.matchAll(/unable to (?:unlink old|create file|write file) '([^']+)'/g)].map((m) => m[1]), ...(changed.ok ? changed.paths : []), ...(inTheWay.length ? [] : [...r.err.matchAll(/^\t(.+)$/gm)].map((m) => m[1].trim()))])];
  // A checkout git refused before it moved anything leaves nothing to put back: a file of his in
  // the way stays as it is (I4).
  const back = inTheWay.length && !moved ? { ok: true } : putBack(kitRoot, { from, to: target });
  if (back.his) throw new Error(afterStopProblem(back));
  if (back.ok) moveDone(kitRoot);
  else if (moved) {
    const lock = lockNamed(back.err) ?? lockNamed(r.err);
    throw new Error(
      `git could not move the cache whole, nor put it back yet: ${lock ? `another git process or a program holds a lock of it (${posix(lock)})` : firstLine(back.err)}. The cache is partly moved: once that is let go (if no git process runs, remove ${lock ? posix(lock) : 'the lock'}), refresh again: the next refresh puts it right before anything else.`,
    );
  }
  if (inTheWay.length) throw new Error(`git cannot move the cache: files there that git does not track, ignored or not, would be overwritten (${some(inTheWay)}). Keep what matters elsewhere, remove them, then refresh again. The cache is put back as it was.`);
  // A lock git left when it was stopped is named with its cure, whatever git's exit says (I4).
  if (LOCKED.test(r.err)) throw new Error(reachProblem(kitRoot, r.err));
  const again = trackedChanges(kitRoot);
  const whole = back.ok && git(kitRoot, ['rev-parse', 'HEAD']).out === from && again.ok && !again.paths.length;
  const where = whole ? 'The cache is put back as it was' : `The cache could not be put back whole: close what holds the files, then run git -C "${posix(kitRoot)}" checkout -f --detach ${from.slice(0, 12)}`;
  throw new Error(`git could not move every file of the cache${held.length ? ` (${some(held)}: a program may hold it open)` : `: ${firstLine(r.err)}`}. ${where}; close what holds them, then refresh again.`);
}

/**
 * Runs the kit at a commit apart, before the cache moves to it (I4): its files, as the commit holds
 * them, written in the cache's git folder, and its command line asked for its help there, on this
 * Node. Returns null when it runs, else `{ said }`, what stopped it, or `{ held }`, the folder in
 * which a program holds what a check that stopped left. What a check that stopped left there goes
 * first, and what this one writes goes after it.
 */
function runsApart(kitRoot, commit) {
  const dir = path.join(kitRoot, '.git', CHECK);
  const clear = () => {
    try {
      rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Named below, where it is in the way.
    }
  };
  clear();
  if (existsSync(dir)) return { held: dir };
  try {
    const listed = git(kitRoot, ['ls-tree', '-r', '-z', '--full-tree', commit]);
    if (listed.status !== 0) return { said: firstLine(listed.err) };
    const files = listed.raw
      .split('\0')
      .filter(Boolean)
      .map((entry) => {
        const tab = entry.indexOf('\t');
        const [mode, type, object] = entry.slice(0, tab).split(' ');
        return { mode, type, object, rel: entry.slice(tab + 1) };
      })
      .filter((f) => f.type === 'blob' && f.mode !== '120000');
    // The files' text as the commit holds it, read by one git, written apart.
    const read = spawnSync('git', [...QUIET, '-C', kitRoot, 'cat-file', '--batch'], { env: { ...gitEnv(process.env), ...hooksOff(kitRoot, process.env) }, input: files.map((f) => `${f.object}\n`).join(''), maxBuffer: 1 << 30, timeout: 120000, windowsHide: true });
    if (read.status !== 0 || !Buffer.isBuffer(read.stdout)) return { said: firstLine(String(read.stderr || read.error?.message || 'git cannot read the commit')) };
    let at = 0;
    for (const f of files) {
      const eol = read.stdout.indexOf(0x0a, at);
      const header = eol < 0 ? '' : read.stdout.toString('latin1', at, eol);
      const size = /^[0-9a-f]+ blob (\d+)$/.exec(header)?.[1];
      if (size === undefined) return { said: `git cannot read ${f.rel} of the commit` };
      const file = path.join(dir, ...f.rel.split('/'));
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, read.stdout.subarray(eol + 1, eol + 1 + Number(size)));
      at = eol + 1 + Number(size) + 1;
    }
    const runs = spawnSync(process.execPath, [path.join(dir, 'mechanism', 'bin', 'harness.mjs'), '--help'], { cwd: dir, encoding: 'utf8', timeout: 120000, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    if (runs.status === 0) return null;
    return { said: String(runs.stderr ?? '').split('\n').map((l) => l.trim()).find((l) => /Error|needs Node/.test(l)) ?? firstLine(runs.stderr || runs.error?.message || `it stopped with ${runs.status ?? runs.signal}`) };
  } finally {
    clear();
  }
}

/** A move a refresh could not finish, put right before anything else (I4): the note kept, and the refresh stopped, while git cannot yet. */
function settle(kitRoot, half) {
  if (half.bad) throw new Error(`a refresh of the kit's cache stopped half way, and its note (${posix(moveNote(kitRoot))}) cannot be read: keep what matters in the cache elsewhere, then clone it again`);
  const back = putBack(kitRoot, half);
  if (back.his) throw new Error(afterStopProblem(back));
  if (!back.ok) {
    const lock = lockNamed(back.err);
    throw new Error(`the kit's cache is partly moved by a refresh that stopped half way, and git cannot put it right yet (${lock ? `another git process or a program holds a lock of it: ${posix(lock)}` : firstLine(back.err)}). Once that is let go (if no git process runs, remove ${lock ? posix(lock) : 'the lock'}), refresh again: it puts it right before anything else.`);
  }
  moveDone(kitRoot);
}

/**
 * A refresh stopped half way, put right before the kit's command line loads its own code, which the
 * stopped move may have left part old, part new (I4): run from the copy the move kept, by
 * `bin/harness.mjs` when that code cannot load, with the refresh's own checks first and its lock.
 * Returns whether there was a move to put right.
 */
export function settleFirst(kitRoot, { env = process.env, home = os.homedir() } = {}) {
  freshHooks();
  const root = path.resolve(kitRoot);
  if (!readMove(root) || !isCache(root)) return false;
  const place = placeProblem(root, home, env);
  if (place) throw new Error(`${place}\nThe cache stays as it was.`);
  const lock = refreshLock(path.join(root, '.git', REFRESH_LOCK));
  try {
    const half = readMove(root);
    if (half) settle(root, half);
  } finally {
    lock.release();
  }
  return true;
}

const alive = (pid) => {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === 'EPERM';
  }
};
/** When this process started, in ms since the epoch: its lock names it, so that its process number, once another's, is known so (I14). */
const SELF_START = Math.round(Date.now() - process.uptime() * 1000);
/**
 * Where PowerShell would keep files of its own (its startup profile, under the home's own AppData
 * whatever its variables say; its module cache; its temporary files): under a file, so that it can
 * make none of them, and writes nothing outside the kit's folders while it answers (I16).
 */
const NOWHERE = path.join(process.execPath, 'nowhere');
const POWERSHELL_ENV = { USERPROFILE: NOWHERE, LOCALAPPDATA: NOWHERE, APPDATA: NOWHERE, TEMP: NOWHERE, TMP: NOWHERE, PSModuleAnalysisCachePath: path.join(NOWHERE, 'cache') };
/** When a process started (ms since the epoch), as the system tells it, or null when it cannot say. */
function startOf(pid) {
  try {
    if (process.platform === 'linux') {
      const stat = readFileSync(`/proc/${pid}/stat`, 'utf8');
      const ticks = Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
      const boot = Number(/^btime (\d+)$/m.exec(readFileSync('/proc/stat', 'utf8'))?.[1]);
      return Number.isFinite(ticks) && boot ? boot * 1000 + ticks * 10 : null;
    }
    const r =
      process.platform === 'win32'
        ? spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid}).StartTime.ToUniversalTime().ToString('o')`], { encoding: 'utf8', timeout: 15000, windowsHide: true, env: { ...process.env, ...POWERSHELL_ENV } })
        : spawnSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', timeout: 15000, env: { ...process.env, LC_ALL: 'C', LC_TIME: 'C', LANG: 'C' } });
    const at = Date.parse((r.stdout ?? '').trim());
    return Number.isFinite(at) ? at : null;
  } catch {
    return null;
  }
}
/**
 * Is a lock's process the one that took it (I14): alive, and started when the lock says, within a
 * few seconds, where the system can say. However long it runs, a live refresh keeps its lock; one
 * whose process number another process took since is gone.
 */
function holds(pid, started) {
  if (!alive(pid)) return false;
  if (!Number.isFinite(started)) return true;
  const at = startOf(pid);
  return at === null || Math.abs(at - started) < 5000;
}

/**
 * The gate beside the refresh's lock (I14): one process at a time removes that lock, to clear a
 * stopped refresh's or to let go of its own, so a lock is removed only as it was read, and a live
 * one never. Each process comes to the gate with a ticket of its own, a file named by its process,
 * when that started and a mark of its own, which no other process can take; it writes its ticket
 * first, then passes only when no other live process holds one, so of two at once neither passes,
 * and each comes again a moment later. A stopped process's ticket is cleared by its own name; a
 * live one's is never touched. Returns its release, or null while another process holds the gate.
 */
function gate(file) {
  const dir = path.dirname(file);
  const prefix = `${path.basename(file)}.gate.`;
  const mine = `${prefix}${process.pid}-${SELF_START}-${randomBytes(8).toString('hex')}`;
  writeFileSync(path.join(dir, mine), '', { flag: 'wx' });
  let others = null;
  try {
    others = readdirSync(dir).filter((n) => n.startsWith(prefix) && n !== mine);
  } catch {
    // Not read: another may be at the gate.
  }
  const standing =
    others === null ||
    others.filter((n) => {
      const m = GATE_TICKET.exec(n.slice(prefix.length));
      if (!m) return false;
      if (holds(Number(m[1]), Number(m[2]))) return true;
      rmSync(path.join(dir, n), { force: true });
      return false;
    }).length > 0;
  if (standing) {
    rmSync(path.join(dir, mine), { force: true });
    return null;
  }
  return () => rmSync(path.join(dir, mine), { force: true });
}
/** A ticket at the gate, after the lock's name and `.gate.`: its process, when that started, its mark. */
const GATE_TICKET = /^(\d+)-(\d+)-[0-9a-f]{16}$/;

/**
 * Clears a lock a stopped refresh left, as it was read (`seen`), and only that (I14): through the
 * gate, so no other process removes or takes the lock meanwhile; one another refresh took since is
 * left as it is. Returns whether the stopped one is gone.
 */
export function breakStale(file, seen) {
  const open = gate(file);
  if (!open) return false;
  try {
    let now;
    try {
      now = readFileSync(file, 'utf8');
    } catch {
      return false;
    }
    if (now !== seen) return false;
    rmSync(file, { force: true });
    return true;
  } finally {
    open();
  }
}

/**
 * The kit's own lock on the cache while a refresh runs (I14): written whole or not at all (`wx`),
 * holding its process, when that started, and a mark of its own. A lock is another refresh's while
 * its process lives, however long it runs, or while it is being written (empty, a moment); one
 * whose process is gone, or whose process number another process took since, is a stopped
 * refresh's, cleared through the gate as it was read. Returns `{ touch, release }`: the refresh touches its
 * lock before each long step, and stops there when another took it; it lets go of its own only.
 */
export function refreshLock(file, { wait = 60000 } = {}) {
  const mine = `${process.pid} ${SELF_START} ${randomBytes(8).toString('hex')}\n`;
  const ours = () => {
    try {
      return readFileSync(file, 'utf8') === mine;
    } catch {
      return false;
    }
  };
  const until = Date.now() + wait;
  for (;;) {
    try {
      writeFileSync(file, mine, { flag: 'wx' });
      return {
        touch: () => {
          if (!ours()) throw new Error(`another refresh took the kit's lock (${posix(file)}) while this one ran: this one stops here, before its next step.`);
          utimesSync(file, new Date(), new Date());
        },
        release: () => {
          for (let tries = 0; tries < 50; tries++) {
            const open = gate(file);
            if (open) {
              try {
                if (ours()) rmSync(file, { force: true });
              } finally {
                open();
              }
              return;
            }
            // Two at the gate at once both step back: each comes again after a moment of its own.
            pause(50 + Math.floor(Math.random() * 100));
          }
          // The gate stays held: the lock is left, a stopped refresh's once this process is gone.
        },
      };
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
    }
    let seen;
    let age;
    try {
      seen = readFileSync(file, 'utf8');
      age = Date.now() - statSync(file).mtimeMs;
    } catch {
      continue;
    }
    const [pidText, startText] = seen.trim().split(/\s+/);
    const pid = Number(pidText);
    const running = seen.trim() === '' ? age < WRITING_MS : holds(pid, Number(startText));
    if (!running && breakStale(file, seen)) continue;
    if (Date.now() >= until)
      throw new Error(
        running
          ? `another refresh of the kit is running (${seen.trim() ? `process ${pid}` : 'just starting'}; its lock: ${posix(file)}): the cache stays as it was. Try again once it has finished; if no refresh runs, remove that file.`
          : `a lock a stopped refresh left (${posix(file)}) cannot be cleared: the cache stays as it was. Remove that file, then refresh again.`,
      );
    pause(100 + Math.floor(Math.random() * 200));
  }
}

/**
 * Why a clone at the kit's own folder reads as unmarked, when its place gives a reason (git refusing
 * it as another account's hides its marks): that reason, or null (I3).
 */
export function unmarkedReason(kitRoot, home = os.homedir(), env = process.env) {
  return existsSync(cacheFolder(home)) && same(kitRoot, cacheFolder(home)) ? placeProblem(kitRoot, home, env) : null;
}

/** Moves the machine's cache to its channel's latest, one refresh at a time. Returns `{ from, to, channel, version }`. */
export function refresh(kitRoot, { env = process.env, wait = 60000, home = os.homedir(), firstCommit = KIT_FIRST_COMMIT } = {}) {
  freshHooks();
  if (!isCache(kitRoot)) {
    const reason = unmarkedReason(kitRoot, home, env);
    throw new Error(reason ? `${reason}\nThe cache stays as it was.` : `${posix(kitRoot)} is not the machine's kit cache (a development clone keeps its branch); run install from the cache clone`);
  }
  // Its place first, before anything is written there: a cache moved elsewhere and linked back is not the kit's to touch (I3, I16).
  const place = placeProblem(kitRoot, home, env);
  if (place) throw new Error(`${place}\nThe cache stays as it was.`);
  // An origin that is a working clone on this machine: what is not pushed would reach his projects (I3).
  const working = workingClone(kitRoot, originOf(kitRoot));
  if (working)
    throw new Error(
      `the kit's cache takes its changes from ${posix(working)}, a working clone on this machine: what is committed there and not pushed would reach your projects through it. The cache stays as it was. Set its address back to the kit's repository on GitHub: git -C "${posix(kitRoot)}" remote set-url origin <the kit's address on GitHub>`,
    );
  const lock = refreshLock(path.join(kitRoot, '.git', REFRESH_LOCK), { wait });
  try {
    const half = readMove(kitRoot);
    if (half) settle(kitRoot, half);
    const problem = workProblem(kitRoot, home);
    if (problem) throw new Error(problem.replace(/^the kit's cache/, 'the kit cache'));
    const from = git(kitRoot, ['rev-parse', 'HEAD']).out;
    const channel = channelOf(kitRoot);
    // The origin's main and its tags, the tags among the origin's own names: a release withdrawn
    // there goes from them (I12), and no tag of the cache's own is written or removed.
    const before = git(kitRoot, ['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main']).out;
    const tagsBefore = tagsOf(kitRoot, 'refs/remotes/origin/tags') ?? {};
    // A branch named "tags" the clone came with stands where the origin's tags go: the origin's own
    // name, set aside, so that its tags can be fetched.
    if (git(kitRoot, ['show-ref', '--verify', '--quiet', 'refs/remotes/origin/tags']).status === 0) git(kitRoot, ['update-ref', '-d', 'refs/remotes/origin/tags']);
    lock.touch();
    // A transfer stalled a minute stops git by itself (HTTPS), leaving no process of it behind.
    const fetched = lockedRetry(() => git(kitRoot, ['-c', 'http.lowSpeedLimit=1', '-c', 'http.lowSpeedTime=60', 'fetch', '-q', '--no-auto-maintenance', '--no-tags', '--prune', 'origin', '+refs/heads/main:refs/remotes/origin/main', '+refs/tags/*:refs/remotes/origin/tags/*'], env));
    if (fetched.status !== 0) throw new Error(reachProblem(kitRoot, fetched.err));
    lock.touch();
    let version = null;
    let ref = 'refs/remotes/origin/main';
    if (channel === 'release') {
      version = latestRelease(Object.keys(tagsOf(kitRoot, 'refs/remotes/origin/tags') ?? {}));
      if (!version) throw new Error('the kit has no release yet: this cache follows releases only (install --channel main follows every pushed change)');
      ref = `refs/remotes/origin/tags/${version}`;
    }
    // What it moves to is the kit's history still: an address moved, or taken by someone else, is
    // refused before anything moves or runs, the origin's main as it was (I3).
    const target = git(kitRoot, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]).out;
    if (!target || !holdsKit(kitRoot, target, firstCommit).ok) {
      if (before) git(kitRoot, ['update-ref', '-m', 'harness refresh: put back', 'refs/remotes/origin/main', before]);
      const tagsNow = tagsOf(kitRoot, 'refs/remotes/origin/tags') ?? {};
      for (const name of new Set([...Object.keys(tagsNow), ...Object.keys(tagsBefore)])) {
        if (tagsNow[name] === tagsBefore[name]) continue;
        if (tagsBefore[name]) git(kitRoot, ['update-ref', `refs/remotes/origin/tags/${name}`, tagsBefore[name]]);
        else git(kitRoot, ['update-ref', '-d', `refs/remotes/origin/tags/${name}`]);
      }
      throw new Error(`the kit's repository (${originOf(kitRoot)}) does not hold the kit's history now: its ${version ?? 'main'} does not hold the kit's first commit. The cache stays as it was. If the kit moved, set its address with: git -C "${posix(kitRoot)}" remote set-url origin <the kit's address>`);
    }
    // A clone the record knows no tags of (an install before it): those it holds as the kit's GitHub
    // holds them now (its history checked above) are the origin's, recorded so; any other is his (I17).
    const record = readRecord(home);
    if (!linkOnTheWay(home, path.join(harnessFolder(home), RECORD))) {
      let changed = false;
      if (record.tags === null) {
        const local = tagsOf(kitRoot) ?? {};
        const theirs = tagsOf(kitRoot, 'refs/remotes/origin/tags') ?? {};
        record.tags = Object.fromEntries(Object.entries(local).filter(([name, object]) => theirs[name] === object));
        changed = true;
      }
      // Its hooks and settings likewise, for a cache an earlier install marked and none since (I17).
      if (recordCameWith(kitRoot, record)) changed = true;
      if (changed) writeRecord(home, record);
    }
    // The kit it would move to runs here, on this Node, before anything moves: a change pushed that
    // does not load, or needs a newer Node, is never moved to, not even part way, so a refresh that
    // stops meanwhile leaves the cache where it was, and the fix pushed after it is taken (I4).
    if (target !== from) {
      const apart = runsApart(kitRoot, target);
      lock.touch();
      if (apart?.held) throw new Error(`a program holds files of ${posix(apart.held)}, where the refresh runs the kit it would move to first: close it, then refresh again. The cache stays as it was.`);
      if (apart) throw new Error(`the kit at ${target.slice(0, 7)} cannot run here (${apart.said}): the cache stays as it was, at ${from.slice(0, 7)}. Refresh again once a fix is pushed.`);
    }
    moveTo(kitRoot, ref, from);
    // The clone's own main follows its origin's, so a main pushed over never reads as his work (I17);
    // never under a HEAD that stands on it (I12).
    if (git(kitRoot, ['symbolic-ref', '-q', 'HEAD']).status !== 0 && git(kitRoot, ['rev-parse', '--verify', '--quiet', 'refs/heads/main']).status === 0) git(kitRoot, ['update-ref', '-m', 'harness refresh', 'refs/heads/main', 'refs/remotes/origin/main']);
    return { from, to: git(kitRoot, ['rev-parse', 'HEAD']).out, channel, version };
  } finally {
    lock.release();
  }
}

/**
 * Rewrites the entry skills the kit wrote whose text this kit has changed, when they are still as
 * the kit wrote them, and only those (I15): one he edited is left and named, one he removed is not
 * put back, one the kit did not write is never touched, nothing through a link, and only from the
 * cache at its place. Returns `{ rewritten, left }`.
 */
export function rewriteSkills({ kitRoot, home = os.homedir() }) {
  freshHooks();
  const place = placeProblem(kitRoot, home);
  if (place) throw new Error(`${place}\nThe entry skills stay as they are.`);
  // One writer of the entry skills at a time (I14, I22).
  const lock = lockFor(kitRoot, 'skills', 'The entry skills stay as they are.', 60000);
  try {
    return rewriteHeld(kitRoot, home);
  } finally {
    lock.release();
  }
}
/** The entry skills' rewrite itself, the cache's lock held (I15). */
function rewriteHeld(kitRoot, home) {
  const record = readRecord(home);
  const rewritten = [];
  const left = [];
  let repaired = false;
  for (const t of skillTargets(home)) {
    if (!writtenByKit(t.file)) {
      // Codex's policy beside an entry skill of the kit's, which the kit never wrote there (a machine
      // installed before it): written now, so the skill runs only on his call. One he removed since
      // the kit wrote it is not put back, and nothing is written over a file of his (I22).
      const folder = path.dirname(t.file);
      if (t.kind !== 'policy' || existsSync(t.file) || record.skills[t.rel] !== undefined || !writtenByKit(path.join(path.dirname(folder), 'SKILL.md'))) continue;
      if (linkOnTheWay(home, t.file)) {
        left.push({ path: posix(t.file), why: 'it lies under a link, which the kit never writes through' });
        continue;
      }
      if (existsSync(folder) && !realFolder(folder)) continue;
      const made = !existsSync(folder);
      const text = policyText(t.name);
      mkdirSync(folder, { recursive: true });
      replaceFile(t.file, Buffer.from(text, 'utf8'), folder);
      record.skills[t.rel] = sha256(text);
      if (made && record.made !== null) record.made.push(posix(path.relative(home, folder)));
      rewritten.push(posix(t.file));
      continue;
    }
    if (linkOnTheWay(home, t.file)) {
      left.push({ path: posix(t.file), why: 'it lies under a link, which the kit never writes through' });
      continue;
    }
    const now = readFileSync(t.file, 'utf8');
    const text = textOf(t, kitRoot);
    if (now === text) {
      // The kit's text already, its record naming another or none (a run stopped before its record):
      // put right, so one he removes after is never put back (I15, I22).
      if (record.skills[t.rel] !== sha256(text)) {
        record.skills[t.rel] = sha256(text);
        repaired = true;
      }
      continue;
    }
    if (!asWritten(record, t, now, home)) {
      left.push({ path: posix(t.file), why: "edited since the kit wrote it, left as it is (remove it, and the install writes the kit's text)" });
      continue;
    }
    replaceFile(t.file, Buffer.from(text, 'utf8'), path.dirname(t.file));
    record.skills[t.rel] = sha256(text);
    rewritten.push(posix(t.file));
  }
  if (rewritten.length || repaired) writeRecord(home, record);
  return { rewritten, left };
}

/** The latest release among tag names (`vMAJOR.MINOR.PATCH` only), by version, or null. */
export function latestRelease(tags) {
  const parsed = tags
    .map((t) => t.trim())
    .map((t) => ({ t, v: /^v(\d+)\.(\d+)\.(\d+)$/.exec(t)?.slice(1).map(Number) }))
    .filter((x) => x.v);
  parsed.sort((a, b) => b.v[0] - a.v[0] || b.v[1] - a.v[1] || b.v[2] - a.v[2]);
  return parsed[0]?.t ?? null;
}

/** The entry skills this machine holds, for a report. */
export function installed(home = os.homedir()) {
  return skillTargets(home).map(({ file }) => ({ file: posix(file), present: existsSync(file) }));
}

/** The folders git's template comes from (his `init.templateDir`, or git's own): what it puts in every clone is not the cache's own work (I17). */
function templateDirs(folder) {
  return [process.env.GIT_TEMPLATE_DIR, git(folder, ['config', '--get', 'init.templateDir']).out, path.resolve(git(folder, ['--exec-path']).out, '..', '..', 'share', 'git-core', 'templates')].filter(Boolean).map((dir) => dir.replace(/^~(?=[\\/])/, os.homedir()));
}
/** The settings git's template gives every clone, each as `key=value` as `settingsOf` reads a clone's: not the cache's own work (I17). */
function templateSettings(folder) {
  const found = new Set();
  for (const dir of templateDirs(folder)) {
    const file = path.join(dir, 'config');
    if (!isFile(file)) continue;
    const r = git(folder, ['config', '--file', file, '--list', '-z']);
    if (r.status !== 0) continue;
    for (const entry of r.raw.split('\0').filter(Boolean)) {
      const at = entry.indexOf('\n');
      found.add(at < 0 ? `${entry.toLowerCase()}=` : `${entry.slice(0, at).toLowerCase()}=${entry.slice(at + 1)}`);
    }
  }
  return found;
}
/** The hooks git's template puts in every clone: not the cache's own work (I17). */
function templateHooks(folder) {
  const hooks = new Map();
  for (const dir of templateDirs(folder)) {
    const at = path.join(dir, 'hooks');
    try {
      for (const name of readdirSync(at)) if (!hooks.has(name) && isFile(path.join(at, name))) hooks.set(name, readFileSync(path.join(at, name)));
    } catch {
      // No template there.
    }
  }
  return hooks;
}

/**
 * Whether the uninstall may remove the cache (or, with `aside`, what a removal of it that stopped
 * half way left), and why not (I17): only the kit's cache, marked by the install, a clone of its own
 * reached through no link, no refresh stopped half way in it, holding no work of its own, git able
 * to read all of it without a warning. A cache kept stays marked, so a later uninstall removes it
 * once the cause is gone. Returns `{ remove, why }`.
 */
function cacheVerdict(folder, home, firstCommit, record, { aside = false } = {}) {
  const linked = linkOnTheWay(home, folder);
  if (linked) return { remove: false, why: `it lies under a link (${posix(linked)}): the uninstall never removes through one` };
  const own = cloneOfItsOwn(folder);
  if (!own.ok) return { remove: false, why: own.why === 'copy' ? 'it is not a git clone' : own.why === 'owner' ? "git refuses it as another account's" : `it is a worktree, or its git folder lies elsewhere (${posix(own.at ?? '')})` };
  if (!isCache(folder)) return { remove: false, why: "it is not marked as the machine's kit cache: the install did not make it the cache" };
  const history = holdsKit(folder, 'HEAD', firstCommit);
  // git's own words, when it said any: an answer it could not give is named as such (I17).
  if (!history.ok) return { remove: false, why: `its history does not hold the kit's first commit: it is not the kit's${history.err ? ` (git: ${firstLine(history.err)})` : ''}` };
  if (readMove(folder)) return { remove: false, why: `a refresh stopped half way in it: refresh again, which puts it right first (node "${posix(folder)}/mechanism/bin/harness.mjs" refresh), then uninstall` };
  const work = [];
  const fail = [];
  const changed = trackedChanges(folder);
  if (!changed.ok) fail.push(changed.err);
  else {
    // Set aside and removed in part, the files the removal took are gone from it: not his changes.
    const paths = changed.entries.filter((e) => !(aside && e.status === ' D')).map((e) => e.path);
    if (paths.length) {
      const busy = paths.filter((rel) => heldOpen(folder, rel));
      if (busy.length === paths.length) return { remove: false, why: `a program holds files of it open (${some(busy)}): kept for now; run the uninstall again once it is closed` };
      work.push(`changes to files it tracks: ${some(paths)}`);
    }
    if (changed.warned) fail.push(changed.warned);
  }
  const hidden = unwatched(folder);
  if (!hidden.ok) fail.push(hidden.err);
  else if (hidden.paths.length) work.push(`files git is told not to look at: ${some(hidden.paths)}`);
  const others = git(folder, ['ls-files', '--others', '-z']);
  if (others.status !== 0) fail.push(others.err);
  else {
    if (warning(others.err)) fail.push(warning(others.err));
    const files = others.raw.split('\0').filter((p) => p && !SYSTEM_FILES.has(path.posix.basename(p.replace(/\/$/, ''))));
    if (files.length) work.push(`files git does not track: ${some(files)}`);
  }
  const { links, nested } = insideClone(folder);
  if (links.length) work.push(`links of its own: ${some(links)}`);
  const gitLinks = linksUnder(path.join(folder, '.git'));
  if (gitLinks.length) work.push(`links in its git folder: ${some(gitLinks)}`);
  // His files in its git folder: what git does not make there (at its top, in its info folder,
  // among its objects, in its reflogs, in the old remotes and branches folders, in the LFS store),
  // and an exclude list of his own (not his template's). A part that is not there holds nothing;
  // one that cannot be read keeps the cache.
  const strange = [];
  const gitPart = (rel) => path.join(folder, '.git', ...rel.split('/').filter(Boolean));
  const entries = (rel) => {
    try {
      return readdirSync(gitPart(rel), { withFileTypes: true });
    } catch (error) {
      if (error.code !== 'ENOENT') fail.push(`git's folder in it cannot be read (.git/${rel}: ${error.code})`);
      return [];
    }
  };
  const filesUnder = (rel) => entries(rel).flatMap((e) => (e.isDirectory() ? filesUnder(`${rel}/${e.name}`) : SYSTEM_FILES.has(e.name) ? [] : [`${rel}/${e.name}`]));
  const notSystem = (n) => !SYSTEM_FILES.has(n);
  strange.push(...entries('').map((e) => e.name).filter(hisInGitFolder));
  strange.push(...entries('info').map((e) => e.name).filter((n) => notSystem(n) && !['exclude', 'refs', 'packs'].includes(n)).map((n) => `info/${n}`));
  strange.push(...entries('objects').map((e) => e.name).filter((n) => notSystem(n) && !/^[0-9a-f]{2}$/.test(n) && n !== 'pack' && n !== 'info').map((n) => `objects/${n}`));
  strange.push(...entries('objects/info').map((e) => e.name).filter((n) => notSystem(n) && !['alternates', 'packs', 'commit-graph', 'commit-graphs', 'http-alternates'].includes(n)).map((n) => `objects/info/${n}`));
  const counted = git(folder, ['count-objects', '-v']);
  if (counted.status !== 0) fail.push(counted.err);
  else strange.push(...[...counted.err.matchAll(/garbage found: \.git\/(\S+)/g)].map((m) => m[1]));
  for (const rel of filesUnder('logs')) {
    try {
      if (readFileSync(gitPart(rel), 'utf8').split('\n').some((l) => l.trim() && !/^[0-9a-f]{40,64} [0-9a-f]{40,64} /.test(l))) strange.push(rel);
    } catch (error) {
      fail.push(`git's folder in it cannot be read (.git/${rel}: ${error.code})`);
    }
  }
  strange.push(...filesUnder('branches'), ...filesUnder('remotes'));
  strange.push(...filesUnder('lfs').filter((rel) => !/^lfs\/objects\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{64}$/.test(rel) && !rel.startsWith('lfs/tmp/')));
  if (strange.length) work.push(`files in its git folder that git does not make: ${some(strange)}`);
  try {
    const exclude = readFileSync(gitPart('info/exclude'), 'utf8');
    const fromTemplate = templateDirs(folder).some((dir) => {
      try {
        return readFileSync(path.join(dir, 'info', 'exclude'), 'utf8') === exclude;
      } catch {
        return false;
      }
    });
    if (!fromTemplate && exclude.split(/\r?\n/).some((l) => l.trim() && !l.trim().startsWith('#'))) work.push('.git/info/exclude, edited');
  } catch (error) {
    if (error.code !== 'ENOENT') fail.push(`git's folder in it cannot be read (.git/info/exclude: ${error.code})`);
  }
  try {
    const description = readFileSync(gitPart('description'), 'utf8');
    if (!templateDirs(folder).some((dir) => {
      try {
        return readFileSync(path.join(dir, 'description'), 'utf8') === description;
      } catch {
        return false;
      }
    }))
      work.push('.git/description, edited');
  } catch (error) {
    if (error.code !== 'ENOENT') fail.push(`git's folder in it cannot be read (.git/description: ${error.code})`);
  }
  try {
    // git writes no comment in a clone's settings: one there is his.
    if (/^\s*[#;]/m.test(readFileSync(gitPart('config'), 'utf8'))) work.push('comments of its own in its git config');
  } catch (error) {
    fail.push(`git's folder in it cannot be read (.git/config: ${error.code})`);
  }
  // His own names: a branch or the stash naming no commit, or a name outside those a clone, its
  // origin and the kit make (his notes, replacements, names of his own).
  const names = git(folder, ['for-each-ref', '--format=%(refname) %(objecttype)']);
  if (names.status !== 0) fail.push(names.err);
  else {
    const odd = names.out
      .split('\n')
      .filter(Boolean)
      .map((l) => l.split(' '))
      .filter(([name, type]) => !(/^refs\/remotes\//.test(name) || /^refs\/tags\//.test(name) || name === KIT_AT || ((/^refs\/heads\//.test(name) || name === 'refs/stash') && type === 'commit')))
      .map(([name]) => name);
    if (odd.length) work.push(`refs of its own: ${some(odd)}`);
  }
  if (nested.length) work.push(`a repository of its own inside it: ${some(nested)}`);
  const stash = git(folder, ['stash', 'list']);
  if (stash.status !== 0) fail.push(stash.err);
  else if (stash.out) work.push('a stash');
  const commits = ownCommits(folder, { reflog: true, cameWith: cameWithOf(record, tagsOf(folder)) });
  if (!commits.ok) fail.push(commits.err);
  else if (commits.commits.length) work.push(`commits its origin does not hold: ${some(commits.commits.map((c) => c.slice(0, 7)))}`);
  // A tag is his unless the clone came with it (the record) or the origin names it so (I17).
  const tags = tagsOf(folder);
  const theirs = tagsOf(folder, 'refs/remotes/origin/tags');
  if (!tags || !theirs) fail.push('git cannot list its tags');
  else {
    const cameWith = cameWithOf(record, tags);
    const mine = Object.entries(tags).filter(([name, object]) => cameWith[name] !== object && theirs[name] !== object).map(([name]) => name);
    if (mine.length) work.push(`tags of its own: ${some(mine)}`);
  }
  const trees = git(folder, ['worktree', 'list', '--porcelain']);
  if (trees.status !== 0) fail.push(trees.err);
  else {
    const elsewhere = [...trees.out.matchAll(/^worktree (.+)$/gm)].map((m) => m[1]).filter((p) => !same(p, folder));
    if (elsewhere.length) work.push(`worktrees of its own: ${some(elsewhere.map(posix))}`);
  }
  try {
    // A hook, a sample among them, is git's when it is as the clone came with it (the record) or as
    // git's template holds it; any other is his.
    const template = templateHooks(folder);
    const hooksDir = path.join(folder, '.git', 'hooks');
    const hooks = readdirSync(hooksDir).filter((n) => {
      if (SYSTEM_FILES.has(n)) return false;
      if (!isFile(path.join(hooksDir, n))) return true;
      const text = readFileSync(path.join(hooksDir, n));
      return record.hooks?.[n] !== sha256(text) && !(template.has(n) && text.equals(template.get(n)));
    });
    if (hooks.length) work.push(`hooks of its own: ${some(hooks)}`);
  } catch (error) {
    if (error.code !== 'ENOENT') fail.push(`its hooks cannot be read (${error.code})`);
  }
  const settings = settingsOf(folder);
  if (settings === null) fail.push('git cannot list its settings');
  else {
    // Those the clone came with, as it came with them (his git template's among them), are not his.
    const cameWith = new Set(record.settings ?? []);
    const extra = [...new Set(settings.filter((s) => !cameWith.has(s)).map((s) => s.slice(0, s.indexOf('='))))];
    if (extra.length) work.push(`settings of its own: ${some(extra)}`);
  }
  if (fail.length) return { remove: false, why: `git cannot read all of it (${firstLine(fail[0])}): it may hold work of its own` };
  if (work.length) return { remove: false, why: `it holds work of its own (${work.join('; ')})` };
  return { remove: true, why: "the kit's cache: a clean clone, which GitHub gives back whole" };
}

/** A folder's identity on its disk, which a rename keeps: the record names a folder set aside by it. */
const idOf = (folder) => {
  try {
    const s = statSync(folder, { bigint: true });
    return `${s.dev}:${s.ino}`;
  } catch {
    return null;
  }
};

/**
 * Whether the uninstall may finish a removal of the cache that stopped half way (I17, I20): the
 * folder the kit set aside (its identity as the record names it), and still the kit's cache as git
 * vouches for it (`cacheVerdict`, the files the removal took not counted), or holding nothing but
 * the very git folder the record names as going, which git had vouched for. With no git to vouch for
 * it (its git folder gone in part in any other way), nothing of it is removed on a guess: it stays,
 * named, unless it holds nothing but the system's files. Anything else there is his, and it stays,
 * named.
 */
function asideVerdict(home, entry, firstCommit, record) {
  const folder = path.join(harnessFolder(home), entry.name);
  if (!realFolder(folder)) return { remove: false, why: 'the record names it as a removal of the cache stopped half way, but it is a link or not a folder: the uninstall never removes through one' };
  if (entry.id && idOf(folder) !== entry.id) return { remove: false, why: 'the record names it as a removal of the cache stopped half way, but it is another folder of that name, not the one the kit set aside' };
  const gitFolder = path.join(folder, '.git');
  if (entry.id && entry.git && realFolder(gitFolder) && idOf(gitFolder) === entry.git) {
    try {
      const his = [...readdirSync(folder).filter((n) => n !== '.git' && !SYSTEM_FILES.has(n)), ...notOfGit(gitFolder, record).map((rel) => `.git/${rel}`)];
      if (!his.length) return { remove: true, why: 'a removal of the cache that stopped half way, finished now' };
      return { remove: false, why: `a removal of the cache that stopped half way, kept: it holds work of its own (files the removal did not leave: ${some(his)})` };
    } catch (error) {
      return { remove: false, why: `a removal of the cache that stopped half way, kept: it cannot be read (${error.code ?? error.message})` };
    }
  }
  const top = git(folder, ['rev-parse', '--show-toplevel']);
  // One git cannot read now (a program holds a file of its git folder, sharing none): named so, to
  // close, never taken for one git cannot vouch for (I20).
  if (top.status !== 0 && realFolder(path.join(folder, '.git')) && !/not a git repository/i.test(top.err)) return { remove: false, why: `a removal of the cache that stopped half way, kept: git cannot read it now (${firstLine(top.err)}): close what holds its files, then run the uninstall again` };
  if (top.status === 0 && same(top.out, folder) && git(folder, ['cat-file', '-e', 'HEAD^{commit}']).status === 0) {
    const verdict = cacheVerdict(folder, home, firstCommit, record, { aside: true });
    return verdict.remove ? { remove: true, why: 'a removal of the cache that stopped half way, finished now' } : { remove: false, why: `a removal of the cache that stopped half way, kept: ${verdict.why}` };
  }
  let names;
  try {
    names = readdirSync(folder).filter((n) => !SYSTEM_FILES.has(n));
  } catch {
    return { remove: false, why: 'a removal of the cache that stopped half way, kept: it cannot be read' };
  }
  if (names.length) return { remove: false, why: `a removal of the cache that stopped half way, kept: git cannot vouch for what is left of it (${some(names)}), so nothing of it is removed on a guess. Look in it, then remove it yourself` };
  return { remove: true, why: 'a removal of the cache that stopped half way, finished now' };
}

/**
 * Removes a clone of the kit set aside (I20): its checkout first, then its git folder, only once
 * nothing else is left in it. The record names that git folder as going before any of it goes
 * (`going`, given its identity; where it cannot be written, none of it goes), so one that went in
 * part, which git can no longer vouch for, is known as the removal's own. Returns whether the clone
 * is gone. `rm` stands in for `rmSync` in the kit's tests.
 */
function removeClone(folder, rm, going) {
  let names;
  try {
    names = readdirSync(folder);
  } catch {
    return !existsSync(folder);
  }
  for (const name of names.filter((n) => n !== '.git')) {
    try {
      rm(path.join(folder, name), { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Named by the caller.
    }
  }
  let rest = [];
  try {
    rest = readdirSync(folder).filter((n) => n !== '.git');
  } catch {
    // Read again below.
  }
  if (rest.length) return false;
  const gitFolder = path.join(folder, '.git');
  try {
    if (existsSync(gitFolder)) going(idOf(gitFolder));
  } catch {
    return false;
  }
  try {
    rm(gitFolder, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // Named by the caller.
  }
  try {
    rmdirSync(folder);
  } catch {
    // Named by the caller.
  }
  return !existsSync(folder);
}

/** What git makes in a clone's git folder, and the kit's own notes there: anything else there is his (I17). */
const GIT_MAKES = new Set(['HEAD', 'config', 'description', 'hooks', 'info', 'logs', 'objects', 'refs', 'reftable', 'index', 'packed-refs', 'FETCH_HEAD', 'ORIG_HEAD', 'branches', 'remotes', 'lfs', 'fsmonitor--daemon', 'fsmonitor--daemon.ipc', 'gc.pid', 'gc.log', REFRESH_LOCK, `${REFRESH_LOCK}.gate`, MOVE, SETTLE, CHECK]);

/** Whether a name at the top of a clone's git folder is neither git's, the kit's nor the system's: his (I17). */
const hisInGitFolder = (n) => !SYSTEM_FILES.has(n) && !GIT_MAKES.has(n) && !KIT_LEFTOVER.test(n) && !/\.lock$/.test(n) && !(n.startsWith(`${REFRESH_LOCK}.gate.`) && GATE_TICKET.test(n.slice(REFRESH_LOCK.length + 6)));

/** The files git and the kit keep in the folders of a git folder, by their paths there. */
const GIT_KEEPS = /^(hooks\/[^/]+\.sample|info\/(exclude|refs|packs)|objects\/([0-9a-f]{2}\/([0-9a-f]{38}|[0-9a-f]{62}|tmp_obj_\w+)|info\/(packs|alternates|http-alternates|commit-graph|commit-graphs\/[\w.-]+)|pack\/(pack-[0-9a-f]{40,64}\.\w+|multi-pack-index[\w.-]*|tmp_\w+))|(refs|logs\/refs)\/((heads|remotes|tags|harness)\/.+|stash)|logs\/[A-Z_]+|reftable\/[\w.-]+|lfs\/(objects\/[0-9a-f]{2}\/[0-9a-f]{2}\/[0-9a-f]{64}|(tmp|cache|logs)\/.+)|harness-[\w.-]+\/.+)$/;

/** What lies in a git folder left half removed that neither git, the kit nor the system keeps there, at any depth, a link among it. */
function notOfGit(folder, record, at = '') {
  return readdirSync(path.join(folder, at), { withFileTypes: true }).flatMap((e) => {
    const rel = at ? `${at}/${e.name}` : e.name;
    if (SYSTEM_FILES.has(e.name)) return [];
    if ((!at && hisInGitFolder(e.name)) || e.isSymbolicLink()) return [rel];
    if (e.isDirectory()) return notOfGit(folder, record, rel);
    // A hook the clone came with (his git template's), as the record holds it, is no work of his there.
    const came = at === 'hooks' && record.hooks?.[e.name] === sha256(readFileSync(path.join(folder, rel)));
    return at && !came && !GIT_KEEPS.test(rel) ? [rel] : [];
  });
}

/** The files of his profile in `~/.harness/`: the profile itself, and those kept beside it. */
const isProfile = (name) => name === 'profile.md' || /^profile\.md\..+\.bak$/.test(name);
const depth = (p) => path.resolve(p).split(path.sep).length;

/**
 * What the uninstall would remove and keep, with why, before anything goes (I17): the entry skills
 * the kit wrote and he did not edit, the cache (`cacheVerdict`), the record, a removal of the cache
 * the record says stopped half way, the folders the install made that nothing else is left in, and
 * `~/.harness` when nothing else is left in it. A skill he edited or the kit did not write, his
 * own profile (unless `withProfile`), anything behind a link and any other file there stay. Each
 * item it removes has its kind: a tree (removed whole), a file, or a folder (removed only empty).
 */
export function uninstallPlan({ home = os.homedir(), withProfile = false, firstCommit = KIT_FIRST_COMMIT } = {}) {
  freshHooks();
  const remove = [];
  const keep = [];
  const record = readRecord(home);
  // The skills first, then Codex's policy beside each, which goes only with its skill and after it:
  // a skill that stays keeps its policy, so it still runs only when called (I22).
  const targets = skillTargets(home);
  const skillsGoing = new Set();
  for (const t of [...targets.filter((x) => x.kind === 'skill'), ...targets.filter((x) => x.kind === 'policy')]) {
    const linked = linkOnTheWay(home, t.file);
    if (linked) {
      if (existsSync(t.file)) keep.push({ path: t.file, why: `it lies under a link (${posix(linked)}): the uninstall never removes through one` });
      continue;
    }
    if (!existsSync(t.file)) continue;
    const skillOf = t.kind === 'policy' ? path.join(path.dirname(path.dirname(t.file)), 'SKILL.md') : null;
    if (!isFile(t.file)) keep.push({ path: t.file, why: 'not a file the kit wrote' });
    else if (!writtenByKit(t.file)) keep.push({ path: t.file, why: t.kind === 'policy' ? 'a file of the same name the kit did not write' : 'a skill of the same name the kit did not write' });
    else if (!asWritten(record, t, readFileSync(t.file, 'utf8'), home)) keep.push({ path: t.file, why: 'edited since the kit wrote it: his edit, kept' });
    else if (skillOf && existsSync(skillOf) && !skillsGoing.has(skillOf)) keep.push({ path: t.file, why: "Codex's word beside an entry skill that stays: kept with it, so the skill still runs only when called" });
    else {
      skillsGoing.add(t.file);
      remove.push({ path: t.file, why: t.kind === 'policy' ? "Codex's word beside the entry skill, which the install wrote" : 'the entry skill the install wrote', kind: 'file', ...(skillOf ? { skillOf } : {}) });
    }
  }
  const harness = harnessFolder(home);
  const cache = cacheFolder(home);
  const harnessLinked = linkOnTheWay(home, harness);
  if (harnessLinked) keep.push({ path: harness, why: `it is a link (${posix(harnessLinked)}): the uninstall never reads, writes or removes through one` });
  else if (existsSync(harness)) {
    // The cache, and any removal of it that stopped half way; the record stays with one kept, for
    // the next uninstall to read (the tags it came with, the folder set aside).
    let kitKept = false;
    let cacheKept = false;
    let asideKept = false;
    if (existsSync(cache)) {
      const verdict = cacheVerdict(cache, home, firstCommit, record);
      if (verdict.remove) remove.push({ path: cache, why: verdict.why, cache: true, kind: 'tree' });
      else {
        keep.push({ path: cache, why: verdict.why });
        kitKept = cacheKept = true;
      }
    }
    const names = readdirSync(harness).sort();
    for (const name of names.filter((n) => record.removing.some((e) => e.name === n))) {
      const file = path.join(harness, name);
      const verdict = asideVerdict(home, record.removing.find((e) => e.name === name), firstCommit, record);
      if (verdict.remove) remove.push({ path: file, why: verdict.why, aside: true, kind: 'tree' });
      else {
        keep.push({ path: file, why: verdict.why });
        kitKept = asideKept = true;
      }
    }
    for (const name of names) {
      if (name === 'kit' || record.removing.some((e) => e.name === name)) continue;
      const file = path.join(harness, name);
      if (name === RECORD) {
        if (kitKept) keep.push({ path: file, why: "the install's record, kept with what the uninstall keeps of the kit's: the next uninstall reads it", record: true });
        else remove.push({ path: file, why: "the install's record", record: true, kind: 'file' });
      } else if (name === FINISH) {
        // Its work done once nothing is left to finish; while a removal it keeps is, with the kit's
        // command line gone, it stays for it (I20).
        if (!finisherOurs(file, record, finisherFiles())) keep.push({ path: file, why: 'not as the kit left it: its record does not vouch for what is in it' });
        else if (asideKept && !cacheKept) keep.push({ path: file, why: "the kit's uninstall, left to finish a removal: kept while one is left to finish, as listed" });
        else remove.push({ path: file, why: "the kit's uninstall, left to finish a removal: its work done once nothing else is left", finisher: true, kind: 'tree' });
      } else if (isProfile(name)) {
        if (withProfile) remove.push({ path: file, why: 'your own profile, as you asked', kind: 'file' });
        else keep.push({ path: file, why: 'your own profile, kept unless --with-profile' });
      } else if (leftover(name) && isFile(file)) continue;
      else keep.push({ path: file, why: 'not written by the kit' });
    }
  }
  // The folders the install made (its record's, or an install's before the record, found by what
  // they hold) and the skills' own folders: removed when nothing else is left in them.
  const made = [...new Set([...(record.made ?? legacyMade(home)), ...Object.keys(ENTRY_SKILLS).flatMap((n) => [`.claude/skills/${n}`, `.agents/skills/${n}`, `.agents/skills/${n}/agents`])])].filter((rel) => realFolder(path.join(home, ...rel.split('/'))) && !linkOnTheWay(home, path.join(home, ...rel.split('/'))));
  const going = new Set(remove.map((i) => path.resolve(i.path)));
  const madeDirs = new Set(made.map((rel) => path.resolve(home, ...rel.split('/'))));
  const empties = (dir) => {
    try {
      return readdirSync(dir).every((n) => going.has(path.resolve(dir, n)) || (leftover(n) && isFile(path.join(dir, n))) || (madeDirs.has(path.resolve(dir, n)) && empties(path.resolve(dir, n))));
    } catch {
      return false;
    }
  };
  // What the system wrote in a folder that goes, and what a write of the kit's that stopped left
  // there, go first: no one's work (I17, I18).
  const sweep = (dir) => {
    for (const n of readdirSync(dir)) {
      const at = path.join(dir, n);
      if (!leftover(n) || !isFile(at) || going.has(path.resolve(at))) continue;
      going.add(path.resolve(at));
      remove.push({ path: at, why: SYSTEM_FILES.has(n) ? 'a file the system wrote there of its own accord' : "the kit's own, left by a write of it that stopped part way", kind: 'file' });
    }
  };
  const emptied = made.filter((rel) => empties(path.resolve(home, ...rel.split('/'))));
  for (const rel of [...emptied].sort((a, b) => b.split('/').length - a.split('/').length)) {
    const dir = path.join(home, ...rel.split('/'));
    sweep(dir);
    going.add(path.resolve(dir));
    remove.push({ path: dir, why: record.made?.includes(rel) || !rel.includes('/harness-') ? 'a folder the install made, which holds nothing else' : "an entry skill's folder, which holds nothing else", folder: true, kind: 'folder' });
  }
  for (const rel of made.filter((r) => !emptied.includes(r) && (record.made ?? []).includes(r))) keep.push({ path: path.join(home, ...rel.split('/')), why: 'a folder the install made, kept: something else is in it' });
  if (!harnessLinked && existsSync(harness) && empties(harness)) {
    sweep(harness);
    remove.push({ path: harness, why: "the kit's folder, which holds nothing else", folder: true, harness: true, kind: 'folder' });
  }
  return { remove, keep, made };
}

/** A folder removed when it holds nothing; never a link. Returns false when it is empty and stays (held), else true. */
function removeIfEmpty(dir) {
  let s;
  try {
    s = lstatSync(dir);
  } catch {
    return true;
  }
  if (!s.isDirectory() || s.isSymbolicLink() || readdirSync(dir).length > 0) return true;
  try {
    rmdirSync(dir);
  } catch {
    // Held: named by the caller.
  }
  return !existsSync(dir);
}

/**
 * Is a folder the kit's uninstall left in ~/.harness (I20), as the kit left it or as a write of it
 * that stopped left it: a folder of its own holding the uninstall's files alone, each as the record
 * knows it or as this kit writes it (`files`), and the kit's leftovers of a stopped write.
 */
function finisherOurs(folder, record, files) {
  if (!realFolder(folder)) return false;
  try {
    return readdirSync(folder).every((n) => {
      const at = path.join(folder, n);
      if (!isFile(at)) return false;
      if (leftover(n)) return true;
      const bytes = readFileSync(at);
      return (record.finish?.[n] !== undefined && sha256(bytes) === record.finish[n]) || (files?.[n] !== undefined && bytes.equals(files[n]));
    });
  } catch {
    return false;
  }
}
/** The kit's uninstall as this kit leaves it: its own files, read where it runs from, and its entry; null where they cannot be read. */
function finisherFiles() {
  try {
    return { ...Object.fromEntries(FINISHER_SOURCES.map((name) => [name, readFileSync(path.join(HERE, name))])), 'uninstall.mjs': Buffer.from(FINISHER_ENTRY, 'utf8') };
  } catch {
    return null;
  }
}

/** Leaves the kit's uninstall in ~/.harness, its files' hashes in the record; returns its entry. */
function writeFinisher(home, sources, record) {
  const dir = path.join(harnessFolder(home), FINISH);
  const files = { ...sources, 'uninstall.mjs': Buffer.from(FINISHER_ENTRY, 'utf8') };
  if (linkOnTheWay(home, dir)) throw new Error(`${posix(dir)} is a link`);
  // A folder of that name holding anything but the kit's uninstall, whole or as a write of it that
  // stopped left it, is his: nothing written into it.
  if (existsSync(dir) && !finisherOurs(dir, record, files)) throw new Error(`${posix(dir)} holds files the kit did not leave there`);
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(files)) replaceFile(path.join(dir, name), bytes, dir);
  record.finish = Object.fromEntries(Object.entries(files).map(([name, bytes]) => [name, sha256(bytes)]));
  writeRecord(home, record);
  return path.join(dir, 'uninstall.mjs');
}

/**
 * The line in each shell of this system that runs the kit's uninstall left in ~/.harness (I20): one
 * command, its path quoted as the shell reads it; no cmd line for a path cmd would read a variable
 * in (% or !), and PowerShell's typographic quote marks doubled.
 */
function finisherLines(entry) {
  const ps = (p) => `'${p.replace(/['\u2018\u2019\u201A\u201B]/g, (q) => q + q)}'`;
  const sh = (p) => `'${posix(p).replaceAll("'", "'\\''")}'`;
  if (process.platform !== 'win32') return [{ shell: 'macOS, Linux', line: `node ${sh(entry)}` }];
  return [{ shell: 'PowerShell', line: `node ${ps(entry)}` }, ...(/[%!]/.test(entry) ? [] : [{ shell: 'cmd', line: `node "${entry}"` }]), { shell: 'Git Bash', line: `node ${sh(entry)}` }];
}

/**
 * The uninstall as a command (I17, I20), for the kit's command line and the uninstall it leaves in
 * ~/.harness alike: what it would remove and keep shown first, then, on his word (a terminal's [y],
 * or --yes), removed as shown or not at all, and what is left named with what finishes it. `ask`
 * asks in a terminal, or is null where there is none. Returns the exit code.
 */
export async function uninstallCommand({ home = os.homedir(), withProfile = false, yes = false, ask = null, print = console.log, warn = console.error } = {}) {
  const shown = uninstallPlan({ home, withProfile });
  const line = (i) => `${posix(i.path)}: ${i.why}`;
  const bullets = (items) => items.map((i) => `- ${i}`).join('\n');
  if (!shown.remove.length) {
    print(shown.keep.length ? `Nothing of the kit's to remove. Kept:\n${bullets(shown.keep.map(line))}` : 'Nothing of the kit is on this machine.');
    return 0;
  }
  print(`Would remove:\n${bullets(shown.remove.map(line))}`);
  if (shown.keep.length) print(`Would keep:\n${bullets(shown.keep.map(line))}`);
  let go = yes;
  if (!go && ask) {
    go = (await ask('  [y] remove them   [Enter] keep everything: ')).trim().toLowerCase() === 'y';
    if (!go) {
      print('Nothing was removed.');
      return 0;
    }
  }
  if (!go) {
    warn('Nothing was removed: no terminal to ask in. Run it in a terminal, or pass --yes.');
    return 1;
  }
  // What it showed, or nothing: the list it removes is the list shown (I17).
  const done = uninstall({ home, withProfile, expected: shown.remove.map((i) => i.path) });
  if (done.removed.length) print(`Removed:\n${bullets(done.removed.map(line))}`);
  if (done.kept.length) print(`Kept:\n${bullets(done.kept.map(line))}`);
  if (!done.left.length && done.finish) print(`A removal of the cache that stopped half way is kept, as listed: once what keeps it is gone, finish it with the line for your shell, the kit's uninstall left in ~/.harness:\n${done.finish.map((f) => `${f.shell}: ${f.line} --yes`).join('\n')}`);
  if (done.left.length) {
    const next = done.finish
      ? `The kit's own command line is gone with its cache; once that is closed, finish it with the line for your shell, the kit's uninstall left in ~/.harness, which checks again what is the kit's before it removes anything:\n${done.finish.map((f) => `${f.shell}: ${f.line} --yes`).join('\n')}`
      : 'Close it, then run this uninstall again: it finishes it.';
    warn(`Could not remove:\n${bullets(done.left.map(line))}\nA program, or a shell whose current folder is inside it, holds it. ${next}`);
    return 1;
  }
  print(done.kept.length ? "What was the kit's to remove is removed; the rest is kept, as listed. Projects prepared with the kit keep working." : 'The kit is off this machine. Projects prepared with it keep working; their updates wait for it to be installed again.');
  return 0;
}

/** A name in `~/.harness` for the cache set aside while it is removed, which no folder there has yet. */
function asideName(harness) {
  for (let n = 0; ; n++) {
    const name = `kit.removing-${process.pid}${n ? String(n).padStart(3, '0') : ''}`;
    if (!existsSync(path.join(harness, name))) return name;
  }
}

/**
 * Removes what the install made, as `uninstallPlan` shows it, or nothing: given `expected` (the
 * paths the list it showed would remove), it stops before removing anything when what is there
 * changed while it waited (I17). Then the folders it made, when empty, and `~/.harness` once empty.
 * Returns `{ removed, kept, left, finish }`: what it removed and kept, with why; what it could not
 * remove (a file a program holds, a folder a program or a shell stands in, a removal stopped half
 * way), which running it again finishes; and, where the kit's own command line is gone, the lines
 * that finish it in each shell (I17, I18, I20). The record stays until nothing is left, and is
 * never read, written or removed through a link. `rm` stands in for `rmSync` in the kit's tests.
 */
export function uninstall({ home = os.homedir(), withProfile = false, firstCommit = KIT_FIRST_COMMIT, rm = rmSync, expected = null } = {}) {
  freshHooks();
  // One writer of the entry skills at a time: while a refresh, an install or the entry skills'
  // rewrite holds the cache's lock, nothing is removed, and the list is made under it (I14, I22).
  // Once the cache is set aside, its lock goes with it, and with it into its removal.
  const cache = cacheFolder(home);
  const lock = realFolder(path.join(cache, '.git')) && !linkOnTheWay(home, cache) ? lockFor(cache, 'the uninstall', 'Nothing was removed.') : null;
  const held = { moved: false };
  try {
    return uninstallHeld({ home, withProfile, firstCommit, rm, expected }, held);
  } finally {
    if (lock && !held.moved) lock.release();
  }
}
/** The uninstall itself, the cache's lock held (`held.moved` once the cache, and its lock, are set aside). */
function uninstallHeld({ home, withProfile, firstCommit, rm, expected }, held) {
  const plan = uninstallPlan({ home, withProfile, firstCommit });
  if (expected !== null) {
    const listed = (paths) => [...new Set(paths.map((p) => posix(path.resolve(p))))].sort().join('\n');
    if (listed(expected) !== listed(plan.remove.map((i) => i.path))) throw new Error('What the uninstall would remove changed while it waited: nothing was removed. Run it again to see the list as it is now.');
  }
  const harness = harnessFolder(home);
  const cache = cacheFolder(home);
  const harnessLinked = linkOnTheWay(home, harness) !== null;
  // Never stand in a folder being removed: this process steps out, to the home.
  if (inside(process.cwd(), harness)) process.chdir(home);
  // The kit's uninstall as it stands alone, read while its files are there: left behind when the cache goes with them.
  let sources = null;
  try {
    sources = Object.fromEntries(FINISHER_SOURCES.map((name) => [name, readFileSync(path.join(HERE, name))]));
  } catch {
    // Not all there: nothing is left behind to finish a removal.
  }
  const record = readRecord(home);
  if (record.made === null) record.made = plan.made;
  const removed = [];
  const left = [];
  const gone = (p) => !existsSync(p);
  let earlyFinisher = false;
  /** Names a removal's git folder as going, in the record on the disk, before any of it goes (`removeClone`). */
  const gitGoing = (name) => (id) => {
    if (!id) throw new Error('the folder cannot be read');
    record.removing = record.removing.map((e) => (e.name === name ? { ...e, git: id } : e));
    writeRecord(home, record);
  };
  for (const item of plan.remove.filter((i) => !i.folder && !i.record && !i.finisher)) {
    if (item.cache) {
      // No refresh moves the cache while it goes: the uninstall holds the cache's lock (I14).
      // Set aside whole first, the record naming it by its name and its identity on the disk, so a
      // removal stopped half way is the kit's to finish, and only that folder.
      const name = asideName(harness);
      const aside = path.join(harness, name);
      record.removing = [...record.removing, { name, id: idOf(cache) }];
      // The kit's uninstall left in ~/.harness before the cache goes, whole, its record vouching for
      // it, so a removal stopped from here on, its process ended too (a crash, a closed terminal),
      // is finished by the README's line run again (I20). Where it cannot be left, the cache stays:
      // no removal is left with nothing to finish it.
      let cannot = sources ? null : "the kit's own files cannot be read here";
      if (!cannot) {
        try {
          writeFinisher(home, sources, record);
          earlyFinisher = true;
        } catch (error) {
          cannot = error.message;
        }
      }
      if (cannot) {
        record.removing = record.removing.filter((e) => e.name !== name);
        left.push({ ...item, why: `the kit's uninstall could not be left in ~/.harness to finish a removal (${cannot}): the cache stays as it was` });
        continue;
      }
      try {
        renameSync(cache, aside);
      } catch {
        record.removing = record.removing.filter((e) => e.name !== name);
        try {
          if (existsSync(path.join(harness, RECORD))) writeRecord(home, record);
        } catch {
          // The record still names it: the next run finds the cache where it was.
        }
        left.push(item);
        continue;
      }
      held.moved = true;
      if (removeClone(aside, rm, gitGoing(name))) {
        record.removing = record.removing.filter((e) => e.name !== name);
        removed.push(item);
      } else left.push({ ...item, path: aside, why: 'a removal of the cache that stopped half way' });
      continue;
    }
    if (item.aside) {
      if (removeClone(item.path, rm, gitGoing(path.basename(item.path)))) {
        record.removing = record.removing.filter((e) => e.name !== path.basename(item.path));
        removed.push(item);
      } else left.push(item);
      continue;
    }
    // Codex's policy goes only after its skill: beside a skill still there, it stays (I22).
    if (item.skillOf && existsSync(item.skillOf)) {
      left.push({ ...item, why: 'kept with its entry skill, which could not be removed: the uninstall run again removes both' });
      continue;
    }
    try {
      rm(item.path, { recursive: item.kind === 'tree', force: true, maxRetries: 3 });
    } catch {
      // Named below.
    }
    if (gone(item.path)) removed.push(item);
    else left.push(item);
  }
  for (const item of plan.remove.filter((i) => i.folder && !i.harness).sort((a, b) => depth(b.path) - depth(a.path))) {
    if (!removeIfEmpty(item.path)) left.push({ ...item, why: 'a folder the install made, which a program or a shell stands in' });
    else if (gone(item.path)) removed.push(item);
  }
  // The kit's uninstall left to finish a removal goes once nothing else is left and no removal of
  // the cache is still to finish (one this run kept among them), or once the kit's command line is
  // there to finish it; else it stays, written anew below for what is left. One this run left before
  // setting the cache aside goes the same way, never shown, as it was not there.
  const cliGone = !existsSync(path.join(cache, 'mechanism', 'bin', 'harness.mjs'));
  const finisherItem = plan.remove.find((i) => i.finisher) ?? (earlyFinisher ? { path: path.join(harness, FINISH), why: "the kit's uninstall, left to finish a removal", finisher: true, kind: 'tree', early: true } : null);
  if (finisherItem && ((!left.length && !record.removing.length) || !cliGone)) {
    try {
      rm(finisherItem.path, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Named below.
    }
    if (gone(finisherItem.path)) {
      record.finish = null;
      if (!finisherItem.early) removed.push(finisherItem);
    } else left.push(finisherItem);
  }
  // The record goes once nothing is left (until then it names what the next run finishes), but
  // one the plan keeps with what it keeps of the kit's; one this run wrote, setting the cache aside,
  // goes too.
  const recordFile = path.join(harness, RECORD);
  const recordKept = plan.keep.some((i) => i.record);
  if (!harnessLinked && existsSync(recordFile)) {
    if (left.length || recordKept) writeRecord(home, record);
    else {
      try {
        rm(recordFile, { force: true });
      } catch {
        // Named below.
      }
      const item = plan.remove.find((i) => i.record) ?? { path: recordFile, why: "the install's record", record: true, kind: 'file' };
      if (gone(recordFile)) removed.push(item);
      else left.push(item);
    }
  }
  if (!harnessLinked) {
    const item = plan.remove.find((i) => i.harness);
    if (!removeIfEmpty(harness)) left.push({ path: harness, why: "the kit's folder, which a program or a shell stands in", harness: true, kind: 'folder' });
    else if (item && gone(harness)) removed.push(item);
  }
  // Where the kit's command line went with its cache, what finishes it is the kit's uninstall, left
  // in ~/.harness with its record vouching for it, run by one line in each shell.
  let finish = null;
  if ((left.length || record.removing.length) && cliGone && !harnessLinked && sources) {
    try {
      finish = finisherLines(writeFinisher(home, sources, record));
    } catch {
      // What is left is named; nothing finishes it but the kit installed again.
    }
  }
  // Each thing it listed to remove is said removed, left or kept, with why: one still there that is
  // neither removed nor left stays for what is left to finish (I20).
  const told = new Set([...removed, ...left].map((i) => path.resolve(i.path)));
  const stayed = plan.remove.filter((i) => !told.has(path.resolve(i.path)) && existsSync(i.path)).map((i) => ({ ...i, why: `${i.why}: kept while what is left above is still to finish` }));
  return { removed, kept: [...plan.keep, ...stayed], left, finish };
}
