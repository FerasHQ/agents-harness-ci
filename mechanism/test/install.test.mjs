/**
 * The install's situations (`mechanism/situations.md`, "The install"), one test each, named by its
 * id: what the kit puts on a machine, its cache and the refresh, the uninstall, on every shell.
 * Each test runs against a home of its own and a stand-in for GitHub (this repository's history
 * with this checkout's files committed on top), so the code under test is the working tree's, and
 * no real home, git setting, GitHub CLI login or npm cache is read or written. The tools' own
 * folders (APPDATA, LOCALAPPDATA, the XDG ones) lie inside each test's home, so a tool that writes
 * its state there shows in the home's snapshot.
 */

import './isolate.mjs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import fs from 'node:fs';
import os from 'node:os';
import { syncBuiltinESMExports } from 'node:module';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { kitInfo, releaseNotes } from '../lib/compose.mjs';
import { breakStale, channelOf, entrySkill, ENTRY_SKILLS, gitEnv, install, installPlan, latestRelease, policyText, preflight, refresh, refreshLock, tools, uninstall, uninstallPlan } from '../lib/install.mjs';
import { hasCommit, materialize } from '../lib/versions.mjs';
import { writeOwn } from '../lib/profile-cli.mjs';
import { backToDefault, ownProfile, writeOwnProfile } from '../lib/profile.mjs';
import { cacheLatest, latestRelease as noticeRelease } from '../project/notice.mjs';
import { compose } from './composed.mjs';
import { jam, UNJAMMABLE } from './jam.mjs';

/** A process number no process holds as it is chosen: high, where systems seldom hand one out, and checked free. */
function unusedPid() {
  for (let pid = 4_000_000; pid > 3_000_000; pid -= 4) {
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === 'ESRCH') return String(pid);
    }
  }
  throw new Error('No free process number found.');
}

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const base = mkdtempSync(path.join(os.tmpdir(), 'install-test-'));
after(() => rmSync(base, { recursive: true, force: true }));
let made = 0;
const folder = (name) => {
  const dir = path.join(base, `${name}-${++made}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const gitConfig = (kit, key) => spawnSync('git', ['-C', kit, 'config', '--local', '--get', key], { encoding: 'utf8' }).stdout.trim();
const posix = (p) => p.replaceAll('\\', '/');
const put = (file, text) => {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
};
/** A folder linked into another place: a junction on Windows, a symbolic link elsewhere. */
const link = (target, at) => {
  mkdirSync(path.dirname(at), { recursive: true });
  symlinkSync(target, at, 'junction');
};
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// No step under test reaches the real home: whatever asks the system for it gets a decoy.
const decoy = folder('decoy-home');
// Its app folders as a Windows home has them: a program that keeps files there whatever its
// variables say (PowerShell does, under the home's own AppData) is caught writing in the decoy.
for (const sub of [['AppData', 'Local'], ['AppData', 'Roaming']]) mkdirSync(path.join(decoy, ...sub), { recursive: true });
Object.assign(process.env, { HOME: decoy, USERPROFILE: decoy });

/** GitHub as a machine meets it: this repository's history, with this checkout's files committed on top. */
assert.equal(git(KIT, 'rev-parse', '--is-shallow-repository'), 'false', "the install's tests need the kit's whole history (CI checks out with fetch-depth: 0)");
const ORIGIN = path.join(base, 'github.git');
// Its own copy of the objects, never hard links to this repository's: no test touches its files.
git(base, 'clone', '-q', '--bare', '--no-hardlinks', KIT, ORIGIN);
{
  const work = path.join(base, 'kit-work');
  git(base, 'clone', '-q', ORIGIN, work);
  for (const rel of git(work, 'ls-files', '-z').split('\0').filter(Boolean)) rmSync(path.join(work, rel), { force: true });
  for (const rel of git(KIT, 'ls-files', '-co', '--exclude-standard', '-z').split('\0').filter(Boolean)) {
    if (!existsSync(path.join(KIT, rel))) continue;
    mkdirSync(path.dirname(path.join(work, rel)), { recursive: true });
    cpSync(path.join(KIT, rel), path.join(work, rel));
  }
  git(work, 'add', '-A');
  git(work, 'commit', '-q', '--allow-empty', '--no-verify', '-m', 'this checkout');
  // Its one branch is main, whatever branch this checkout stands on: the kit's GitHub as a machine meets it.
  git(work, 'push', '-q', 'origin', '+HEAD:refs/heads/main');
  git(ORIGIN, 'symbolic-ref', 'HEAD', 'refs/heads/main');
  for (const ref of git(ORIGIN, 'for-each-ref', '--format=%(refname)', 'refs/heads').split('\n')) if (ref !== 'refs/heads/main') git(ORIGIN, 'update-ref', '-d', ref);
}

/** A GitHub of the test's own, for the tests that push to it: a change, a release tag, a tag withdrawn. */
function github() {
  const dir = folder('github');
  const origin = path.join(dir, 'kit.git');
  git(base, 'clone', '-q', '--bare', ORIGIN, origin);
  const work = path.join(dir, 'work');
  git(base, 'clone', '-q', origin, work);
  const push = (change, message = 'a kit change') => {
    change(work);
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '--no-verify', '-m', message);
    git(work, 'push', '-q', 'origin', 'HEAD:main');
    return git(work, 'rev-parse', 'HEAD');
  };
  const tag = (name, annotated = false) => {
    git(work, 'tag', ...(annotated ? ['-a', '-m', `release ${name}`] : []), name);
    git(work, 'push', '-q', 'origin', name);
  };
  const withdraw = (name) => git(work, 'push', '-q', 'origin', '--delete', name);
  /** main pushed over: its last commit replaced by another holding the same files and a change. */
  const rewrite = (change) => {
    git(work, 'reset', '-q', '--soft', 'HEAD~1');
    change(work);
    git(work, 'add', '-A');
    git(work, 'commit', '-q', '--no-verify', '-m', 'main pushed over');
    git(work, 'push', '-q', '--force', 'origin', 'HEAD:main');
    return git(work, 'rev-parse', 'HEAD');
  };
  return { origin, push, tag, withdraw, rewrite };
}

/** A home of its own, empty, the tools' own folders inside it: no real home, agent folder or login is read or written. */
function home(name = 'home') {
  return homeAt(folder(name));
}
/** A home at a folder given, its tools' folders inside it, as `home` makes one. */
function homeAt(dir) {
  mkdirSync(dir, { recursive: true });
  const env = {
    ...process.env,
    HOME: dir,
    USERPROFILE: dir,
    APPDATA: path.join(dir, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(dir, 'AppData', 'Local'),
    XDG_CONFIG_HOME: path.join(dir, '.config'),
    XDG_STATE_HOME: path.join(dir, '.local', 'state'),
    XDG_DATA_HOME: path.join(dir, '.local', 'share'),
    XDG_CACHE_HOME: path.join(dir, '.cache'),
    GH_CONFIG_DIR: path.join(dir, '.config', 'gh'),
  };
  for (const v of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'GH_TOKEN', 'GITHUB_TOKEN']) delete env[v];
  return { dir, env };
}

/** The machine's kit folder in a home, cloned from the stand-in GitHub as the README clones it. */
const cacheIn = (h, origin = ORIGIN, ...cloneArgs) => {
  const kit = path.join(h.dir, '.harness', 'kit');
  git(base, 'clone', '-q', ...cloneArgs, origin, kit);
  return kit;
};
/** A development clone of the kit, elsewhere. */
const devClone = () => {
  const dev = path.join(folder('dev'), 'agents-harness');
  git(base, 'clone', '-q', ORIGIN, dev);
  return dev;
};

/** The kit's command line, run from a kit's folder as a machine runs it: no terminal, its own home. */
const cli = (kit, args, h, { cwd = base, execArgv = [], env = h.env, input } = {}) =>
  spawnSync(process.execPath, [...execArgv, path.join(kit, 'mechanism', 'bin', 'harness.mjs'), ...args], { cwd, env, input, encoding: 'utf8', timeout: 180000 });
const installed = (kit, h, ...more) => {
  const r = cli(kit, ['install', '--profile', 'default', ...more], h);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  return r;
};
/** The library's refresh, for a home of the test's own: the cache's place is checked against it. */
const refreshed = (kit, h, more = {}) => refresh(kit, { env: h.env, home: h.dir, ...more });
/** A terminal, for the command line: `--import` it, and stdin reads as one. */
const TTY = path.join(base, 'tty.mjs');
writeFileSync(TTY, "Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });\n");
/**
 * The command line in a terminal, answered as a person answers it: each answer once its question
 * shows (`null` closes the terminal there), never all at once, which a terminal does not do.
 */
function converse(kit, args, h, steps, { env = h.env } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--import', pathToFileURL(TTY).href, path.join(kit, 'mechanism', 'bin', 'harness.mjs'), ...args], { cwd: base, env, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    let read = 0;
    const timer = setTimeout(() => child.kill(), 120000);
    child.stdout.on('data', (d) => {
      stdout += d;
      while (steps.length) {
        const m = steps[0][0].exec(stdout.slice(read));
        if (!m) break;
        read += m.index + m[0].length;
        const [, reply] = steps.shift();
        if (reply === null) child.stdin.end();
        else child.stdin.write(`${reply}\n`);
      }
    });
    child.stderr.on('data', (d) => {
      stderr += d;
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr, unanswered: steps.length });
    });
  });
}
/**
 * Holds a file so that no shell can remove it: on Windows a program holds it open, elsewhere its
 * folder may not be written in. Returns its release, or null where nothing refuses a removal (root).
 */
async function holdAgainstRemoval(file) {
  if (process.platform === 'win32') {
    const quoted = file.replace(/['\u2018\u2019\u201A\u201B]/g, (q) => q + q);
    const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [System.IO.File]::Open('${quoted}', 'Open', 'Read', 'Read'); Write-Output ready; Start-Sleep -Seconds 120`], { stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((resolve) => holder.stdout.on('data', (d) => String(d).includes('ready') && resolve()));
    return () => {
      holder.kill();
      pause(500);
    };
  }
  const dir = path.dirname(file);
  const held = fs.openSync(dir, 'r');
  // Let go through its own handle: a removal may have renamed the folder meanwhile.
  const release = () => {
    fs.fchmodSync(held, 0o755);
    fs.closeSync(held);
  };
  chmodSync(dir, 0o555);
  try {
    writeFileSync(path.join(dir, '.probe'), '');
    rmSync(path.join(dir, '.probe'));
    release();
    return null;
  } catch {
    return release;
  }
}
/**
 * Another process racing this one, played in it: `other` runs once, whole, just after the first
 * file call given a path that `pattern` matches, that call's result kept as this process saw it.
 * Node's own file functions are wrapped meanwhile; `restore` puts them back.
 */
function interleaved(pattern, other) {
  const names = ['existsSync', 'openSync', 'copyFileSync', 'renameSync', 'linkSync', 'writeFileSync'];
  const real = Object.fromEntries(names.map((n) => [n, fs[n]]));
  const state = {
    ran: false,
    restore() {
      for (const n of names) fs[n] = real[n];
      syncBuiltinESMExports();
    },
  };
  for (const n of names) {
    fs[n] = (...args) => {
      if (state.ran || !args.some((a) => typeof a === 'string' && pattern.test(a))) return real[n](...args);
      let result;
      let failed = null;
      try {
        result = real[n](...args);
      } catch (error) {
        failed = error;
      }
      state.ran = true;
      state.restore();
      other();
      if (failed) throw failed;
      return result;
    };
  }
  syncBuiltinESMExports();
  return state;
}
/** An environment whose PATH holds only the folder of Node: no git, no program to open a file with. */
const onlyNode = (env) => ({ ...Object.fromEntries(Object.entries(env).filter(([k]) => k.toUpperCase() !== 'PATH')), PATH: path.dirname(process.execPath) });

/** A probe that finds every tool, git recent enough: for the tests about something else. */
const allFound = (command, args) => (command === 'git' && args[0] === '--version' ? 'git version 2.55.0' : 'found');
const everywhere = () => true;
const library = (kit, h, channel = 'main') => install({ kitRoot: kit, channel, home: h.dir, env: h.env, run: allFound, which: everywhere });

/** The entry skills, as paths under a home. */
const SKILLS = ['harness-prepare', 'harness-update'].flatMap((name) => ['.claude', '.agents'].map((agent) => `${agent}/skills/${name}/SKILL.md`));
const skill = (h, rel) => path.join(h.dir, ...rel.split('/'));
const present = (h) => SKILLS.filter((rel) => existsSync(skill(h, rel)));
/** The kit's folder an entry skill names, and whether it is this one: the path as the command line knows it (through a link, macOS's /var among them, its real path). */
const kitIn = (text) => /The kit is at `([^`]+)`/.exec(text)?.[1];
const sameFolder = (a, b) => {
  const real = (p) => realpathSync.native(p);
  return process.platform === 'win32' ? real(a).toLowerCase() === real(b).toLowerCase() : real(a) === real(b);
};
/** An entry skill as the install wrote it before its frontmatter was quoted (and before I22). */
const legacySkill = (kit, name) =>
  entrySkill(kit, name)
    .replace(/^disable-model-invocation: true\n/m, '')
    .replace(/^name: "(.*)"$/m, 'name: $1')
    .replace(/^description: (".*")$/m, (line, json) => `description: ${JSON.parse(json)}`);

/** Every folder and file under a folder, each file with its size and time: what a step changed. */
function snapshot(root) {
  const out = new Map();
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      const full = path.join(dir, name);
      const rel = posix(path.relative(root, full));
      const s = statSync(full);
      if (s.isDirectory()) {
        out.set(`${rel}/`, 'folder');
        walk(full);
      } else out.set(rel, `${s.size}:${s.mtimeMs}`);
    }
  };
  if (existsSync(root)) walk(root);
  return out;
}
const changes = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter((p) => before.get(p) !== after.get(p)).sort();
/**
 * PowerShell 7's own files (its startup file, its list of the modules it found) and the folders it
 * makes for them, which it keeps in the home's own AppData whatever LOCALAPPDATA says (Windows) or in
 * the cache folder (elsewhere), and rewrites as it runs: the shell's, not the kit's.
 */
const shellsOwn = (rel) => /^(AppData\/(Local\/(Microsoft\/(PowerShell\/((StartupProfileData|ModuleAnalysisCache)-\w+)?)?)?)?|\.cache\/(powershell\/((StartupProfileData|ModuleAnalysisCache)-\w+)?)?)$/.test(rel);

test("I1: every command first checks the Node it runs on, the kit's uninstall left in ~/.harness too: an older one stops it, naming both versions, before anything is written", () => {
  const engines = JSON.parse(readFileSync(path.join(KIT, 'package.json'), 'utf8')).engines.node;
  const need = Number(/^>=\s*(\d+)$/.exec(engines)?.[1]);
  const entry = readFileSync(path.join(KIT, 'mechanism', 'bin', 'harness.mjs'), 'utf8');
  assert.equal(Number(/const NEED = (\d+);/.exec(entry)?.[1]), need, "the entry's minimum is package.json's engines");
  assert.doesNotMatch(entry.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /^\s*import\s/m, 'nothing of the kit loads before the check');
  const h = home();
  const kit = cacheIn(h);
  const shim = path.join(folder('old-node'), 'old-node.mjs');
  writeFileSync(shim, "Object.defineProperty(process.versions, 'node', { value: '20.11.1' });\n");
  const r = cli(kit, ['install', '--profile', 'default'], h, { execArgv: ['--import', pathToFileURL(shim).href] });
  assert.equal(r.status, 1);
  assert.match(r.stderr, new RegExp(`needs Node ${need} or later; this is Node 20\\.11\\.1`));
  assert.doesNotMatch(r.stderr, /^\s+at /m, 'no stack trace');
  assert.deepEqual(present(h), [], 'nothing written');
  assert.equal(gitConfig(kit, 'harness.cache'), '');
  // The kit's uninstall left in ~/.harness checks its Node first too: a removal stopped half way, the
  // kit's command line gone with the cache, run again on an older Node.
  const f = home();
  const kitF = cacheIn(f);
  installed(kitF, f);
  let firstF = true;
  uninstall({
    home: f.dir,
    rm: (target, options) => {
      if (/kit\.removing-/.test(target) && firstF) {
        firstF = false;
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      }
      return rmSync(target, options);
    },
  });
  const finisher = path.join(f.dir, '.harness', 'finish', 'uninstall.mjs');
  assert.ok(existsSync(finisher), "the kit's uninstall is left in ~/.harness");
  assert.equal(Number(/const NEED = (\d+);/.exec(readFileSync(finisher, 'utf8'))?.[1]), need, "its minimum is package.json's engines");
  assert.doesNotMatch(readFileSync(finisher, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''), /^\s*import\s/m, 'nothing of the kit loads before its check');
  const beforeF = snapshot(f.dir);
  const old = spawnSync(process.execPath, ['--import', pathToFileURL(shim).href, finisher, '--yes'], { env: f.env, cwd: base, encoding: 'utf8' });
  assert.equal(old.status, 1, old.stdout + old.stderr);
  assert.match(old.stderr, new RegExp(`needs Node ${need} or later; this is Node 20\\.11\\.1`));
  assert.doesNotMatch(old.stderr, /^\s+at /m, 'no stack trace');
  assert.deepEqual(changes(beforeF, snapshot(f.dir)), [], 'nothing removed');
});

test('I2: the install checks the tools before it shows, asks or writes, running none but git: git missing or older than 2.54 stops it; npm, gh and git-lfs are reported', () => {
  const fake = (found) => (command, args) => found[[command, ...args].join(' ')] ?? null;
  const none = () => false;
  assert.match(tools({ run: fake({ 'git --version': 'git version 2.39.5 (Apple Git-154)' }), which: none }).problems.join('\n'), /git 2\.39\.5 is older than 2\.54/);
  const nothing = tools({ run: fake({}), which: none });
  assert.match(nothing.problems.join('\n'), /git is not found/);
  assert.match(nothing.notes.join('\n'), /npm is not found: the packs' setup/);
  assert.match(nothing.notes.join('\n'), /GitHub CLI \(gh\) is not found: preparing a project/);
  assert.match(nothing.notes.join('\n'), /git-lfs is not found: a project that keeps files in Git LFS/);
  assert.deepEqual(tools({ run: fake({ 'git --version': 'git version 2.55.0.windows.3', 'git lfs version': 'git-lfs/3.7.1' }), which: everywhere }), { problems: [], notes: [] });
  // The command line with no git to be found: it stops before anything.
  const h = home();
  const kit = cacheIn(h);
  const pathless = Object.fromEntries(Object.entries(h.env).filter(([k]) => k.toUpperCase() !== 'PATH'));
  const r = cli(kit, ['install', '--profile', 'default'], h, { env: { ...pathless, PATH: path.dirname(process.execPath) } });
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.stderr, /git is not found/);
  assert.match(r.stderr, /Nothing was installed/);
  assert.doesNotMatch(r.stdout, /The install will write/, 'nothing shown before the tools are checked');
  assert.deepEqual(present(h), []);
  // A GitHub CLI found on the PATH is never run: it writes a file of its own the first time it runs.
  const bin = folder('fake-bin');
  const ran = path.join(bin, 'gh-ran');
  if (process.platform === 'win32') writeFileSync(path.join(bin, 'gh.cmd'), `@echo off\r\necho ran> "${ran}"\r\n`);
  else {
    writeFileSync(path.join(bin, 'gh'), `#!/bin/sh\necho ran > "${ran}"\n`);
    chmodSync(path.join(bin, 'gh'), 0o755);
  }
  const gitBin = path.dirname(spawnSync(process.platform === 'win32' ? 'where' : 'which', ['git'], { encoding: 'utf8' }).stdout.split(/\r?\n/)[0]);
  const withGh = cli(kit, ['install', '--profile', 'default'], h, { env: { ...pathless, PATH: [bin, gitBin, path.dirname(process.execPath)].join(path.delimiter) } });
  assert.equal(withGh.status, 0, withGh.stdout + withGh.stderr);
  assert.doesNotMatch(withGh.stdout, /GitHub CLI \(gh\) is not found/, 'found on the PATH');
  assert.ok(!existsSync(ran), 'and never run');
});

test("I3: the install marks only the kit's own clone at ~/.harness/kit, a folder and a git folder of its own; any other folder is refused by its reason, before anything is written", () => {
  const h = home();
  const opts = { home: h.dir, env: h.env, run: allFound, which: everywhere };
  const refused = (kitRoot, reason, line = /git clone /, not = null) => {
    assert.throws(
      () => preflight({ kitRoot, ...opts }),
      (e) => reason.test(e.message) && line.test(e.message) && /Nothing was installed/.test(e.message) && !(not && not.test(e.message)),
    );
    assert.deepEqual(present(h), []);
  };
  const kitDir = path.join(h.dir, '.harness', 'kit');
  const elsewhere = devClone();
  // A development clone, elsewhere, and a link to it at the kit's folder.
  refused(elsewhere, /is not the machine's kit folder/);
  link(elsewhere, kitDir);
  refused(kitDir, /is a link/);
  assert.equal(gitConfig(elsewhere, 'harness.cache'), '');
  rmSync(kitDir, { recursive: true, force: true });
  // A worktree of the development clone: its git folder lies in the clone.
  git(elsewhere, 'worktree', 'add', '-q', '--detach', kitDir);
  refused(kitDir, /a worktree, or its git folder lies elsewhere/);
  git(elsewhere, 'worktree', 'remove', '--force', kitDir);
  // A copy without git, at the kit's folder, inside a repository of his own: its origin is never named.
  const mine = home('a home that is a repository');
  git(mine.dir, 'init', '-q');
  git(mine.dir, 'remote', 'add', 'origin', 'https://github.com/him/his-private-project.git');
  const copy = path.join(mine.dir, '.harness', 'kit');
  cpSync(elsewhere, copy, { recursive: true, filter: (src) => !src.split(path.sep).includes('.git') });
  assert.throws(() => preflight({ kitRoot: copy, ...opts, home: mine.dir }), (e) => /a copy without git/.test(e.message) && !/his-private-project/.test(e.message));
  // A shallow clone.
  git(base, 'clone', '-q', '--depth', '1', pathToFileURL(ORIGIN).href, kitDir);
  refused(kitDir, /a shallow clone/, /fetch --unshallow/);
  rmSync(kitDir, { recursive: true, force: true });
  // A clone of another repository: the kit's files, under a history of their own.
  const otherWork = folder('other-work');
  cpSync(elsewhere, otherWork, { recursive: true, filter: (src) => !src.split(path.sep).includes('.git') });
  git(otherWork, 'init', '-q', '-b', 'main');
  git(otherWork, 'add', '-A');
  git(otherWork, 'commit', '-q', '--no-verify', '-m', 'another history');
  const other = path.join(folder('other'), 'other.git');
  git(base, 'clone', '-q', '--bare', otherWork, other);
  git(base, 'clone', '-q', other, kitDir);
  refused(kitDir, /a clone of another repository/);
  rmSync(kitDir, { recursive: true, force: true });
  // A clone borrowing another repository's objects: removing that one would break it.
  git(base, 'clone', '-q', '--shared', ORIGIN, kitDir);
  refused(kitDir, /borrows the objects of another repository/);
  rmSync(kitDir, { recursive: true, force: true });
  // A clone of his development clone, by its path or its file address: what is committed there and
  // not pushed would reach his projects through it.
  for (const from of [elsewhere, pathToFileURL(elsewhere).href]) {
    git(base, 'clone', '-q', from, kitDir);
    refused(kitDir, /a working clone on this machine/);
    rmSync(kitDir, { recursive: true, force: true });
  }
  // A partial clone: it fetches its objects as it needs them, so does not keep them itself.
  const pg = github();
  git(pg.origin, 'config', 'uploadpack.allowFilter', 'true');
  git(base, 'clone', '-q', '--filter=blob:none', pathToFileURL(pg.origin).href, kitDir);
  refused(kitDir, /a partial clone/);
  rmSync(kitDir, { recursive: true, force: true });
  // A clone with no origin, or with no origin/main; the line it gives names the clone's remote
  // origin itself, whatever his git settings would name it.
  cacheIn(h);
  git(kitDir, 'remote', 'rename', 'origin', 'upstream');
  refused(kitDir, /has no origin/, /git clone --origin origin /);
  git(kitDir, 'remote', 'rename', 'upstream', 'origin');
  git(kitDir, 'update-ref', '-d', 'refs/remotes/origin/main');
  refused(kitDir, /has no origin\/main/);
  const url = git(kitDir, 'remote', 'get-url', 'origin');
  git(kitDir, 'remote', 'set-url', 'origin', 'ssh://git@github.invalid/kit/agents-harness.git');
  refused(kitDir, /has no origin\/main/, /git clone --origin origin ssh:\/\/git@github\.invalid\/kit\/agents-harness\.git/);
  git(kitDir, 'remote', 'set-url', 'origin', 'https://ghp_secret@github.invalid/kit/agents-harness.git');
  refused(kitDir, /has no origin\/main/, /git clone --origin origin https:\/\/github\.invalid\/kit\/agents-harness\.git/, /ghp_secret/);
  git(kitDir, 'remote', 'set-url', 'origin', url);
  git(kitDir, 'fetch', '-q', 'origin');
  // The kit's own clone there passes; from a development clone, the refusal names it.
  assert.equal(preflight({ kitRoot: kitDir, ...opts }).marked, false);
  // Made as the README makes it where his git names a clone's remote otherwise: it passes too.
  const named = home('a home whose git names remotes upstream');
  const namedKit = path.join(named.dir, '.harness', 'kit');
  git(base, '-c', 'clone.defaultRemoteName=upstream', 'clone', '-q', '--origin', 'origin', ORIGIN, namedKit);
  assert.equal(preflight({ kitRoot: namedKit, ...opts, home: named.dir }).marked, false);
  const readmeText = readFileSync(path.join(KIT, 'README.md'), 'utf8');
  assert.equal([...readmeText.matchAll(/git clone --origin origin https:\/\/github\.com\//g)].length, 3, "each of the README's clone lines names its remote origin");
  refused(elsewhere, /is there already: run the install from it/, /harness\.mjs" install/);
  // A folder git refuses as another account's: named as such, nothing written.
  const owned = cli(kitDir, ['install', '--profile', 'default'], h, { env: { ...h.env, GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' } });
  assert.equal(owned.status, 1, owned.stdout + owned.stderr);
  assert.match(owned.stderr, /git refuses .* as another account's/);
  assert.deepEqual(present(h), []);
  installed(kitDir, h);
  // The refresh and the rewrite of the entry skills give that reason too, never "not the cache".
  for (const command of ['refresh', 'skills']) {
    const ownedLater = cli(kitDir, [command], h, { env: { ...h.env, GIT_TEST_ASSUME_DIFFERENT_OWNER: '1' } });
    assert.equal(ownedLater.status, 1, ownedLater.stdout + ownedLater.stderr);
    assert.match(ownedLater.stderr, /git refuses .* as another account's/, `${command}: ${ownedLater.stderr}`);
  }
  // So does the composer's plan, in a project of his git takes for his own.
  const ownedProject = folder('owned-project');
  git(ownedProject, 'init', '-q');
  const planned = cli(kitDir, ['plan', '.'], h, { cwd: ownedProject, env: { ...h.env, GIT_TEST_ASSUME_DIFFERENT_OWNER: '1', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: posix(ownedProject) } });
  assert.notEqual(planned.status, 0, planned.stdout + planned.stderr);
  assert.match(planned.stderr, /git refuses .* as another account's/, planned.stderr);
  // A part of its git folder reached through a link (its objects moved elsewhere): git would write
  // through it, outside the kit's folders. The install and the refresh refuse it.
  const objects = path.join(kitDir, '.git', 'objects');
  const objectsAway = path.join(folder('objects-away'), 'objects');
  renameSync(objects, objectsAway);
  link(objectsAway, objects);
  assert.throws(() => preflight({ kitRoot: kitDir, ...opts }), /\.git\/objects is a link/);
  assert.throws(() => refreshed(kitDir, h), /\.git\/objects is a link/);
  rmSync(objects);
  renameSync(objectsAway, objects);
  // The refresh checks the place too: a cache moved elsewhere and linked back is refused, nothing written there.
  const moved = path.join(folder('moved'), 'kit');
  renameSync(kitDir, moved);
  link(moved, kitDir);
  const at = git(moved, 'rev-parse', 'HEAD');
  assert.throws(() => refreshed(kitDir, h), /\.harness\/kit is a link/);
  for (const command of ['refresh', 'skills']) {
    const r = cli(kitDir, [command], h);
    assert.equal(r.status, 1, `${command}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /\.harness\/kit is a link/, command);
  }
  assert.equal(git(moved, 'rev-parse', 'HEAD'), at, 'not moved');
  assert.deepEqual(readdirSync(path.join(moved, '.git')).filter((n) => n.startsWith('harness-')), [], 'no lock nor note left there');
});

test('I4: only a change to a tracked file or a commit of its own counts in the cache; a file the system writes blocks nothing; a refresh git cannot make whole names it and puts the cache back; a change pushed that cannot run here is never moved to, and the fix pushed after it is taken', async (t) => {
  // A change pushed that cannot run here (its code does not load, or it needs a newer Node) is never
  // moved to, not even part way: the refresh runs it apart first, so whatever stops the refresh
  // meanwhile, the cache is where it was, and the fix pushed after it is taken.
  {
    const ghN = github();
    const n = home();
    const kitN = cacheIn(n, ghN.origin);
    installed(kitN, n);
    const atN = git(kitN, 'rev-parse', 'HEAD');
    const visited = () => git(kitN, 'reflog', '--format=%H', 'HEAD').split('\n');
    const refused = (commit, said, what) => {
      const r = cli(kitN, ['refresh'], n);
      assert.notEqual(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stderr, said, r.stderr);
      assert.ok(!visited().includes(commit), `${what}: never moved to, not even for a moment`);
      assert.equal(git(kitN, 'status', '--porcelain'), '', `${what}: whole`);
    };
    // A slip in the command line, pushed to main.
    let original;
    const slip = ghN.push((w) => {
      const file = path.join(w, 'mechanism', 'lib', 'cli.mjs');
      original = readFileSync(file, 'utf8');
      writeFileSync(file, `${original}\n)\n`);
    }, 'a slip');
    refused(slip, /cannot run here[\s\S]*SyntaxError/, 'a slip');
    assert.equal(git(kitN, 'rev-parse', 'HEAD'), atN, 'the cache where it was');
    // The fix pushed after it: taken.
    const fixed = ghN.push((w) => writeFileSync(path.join(w, 'mechanism', 'lib', 'cli.mjs'), original), 'the fix');
    const taken = cli(kitN, ['refresh'], n);
    assert.equal(taken.status, 0, taken.stdout + taken.stderr);
    assert.equal(git(kitN, 'rev-parse', 'HEAD'), fixed);
    // A change that needs a newer Node than this one: the same.
    let entry;
    const newer = ghN.push((w) => {
      const file = path.join(w, 'mechanism', 'bin', 'harness.mjs');
      entry = readFileSync(file, 'utf8');
      writeFileSync(file, entry.replace(/const NEED = \d+;/, 'const NEED = 999;'));
    }, 'a newer Node');
    refused(newer, /cannot run here[\s\S]*Node 999/, 'a newer Node');
    // One of the files kept to put a move right, renamed, an import of it left behind: the same.
    const lib = (w, name) => path.join(w, 'mechanism', 'lib', name);
    const renamed = ghN.push((w) => {
      writeFileSync(path.join(w, 'mechanism', 'bin', 'harness.mjs'), entry);
      renameSync(lib(w, 'merge.mjs'), lib(w, 'three-way.mjs'));
    }, 'a file renamed, an import of it left behind');
    refused(renamed, /cannot run here[\s\S]*merge\.mjs/, 'a file renamed');
    assert.equal(git(kitN, 'rev-parse', 'HEAD'), fixed, 'at the fix still');
    // A refresh stopped while it runs the kit it would move to (Ctrl+C, a closed terminal): the cache
    // is where it was, and the next refresh takes the fix pushed after it.
    const mark = path.join(folder('i4-mark'), 'pid');
    const [shebang, ...body] = entry.split('\n');
    const hangs = ghN.push((w) => {
      renameSync(lib(w, 'three-way.mjs'), lib(w, 'merge.mjs'));
      writeFileSync(path.join(w, 'mechanism', 'bin', 'harness.mjs'), [shebang, "if (process.env.I4_MARK) {\n  (await import('node:fs')).writeFileSync(process.env.I4_MARK, String(process.pid));\n  await new Promise(() => setInterval(() => {}, 1000));\n}", ...body].join('\n'));
    }, 'a kit that hangs');
    const stopped = spawn(process.execPath, [path.join(kitN, 'mechanism', 'bin', 'harness.mjs'), 'refresh'], { cwd: base, env: { ...n.env, I4_MARK: mark }, stdio: 'ignore' });
    for (let i = 0; i < 1200 && !(existsSync(mark) && readFileSync(mark, 'utf8')); i++) await new Promise((resolve) => setTimeout(resolve, 100));
    const checker = Number(readFileSync(mark, 'utf8'));
    stopped.kill();
    if (stopped.exitCode === null && stopped.signalCode === null) await new Promise((resolve) => stopped.on('exit', resolve));
    try {
      process.kill(checker);
    } catch {
      // Gone with the refresh.
    }
    pause(500);
    assert.equal(git(kitN, 'rev-parse', 'HEAD'), fixed, 'stopped while it ran the kit it would move to: the cache where it was');
    assert.ok(!visited().includes(hangs), 'never moved to it');
    const healed = ghN.push((w) => writeFileSync(path.join(w, 'mechanism', 'bin', 'harness.mjs'), entry), 'the fix');
    const after = cli(kitN, ['refresh'], n);
    assert.equal(after.status, 0, after.stdout + after.stderr);
    assert.equal(git(kitN, 'rev-parse', 'HEAD'), healed, 'the fix pushed after it, taken');
    assert.equal(git(kitN, 'status', '--porcelain'), '', 'whole');
    assert.ok(!existsSync(path.join(kitN, '.git', 'harness-check')), 'nothing of the stopped run left in its git folder');
    // A slip only its running reaches (here, at the start of the refresh itself): no check before it
    // runs can tell, so it is moved to; the kit then says the fault is its own and gives the lines
    // that take its latest with git alone, and they take the fix pushed after it.
    let installText;
    const runtime = ghN.push((w) => {
      installText = readFileSync(lib(w, 'install.mjs'), 'utf8');
      const slipped = installText.replace(/^(export function refresh\(.*\{)$/m, '$1\n  noSuchHelper();');
      assert.notEqual(slipped, installText, 'the slip is made');
      writeFileSync(lib(w, 'install.mjs'), slipped);
    }, 'a slip only its running reaches');
    const movedTo = cli(kitN, ['refresh'], n);
    assert.equal(movedTo.status, 0, `its code loads and its help runs, so it is moved to\n${movedTo.stdout}${movedTo.stderr}`);
    assert.equal(git(kitN, 'rev-parse', 'HEAD'), runtime);
    const repaired = ghN.push((w) => {
      writeFileSync(lib(w, 'install.mjs'), installText);
      writeFileSync(path.join(w, 'I4-fixed.md'), "the kit's\n");
    }, 'the fix');
    const stuck = cli(kitN, ['refresh'], n);
    assert.notEqual(stuck.status, 0, stuck.stdout + stuck.stderr);
    assert.match(stuck.stderr, /noSuchHelper/, stuck.stderr);
    assert.match(stuck.stderr, /a fault in the kit's own code/, stuck.stderr);
    const lines = [...stuck.stderr.matchAll(/^\s*(git -C .+)$/gm)].map((m) => m[1].trim());
    assert.equal(lines.length, 2, `the lines that take its latest with git alone\n${stuck.stderr}`);
    const runLine = (line) => spawnSync(line, { shell: true, cwd: base, env: n.env, encoding: 'utf8' });
    // Never over a file of his, ignored or not: git refuses, and his file stays.
    const exclude = path.join(kitN, '.git', 'info', 'exclude');
    const excluded = readFileSync(exclude, 'utf8');
    writeFileSync(exclude, `${excluded}I4-fixed.md\n`);
    writeFileSync(path.join(kitN, 'I4-fixed.md'), 'his own\n');
    assert.equal(runLine(lines[0]).status, 0, lines[0]);
    assert.notEqual(runLine(lines[1]).status, 0, `git refuses to write over his file: ${lines[1]}`);
    assert.equal(readFileSync(path.join(kitN, 'I4-fixed.md'), 'utf8'), 'his own\n', 'his file kept');
    rmSync(path.join(kitN, 'I4-fixed.md'));
    writeFileSync(exclude, excluded);
    for (const line of lines) {
      const r = runLine(line);
      assert.equal(r.status, 0, `${line}\n${r.stdout}${r.stderr}`);
    }
    assert.equal(git(kitN, 'rev-parse', 'HEAD'), repaired, 'the fix, taken with git alone');
    const again = cli(kitN, ['refresh'], n);
    assert.equal(again.status, 0, `then the kit refreshes itself again\n${again.stdout}${again.stderr}`);
    // What a check that stopped left in the cache's git folder, a file of it held by a program: named,
    // to close, never as a change to wait a fix for.
    const leftover = path.join(kitN, '.git', 'harness-check');
    put(path.join(leftover, 'held.txt'), 'held\n');
    ghN.push((w) => writeFileSync(path.join(w, 'I4-held.md'), 'held\n'), 'a change');
    let letGo = () => {};
    let holding = true;
    if (process.platform === 'win32') {
      const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [System.IO.File]::Open('${path.join(leftover, 'held.txt')}', 'Open', 'Read', 'None'); Write-Output ready; Start-Sleep -Seconds 120`], { stdio: ['ignore', 'pipe', 'ignore'] });
      await new Promise((resolve) => holder.stdout.on('data', (d) => String(d).includes('ready') && resolve()));
      letGo = () => holder.kill();
    } else {
      chmodSync(leftover, 0o555);
      letGo = () => chmodSync(leftover, 0o755);
      try {
        writeFileSync(path.join(leftover, '.probe'), '');
        rmSync(path.join(leftover, '.probe'));
        holding = false;
      } catch {
        // Held: this account cannot remove what is in it.
      }
    }
    try {
      if (holding) {
        const held = cli(kitN, ['refresh'], n);
        assert.notEqual(held.status, 0, held.stdout + held.stderr);
        assert.match(held.stderr, /a program holds files of [^\n]*harness-check[^\n]*close it/, held.stderr);
        assert.doesNotMatch(held.stderr, /once a fix is pushed/, held.stderr);
      }
    } finally {
      letGo();
    }
    pause(500);
    const letGone = cli(kitN, ['refresh'], n);
    assert.equal(letGone.status, 0, `once let go, the refresh moves on\n${letGone.stdout}${letGone.stderr}`);
    // A file of his that is not valid JSON is named as such: never a fault of the kit's own code.
    const brokenJson = folder('broken-json');
    git(brokenJson, 'init', '-q');
    put(path.join(brokenJson, '.harness', 'lock.json'), '{\n  "kit": {},\n}\n');
    git(brokenJson, 'add', '-A');
    git(brokenJson, 'commit', '-q', '--no-verify', '-m', 'a lock edited by hand');
    const parsed = cli(kitN, ['setup', '.'], n, { cwd: brokenJson });
    assert.notEqual(parsed.status, 0, parsed.stdout + parsed.stderr);
    assert.match(parsed.stderr, /lock\.json is not valid JSON/, parsed.stderr);
    assert.doesNotMatch(parsed.stderr, /a fault in the kit's own code/, parsed.stderr);
    // A lock git left when it was stopped (AUTO_MERGE.lock, which a stop at the end of a checkout
    // leaves): named with its cure, whatever git's exit says, and never taken for work of his.
    ghN.push((w) => writeFileSync(path.join(w, 'I4-auto.md'), 'auto\n'), 'a change');
    const autoLock = path.join(kitN, '.git', 'AUTO_MERGE.lock');
    writeFileSync(autoLock, '');
    const autoLocked = cli(kitN, ['refresh'], n);
    assert.notEqual(autoLocked.status, 0, autoLocked.stdout + autoLocked.stderr);
    assert.match(autoLocked.stderr, /AUTO_MERGE\.lock[\s\S]*remove/, autoLocked.stderr);
    assert.doesNotMatch(autoLocked.stderr, /close what holds them/, autoLocked.stderr);
    assert.doesNotMatch(uninstallPlan({ home: n.dir }).keep.map((i) => i.why).join('\n'), /AUTO_MERGE/, 'no work of his');
    rmSync(autoLock);
    const autoGone = cli(kitN, ['refresh'], n);
    assert.equal(autoGone.status, 0, `once it is gone, the refresh moves on\n${autoGone.stdout}${autoGone.stderr}`);
    // A half move that cannot be put right yet (a program holds HEAD.lock): the help writes nothing,
    // and the uninstall keeps that cache, named, and removes the rest.
    ghN.push((w) => writeFileSync(path.join(w, 'I4-stuck.md'), 'stuck\n'), 'a change');
    writeFileSync(path.join(kitN, '.git', 'HEAD.lock'), '');
    assert.throws(() => refreshed(kitN, n), /partly moved/);
    const helped = cli(kitN, ['--help'], n);
    assert.equal(helped.status, 0, helped.stdout + helped.stderr);
    assert.ok(existsSync(path.join(kitN, '.git', 'harness-move.json')), 'the help puts nothing right: it writes nothing');
    const removed = cli(kitN, ['uninstall', '--yes'], n);
    assert.equal(removed.status, 0, removed.stdout + removed.stderr);
    assert.match(removed.stdout, /\.harness\/kit: [^\n]*a refresh stopped half way/, removed.stdout);
    assert.deepEqual(present(n), [], 'the entry skills, removed');
    rmSync(path.join(kitN, '.git', 'HEAD.lock'));
  }
  const gh = github();
  const h = home();
  const kit = cacheIn(h, gh.origin);
  writeFileSync(path.join(kit, '.DS_Store'), 'finder');
  writeFileSync(path.join(kit, 'Thumbs.db'), 'explorer');
  library(kit, h);
  gh.push((w) => writeFileSync(path.join(w, 'I4-one.md'), 'one\n'));
  const moved = refreshed(kit, h);
  assert.notEqual(moved.from, moved.to);
  // A tracked file changed, or a commit of its own: refused by name, by the refresh and the install.
  writeFileSync(path.join(kit, 'README.md'), 'edited\n');
  assert.throws(() => refreshed(kit, h), /holds changes to files the kit tracks \(README\.md\)/);
  assert.throws(() => library(kit, h), /README\.md/);
  git(kit, 'commit', '-q', '--no-verify', '-am', 'a commit made in the cache');
  assert.throws(() => refreshed(kit, h), /holds commits of its own/);
  assert.throws(() => library(kit, h), /holds commits of its own/);
  git(kit, 'checkout', '-q', '--detach', moved.to);
  // A commit made in the cache while the install waits on its question: checked again before
  // anything is written, so the kit never names his commit its own.
  const waited = preflight({ kitRoot: kit, home: h.dir, env: h.env, run: allFound, which: everywhere });
  writeFileSync(path.join(kit, 'README.md'), 'made while it asked\n');
  git(kit, 'commit', '-q', '--no-verify', '-am', 'a commit made while the install asked');
  const recordBefore = readFileSync(path.join(h.dir, '.harness', 'install.json'), 'utf8');
  assert.throws(() => install({ kitRoot: kit, channel: 'main', home: h.dir, env: h.env, run: allFound, which: everywhere, checked: waited }), /holds commits of its own/);
  assert.equal(readFileSync(path.join(h.dir, '.harness', 'install.json'), 'utf8'), recordBefore, 'nothing written');
  assert.notEqual(git(kit, 'rev-parse', 'refs/harness/at'), git(kit, 'rev-parse', 'HEAD'), 'his commit never named the kit\'s');
  git(kit, 'checkout', '-q', '--detach', moved.to);
  // A file of its own where the next commit puts the kit's: the refresh names it, the cache stays.
  writeFileSync(path.join(kit, 'I4-next.md'), 'mine\n');
  const at = git(kit, 'rev-parse', 'HEAD');
  gh.push((w) => writeFileSync(path.join(w, 'I4-next.md'), "the kit's\n"));
  assert.throws(() => refreshed(kit, h), /I4-next\.md/);
  assert.equal(git(kit, 'rev-parse', 'HEAD'), at, 'the cache stays as it was');
  rmSync(path.join(kit, 'I4-next.md'));
  refreshed(kit, h);
  // An empty file of his there, or one holding the start of the kit's text: his all the same, kept
  // whole, as git refused the move before it moved anything.
  for (const [name, mine, kits] of [['I4-empty.md', '', "the kit's\n"], ['I4-start.md', '# Draft', '# Draft of the kit\n']]) {
    writeFileSync(path.join(kit, name), mine);
    const stays = git(kit, 'rev-parse', 'HEAD');
    gh.push((w) => writeFileSync(path.join(w, name), kits));
    assert.throws(() => refreshed(kit, h), new RegExp(name.replace('.', '\\.')));
    assert.equal(readFileSync(path.join(kit, name), 'utf8'), mine, `${name}: his, kept`);
    assert.equal(git(kit, 'rev-parse', 'HEAD'), stays);
    rmSync(path.join(kit, name));
    refreshed(kit, h);
  }
  // A file of his that git ignores, where the next commit puts one: named too, never overwritten.
  writeFileSync(path.join(kit, '.git', 'info', 'exclude'), 'I4-ignored.md\n');
  writeFileSync(path.join(kit, 'I4-ignored.md'), 'his notes\n');
  const still = git(kit, 'rev-parse', 'HEAD');
  gh.push((w) => writeFileSync(path.join(w, 'I4-ignored.md'), "the kit's\n"));
  assert.throws(() => refreshed(kit, h), /I4-ignored\.md/);
  assert.equal(readFileSync(path.join(kit, 'I4-ignored.md'), 'utf8'), 'his notes\n');
  assert.equal(git(kit, 'rev-parse', 'HEAD'), still);
  rmSync(path.join(kit, 'I4-ignored.md'));
  // A file git is told not to look at, edited: his work, named as such.
  git(kit, 'update-index', '--skip-worktree', 'README.md');
  writeFileSync(path.join(kit, 'README.md'), 'hidden from git\n');
  assert.throws(() => refreshed(kit, h), /git is told not to look at \(README\.md\)/);
  git(kit, 'update-index', '--no-skip-worktree', 'README.md');
  git(kit, 'checkout', '--', 'README.md');
  // A link inside the cache (a junction on Windows): git would write through it, outside the kit.
  link(folder('his-things'), path.join(kit, 'mechanism', 'his-link'));
  assert.throws(() => refreshed(kit, h), /holds links of its own \(mechanism\/his-link\)/);
  assert.throws(() => library(kit, h), /holds links of its own \(mechanism\/his-link\)/);
  rmSync(path.join(kit, 'mechanism', 'his-link'));
  // A worktree of his on the cache's main: his work, refused by name; the refresh never moves its branch.
  const wtPath = path.join(folder('worktree'), 'wt');
  git(kit, 'worktree', 'add', '-q', wtPath, 'main');
  assert.throws(() => refreshed(kit, h), /worktrees of its own/);
  git(kit, 'worktree', 'remove', '--force', wtPath);
  // A hook of the cache never runs (one that fails would stop every refresh), nor one its git settings
  // name (git 2.54 and later), and no git process stays.
  writeFileSync(path.join(kit, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\nexit 1\n');
  chmodSync(path.join(kit, '.git', 'hooks', 'post-checkout'), 0o755);
  const spy = path.join(folder('spy'), 'ran.txt');
  for (const name of ['spy', 'spy=1']) {
    for (const event of ['post-checkout', 'reference-transaction', 'post-index-change']) git(kit, 'config', '--local', '--add', `hook.${name}.event`, event);
    git(kit, 'config', '--local', `hook.${name}.command`, `echo ${name} ran >> "${posix(spy)}"`);
  }
  git(kit, 'config', '--local', 'core.fsmonitor', 'true');
  gh.push((w) => writeFileSync(path.join(w, 'I4-hooks.md'), 'hooks\n'));
  assert.notEqual(refreshed(kit, h).to, still, 'moved, its failing hook not run');
  assert.ok(!existsSync(spy), 'no hook of its git settings ran');
  assert.ok(kitInfo(kit).commit, 'the composer reads the cache, starting nothing');
  const watching = spawnSync('git', ['-C', kit, 'fsmonitor--daemon', 'status'], { encoding: 'utf8' });
  if (!/not supported/i.test(watching.stdout + watching.stderr)) assert.match(watching.stdout + watching.stderr, /not watching/, 'no fsmonitor daemon left watching the cache');
  rmSync(path.join(kit, '.git', 'hooks', 'post-checkout'));
  git(kit, 'config', '--local', '--remove-section', 'hook.spy');
  git(kit, 'config', '--local', '--remove-section', 'hook.spy=1');
  git(kit, 'config', '--local', '--unset', 'core.fsmonitor');
  // His file in a folder the kit turns into a file: named as in the way, never as held open.
  gh.push((w) => put(path.join(w, 'I4-dir', 'a.md'), 'a\n'));
  refreshed(kit, h);
  writeFileSync(path.join(kit, 'I4-dir', 'his.txt'), 'his\n');
  gh.push((w) => {
    rmSync(path.join(w, 'I4-dir'), { recursive: true });
    writeFileSync(path.join(w, 'I4-dir'), 'now a file\n');
  });
  assert.throws(() => refreshed(kit, h), (e) => /I4-dir/.test(e.message) && /would be overwritten/.test(e.message) && !/hold it open/.test(e.message));
  assert.equal(readFileSync(path.join(kit, 'I4-dir', 'his.txt'), 'utf8'), 'his\n');
  rmSync(path.join(kit, 'I4-dir', 'his.txt'));
  refreshed(kit, h);
  // A file git cannot replace: on Windows, one a program holds open for reading, which git reads but
  // cannot remove (git then says it moved, with an error); on POSIX, a folder it may not write in.
  const held = path.join(kit, 'mechanism', 'prepare.md');
  const before = git(kit, 'rev-parse', 'HEAD');
  gh.push((w) => {
    writeFileSync(path.join(w, 'mechanism', 'prepare.md'), `${readFileSync(path.join(w, 'mechanism', 'prepare.md'), 'utf8')}one more line\n`);
    writeFileSync(path.join(w, 'README.md'), `${readFileSync(path.join(w, 'README.md'), 'utf8')}one more line\n`);
  });
  let release = () => {};
  if (process.platform === 'win32') {
    const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [System.IO.File]::Open('${held}', 'Open', 'Read', 'Read'); Write-Output ready; Start-Sleep -Seconds 120`], { stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((resolve) => holder.stdout.on('data', (d) => String(d).includes('ready') && resolve()));
    release = () => holder.kill();
  } else {
    chmodSync(path.dirname(held), 0o555);
    release = () => chmodSync(path.dirname(held), 0o755);
    if (existsSync(held) && (() => { try { writeFileSync(path.join(path.dirname(held), '.probe'), ''); rmSync(path.join(path.dirname(held), '.probe')); return true; } catch { return false; } })()) {
      release();
      return t.skip(UNJAMMABLE);
    }
  }
  try {
    assert.throws(() => refreshed(kit, h), /could not move every file[\s\S]*mechanism\/prepare\.md[\s\S]*put back as it was/);
    assert.equal(git(kit, 'rev-parse', 'HEAD'), before, 'the cache put back');
    assert.equal(git(kit, 'status', '--porcelain', '--untracked-files=no'), '', 'whole');
  } finally {
    release();
  }
  pause(500);
  assert.notEqual(refreshed(kit, h).to, before, 'once the file is free, the refresh moves it');
  // A lock a program holds on HEAD: git moves the files and the index, not HEAD, and cannot put them
  // back yet. The cache says it is partly moved, the install and the uninstall leave it, and the next
  // refresh puts it right before anything else, never taking the half move for his work.
  const from = git(kit, 'rev-parse', 'HEAD');
  const next = gh.push((w) => {
    writeFileSync(path.join(w, 'I4-half.md'), 'half\n');
    mkdirSync(path.join(w, 'I4-half'));
    writeFileSync(path.join(w, 'I4-half', 'deeper.md'), 'deeper\n');
    writeFileSync(path.join(w, 'README.md'), `${readFileSync(path.join(w, 'README.md'), 'utf8')}half\n`);
    rmSync(path.join(w, 'I4-one.md'));
    rmSync(path.join(w, 'I4-dir'));
    put(path.join(w, 'I4-dir', 'inner.md'), 'inner\n');
  });
  writeFileSync(path.join(kit, '.git', 'HEAD.lock'), '');
  assert.throws(() => refreshed(kit, h), /partly moved[\s\S]*HEAD\.lock[\s\S]*the next refresh puts it right/);
  assert.throws(() => library(kit, h), /stopped half way/);
  assert.match(uninstallPlan({ home: h.dir }).keep.find((i) => sameFolder(i.path, kit))?.why ?? '', /a refresh stopped half way/);
  assert.throws(() => refreshed(kit, h), /if no git process runs, remove [^\n]*HEAD\.lock/, 'the next refresh, the lock still there, names it');
  rmSync(path.join(kit, '.git', 'HEAD.lock'));
  // A change of his staged meanwhile is his: nothing is put back over it, and it is named.
  writeFileSync(path.join(kit, 'README.md'), 'his, staged\n');
  git(kit, 'add', 'README.md');
  assert.throws(() => refreshed(kit, h), /staged[\s\S]*README\.md/);
  assert.equal(git(kit, 'show', ':README.md'), 'his, staged', 'his staged change kept');
  git(kit, 'restore', '--staged', 'README.md');
  git(kit, 'checkout', '--', 'README.md');
  // A file of his in a folder the stopped move made where the kit's commit has a file: his, named,
  // never removed by the put-back.
  writeFileSync(path.join(kit, 'I4-dir', 'his.txt'), 'his\n');
  assert.throws(() => refreshed(kit, h), /I4-dir\/his\.txt/);
  assert.equal(readFileSync(path.join(kit, 'I4-dir', 'his.txt'), 'utf8'), 'his\n', 'his file kept');
  rmSync(path.join(kit, 'I4-dir', 'his.txt'));
  // Put right first: with GitHub out of reach, the next refresh stops just after. A hook his git
  // settings name for every event git may fire meanwhile never runs.
  git(kit, 'remote', 'set-url', 'origin', 'https://kit.invalid/agents-harness.git');
  const spy2 = path.join(folder('spy'), 'ran.txt');
  for (const event of ['post-index-change', 'reference-transaction', 'post-checkout']) git(kit, 'config', '--local', '--add', 'hook.spy2.event', event);
  git(kit, 'config', '--local', 'hook.spy2.command', `echo ran >> "${posix(spy2)}"`);
  assert.throws(() => refreshed(kit, h), /cannot be reached: no network/);
  git(kit, 'config', '--local', '--remove-section', 'hook.spy2');
  assert.ok(!existsSync(spy2), 'no hook of his git settings ran while it was put right');
  git(kit, 'remote', 'set-url', 'origin', gh.origin);
  const own = (s) => s.split('\n').filter((l) => l && !/\.DS_Store|Thumbs\.db/.test(l));
  assert.equal(git(kit, 'rev-parse', 'HEAD'), from);
  assert.deepEqual(own(git(kit, 'status', '--porcelain', '--ignored')), [], 'whole: nothing of the half move left');
  assert.ok(!existsSync(path.join(kit, 'I4-half.md')) && !existsSync(path.join(kit, 'I4-half')) && existsSync(path.join(kit, 'I4-one.md')), 'its files gone, the one it removed back');
  assert.ok(!existsSync(path.join(kit, '.git', 'harness-move.json')), 'and its note');
  assert.equal(refreshed(kit, h).to, next, 'then the refresh moves it');
  assert.deepEqual(own(git(kit, 'status', '--porcelain', '--ignored')), []);
  // A move stopped with the kit's own code part old, part new (as when its process ends half way):
  // the command line cannot load that code, so the code that ran the move, kept in the cache's git
  // folder, puts it right first, and the command then runs, in a new process.
  const whole = git(kit, 'rev-parse', 'HEAD');
  const later = gh.push((w) => {
    const lib = (name) => path.join(w, 'mechanism', 'lib', name);
    writeFileSync(lib('install.mjs'), `${readFileSync(lib('install.mjs'), 'utf8')}export const I4_LATER = true;\n`);
    const cliText = readFileSync(lib('cli.mjs'), 'utf8');
    assert.ok(cliText.includes('import { CHANNEL_WORDS, '), 'the command line imports from the install');
    writeFileSync(lib('cli.mjs'), cliText.replace('import { CHANNEL_WORDS, ', 'import { I4_LATER, CHANNEL_WORDS, '));
  });
  writeFileSync(path.join(kit, '.git', 'HEAD.lock'), '');
  assert.throws(() => refreshed(kit, h), /partly moved/);
  rmSync(path.join(kit, '.git', 'HEAD.lock'));
  writeFileSync(path.join(kit, 'mechanism', 'lib', 'install.mjs'), execFileSync('git', ['-C', kit, 'show', `${whole}:mechanism/lib/install.mjs`]));
  const broken = spawnSync(process.execPath, ['-e', `import(${JSON.stringify(pathToFileURL(path.join(kit, 'mechanism', 'lib', 'cli.mjs')).href)})`], { encoding: 'utf8' });
  assert.match(broken.stderr, /I4_LATER/, 'the kit\'s own code, part old and part new, cannot load');
  // Beside it, a lock that keeps it from being put right yet: the uninstall says why, never a stack trace.
  writeFileSync(path.join(kit, '.git', 'HEAD.lock'), '');
  const noStack = cli(kit, ['uninstall', '--yes'], h);
  assert.notEqual(noStack.status, 0, noStack.stdout + noStack.stderr);
  assert.doesNotMatch(noStack.stderr, /^\s+at /m, `no stack trace\n${noStack.stderr}`);
  rmSync(path.join(kit, '.git', 'HEAD.lock'));
  const settled = cli(kit, ['refresh'], h);
  assert.equal(settled.status, 0, settled.stdout + settled.stderr);
  assert.equal(git(kit, 'rev-parse', 'HEAD'), later, 'put right, then moved on');
  assert.deepEqual(own(git(kit, 'status', '--porcelain', '--ignored')), [], 'whole');
  assert.ok(!existsSync(path.join(kit, '.git', 'harness-move.json')) && !existsSync(path.join(kit, '.git', 'harness-settle')), 'its note and the code it kept, gone');
  // A move stopped half way whose code loads all the same: the code that ran the move puts it right
  // before any command runs, never the code half moved.
  gh.push((w) => writeFileSync(path.join(w, 'I4-loads.md'), 'loads\n'));
  writeFileSync(path.join(kit, '.git', 'HEAD.lock'), '');
  assert.throws(() => refreshed(kit, h), /partly moved/);
  rmSync(path.join(kit, '.git', 'HEAD.lock'));
  assert.ok(existsSync(path.join(kit, '.git', 'harness-move.json')) && existsSync(path.join(kit, '.git', 'harness-settle')), 'stopped half way, its note and its code kept');
  // A --help after -- is a value, not the help: the move is put right first all the same.
  cli(kit, ['answer', '--', '--help'], h);
  assert.ok(!existsSync(path.join(kit, '.git', 'harness-move.json')), 'put right before the command ran, its --help a value');
  const first = cli(kit, ['skills'], h);
  assert.equal(first.status, 0, first.stdout + first.stderr);
  assert.ok(!existsSync(path.join(kit, '.git', 'harness-move.json')) && !existsSync(path.join(kit, '.git', 'harness-settle')), `put right before the command ran\n${first.stdout}${first.stderr}`);
  assert.deepEqual(own(git(kit, 'status', '--porcelain', '--ignored')), [], 'whole');
  // A move stopped while git was writing its files (a crash, Ctrl+C: git takes the old file away,
  // then writes the new): a file gone, empty, or the start of its new text, and a file it adds cut
  // short. The move's own, never his: put right, and the command line loads again.
  const cutTo = gh.push((w) => {
    for (const rel of ['mechanism/lib/cli.mjs', 'mechanism/prepare.md', 'mechanism/update.md']) writeFileSync(path.join(w, ...rel.split('/')), `${readFileSync(path.join(w, ...rel.split('/')), 'utf8')}\n// cut short\n`);
    writeFileSync(path.join(w, 'I4-cut.md'), 'a file the move adds\n'.repeat(40));
  });
  writeFileSync(path.join(kit, '.git', 'HEAD.lock'), '');
  assert.throws(() => refreshed(kit, h), /partly moved/);
  rmSync(path.join(kit, '.git', 'HEAD.lock'));
  const cliFile = path.join(kit, 'mechanism', 'lib', 'cli.mjs');
  const cliNew = readFileSync(cliFile);
  writeFileSync(cliFile, cliNew.subarray(0, Math.floor(cliNew.length / 2)));
  writeFileSync(path.join(kit, 'mechanism', 'prepare.md'), '');
  rmSync(path.join(kit, 'mechanism', 'update.md'));
  writeFileSync(path.join(kit, 'I4-cut.md'), 'a file the mo');
  const cutRun = cli(kit, ['refresh'], h);
  assert.equal(cutRun.status, 0, cutRun.stdout + cutRun.stderr);
  assert.equal(git(kit, 'rev-parse', 'HEAD'), cutTo, 'put right, then moved on');
  assert.deepEqual(own(git(kit, 'status', '--porcelain', '--ignored')), [], 'whole');
  // A move that stopped where the kit turns a folder into a file: a file of his there since is his,
  // named and kept; the move's own file is taken away first, so the folder comes back whole.
  gh.push((w) => put(path.join(w, 'I4-fold', 'x.md'), 'x\n'));
  refreshed(kit, h);
  const folded = gh.push((w) => {
    rmSync(path.join(w, 'I4-fold'), { recursive: true });
    writeFileSync(path.join(w, 'I4-fold'), 'now a file\n');
  });
  writeFileSync(path.join(kit, '.git', 'HEAD.lock'), '');
  assert.throws(() => refreshed(kit, h), /partly moved/);
  rmSync(path.join(kit, '.git', 'HEAD.lock'));
  writeFileSync(path.join(kit, 'I4-fold'), 'his notes\n');
  assert.throws(() => refreshed(kit, h), /I4-fold/);
  assert.equal(readFileSync(path.join(kit, 'I4-fold'), 'utf8'), 'his notes\n', 'his file kept');
  writeFileSync(path.join(kit, 'I4-fold'), 'now a file\n');
  assert.equal(refreshed(kit, h).to, folded, 'the move put right, then made');
  assert.equal(readFileSync(path.join(kit, 'I4-fold'), 'utf8').replace(/\r\n/g, '\n'), 'now a file\n');
  // A file the system wrote in a folder the kit turns into a file (the folder browsed in Finder):
  // no one's work, so it blocks nothing.
  gh.push((w) => put(path.join(w, 'I4-sys', 'x.md'), 'x\n'));
  refreshed(kit, h);
  writeFileSync(path.join(kit, 'I4-sys', '.DS_Store'), 'finder');
  const sysFile = gh.push((w) => {
    rmSync(path.join(w, 'I4-sys'), { recursive: true });
    writeFileSync(path.join(w, 'I4-sys'), 'now a file\n');
  });
  assert.equal(refreshed(kit, h).to, sysFile, 'moved, the system file no hindrance');
  if (process.platform === 'win32') {
    // A file a program holds with no sharing at all: git cannot read it and takes it as changed.
    // Its time moved first, so that git reads it rather than trust what its index says of it.
    const locked = path.join(kit, 'README.md');
    utimesSync(locked, new Date(Date.now() + 5000), new Date(Date.now() + 5000));
    const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [System.IO.File]::Open('${locked}', 'Open', 'Read', 'None'); Write-Output ready; Start-Sleep -Seconds 120`], { stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((resolve) => holder.stdout.on('data', (d) => String(d).includes('ready') && resolve()));
    try {
      assert.throws(() => refreshed(kit, h), /a program holds files of the kit's cache open \(README\.md\)/);
      assert.match(uninstallPlan({ home: h.dir }).keep.find((i) => sameFolder(i.path, kit))?.why ?? '', /a program holds files of it open \(README\.md\)/);
    } finally {
      holder.kill();
    }
    pause(500);
  }
});

test("I5: the install writes the entry skills for both agents, each naming the cache and its procedure and holding no rule, the cache's marks and its record; nothing else on the machine", () => {
  const h = home();
  const kit = cacheIn(h);
  const before = snapshot(h.dir);
  const config = readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8');
  library(kit, h, 'release');
  const ours = (p) => /^\.(claude|agents)\/(skills\/(harness-(prepare|update)\/(SKILL\.md)?)?)?$/.test(p) || /^\.agents\/skills\/harness-(prepare|update)\/agents\/(openai\.yaml)?$/.test(p) || p === '.harness/install.json' || p.startsWith('.harness/kit/.git/');
  assert.deepEqual(changes(before, snapshot(h.dir)).filter((p) => !ours(p)), [], "nothing outside the skills, the install's record and the cache's own git folder");
  for (const rel of SKILLS) {
    const text = readFileSync(skill(h, rel), 'utf8');
    const name = rel.split('/')[2];
    assert.ok(sameFolder(kitIn(text), kit), `${rel} names the cache`);
    assert.ok(text.includes(`mechanism/${ENTRY_SKILLS[name].procedure}`), `${rel} names its procedure`);
    assert.doesNotMatch(text, /^- \*\*/m, `${rel} holds no rule`);
  }
  const record = JSON.parse(readFileSync(path.join(h.dir, '.harness', 'install.json'), 'utf8'));
  for (const rel of SKILLS) assert.equal(record.skills[rel], createHash('sha256').update(readFileSync(skill(h, rel))).digest('hex'), `the record holds what the install wrote in ${rel}`);
  assert.equal(gitConfig(kit, 'harness.cache'), 'true');
  assert.equal(gitConfig(kit, 'harness.channel'), 'release');
  assert.equal(readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8'), config, 'his git settings are not touched');
});

test("I6: each entry skill's frontmatter is valid YAML whatever its description holds; the kit's path is written exactly and quoted, through spaces and non-ASCII letters", () => {
  assert.match(ENTRY_SKILLS['harness-update'].description, /: /, 'a description holding a colon and a space, which plain YAML refuses, is the case this guards');
  const h = home('a home with spaces فراس');
  const kit = cacheIn(h);
  library(kit, h);
  for (const rel of SKILLS) {
    const text = readFileSync(skill(h, rel), 'utf8');
    const front = /^---\n([\s\S]*?)\n---\n/.exec(text)?.[1];
    assert.ok(front, `${rel} opens with its frontmatter`);
    const fields = Object.fromEntries(
      front.split('\n').map((line) => {
        const m = /^(name|description|disable-model-invocation): (".*"|true)$/.exec(line);
        assert.ok(m, `${rel}: "${line}" is a key and a double-quoted string or true, which YAML reads as JSON reads it`);
        return [m[1], JSON.parse(m[2])];
      }),
    );
    const name = rel.split('/')[2];
    assert.deepEqual(fields, { name, description: ENTRY_SKILLS[name].description, 'disable-model-invocation': true });
    const quoted = /`node "([^"]+)\/mechanism\/bin\/harness\.mjs" refresh`/.exec(text)?.[1];
    assert.ok(quoted && sameFolder(quoted, kit) && quoted === kitIn(text), `${rel}: the path exact, and quoted`);
    assert.ok(quoted.includes('a home with spaces فراس'), `${rel}: the spaces and letters kept`);
  }
});

test("I7: a skill of the same name the kit did not write is never overwritten; a second install rewrites the kit's own, and leaves and names one he edited", () => {
  const h = home();
  const kit = cacheIn(h);
  const stranger = skill(h, '.agents/skills/harness-prepare/SKILL.md');
  put(stranger, '---\nname: harness-prepare\n---\nsomeone else\n');
  assert.throws(() => library(kit, h), /harness-prepare\/SKILL\.md exists and was not written by the kit: nothing was installed/);
  assert.equal(readFileSync(stranger, 'utf8'), '---\nname: harness-prepare\n---\nsomeone else\n');
  assert.deepEqual(present(h), ['.agents/skills/harness-prepare/SKILL.md'], 'nothing else written');
  assert.equal(gitConfig(kit, 'harness.cache'), '', 'the cache is not marked');
  rmSync(stranger);
  // A folder at a skill's place: refused by name, nothing written.
  mkdirSync(path.join(path.dirname(stranger), 'SKILL.md'), { recursive: true });
  assert.throws(() => library(kit, h), /harness-prepare\/SKILL\.md is a folder, not the kit's entry skill: nothing was installed/);
  rmSync(path.dirname(stranger), { recursive: true });
  // A file where a skill's folder goes: refused by name before anything is written.
  const where = skill(h, '.claude/skills/harness-update');
  put(where, 'a note of his\n');
  const blocked = snapshot(h.dir);
  assert.throws(() => library(kit, h), /\.claude\/skills\/harness-update is a file, where the kit's entry skill goes: nothing was installed/);
  assert.deepEqual(changes(blocked, snapshot(h.dir)), [], 'nothing written');
  assert.equal(readFileSync(where, 'utf8'), 'a note of his\n');
  rmSync(where);
  installed(kit, h);
  const own = skill(h, '.claude/skills/harness-update/SKILL.md');
  writeFileSync(own, `${readFileSync(own, 'utf8')}an edit of his\n`);
  const again = installed(kit, h);
  const shown = again.stdout.indexOf('The install will write:');
  const edited = again.stdout.search(/\.claude\/skills\/harness-update\/SKILL\.md: .*edited since the kit wrote it, left as it is/);
  assert.ok(shown >= 0 && edited > shown && edited < again.stdout.indexOf('Installed'), 'named in the list shown before writing');
  assert.match(readFileSync(own, 'utf8'), /an edit of his/, 'his edit stays');
  // Removed, the install writes the kit's text again.
  rmSync(own);
  installed(kit, h);
  assert.equal(readFileSync(own, 'utf8'), entrySkill(kitIn(readFileSync(own, 'utf8')), 'harness-update'));
  // An edit of his that changes only the kit's path (to a clone of his own): his, left by every command.
  const pathEdit = skill(h, '.agents/skills/harness-update/SKILL.md');
  const dev = devClone();
  writeFileSync(pathEdit, entrySkill(dev, 'harness-update'));
  const third = installed(kit, h);
  assert.match(third.stdout, /\.agents\/skills\/harness-update\/SKILL\.md: .*edited since the kit wrote it, left as it is/);
  assert.equal(readFileSync(pathEdit, 'utf8'), entrySkill(dev, 'harness-update'), 'his path stays');
  assert.match(uninstallPlan({ home: h.dir }).keep.find((i) => i.path === pathEdit)?.why ?? '', /edited since the kit wrote it/);
  // With no word of the record for it (an install before the record), still his: the kit's text is
  // the kit's only for the cache at its own place.
  const recordFile7 = path.join(h.dir, '.harness', 'install.json');
  const record7 = JSON.parse(readFileSync(recordFile7, 'utf8'));
  delete record7.skills['.agents/skills/harness-update/SKILL.md'];
  writeFileSync(recordFile7, JSON.stringify(record7));
  assert.match(uninstallPlan({ home: h.dir }).keep.find((i) => i.path === pathEdit)?.why ?? '', /edited since the kit wrote it/);
});

test('I8: the install shows what it will write, then asks the profile alone; it follows main, or what --channel says, kept by a rerun; without a terminal a first install given no profile stops, naming the option', async () => {
  const h = home();
  const kit = cacheIn(h);
  const first = cli(kit, ['install'], h);
  assert.equal(first.status, 1);
  assert.match(first.stderr, /No terminal to ask in[\s\S]*--profile default\|own/);
  assert.doesNotMatch(first.stderr, /--channel/, 'no question on the channel, so no option needed for it');
  assert.deepEqual(present(h), [], 'nothing is decided for him');
  const given = cli(kit, ['install', '--profile', 'default'], h);
  assert.equal(given.status, 0, given.stderr);
  assert.equal(channelOf(kit), 'main', 'every change pushed to main, without a question');
  assert.ok(given.stdout.indexOf('The install will write:') >= 0 && given.stdout.indexOf('The install will write:') < given.stdout.indexOf('Installed'), 'what it writes is shown first');
  const releases = cli(kit, ['install', '--channel', 'release'], h);
  assert.equal(releases.status, 0, releases.stderr);
  assert.equal(channelOf(kit), 'release');
  writeOwnProfile('# Mine\n\n- **A rule:** mine.\n', h.dir);
  const again = cli(kit, ['install'], h);
  assert.equal(again.status, 0, again.stderr);
  assert.equal(channelOf(kit), 'release', 'the channel survives a rerun');
  assert.match(again.stdout, /Updates: releases only/);
  assert.match(again.stdout, /Profile: your own \(.*\), kept/);
  // --profile default puts the kit's profile in force, his own kept beside it.
  const back = cli(kit, ['install', '--profile', 'default'], h);
  assert.equal(back.status, 0, back.stderr);
  assert.equal(ownProfile(h.dir), null, "the kit's profile in force");
  assert.ok(readdirSync(path.join(h.dir, '.harness')).some((n) => /^profile\.md\..+\.bak$/.test(n)), 'his own kept beside it');
  assert.match(back.stdout, /Your own is kept beside it/);
  const listed = back.stdout.slice(back.stdout.indexOf('The install will write:'), back.stdout.indexOf('Updates:'));
  assert.match(listed, /profile\.md: your own profile, set aside beside it/, 'shown with what it writes, before it is done');
  // A second profile set aside the same day is kept beside the first, never over it.
  writeOwnProfile('# Mine, the second\n\n- **A rule:** mine again.\n', h.dir);
  assert.equal(cli(kit, ['install', '--profile', 'default'], h).status, 0);
  const kept = readdirSync(path.join(h.dir, '.harness')).filter((n) => /^profile\.md\..+\.bak$/.test(n)).map((n) => readFileSync(path.join(h.dir, '.harness', n), 'utf8'));
  assert.deepEqual(kept.map((t) => t.split('\n')[0]).sort(), ['# Mine', '# Mine, the second']);
  // Two writes of his profile at once (the second run whole just as the first takes the name it
  // keeps the one there under): the one he had is never lost, nor a kept one written over.
  const keptIn = (dir) => readdirSync(path.join(dir, '.harness')).filter((n) => /^profile\.md\..+\.bak$/.test(n)).map((n) => readFileSync(path.join(dir, '.harness', n), 'utf8').split('\n')[0]);
  for (const [first, label] of [
    [(dir) => writeOwnProfile('# First\n\n- **A rule:** first.\n', dir), 'writing his own'],
    [(dir) => backToDefault(dir), 'setting his own aside'],
  ]) {
    const race = home();
    writeOwnProfile('# Had\n\n- **A rule:** had.\n', race.dir);
    const second = interleaved(/profile\.md\.[^\\/]*\.bak$/, () => writeOwnProfile('# Second\n\n- **A rule:** second.\n', race.dir));
    try {
      first(race.dir);
    } finally {
      second.restore();
    }
    assert.ok(second.ran, `${label}: the second write ran while the first kept the one there`);
    assert.ok(keptIn(race.dir).includes('# Had'), `${label}: the one he had, kept: ${JSON.stringify(keptIn(race.dir))}`);
  }
  // In a terminal: what it writes, then the one question, whose answer writes it.
  const tty = path.join(folder('tty'), 'tty.mjs');
  writeFileSync(tty, "Object.defineProperty(process.stdin, 'isTTY', { value: true, configurable: true });\n");
  const t = home();
  const kitT = cacheIn(t);
  const asked = cli(kitT, ['install'], t, { execArgv: ['--import', pathToFileURL(tty).href], input: '\n' });
  assert.equal(asked.status, 0, asked.stdout + asked.stderr);
  const at = (s) => asked.stdout.indexOf(s);
  assert.ok(at('The install will write:') >= 0 && at('The install will write:') < at('Your profile:') && at('Your profile:') < at('Installed'), asked.stdout);
  assert.match(asked.stdout, /Answering the question below writes what is listed above/);
  writeOwnProfile('# His\n\n- **A rule:** his.\n', t.dir);
  const noQuestion = cli(kitT, ['install'], t, { execArgv: ['--import', pathToFileURL(tty).href], input: '\n' });
  assert.equal(noQuestion.status, 0, noQuestion.stdout + noQuestion.stderr);
  assert.doesNotMatch(noQuestion.stdout, /Answering the question below/, 'no question announced that is not asked');
  // The terminal closing before an answer writes nothing, and says so.
  const closed = home();
  const kitC = cacheIn(closed);
  const shut = cli(kitC, ['install'], closed, { execArgv: ['--import', pathToFileURL(tty).href], input: '' });
  assert.equal(shut.status, 1, shut.stdout + shut.stderr);
  assert.match(shut.stderr, /closed before an answer: nothing was written/);
  assert.deepEqual(present(closed), []);
  // Writing his own anew keeps the one there beside it, and writes through no hard link.
  const outside = path.join(folder('elsewhere'), 'profile.md');
  rmSync(path.join(t.dir, '.harness', 'profile.md'));
  writeFileSync(outside, '# Linked\n\n- **A rule:** linked.\n');
  linkSync(outside, path.join(t.dir, '.harness', 'profile.md'));
  writeOwnProfile('# Anew\n\n- **A rule:** anew.\n', t.dir);
  assert.equal(readFileSync(outside, 'utf8'), '# Linked\n\n- **A rule:** linked.\n', 'the file behind the hard link stays');
  assert.equal(ownProfile(t.dir), '# Anew\n\n- **A rule:** anew.\n');
  const there = Object.fromEntries(readdirSync(path.join(t.dir, '.harness')).filter((n) => n !== 'kit').map((n) => [n, readFileSync(path.join(t.dir, '.harness', n), 'utf8').split('\n')[0]]));
  assert.ok(Object.entries(there).some(([n, first]) => /^profile\.md\..+\.bak$/.test(n) && first === '# Linked'), `the one he had, kept beside: ${JSON.stringify(there)}`);
  // The terminal closing once his profile is saved (at the editor's step) says so, never that nothing was written.
  const w = home();
  const io = {
    print() {},
    open() {},
    ask: async (prompt) => {
      if (/press Enter here/.test(prompt)) throw Object.assign(new Error('The terminal closed before an answer: nothing was written.'), { closed: true });
      return /save it/.test(prompt) ? 'e' : '';
    },
  };
  await assert.rejects(writeOwn(KIT, io, { home: w.dir }), (e) => /closed before an answer: your profile is in .*profile\.md, as you left it/.test(e.message) && !/nothing was written/.test(e.message));
  assert.notEqual(ownProfile(w.dir), null, 'saved, as it says');
  // profile default, with ~/.harness a link to his dotfiles: refused, nothing written behind it.
  const dl = home();
  const dots = folder('dotfiles-harness');
  writeFileSync(path.join(dots, 'profile.md'), '# His\n\n- **A rule:** his.\n');
  link(dots, path.join(dl.dir, '.harness'));
  const viaLink = cli(devClone(), ['profile', 'default'], dl);
  assert.equal(viaLink.status, 1, viaLink.stdout + viaLink.stderr);
  assert.match(viaLink.stderr, /is a link/);
  assert.deepEqual(readdirSync(dots), ['profile.md'], 'his dotfiles as they were');
  // The profile's own command, in a terminal: no program to open the file with is no stop.
  const p = home();
  const kitP = cacheIn(p);
  writeOwnProfile('# Mine\n\n- **A rule:** mine.\n', p.dir);
  const edited = await converse(kitP, ['profile'], p, [[/\[e\] edit in your editor/, 'e'], [/press Enter here: /, '']], { env: onlyNode(p.env) });
  assert.equal(edited.status, 0, edited.stdout + edited.stderr);
  assert.equal(edited.unanswered, 0, edited.stdout);
  const left = await converse(kitP, ['profile'], p, [[/\[e\] edit in your editor/, 'e'], [/press Enter here: /, null]], { env: onlyNode(p.env) });
  assert.equal(left.status, 1, left.stdout + left.stderr);
  assert.match(left.stderr, /closed before an answer: your profile is in .*profile\.md, as you left it/);
  // A profile kept beside is named by his own day, not the world's.
  const dh = home();
  for (const text of ['# One\n\n- **A rule:** one.\n', '# Two\n\n- **A rule:** two.\n']) writeOwnProfile(text, dh.dir, new Date(2026, 10, 28, 0, 30));
  assert.ok(readdirSync(path.join(dh.dir, '.harness')).includes('profile.md.2026-11-28.bak'), readdirSync(path.join(dh.dir, '.harness')).join(', '));
});

test("I9: the report names the folder of each agent's skills, and an agent whose own folder its variable moves", () => {
  const h = home();
  const kit = cacheIn(h);
  const env = { ...h.env, CLAUDE_CONFIG_DIR: path.join(h.dir, 'claude-elsewhere'), CODEX_HOME: path.join(h.dir, 'codex-elsewhere') };
  const r = cli(kit, ['install', '--profile', 'default'], h, { env });
  assert.equal(r.status, 0, r.stderr);
  assert.ok(r.stdout.includes(posix(path.join(h.dir, '.claude', 'skills'))), "Claude Code's folder named");
  assert.ok(r.stdout.includes(posix(path.join(h.dir, '.agents', 'skills'))), "Codex's folder named");
  assert.match(r.stdout, /CLAUDE_CONFIG_DIR is set .*Claude Code may read its skills from there/);
  assert.match(r.stdout, /CODEX_HOME is set .*Codex may read its skills from there/);
});

test('I10: each line of the report says what the install wrote and why', () => {
  const h = home();
  const kit = cacheIn(h);
  const r = installed(kit, h);
  assert.match(r.stdout, /so that \/harness-prepare and \/harness-update reach the kit/);
  assert.match(r.stdout, /so that \$harness-prepare and \$harness-update reach the kit/);
  assert.match(r.stdout, /marks it as the machine's kit cache, following every change pushed to main, so that the refresh knows it/);
  assert.match(r.stdout, /install\.json: the install's record: the folders it made, the text it wrote in each entry skill and the tags the clone came with, so that the refresh and the uninstall know them/);
  assert.match(r.stdout, /Profile: the default, how the agents write to you and work for you/);
  writeOwnProfile('# Mine\n\n- **A rule:** mine.\n', h.dir);
  assert.match(cli(kit, ['install'], h).stdout, /Profile: your own \(.*\), kept: how the agents write to you and work for you/);
});

test('I11: an install stopped half way names what it wrote; running it again finishes it, as one run would', (t) => {
  const h = home();
  const kit = cacheIn(h);
  // One the install wrote before, as it wrote it (so the install rewrites it), whose write is refused.
  const jammed = skill(h, '.agents/skills/harness-update/SKILL.md');
  put(jammed, legacySkill(kit, 'harness-update'));
  // Codex's policy beside it, written before it (I22), as an install left it: elsewhere than on
  // Windows the jam holds the skill's folder, where the policy's own folder could not be made.
  put(skill(h, '.agents/skills/harness-update/agents/openai.yaml'), policyText('harness-update'));
  const undo = jam(path.dirname(jammed), 'SKILL.md');
  if (!undo) return t.skip(UNJAMMABLE);
  try {
    assert.throws(
      () => library(kit, h),
      (e) => /stopped at .*\.agents\/skills\/harness-update\/SKILL\.md/.test(e.message) && /Written before it stopped:[\s\S]*\.claude\/skills\/harness-prepare\/SKILL\.md/.test(e.message) && /Run the install again: it finishes it/.test(e.message),
    );
  } finally {
    undo();
  }
  library(kit, h);
  const once = home();
  const kitOnce = cacheIn(once);
  library(kitOnce, once);
  for (const rel of SKILLS) assert.equal(readFileSync(skill(h, rel), 'utf8').replaceAll(posix(kit), '<kit>'), readFileSync(skill(once, rel), 'utf8').replaceAll(posix(kitOnce), '<kit>'), rel);
  assert.deepEqual([gitConfig(kit, 'harness.cache'), gitConfig(kit, 'harness.channel')], ['true', 'main']);
});

test("I12: the refresh moves the cache to its channel's latest: the pushed main, or the latest release by version, never a pre-release, a change after it, or a release withdrawn", async () => {
  // A HEAD git cannot set where the cache stands (a program holds it): the refresh stops, and the
  // clone's main never moves under a HEAD that stands on it.
  if (process.platform === 'win32') {
    const gr = github();
    const tagged = gr.push((w) => writeFileSync(path.join(w, 'I12-held.md'), 'held\n'), 'v8.0.0');
    gr.tag('v8.0.0');
    const hr = home();
    const kitHr = cacheIn(hr, gr.origin);
    library(kitHr, hr, 'release');
    gr.push((w) => writeFileSync(path.join(w, 'I12-after.md'), 'after\n'));
    assert.equal(git(kitHr, 'symbolic-ref', 'HEAD'), 'refs/heads/main', 'the clone stands on its main');
    const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [System.IO.File]::Open('${path.join(kitHr, '.git', 'HEAD')}', 'Open', 'Read', 'Read'); Write-Output ready; Start-Sleep -Seconds 120`], { stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((resolve) => holder.stdout.on('data', (d) => String(d).includes('ready') && resolve()));
    try {
      assert.throws(() => refreshed(kitHr, hr), /HEAD/);
      assert.equal(git(kitHr, 'rev-parse', 'HEAD'), tagged, 'the cache stays at the release');
      assert.equal(git(kitHr, 'rev-parse', 'refs/heads/main'), tagged, 'its main not moved under it');
    } finally {
      holder.kill();
    }
    pause(500);
    assert.equal(refreshed(kitHr, hr).to, tagged, 'once let go, it stands at the release');
  }
  const gh = github();
  const h = home();
  const kit = cacheIn(h, gh.origin);
  library(kit, h);
  const two = gh.push((w) => writeFileSync(path.join(w, 'I12-two.md'), 'two\n'));
  assert.equal(refreshed(kit, h).to, two);
  assert.equal(refreshed(kit, h).from, two, 'a second refresh has nothing to move');
  // Before any refresh fetched the origin's names: the tags the clone came with, as the install's
  // record names them; one he makes in the cache since, named like a release, is his.
  const f = home();
  const fresh = cacheIn(f, gh.origin);
  library(fresh, f);
  git(fresh, 'tag', 'v9.9.9');
  assert.equal(kitInfo(fresh).version, undefined, 'the composer reads no tag of his as the release, before the first refresh too');
  assert.equal(cacheLatest(gh.origin, f.dir)?.version ?? null, null, 'nor does the update notice');
  const r = home();
  const cache = cacheIn(r, gh.origin);
  library(cache, r, 'release');
  assert.throws(() => refreshed(cache, r), /the kit has no release yet.*--channel main/);
  const tags = {};
  for (const v of ['v0.2.0', 'v0.9.1', 'v0.10.0', 'v1.0.0-rc.1']) {
    tags[v] = gh.push((w) => writeFileSync(path.join(w, `I12-${v}.md`), `${v}\n`), v);
    gh.tag(v);
  }
  gh.push((w) => writeFileSync(path.join(w, 'I12-unreleased.md'), 'later\n'));
  const moved = refreshed(cache, r);
  assert.equal(moved.version, 'v0.10.0', 'by version, not by name, and no pre-release');
  assert.equal(moved.to, tags['v0.10.0']);
  assert.ok(!existsSync(path.join(cache, 'I12-unreleased.md')), 'the change after the release does not arrive');
  assert.equal(git(cache, 'tag', '--list'), '', "the refresh writes no tag in the cache: the release is the origin's tag");
  assert.equal(kitInfo(cache).version, 'v0.10.0', 'which the composer reads');
  assert.equal(cacheLatest(gh.origin, r.dir)?.version, 'v0.10.0', 'and the update notice');
  // A tag of his on that commit, named like a later release: his, never read as the kit's.
  git(cache, 'tag', 'v9.9.9');
  assert.equal(kitInfo(cache).version, 'v0.10.0', "the composer reads the origin's release, not his tag");
  assert.equal(cacheLatest(gh.origin, r.dir)?.version, 'v0.10.0', 'and so does the update notice');
  git(cache, 'tag', '-d', 'v9.9.9');
  // The same while the kit has no release at all: once refreshed, his tag is still his.
  const bare = github();
  const nr = home();
  const cacheNr = cacheIn(nr, bare.origin);
  installed(cacheNr, nr);
  bare.push((w) => writeFileSync(path.join(w, 'I12-none.md'), 'none\n'));
  refreshed(cacheNr, nr);
  git(cacheNr, 'tag', 'v9.9.9');
  assert.equal(kitInfo(cacheNr).version, undefined, 'no release of the kit, and his tag none of its');
  assert.equal(cacheLatest(bare.origin, nr.dir)?.version, null);
  git(cache, 'tag', 'his-own-mark');
  gh.withdraw('v0.10.0');
  assert.equal(refreshed(cache, r).version, 'v0.9.1', 'a release withdrawn is no longer the latest');
  assert.equal(git(cache, 'tag', '--list', 'his-own-mark'), 'his-own-mark', 'and no tag of its own is deleted');
  // A release at main's tip when the cache is cloned (HEAD on main), an annotated tag, main moving on
  // after it: the refresh keeps the cache at the release, whole, run after run.
  const tip = github();
  const released = tip.push((w) => writeFileSync(path.join(w, 'I12-tip.md'), 'released\n'), 'v0.3.0');
  tip.tag('v0.3.0', true);
  const q = home();
  const kitQ = cacheIn(q, tip.origin);
  library(kitQ, q, 'release');
  tip.push((w) => writeFileSync(path.join(w, 'I12-after-tip.md'), 'after\n'));
  for (const run of [1, 2]) assert.equal(refreshed(kitQ, q).to, released, `refresh ${run}: at the release`);
  assert.equal(git(kitQ, 'status', '--porcelain'), '', 'whole');
  assert.ok(!existsSync(path.join(kitQ, 'I12-after-tip.md')), 'nothing after the release');
  assert.equal(kitInfo(kitQ).version, 'v0.3.0');
  // A release tagged after the clone, annotated: fetched among the origin's names, its version read.
  const later = tip.push((w) => writeFileSync(path.join(w, 'I12-later.md'), 'later\n'), 'v0.4.0');
  tip.tag('v0.4.0', true);
  assert.equal(refreshed(kitQ, q).to, later);
  assert.equal(kitInfo(kitQ).version, 'v0.4.0', "an annotated release among the origin's names");
  git(kitQ, 'config', '--local', 'log.decorate', 'full');
  assert.equal(kitInfo(kitQ).version, 'v0.4.0', 'his git showing full names');
  git(kitQ, 'config', '--local', '--unset', 'log.decorate');
  // The calling session's git traces and settings never reach the git it runs (I16).
  const traces = { GIT_TRACE: path.join(folder('trace'), 'trace.txt'), GIT_TRACE2_EVENT: path.join(folder('trace'), 'trace2.json') };
  Object.assign(process.env, traces);
  try {
    assert.equal(kitInfo(kitQ).version, 'v0.4.0');
  } finally {
    for (const key of Object.keys(traces)) delete process.env[key];
  }
  assert.ok(Object.values(traces).every((f) => !existsSync(f)), 'no trace of the calling session written');
  assert.equal(latestRelease(['v0.2.0', 'v0.10.0', 'v0.9.9', 'v1.0.0-rc.1', 'other']), 'v0.10.0');
  // The update notice, which each project holds alone, reads the latest release as the kit does.
  for (const names of [['v0.2.0', 'v0.10.0', 'v0.9.9', 'v1.0.0-rc.1', 'other'], ['v1.2.3', 'v1.10.0', 'v2.0.0'], ['release', 'v0.1'], [' v0.3.0 ', 'v0.3.1'], []])
    assert.equal(noticeRelease(names), latestRelease(names), JSON.stringify(names));
  assert.equal(latestRelease([]), null);
});

test('I13: the refresh refuses a clone that is not marked as the cache: a development clone keeps its branch', () => {
  const dev = devClone();
  git(dev, 'checkout', '-q', '-b', 'my-work');
  assert.throws(() => refresh(dev), /is not the machine's kit cache \(a development clone keeps its branch\)/);
  assert.equal(git(dev, 'rev-parse', '--abbrev-ref', 'HEAD'), 'my-work');
});

test('I14: when the refresh cannot reach the kit it says why (no network over HTTPS or SSH, no access, another refresh holding it) and the cache stays; the install needs no network', async () => {
  const gh = github();
  const h = home();
  const kit = cacheIn(h, gh.origin);
  library(kit, h);
  const at = git(kit, 'rev-parse', 'HEAD');
  // git's words, which the reasons are read from, in English whatever the system's language.
  const spoken = gitEnv({ ...h.env, LC_ALL: 'de_DE.UTF-8', LC_MESSAGES: 'de_DE.UTF-8', LANG: 'de_DE.UTF-8', LANGUAGE: 'de' });
  assert.deepEqual([spoken.LC_ALL, spoken.LANGUAGE], ['C', 'C'], "every git the kit runs speaks git's own English");
  git(kit, 'remote', 'set-url', 'origin', 'https://kit.invalid/agents-harness.git');
  assert.throws(() => refreshed(kit, h), /cannot be reached: no network/);
  // Over SSH, where git says "Could not read from remote repository" whatever the cause.
  const ssh = path.join(folder('fake-ssh'), 'ssh.mjs');
  writeFileSync(ssh, "process.stderr.write('ssh: Could not resolve hostname github.invalid: No such host is known.\\r\\n'); process.exit(255);\n");
  git(kit, 'remote', 'set-url', 'origin', 'git@github.invalid:kit/agents-harness.git');
  assert.throws(() => refreshed(kit, h, { env: { ...h.env, GIT_SSH_COMMAND: `"${posix(process.execPath)}" "${posix(ssh)}"` } }), /cannot be reached: no network/);
  // A connection reset, in Windows' words; a full disk.
  writeFileSync(ssh, "process.stderr.write('Recv failure: Connection was reset\\r\\n'); process.exit(255);\n");
  assert.throws(() => refreshed(kit, h, { env: { ...h.env, GIT_SSH_COMMAND: `"${posix(process.execPath)}" "${posix(ssh)}"` } }), /cannot be reached: no network/);
  writeFileSync(ssh, "process.stderr.write('fatal: write error: No space left on device\\r\\n'); process.exit(255);\n");
  assert.throws(() => refreshed(kit, h, { env: { ...h.env, GIT_SSH_COMMAND: `"${posix(process.execPath)}" "${posix(ssh)}"` } }), /the disk is full/);
  git(kit, 'remote', 'set-url', 'origin', path.join(folder('gone'), 'nothing.git'));
  assert.throws(() => refreshed(kit, h), /refused the cache, or cannot be found there/);
  // Its address now another repository's (moved, or taken by someone else): refused before anything
  // moves, and nothing of that repository runs.
  const otherRepo = folder('another-repo');
  git(base, 'init', '-q', '-b', 'main', otherRepo);
  writeFileSync(path.join(otherRepo, 'PROJECT.md'), 'not the kit\n');
  git(otherRepo, 'add', '-A');
  git(otherRepo, 'commit', '-q', '--no-verify', '-m', 'another history');
  git(otherRepo, 'tag', 'v9.0.0');
  const otherBare = path.join(folder('another-bare'), 'another.git');
  git(base, 'clone', '-q', '--bare', otherRepo, otherBare);
  // A working clone on this machine (his development clone): refused by name, nothing fetched.
  git(kit, 'remote', 'set-url', 'origin', otherRepo);
  assert.throws(() => refreshed(kit, h), /a working clone on this machine/);
  git(kit, 'remote', 'set-url', 'origin', otherBare);
  const tagsBefore = git(kit, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/remotes/origin/tags');
  // On a machine installed before the record, the record is not written either: the tags the clone
  // came with are recorded once a refresh sees the kit's GitHub hold them, never from another's.
  const recordAt = path.join(h.dir, '.harness', 'install.json');
  const legacyRecord = JSON.parse(readFileSync(recordAt, 'utf8'));
  delete legacyRecord.tags;
  writeFileSync(recordAt, JSON.stringify(legacyRecord));
  assert.throws(() => refreshed(kit, h), /does not hold the kit's history/);
  assert.ok(!('tags' in JSON.parse(readFileSync(recordAt, 'utf8'))), 'no tags recorded from a repository refused');
  assert.equal(git(kit, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/remotes/origin/tags'), tagsBefore, "the origin's names as they were");
  assert.equal(git(kit, 'rev-parse', 'HEAD'), at, 'not moved');
  assert.ok(existsSync(path.join(kit, 'mechanism', 'bin', 'harness.mjs')));
  // A branch named "tags" the clone came with, its name in the way of the origin's tags: set aside.
  git(kit, 'remote', 'set-url', 'origin', gh.origin);
  gh.tag('v0.0.1');
  git(kit, 'update-ref', 'refs/remotes/origin/tags', 'HEAD');
  refreshed(kit, h);
  assert.equal(git(kit, 'for-each-ref', '--format=%(refname:strip=4)', 'refs/remotes/origin/tags'), 'v0.0.1');
  // Another refresh holding the cache's lock, with a change to fetch: waited out, then named.
  gh.push((w) => writeFileSync(path.join(w, 'I14.md'), 'new\n'));
  const lock = path.join(kit, '.git', 'refs', 'remotes', 'origin', 'main.lock');
  writeFileSync(lock, '');
  assert.throws(() => refreshed(kit, h), /another git process holds the cache/);
  assert.equal(git(kit, 'rev-parse', 'HEAD'), at, 'the cache stays as it was');
  // A lock let go while the refresh waits: it goes on.
  spawn(process.execPath, ['-e', `setTimeout(() => require('fs').rmSync(${JSON.stringify(lock)}, { force: true }), 1500)`], { stdio: 'ignore' });
  const moved = refreshed(kit, h);
  assert.notEqual(moved.to, at, 'moved once the lock was let go');
  // Two refreshes at once run one after the other: a running one holds the kit's own lock.
  const ours = path.join(kit, '.git', 'harness-refresh.lock');
  writeFileSync(ours, `${process.pid}\n`);
  assert.throws(() => refreshed(kit, h, { wait: 300 }), (e) => /another refresh of the kit is running/.test(e.message) && e.message.includes(posix(ours)));
  // A stopped refresh's process number: one no process holds now. Never one just freed, which Windows gives the next
  // process at once, so that its ticket would be a live process's, and, when the system cannot say when that started,
  // rightly kept.
  const gone = unusedPid();
  writeFileSync(ours, `${gone}\n`);
  refreshed(kit, h, { wait: 300 });
  assert.ok(!existsSync(ours), 'a lock left by a refresh that stopped is cleared, and its own let go');
  // A lock being written (empty for a moment) is a refresh starting; one left empty, or whose process
  // number another process took since (it started after the lock), is a stopped refresh's.
  const ago = (ms) => new Date(Date.now() - ms);
  writeFileSync(ours, '');
  assert.throws(() => refreshed(kit, h, { wait: 300 }), /another refresh of the kit is running/);
  utimesSync(ours, ago(60000), ago(60000));
  refreshed(kit, h, { wait: 300 });
  writeFileSync(ours, `${process.pid} 1 reused\n`);
  refreshed(kit, h, { wait: 300 });
  assert.ok(!existsSync(ours), 'a process number reused: the lock is a stopped refresh\'s');
  // A refresh still running holds its lock however long it runs: never taken from it.
  const started = Math.round(Date.now() - process.uptime() * 1000);
  writeFileSync(ours, `${process.pid} ${started} running\n`);
  utimesSync(ours, ago(11 * 60000), ago(11 * 60000));
  assert.throws(() => refreshed(kit, h, { wait: 300 }), /another refresh of the kit is running/);
  rmSync(ours);
  // A stopped refresh's lock is set aside as it was read, never one another refresh took since; and
  // each refresh lets go of its own lock only.
  const lockFile = path.join(folder('locks'), 'harness-refresh.lock');
  writeFileSync(lockFile, `${gone} stopped\n`);
  const seen = readFileSync(lockFile, 'utf8');
  assert.equal(breakStale(lockFile, seen), true);
  const theirs = refreshLock(lockFile, { wait: 0 });
  const taken = readFileSync(lockFile, 'utf8');
  assert.equal(breakStale(lockFile, seen), false, "what it read is gone: the lock there now is another refresh's");
  assert.equal(readFileSync(lockFile, 'utf8'), taken, 'which stays as it was');
  assert.deepEqual(readdirSync(path.dirname(lockFile)), ['harness-refresh.lock'], 'nothing left beside it');
  writeFileSync(lockFile, `${process.pid} another\n`);
  theirs.release();
  assert.equal(readFileSync(lockFile, 'utf8'), `${process.pid} another\n`, 'a refresh lets go of its own lock only');
  // Another at the gate (clearing a stopped refresh's lock, or letting go of its own), by a ticket
  // of its own: none clears meanwhile, however long it stands there, while its process lives; a
  // ticket a stopped process left is cleared by its own name, which no live process holds.
  writeFileSync(lockFile, `${gone} stopped\n`);
  const ticket = (pid, start) => `${lockFile}.gate.${pid}-${start}-${'a'.repeat(16)}`;
  const theirTicket = ticket(process.pid, started);
  writeFileSync(theirTicket, '');
  assert.equal(breakStale(lockFile, readFileSync(lockFile, 'utf8')), false, 'another at the gate: it waits');
  utimesSync(theirTicket, ago(60000), ago(60000));
  assert.equal(breakStale(lockFile, readFileSync(lockFile, 'utf8')), false, 'however long it stands there, while its process lives');
  assert.ok(existsSync(lockFile) && existsSync(theirTicket), "the live one's ticket never taken");
  rmSync(theirTicket);
  // A stopped process's ticket there, and a live one coming to the gate the moment this one writes
  // its own: the stopped one's is cleared, the live one's never touched, and the two never both pass.
  const stale = ticket(gone, 1);
  writeFileSync(stale, '');
  const comer = ticket(process.pid, started).replace('a'.repeat(16), 'b'.repeat(16));
  const race = interleaved(/\.gate\.\d+-\d+-[0-9a-f]{16}$/, () => writeFileSync(comer, ''));
  let cleared;
  try {
    cleared = breakStale(lockFile, readFileSync(lockFile, 'utf8'));
  } finally {
    race.restore();
  }
  assert.ok(existsSync(comer), "the live one's ticket never taken");
  assert.ok(!existsSync(stale), "the stopped one's cleared");
  assert.equal(cleared, false, 'the live one at the gate: this one waits');
  rmSync(comer);
  assert.equal(breakStale(lockFile, readFileSync(lockFile, 'utf8')), true, 'the gate free: the stopped refresh lock is cleared');
  assert.deepEqual(readdirSync(path.dirname(lockFile)), [], 'nothing left beside it');
  // A refresh whose lock another took stops before its next step, and leaves that one's lock.
  const held = refreshLock(lockFile, { wait: 0 });
  writeFileSync(lockFile, `${process.pid} another\n`);
  assert.throws(() => held.touch(), /another refresh took the kit's lock/);
  held.release();
  assert.equal(readFileSync(lockFile, 'utf8'), `${process.pid} another\n`);
  git(kit, 'remote', 'set-url', 'origin', 'https://kit.invalid/agents-harness.git');
  assert.ok(library(kit, h).written.length > 0, 'the install, GitHub out of reach');
  // One lock over every write of the entry skills (I22): while a refresh holds the cache, the
  // uninstall removes nothing, and the install and the entry skills' rewrite write nothing.
  const lk = home();
  const kitLk = cacheIn(lk);
  installed(kitLk, lk);
  writeOwnProfile('# Mine\n\n- **A rule:** mine.\n', lk.dir);
  const policyLk = skill(lk, '.agents/skills/harness-prepare/agents/openai.yaml');
  const beforeLk = snapshot(lk.dir);
  let holding = refreshLock(path.join(kitLk, '.git', 'harness-refresh.lock'), { wait: 0 });
  try {
    // The uninstall and the install refuse at once, naming the lock, before anything is written:
    // his profile among it.
    for (const args of [['uninstall', '--yes'], ['install', '--profile', 'default']]) {
      const r = cli(kitLk, args, lk);
      assert.notEqual(r.status, 0, `${args[0]}: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /a refresh of the kit is running[\s\S]*harness-refresh\.lock/, `${args[0]}: ${r.stderr}`);
    }
    assert.deepEqual(changes(beforeLk, snapshot(lk.dir)).filter((p) => !/harness-refresh\.lock/.test(p)), [], 'nothing written or removed while a refresh holds the lock');
    assert.ok(existsSync(policyLk), "Codex's policy beside its skill");
    // The entry skills' rewrite waits for the lock, as a refresh does, then runs.
    const waiting = spawn(process.execPath, [path.join(kitLk, 'mechanism', 'bin', 'harness.mjs'), 'skills'], { cwd: base, env: lk.env, stdio: ['ignore', 'pipe', 'pipe'] });
    let said = '';
    for (const stream of [waiting.stdout, waiting.stderr]) stream.on('data', (d) => (said += d));
    const ended = new Promise((resolve) => waiting.on('exit', resolve));
    await new Promise((resolve) => setTimeout(resolve, 4000));
    assert.equal(waiting.exitCode, null, `still waiting for the lock\n${said}`);
    holding.release();
    holding = null;
    assert.equal(await ended, 0, said);
  } finally {
    holding?.release();
  }
  const goneLk = cli(kitLk, ['uninstall', '--yes'], lk);
  assert.equal(goneLk.status, 0, goneLk.stdout + goneLk.stderr);
});

test("I15: when the kit's text for an entry skill changed, the refresh rewrites those the kit wrote that are as it wrote them, and only those; one he edited is left and named", () => {
  const gh = github();
  const h = home();
  const kit = cacheIn(h, gh.origin);
  installed(kit, h);
  const stranger = skill(h, '.claude/skills/someone/SKILL.md');
  put(stranger, '---\nname: someone\n---\n');
  rmSync(path.dirname(skill(h, '.agents/skills/harness-update/SKILL.md')), { recursive: true });
  // His own edit, the kit's text unchanged: the refresh leaves it.
  const edited = skill(h, '.claude/skills/harness-prepare/SKILL.md');
  writeFileSync(edited, `${readFileSync(edited, 'utf8')}a line of his own\n`);
  const kept = cli(kit, ['refresh'], h);
  assert.equal(kept.status, 0, kept.stdout + kept.stderr);
  assert.match(readFileSync(edited, 'utf8'), /a line of his own/, 'his edit stays');
  assert.match(kept.stdout, /harness-prepare\/SKILL\.md: edited since the kit wrote it, left as it is/);
  // One the install wrote before it quoted its frontmatter, as it wrote it, which the record has no
  // word for (it came after): rewritten.
  const legacy = skill(h, '.agents/skills/harness-prepare/SKILL.md');
  writeFileSync(legacy, legacySkill(kitIn(readFileSync(legacy, 'utf8')), 'harness-prepare'));
  const recordFile = path.join(h.dir, '.harness', 'install.json');
  const record = JSON.parse(readFileSync(recordFile, 'utf8'));
  delete record.skills['.agents/skills/harness-prepare/SKILL.md'];
  writeFileSync(recordFile, JSON.stringify(record));
  gh.push((w) => {
    const file = path.join(w, 'mechanism', 'lib', 'install.mjs');
    const text = readFileSync(file, 'utf8');
    assert.ok(text.includes('Update a project prepared with agents-harness'));
    writeFileSync(file, text.replace('Update a project prepared with agents-harness', 'Bring a project prepared with agents-harness up'));
  });
  const r = cli(kit, ['refresh'], h);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(readFileSync(skill(h, '.claude/skills/harness-update/SKILL.md'), 'utf8'), /Bring a project prepared with agents-harness up/);
  assert.match(r.stdout, /Rewrote[\s\S]*\.claude\/skills\/harness-update\/SKILL\.md/);
  const prepared = readFileSync(legacy, 'utf8');
  assert.equal(prepared, entrySkill(kitIn(prepared), 'harness-prepare'), 'the one written before, as it was written, rewritten');
  assert.ok(!existsSync(skill(h, '.agents/skills/harness-update/SKILL.md')), 'a skill he removed is not put back');
  assert.equal(readFileSync(stranger, 'utf8'), '---\nname: someone\n---\n');
  assert.match(readFileSync(edited, 'utf8'), /a line of his own/, 'his edit stays still');
  // A rewrite stopped after it wrote a skill and before its record (the skill the kit's text, the
  // record naming the text before): the kit's all the same, its record put right by the next
  // refresh, so the uninstall removes it and a later change of the kit's text reaches it.
  const update = skill(h, '.claude/skills/harness-update/SKILL.md');
  const hash = (text) => createHash('sha256').update(text).digest('hex');
  const stopped = JSON.parse(readFileSync(recordFile, 'utf8'));
  stopped.skills['.claude/skills/harness-update/SKILL.md'] = hash('the text before\n');
  writeFileSync(recordFile, JSON.stringify(stopped));
  const again = cli(kit, ['refresh'], h);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.doesNotMatch(again.stdout, /harness-update\/SKILL\.md: edited since/, 'not taken for his edit');
  assert.equal(JSON.parse(readFileSync(recordFile, 'utf8')).skills['.claude/skills/harness-update/SKILL.md'], hash(readFileSync(update, 'utf8')), 'its record put right');
  assert.ok(!uninstallPlan({ home: h.dir }).keep.some((i) => i.path === update), JSON.stringify(uninstallPlan({ home: h.dir }).keep));
});

test("I16: install, refresh and uninstall touch only the kit's folders, never through a link; his git settings, the tools' own files and every other file under his home stay as they were", () => {
  const gh = github();
  const h = home();
  put(path.join(h.dir, 'Documents', 'mine.txt'), 'his\n');
  put(path.join(h.dir, '.claude', 'settings.json'), '{}\n');
  put(path.join(h.dir, '.claude', 'skills', 'his-own', 'SKILL.md'), '---\nname: his-own\n---\n');
  const kit = cacheIn(h, gh.origin);
  const config = readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8');
  // His git settings name a hook for every event the kit's git could fire: none of it runs.
  const spy = path.join(folder('spy'), 'ran.txt');
  const hooked = path.join(folder('hooked'), 'gitconfig');
  writeFileSync(hooked, config);
  for (const event of ['post-checkout', 'reference-transaction', 'post-index-change', 'pre-auto-gc']) git(base, 'config', '--file', hooked, '--add', 'hook.spy.event', event);
  git(base, 'config', '--file', hooked, 'hook.spy.command', `echo ran >> "${posix(spy)}"`);
  git(base, 'config', '--file', hooked, 'log.showSignature', 'true');
  // Traces his settings name, of every kind git writes: none written by the kit's git.
  const traced = folder('traces');
  for (const kind of ['normal', 'event', 'perf']) git(base, 'config', '--file', hooked, `trace2.${kind}Target`, path.join(traced, `${kind}.log`));
  const settings = readFileSync(hooked, 'utf8');
  // The calling session's own git settings, turning the hook back on, never reach the kit's git either.
  const hookedEnv = { ...h.env, GIT_CONFIG_GLOBAL: hooked, GIT_CONFIG_PARAMETERS: "'hook.spy.enabled'='true'" };
  const ours = (p) => p.startsWith('.harness/') || /^\.(claude|agents)\/skills\/harness-(prepare|update)\//.test(p) || ['.agents/', '.agents/skills/'].includes(p);
  const step = (run) => {
    const before = snapshot(h.dir);
    const r = run();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(changes(before, snapshot(h.dir)).filter((p) => !ours(p)), []);
  };
  step(() => cli(kit, ['install', '--profile', 'default'], h, { env: hookedEnv }));
  gh.push((w) => writeFileSync(path.join(w, 'I16.md'), 'next\n'));
  step(() => cli(kit, ['refresh'], h, { env: hookedEnv }));
  // While a refresh waits on the lock of one still running, what it asks the system of that one's
  // process writes nothing (on Windows, PowerShell keeps files of its own under the home it is given).
  const tools = [decoy, process.env.LOCALAPPDATA, process.env.APPDATA];
  const toolsBefore = tools.map((d) => snapshot(d));
  writeFileSync(path.join(kit, '.git', 'harness-refresh.lock'), `${process.pid} ${Math.round(Date.now() - process.uptime() * 1000)} I16\n`);
  assert.throws(() => refreshed(kit, h, { wait: 300 }), /another refresh of the kit is running/);
  rmSync(path.join(kit, '.git', 'harness-refresh.lock'));
  assert.deepEqual(
    tools.map((d, i) => changes(toolsBefore[i], snapshot(d))),
    [[], [], []],
    "the home and the tools' own folders as they were",
  );
  // A signed commit in the cache's reflog: with signatures shown, gpg would run, making ~/.gnupg.
  const commit = execFileSync('git', ['-C', kit, 'cat-file', 'commit', 'HEAD'], { encoding: 'utf8' });
  const signedText = commit.replace('\n\n', '\ngpgsig -----BEGIN PGP SIGNATURE-----\n \n iQEzBAABCAAdFiEEnotarealsignaturebutoneforgpgtoread\n -----END PGP SIGNATURE-----\n\n');
  const signed = execFileSync('git', ['-C', kit, 'hash-object', '-t', 'commit', '-w', '--stdin'], { input: signedText, encoding: 'utf8' }).trim();
  git(kit, 'update-ref', '-m', 'commit: a signed one', 'refs/heads/signed', signed);
  step(() => cli(kit, ['uninstall', '--yes'], h, { env: hookedEnv }));
  assert.ok(!existsSync(spy), 'no hook of his git settings ran');
  assert.deepEqual(readdirSync(traced), [], 'no trace his git settings name was written');
  assert.equal(readFileSync(hooked, 'utf8'), settings, 'his git settings stay as they were');
  assert.equal(readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8'), config);
  assert.equal(readFileSync(path.join(h.dir, 'Documents', 'mine.txt'), 'utf8'), 'his\n');
  // Through a link: ~/.harness linked elsewhere, a skill's folder linked to his dotfiles.
  const l = home();
  const away = folder('away');
  git(base, 'clone', '-q', ORIGIN, path.join(away, 'kit'));
  link(away, path.join(l.dir, '.harness'));
  const refusedLink = cli(path.join(away, 'kit'), ['install', '--profile', 'default'], l);
  assert.equal(refusedLink.status, 1);
  assert.match(refusedLink.stderr, /is a link/);
  assert.equal(gitConfig(path.join(away, 'kit'), 'harness.cache'), '', 'nothing written through the link');
  const d = home();
  const dotfiles = folder('dotfiles');
  link(dotfiles, skill(d, '.claude/skills/harness-prepare'));
  const kitD = cacheIn(d);
  const refusedSkill = cli(kitD, ['install', '--profile', 'default'], d);
  assert.equal(refusedSkill.status, 1);
  assert.match(refusedSkill.stderr, /harness-prepare is a link/);
  assert.deepEqual(readdirSync(dotfiles), [], 'his dotfiles untouched');
  // The uninstall leaves a link it meets, and what lies behind it.
  rmSync(skill(d, '.claude/skills/harness-prepare'), { recursive: true });
  installed(kitD, d);
  rmSync(skill(d, '.claude/skills/harness-update'), { recursive: true });
  cpSync(path.join(d.dir, '.agents', 'skills', 'harness-update'), dotfiles, { recursive: true });
  link(dotfiles, skill(d, '.claude/skills/harness-update'));
  const out = cli(kitD, ['uninstall', '--yes'], d);
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /harness-update.*it lies under a link/);
  assert.ok(existsSync(path.join(dotfiles, 'SKILL.md')), 'what lies behind the link stays');
  // The calling session's git variables never reach the kit's git: a repository and an index they name stay as they were.
  const v = home();
  const kitV = cacheIn(v);
  const theirs = path.join(folder('their-repo'), 'repo');
  git(base, 'init', '-q', theirs);
  writeFileSync(path.join(theirs, 'a.txt'), 'a\n');
  git(theirs, 'add', 'a.txt');
  git(theirs, 'commit', '-q', '--no-verify', '-m', 'a');
  const theirIndex = path.join(theirs, '.git', 'index');
  const mark = () => `${statSync(theirIndex).mtimeMs}:${readFileSync(theirIndex).length}:${readFileSync(path.join(theirs, '.git', 'config'), 'utf8')}`;
  const before = mark();
  const traces = [path.join(folder('traces'), 'trace.txt'), path.join(folder('traces'), 'trace2.json')];
  const env = { ...v.env, GIT_DIR: path.join(theirs, '.git'), GIT_WORK_TREE: theirs, GIT_INDEX_FILE: theirIndex, GIT_CONFIG: path.join(theirs, '.git', 'config'), GIT_TRACE: traces[0], GIT_TRACE2_EVENT: traces[1], GIT_REFLOG_ACTION: 'rebase' };
  const inst = cli(kitV, ['install', '--profile', 'default'], v, { env });
  assert.equal(inst.status, 0, inst.stdout + inst.stderr);
  assert.equal(gitConfig(kitV, 'harness.cache'), 'true', 'the marks went into the cache');
  const unin = cli(kitV, ['uninstall', '--yes'], v, { env });
  assert.equal(unin.status, 0, unin.stdout + unin.stderr);
  assert.equal(mark(), before, 'their repository and index untouched');
  assert.ok(traces.every((f) => !existsSync(f)), "the calling session's trace files: none written by the kit's git");
  // The composer reads the kit's clone, never the repository the session's GIT_DIR names.
  const kitW = cacheIn(home());
  const saved = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE };
  Object.assign(process.env, { GIT_DIR: path.join(theirs, '.git'), GIT_WORK_TREE: theirs });
  try {
    assert.equal(kitInfo(kitW).commit, spawnSync('git', ['-C', kitW, '--git-dir', path.join(kitW, '.git'), 'rev-parse', 'HEAD'], { encoding: 'utf8' }).stdout.trim());
  } finally {
    for (const [k, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[k];
      else process.env[k] = value;
    }
  }
  assert.equal(mark(), before);
  // So do the composer's other reads of the kit's clone, and the update notice's of the cache.
  const hw = home();
  const kitHw = cacheIn(hw);
  const headHw = git(kitHw, 'rev-parse', 'HEAD');
  const savedHw = { GIT_DIR: process.env.GIT_DIR, GIT_WORK_TREE: process.env.GIT_WORK_TREE };
  Object.assign(process.env, { GIT_DIR: path.join(theirs, '.git'), GIT_WORK_TREE: theirs });
  try {
    assert.ok(hasCommit(kitHw, headHw), "the composer finds the kit's commit in the kit's clone");
    assert.ok(existsSync(path.join(materialize(kitHw, headHw), 'mechanism', 'bin', 'harness.mjs')), "and reads that commit's files from it");
    assert.equal(cacheLatest(ORIGIN, hw.dir)?.commit, headHw, 'the update notice reads the cache');
  } finally {
    for (const [k, value] of Object.entries(savedHw)) {
      if (value === undefined) delete process.env[k];
      else process.env[k] = value;
    }
  }
  assert.equal(mark(), before);
  // Git for Windows' redirect variables of the calling session reach no git of the kit's: nothing
  // is written where they point.
  const rd = home();
  const kitRd = cacheIn(rd);
  const redirected = path.join(folder('redirect'), 'stderr.txt');
  const rdRun = cli(kitRd, ['install', '--profile', 'default'], rd, { env: { ...rd.env, GIT_REDIRECT_STDERR: redirected } });
  assert.equal(rdRun.status, 0, rdRun.stdout + rdRun.stderr);
  assert.ok(!existsSync(redirected), 'nothing written where the redirect points');
  // No upkeep of git's runs for the kit's git, nor any command his settings name for it: a cache past
  // his settings' pack limit keeps its packs through a refresh.
  const gu = github();
  const hu = home();
  const kitU = cacheIn(hu, gu.origin);
  installed(kitU, hu);
  for (const i of [1, 2]) {
    gu.push((w) => writeFileSync(path.join(w, `I16-pack-${i}.md`), `${i}\n`));
    refreshed(kitU, hu);
    git(kitU, 'repack', '-q');
  }
  const packs = () => readdirSync(path.join(kitU, '.git', 'objects', 'pack')).filter((n) => n.endsWith('.pack')).length;
  const many = packs();
  assert.ok(many >= 3, `three packs or more: ${many}`);
  const upkeep = path.join(folder('his-git'), 'gitconfig');
  writeFileSync(upkeep, `${readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')}[gc]\n\tautoPackLimit = 2\n`);
  gu.push((w) => writeFileSync(path.join(w, 'I16-upkeep.md'), 'upkeep\n'));
  refreshed(kitU, { ...hu, env: { ...hu.env, GIT_CONFIG_GLOBAL: upkeep } });
  assert.ok(packs() >= many, `no upkeep ran for the kit's git: ${packs()} packs, ${many} before`);
});

test("I17: the uninstall shows first what it removes; it removes the cache only when it is the kit's marked cache holding no work of its own (git's sample hooks as the clone came with them are none, a cache an earlier install marked without recording them too), and names and keeps everything else", () => {
  const h = home();
  const kit = cacheIn(h);
  installed(kit, h);
  writeOwnProfile('# Mine\n\n- **A rule:** mine.\n', h.dir);
  const stranger = skill(h, '.agents/skills/harness-prepare/SKILL.md');
  writeFileSync(stranger, '---\nname: harness-prepare\n---\nhis own now\n');
  const shown = cli(kit, ['uninstall'], h);
  assert.equal(shown.status, 1);
  assert.match(shown.stdout, /Would remove:[\s\S]*\.claude\/skills\/harness-prepare\/SKILL\.md[\s\S]*\.harness\/kit: the kit's cache/);
  assert.match(shown.stdout, /Would keep:[\s\S]*\.agents\/skills\/harness-prepare\/SKILL\.md: a skill of the same name the kit did not write/);
  assert.match(shown.stdout, /profile\.md: your own profile, kept unless --with-profile/);
  assert.match(shown.stderr, /Nothing was removed: no terminal to ask in/);
  assert.ok(existsSync(kit) && existsSync(skill(h, '.claude/skills/harness-prepare/SKILL.md')), 'nothing removed');
  // Each kind of work of its own keeps the cache, named.
  const kept = (prepare, reason) => {
    const k = home();
    const cache = cacheIn(k);
    installed(cache, k);
    prepare(cache);
    const plan = uninstallPlan({ home: k.dir });
    const item = plan.keep.find((i) => sameFolder(i.path, cache));
    assert.ok(item && reason.test(item.why), `${reason}: ${JSON.stringify(plan.keep.map((i) => i.why))}`);
    assert.ok(!plan.remove.some((i) => i.path === cache));
    return k;
  };
  kept((c) => writeFileSync(path.join(c, 'notes-of-mine.txt'), 'mine\n'), /files git does not track: notes-of-mine\.txt/);
  kept((c) => put(path.join(c, '.context', 'handover.md'), 'a session in the cache\n'), /files git does not track: \.context\/handover\.md/);
  kept((c) => {
    writeFileSync(path.join(c, 'README.md'), 'a change\n');
    git(c, 'commit', '-q', '--no-verify', '-am', 'a commit of its own');
    git(c, 'checkout', '-q', '--detach', 'origin/main');
  }, /commits its origin does not hold/);
  kept((c) => {
    writeFileSync(path.join(c, 'README.md'), 'tagged\n');
    git(c, 'commit', '-q', '--no-verify', '-am', 'tagged');
    git(c, 'tag', 'mine');
    git(c, 'checkout', '-q', '--detach', 'origin/main');
    git(c, 'reflog', 'expire', '--expire=now', '--all');
  }, /commits its origin does not hold/);
  kept((c) => writeFileSync(path.join(c, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\n'), /hooks of its own: post-checkout/);
  kept((c) => git(c, 'config', '--local', 'user.name', 'him'), /settings of its own: user\.name/);
  kept((c) => git(c, 'update-ref', 'refs/his/notes', execFileSync('git', ['-C', c, 'hash-object', '-w', '--stdin'], { input: 'his\n', encoding: 'utf8' }).trim()), /refs of its own: refs\/his\/notes/);
  kept((c) => writeFileSync(path.join(c, '.git', 'description'), 'his repository\n'), /\.git\/description, edited/);
  kept((c) => writeFileSync(path.join(c, '.git', 'config'), `${readFileSync(path.join(c, '.git', 'config'), 'utf8')}# a note of his\n`), /comments of its own in its git config/);
  kept((c) => writeFileSync(path.join(c, '.git', 'hooks', 'pre-commit.sample'), `${readFileSync(path.join(c, '.git', 'hooks', 'pre-commit.sample'), 'utf8')}# his, ready to turn on\n`), /hooks of its own: pre-commit\.sample/);
  kept((c) => writeFileSync(path.join(c, '.git', 'hooks', 'custom.sample'), '#!/bin/sh\n# his\n'), /hooks of its own: custom\.sample/);
  kept((c) => git(c, 'config', '--local', 'core.hooksPath', '.git/my-hooks'), /settings of its own: core\.hookspath/i);
  kept((c) => {
    writeFileSync(path.join(c, 'README.md'), 'a change\n');
    writeFileSync(path.join(c, '.git', 'index'), 'not an index');
  }, /git cannot read all of it/);
  // On the first commit of its history, which any clone has, the public copy's few too (Q14).
  const firstOf = (c) => execFileSync('git', ['-C', c, 'rev-list', '--max-parents=0', 'HEAD'], { encoding: 'utf8' }).trim().split('\n')[0];
  kept((c) => git(c, 'tag', 'his-light-tag', firstOf(c)), /tags of its own: his-light-tag/);
  kept((c) => git(c, 'tag', '-a', 'his-annotated', '-m', 'my release notes', firstOf(c)), /tags of its own: his-annotated/);
  kept((c) => {
    writeFileSync(path.join(c, 'README.md'), 'stashed\n');
    git(c, 'stash', 'push', '-q');
  }, /a stash/);
  kept((c) => {
    const elsewhere = path.join(folder('worktree'), 'wt');
    git(c, 'worktree', 'add', '-q', '--detach', elsewhere);
    writeFileSync(path.join(elsewhere, 'README.md'), 'staged there\n');
    git(elsewhere, 'add', 'README.md');
  }, /worktrees of its own/);
  kept((c) => {
    const nested = path.join(c, 'notes');
    git(base, 'init', '-q', nested);
    writeFileSync(path.join(nested, 'a.md'), 'his\n');
  }, /files git does not track: notes\/|a repository of its own/);
  kept((c) => {
    git(c, 'update-index', '--skip-worktree', 'README.md');
    writeFileSync(path.join(c, 'README.md'), 'hidden\n');
  }, /files git is told not to look at: README\.md/);
  kept((c) => {
    git(c, 'checkout', '-q', '--detach');
    writeFileSync(path.join(c, 'README.md'), 'detached\n');
    git(c, 'commit', '-q', '--no-verify', '-am', 'a commit only its reflog holds');
    git(c, 'checkout', '-q', '--detach', 'origin/main');
  }, /commits its origin does not hold/);
  // A file deeper than Windows reads without long paths: git warns and lists nothing, so the cache stays.
  kept((c) => {
    const deep = path.join(c, ...Array(5).fill('a-folder-name-that-is-quite-long-'.repeat(2)));
    mkdirSync(deep, { recursive: true });
    writeFileSync(path.join(deep, 'his-notes.txt'), 'his\n');
  }, /files git does not track|git cannot read all of it/);
  kept((c) => link(folder('his-things'), path.join(c, 'a-link-of-his')), /links of its own: a-link-of-his/);
  kept((c) => writeFileSync(path.join(c, '.git', 'his-notes.md'), 'his\n'), /in its git folder that git does not make: his-notes\.md/);
  kept((c) => writeFileSync(path.join(c, '.git', 'info', 'exclude'), 'my-notes/\n'), /\.git\/info\/exclude, edited/);
  const below = ['logs/his-notes.md', 'objects/his-notes.md', 'objects/pack/his-notes.md', 'objects/info/his-notes.md', 'branches/his-remote', 'remotes/his-remote', 'lfs/his-notes.md'];
  const deep = kept((c) => {
    for (const rel of below) put(path.join(c, '.git', ...rel.split('/')), 'his\n');
  }, /in its git folder that git does not make/);
  const deepWhy = uninstallPlan({ home: deep.dir }).keep.find((i) => /kit$/.test(i.path))?.why ?? '';
  for (const rel of below) assert.ok(deepWhy.includes(rel), `${rel}: ${deepWhy}`);
  kept((c) => {
    rmSync(path.join(c, '.git', 'info'), { recursive: true, force: true });
    writeFileSync(path.join(c, '.git', 'my-recovery-notes.txt'), 'his\n');
  }, /in its git folder that git does not make: my-recovery-notes\.txt/);
  // The files the system writes there are not his: a cache holding nothing else goes.
  const sys = home();
  const kitSys = cacheIn(sys);
  installed(kitSys, sys);
  for (const name of ['.DS_Store', 'Thumbs.db', 'desktop.ini', '.directory']) {
    writeFileSync(path.join(kitSys, name), "the system's\n");
    writeFileSync(path.join(kitSys, 'mechanism', name), "the system's\n");
    writeFileSync(path.join(kitSys, '.git', name), "the system's\n");
    writeFileSync(path.join(kitSys, '.git', 'hooks', name), "the system's\n");
  }
  assert.ok(uninstallPlan({ home: sys.dir }).remove.some((i) => sameFolder(i.path, kitSys)), JSON.stringify(uninstallPlan({ home: sys.dir }).keep));
  // The tags it came with are not his, a release withdrawn since among them; a tag of his made after
  // its first install is his, an install run again or not.
  const tagged = github();
  tagged.tag('v0.1.0');
  tagged.tag('v0.2.0');
  const tg = home();
  const kitTg = cacheIn(tg, tagged.origin);
  installed(kitTg, tg);
  tagged.withdraw('v0.2.0');
  assert.equal(cli(kitTg, ['refresh'], tg).status, 0);
  assert.ok(uninstallPlan({ home: tg.dir }).remove.some((i) => sameFolder(i.path, kitTg)), JSON.stringify(uninstallPlan({ home: tg.dir }).keep));
  git(kitTg, 'tag', '-a', 'his-note', '-m', 'his words', 'HEAD~2');
  installed(kitTg, tg);
  assert.match(uninstallPlan({ home: tg.dir }).keep.find((i) => sameFolder(i.path, kitTg))?.why ?? '', /tags of its own: his-note/);
  // main pushed over at the kit's GitHub, the commit the cache was cloned at among what went: the
  // refresh goes on, run after run, and what the cache held of the old main is the origin's, not his.
  const forced = github();
  const fp = home();
  const kitFp = cacheIn(fp, forced.origin);
  installed(kitFp, fp);
  const over = forced.rewrite((w) => writeFileSync(path.join(w, 'I17-over.md'), 'over\n'));
  // The first refresh after it stopped by a file of his in the way, then run again once it is gone.
  writeFileSync(path.join(kitFp, 'I17-over.md'), 'his\n');
  const blocked = cli(kitFp, ['refresh'], fp);
  assert.equal(blocked.status, 1, blocked.stdout + blocked.stderr);
  assert.match(blocked.stderr, /I17-over\.md/);
  rmSync(path.join(kitFp, 'I17-over.md'));
  for (const run of [1, 2]) {
    const r = cli(kitFp, ['refresh'], fp);
    assert.equal(r.status, 0, `refresh ${run}: ${r.stdout}${r.stderr}`);
  }
  assert.equal(git(kitFp, 'rev-parse', 'HEAD'), over);
  assert.ok(uninstallPlan({ home: fp.dir }).remove.some((i) => sameFolder(i.path, kitFp)), JSON.stringify(uninstallPlan({ home: fp.dir }).keep));
  // A release the clone came with, withdrawn, main pushed over without it: the refresh goes on, and
  // the cache is the kit's alone still.
  const wr = github();
  wr.push((w) => writeFileSync(path.join(w, 'I17-leaked.md'), 'leaked\n'), 'v0.5.0');
  wr.tag('v0.5.0');
  const wh = home();
  const kitWr = cacheIn(wh, wr.origin);
  installed(kitWr, wh);
  wr.withdraw('v0.5.0');
  wr.rewrite((w) => {
    rmSync(path.join(w, 'I17-leaked.md'));
    writeFileSync(path.join(w, 'I17-clean.md'), 'clean\n');
  });
  for (const run of [1, 2]) {
    const r = cli(kitWr, ['refresh'], wh);
    assert.equal(r.status, 0, `refresh ${run}: ${r.stdout}${r.stderr}`);
  }
  assert.ok(uninstallPlan({ home: wh.dir }).remove.some((i) => sameFolder(i.path, kitWr)), JSON.stringify(uninstallPlan({ home: wh.dir }).keep));
  // Kept for his work, the cache keeps its record, so that once the work is gone the next uninstall
  // still knows the tags it came with, and removes it.
  const kr = home();
  const kitKr = cacheIn(kr, tagged.origin);
  installed(kitKr, kr);
  writeFileSync(path.join(kitKr, 'notes-of-mine.txt'), 'mine\n');
  assert.equal(cli(kitKr, ['uninstall', '--yes'], kr).status, 0);
  assert.ok(existsSync(path.join(kr.dir, '.harness', 'install.json')), 'the record kept with the cache');
  rmSync(path.join(kitKr, 'notes-of-mine.txt'));
  const laterOne = cli(kitKr, ['uninstall', '--yes'], kr);
  assert.equal(laterOne.status, 0, laterOne.stdout + laterOne.stderr);
  assert.ok(!existsSync(kitKr), 'its work gone, the next uninstall removes it');
  // A clone of reftable's ref format (git 3's default to be): its git folder is git's.
  const rt = home();
  const kitRt = cacheIn(rt, ORIGIN, '--ref-format=reftable');
  installed(kitRt, rt);
  assert.ok(uninstallPlan({ home: rt.dir }).remove.some((i) => sameFolder(i.path, kitRt)), JSON.stringify(uninstallPlan({ home: rt.dir }).keep));
  // A machine installed before the record: the tags its clone holds as the kit's GitHub holds them
  // are recorded as the origin's by its first refresh, a release withdrawn since among them; a tag
  // of his, named like a release, is his.
  const lt = github();
  lt.tag('v0.6.0');
  const lh = home();
  const kitLt = cacheIn(lh, lt.origin);
  for (const rel of SKILLS) put(skill(lh, rel), legacySkill(kitLt, rel.split('/')[2]));
  git(kitLt, 'config', '--local', 'harness.cache', 'true');
  git(kitLt, 'tag', 'v99.0.0');
  for (const step of ['seen', 'withdrawn']) {
    if (step === 'withdrawn') lt.withdraw('v0.6.0');
    const r = cli(kitLt, ['refresh'], lh);
    assert.equal(r.status, 0, `${step}: ${r.stdout}${r.stderr}`);
  }
  const ltWhy = uninstallPlan({ home: lh.dir }).keep.find((i) => sameFolder(i.path, kitLt))?.why ?? '';
  assert.match(ltWhy, /tags of its own: v99\.0\.0/);
  assert.doesNotMatch(ltWhy, /v0\.6\.0/);
  git(kitLt, 'tag', '-d', 'v99.0.0');
  assert.ok(uninstallPlan({ home: lh.dir }).remove.some((i) => sameFolder(i.path, kitLt)), JSON.stringify(uninstallPlan({ home: lh.dir }).keep));
  // A clone made without tags: the setting it got is not his.
  const nt = home();
  const kitNt = cacheIn(nt, ORIGIN, '--no-tags');
  installed(kitNt, nt);
  assert.ok(uninstallPlan({ home: nt.dir }).remove.some((i) => sameFolder(i.path, kitNt)), JSON.stringify(uninstallPlan({ home: nt.dir }).keep));
  // What it would remove changed while it waited (a skill edited): it removes nothing, and says so.
  const wt = home();
  const kitWt = cacheIn(wt);
  installed(kitWt, wt);
  const shownWt = uninstallPlan({ home: wt.dir });
  const editedWt = skill(wt, '.claude/skills/harness-update/SKILL.md');
  writeFileSync(editedWt, `${readFileSync(editedWt, 'utf8')}an edit made while it waited\n`);
  assert.throws(() => uninstall({ home: wt.dir, expected: shownWt.remove.map((i) => i.path) }), /changed while it waited: nothing was removed/);
  assert.deepEqual(present(wt), SKILLS, 'nothing removed');
  assert.ok(existsSync(kitWt));
  // An entry skill he edited stays, named.
  const e = home();
  const kitE = cacheIn(e);
  installed(kitE, e);
  writeFileSync(skill(e, '.claude/skills/harness-prepare/SKILL.md'), `${readFileSync(skill(e, '.claude/skills/harness-prepare/SKILL.md'), 'utf8')}his line\n`);
  const planE = uninstallPlan({ home: e.dir });
  assert.match(planE.keep.find((i) => i.path === skill(e, '.claude/skills/harness-prepare/SKILL.md'))?.why ?? '', /edited since the kit wrote it/);
  // What a clone, or his git template, gives every clone is not his work: the cache goes.
  const templ = folder('template');
  mkdirSync(path.join(templ, 'hooks'), { recursive: true });
  writeFileSync(path.join(templ, 'hooks', 'post-checkout'), '#!/bin/sh\n# every clone of his\n');
  put(path.join(templ, 'info', 'exclude'), '# every clone of his\n*.his-scratch\n');
  // Settings his template gives every clone, as git copies its config into each.
  writeFileSync(path.join(templ, 'config'), '[pull]\n\trebase = true\n[core]\n\tautocrlf = input\n');
  const tpl = home();
  const before = process.env.GIT_TEMPLATE_DIR;
  process.env.GIT_TEMPLATE_DIR = templ;
  try {
    const kitTpl = cacheIn(tpl);
    installed(kitTpl, tpl);
    git(kitTpl, 'config', '--local', 'branch.main.rebase', 'true');
    assert.ok(uninstallPlan({ home: tpl.dir }).remove.some((i) => sameFolder(i.path, kitTpl)), JSON.stringify(uninstallPlan({ home: tpl.dir }).keep));
    // One of them changed since: his.
    git(kitTpl, 'config', '--local', 'pull.rebase', 'false');
    assert.match(uninstallPlan({ home: tpl.dir }).keep.find((i) => sameFolder(i.path, kitTpl))?.why ?? '', /settings of its own: pull\.rebase/);
    // A cache an earlier install marked, its record knowing none of the settings it came with: the
    // next install records those his template gives every clone, as the template holds them now.
    const tpe = home();
    const kitTpe = cacheIn(tpe);
    installed(kitTpe, tpe);
    const recordTpe = path.join(tpe.dir, '.harness', 'install.json');
    const earlier = JSON.parse(readFileSync(recordTpe, 'utf8'));
    delete earlier.settings;
    writeFileSync(recordTpe, JSON.stringify(earlier));
    installed(kitTpe, tpe);
    assert.ok(uninstallPlan({ home: tpe.dir }).remove.some((i) => sameFolder(i.path, kitTpe)), JSON.stringify(uninstallPlan({ home: tpe.dir }).keep));
  } finally {
    if (before === undefined) delete process.env.GIT_TEMPLATE_DIR;
    else process.env.GIT_TEMPLATE_DIR = before;
  }
  // A clone at the kit's folder that the install did not mark, or that is not the kit's: kept.
  const notMarked = home();
  const plain = cacheIn(notMarked);
  assert.match(uninstallPlan({ home: notMarked.dir }).keep.find((i) => sameFolder(i.path, plain))?.why ?? '', /not marked as the machine's kit cache/);
  // The cache with work of its own stays, still marked, so a later uninstall removes it once the work is gone.
  writeFileSync(path.join(kit, 'notes-of-mine.txt'), 'mine\n');
  const done = cli(kit, ['uninstall', '--yes'], h);
  assert.equal(done.status, 0, done.stdout + done.stderr);
  assert.match(done.stdout, /Kept:[\s\S]*\.harness\/kit: it holds work of its own \(files git does not track: notes-of-mine\.txt\)/);
  assert.ok(existsSync(path.join(kit, 'notes-of-mine.txt')));
  assert.equal(gitConfig(kit, 'harness.cache'), 'true', 'still marked');
  assert.equal(readFileSync(stranger, 'utf8'), '---\nname: harness-prepare\n---\nhis own now\n');
  assert.ok(existsSync(path.join(h.dir, '.harness', 'profile.md')), 'his own profile is kept');
  assert.ok(!existsSync(skill(h, '.claude/skills/harness-prepare/SKILL.md')), "the kit's own skills are gone");
  assert.doesNotMatch(done.stdout, /The kit is off this machine/, 'something of it stays');
  const second = cli(kit, ['uninstall'], h);
  assert.equal(second.status, 0, second.stdout + second.stderr);
  assert.match(second.stdout, /Nothing of the kit's to remove/);
  rmSync(path.join(kit, 'notes-of-mine.txt'));
  const third = cli(kit, ['uninstall', '--yes'], h);
  assert.equal(third.status, 0, third.stdout + third.stderr);
  assert.ok(!existsSync(kit), 'its work gone, the next uninstall removes it');
  // Asked to take his profile too, from a clean cache: nothing of the kit stays.
  const all = home();
  const kitAll = cacheIn(all);
  installed(kitAll, all);
  writeOwnProfile('# Mine\n\n- **A rule:** mine.\n', all.dir);
  const gone = cli(kitAll, ['uninstall', '--yes', '--with-profile'], all);
  assert.equal(gone.status, 0, gone.stdout + gone.stderr);
  assert.ok(!existsSync(path.join(all.dir, '.harness')));
  assert.match(gone.stdout, /The kit is off this machine/);
  // A cache an earlier install marked without recording its hooks: the next install records those
  // that are git's own samples, so a git whose samples change after never reads them as his.
  {
    const sh = home();
    const kitSh = cacheIn(sh);
    installed(kitSh, sh);
    const recordSh = path.join(sh.dir, '.harness', 'install.json');
    const fresh = JSON.parse(readFileSync(recordSh, 'utf8'));
    const samples = Object.keys(fresh.hooks ?? {}).filter((n) => n.endsWith('.sample'));
    assert.ok(samples.length > 0, 'git gives every clone sample hooks');
    // As an earlier install left it: the cache marked, its record knowing no hooks; and one hook of
    // his own beside the samples.
    delete fresh.hooks;
    writeFileSync(recordSh, JSON.stringify(fresh));
    writeFileSync(path.join(kitSh, '.git', 'hooks', 'post-merge'), '#!/bin/sh\necho his\n');
    installed(kitSh, sh);
    const recorded = JSON.parse(readFileSync(recordSh, 'utf8')).hooks ?? {};
    assert.deepEqual(Object.keys(recorded).sort(), samples.sort(), "git's samples recorded, and only those");
    rmSync(path.join(kitSh, '.git', 'hooks', 'post-merge'));
    // git's samples change (a later git, its template another): the clone's, as it came with them, stay the kit's.
    const tplSh = folder('later-git-template');
    for (const n of samples) put(path.join(tplSh, 'hooks', n), `#!/bin/sh\n# ${n}, as a later git writes it\n`);
    const laterGit = path.join(folder('later-git'), 'gitconfig');
    writeFileSync(laterGit, `${readFileSync(process.env.GIT_CONFIG_GLOBAL, 'utf8')}[init]\n\ttemplateDir = ${posix(tplSh)}\n`);
    const goneSh = cli(kitSh, ['uninstall', '--yes'], sh, { env: { ...sh.env, GIT_CONFIG_GLOBAL: laterGit } });
    assert.equal(goneSh.status, 0, goneSh.stdout + goneSh.stderr);
    assert.ok(!existsSync(kitSh), `the cache removed\n${goneSh.stdout}`);
  }
  // Recorded at a refresh too, for a cache an earlier install marked and none installed since.
  {
    const rf = home();
    const ghRf = github();
    const kitRf = cacheIn(rf, ghRf.origin);
    installed(kitRf, rf);
    const recordRf = path.join(rf.dir, '.harness', 'install.json');
    const earlierRf = JSON.parse(readFileSync(recordRf, 'utf8'));
    const samplesRf = Object.keys(earlierRf.hooks ?? {}).filter((n) => n.endsWith('.sample'));
    delete earlierRf.hooks;
    delete earlierRf.settings;
    writeFileSync(recordRf, JSON.stringify(earlierRf));
    ghRf.push((w) => writeFileSync(path.join(w, 'I17-refresh.md'), 'refreshed\n'));
    refreshed(kitRf, rf);
    const afterRf = JSON.parse(readFileSync(recordRf, 'utf8'));
    assert.deepEqual(Object.keys(afterRf.hooks ?? {}).sort(), samplesRf.sort(), "git's samples recorded at the refresh");
    assert.ok(Array.isArray(afterRf.settings), 'and the settings it came with');
  }
});

test('I18: after the uninstall the machine is as it was before the install, but what he chose to keep; a record changed by hand removes nothing beyond the kit\'s folders', () => {
  const h = home();
  put(path.join(h.dir, '.claude', 'settings.json'), '{}\n');
  const before = snapshot(h.dir);
  const kit = cacheIn(h);
  installed(kit, h);
  const r = cli(kit, ['uninstall', '--yes'], h);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(changes(before, snapshot(h.dir)), [], 'as before the clone and the install');
  // What the system wrote in the kit's folders (a folder browsed in Finder or Explorer), and what a
  // write of the kit's that stopped part way left beside its file, are not his: they go with them.
  const sys = home();
  const beforeSys = snapshot(sys.dir);
  const kitSys = cacheIn(sys);
  installed(kitSys, sys);
  writeFileSync(path.join(sys.dir, '.harness', '.DS_Store'), "the system's\n");
  writeFileSync(path.join(sys.dir, '.harness', '.install.json.0123456789ab.harness-new'), '{}\n');
  writeFileSync(skill(sys, '.claude/skills/harness-prepare/desktop.ini'), "the system's\n");
  writeFileSync(path.join(path.dirname(skill(sys, '.agents/skills/harness-update/SKILL.md')), '.SKILL.md.0123456789ab.harness-new'), 'half\n');
  writeFileSync(path.join(kitSys, '.git', '.harness-move.json.0123456789ab.harness-new'), '{}\n');
  writeFileSync(path.join(kitSys, '.git', `harness-refresh.lock.${process.pid}-0123abcd.stale`), 'old\n');
  // A write of his profile that stopped before its rename, and a ticket at the lock's gate a stopped
  // process left: the kit's too.
  writeFileSync(path.join(sys.dir, '.harness', `profile.md.${process.pid}-1700000000000.new`), '# half\n');
  writeFileSync(path.join(kitSys, '.git', `harness-refresh.lock.gate.999999-1-${'c'.repeat(16)}`), '');
  const sysGone = cli(kitSys, ['uninstall', '--yes'], sys);
  assert.equal(sysGone.status, 0, sysGone.stdout + sysGone.stderr);
  assert.deepEqual(changes(beforeSys, snapshot(sys.dir)), [], 'as before, the system\'s files and the kit\'s leftovers gone with its folders');
  const k = home();
  const beforeK = snapshot(k.dir);
  const kitK = cacheIn(k);
  installed(kitK, k);
  writeOwnProfile('# Mine\n\n- **A rule:** mine.\n', k.dir);
  assert.equal(cli(kitK, ['uninstall', '--yes'], k).status, 0);
  assert.deepEqual(changes(beforeK, snapshot(k.dir)), ['.harness/', '.harness/profile.md'], 'his profile, which he kept, is all that stays');
  // A record that names folders of his, or one beside the home.
  const t = home();
  const kitT = cacheIn(t);
  installed(kitT, t);
  const outside = path.join(path.dirname(t.dir), `${path.basename(t.dir)}-beside`);
  mkdirSync(outside);
  for (const rel of ['Desktop', '.ssh']) mkdirSync(path.join(t.dir, rel));
  const recordFile = path.join(t.dir, '.harness', 'install.json');
  const record = JSON.parse(readFileSync(recordFile, 'utf8'));
  record.made.push('Desktop', '.ssh', `../${path.basename(outside)}`, `..\\${path.basename(outside)}`);
  writeFileSync(recordFile, JSON.stringify(record));
  assert.equal(cli(kitT, ['uninstall', '--yes'], t).status, 0);
  for (const kept of [path.join(t.dir, 'Desktop'), path.join(t.dir, '.ssh'), outside]) assert.ok(existsSync(kept), `${kept} stays`);
  // A ~/.harness moved elsewhere and linked back: neither read nor written through, nothing behind it removed.
  const l = home();
  const kitL = cacheIn(l);
  installed(kitL, l);
  const away = path.join(folder('away'), '.harness');
  renameSync(path.join(l.dir, '.harness'), away);
  link(away, path.join(l.dir, '.harness'));
  const behind = readFileSync(path.join(away, 'install.json'), 'utf8');
  const out = cli(path.join(away, 'kit'), ['uninstall', '--yes'], l);
  assert.equal(out.status, 0, out.stdout + out.stderr);
  assert.match(out.stdout, /\.harness: it is a link/);
  assert.equal(readFileSync(path.join(away, 'install.json'), 'utf8'), behind, 'the record behind the link, as it was');
  assert.ok(existsSync(path.join(away, 'kit', '.git')), 'and the cache');
  assert.deepEqual(present(l), [], "the entry skills, as the kit writes them, gone");
  // A record whose tags name a commit of his: not a tag the clone came with, so the commit keeps the cache.
  const cr = home();
  const kitCr = cacheIn(cr);
  installed(kitCr, cr);
  git(kitCr, 'checkout', '-q', '--detach');
  writeFileSync(path.join(kitCr, 'README.md'), 'his\n');
  git(kitCr, 'commit', '-q', '--no-verify', '-am', 'his');
  const hisCommit = git(kitCr, 'rev-parse', 'HEAD');
  git(kitCr, 'checkout', '-q', '--detach', 'origin/main');
  rmSync(path.join(kitCr, '.git', 'COMMIT_EDITMSG'), { force: true });
  const recordCr = path.join(cr.dir, '.harness', 'install.json');
  writeFileSync(recordCr, JSON.stringify({ ...JSON.parse(readFileSync(recordCr, 'utf8')), tags: { 'not-a-tag-of-it': hisCommit } }));
  assert.match(uninstallPlan({ home: cr.dir }).keep.find((i) => sameFolder(i.path, kitCr))?.why ?? '', /commits its origin does not hold/);
  // A machine installed before the record existed: the folders that install made go too, when they
  // hold nothing else; and an install run there again records them.
  for (const first of ['uninstall', 'install', 'refresh']) {
    const old = home();
    put(path.join(old.dir, '.agents', 'his-own.md'), 'his\n');
    const beforeOld = snapshot(old.dir);
    const kitOld = cacheIn(old);
    for (const rel of SKILLS) put(skill(old, rel), legacySkill(kitOld, rel.split('/')[2]));
    git(kitOld, 'config', '--local', 'harness.cache', 'true');
    if (first === 'refresh') {
      const r = cli(kitOld, ['refresh'], old);
      assert.equal(r.status, 0, r.stdout + r.stderr);
    }
    if (first === 'install') {
      installed(kitOld, old);
      const made = ['.agents/skills', '.claude', '.claude/skills', ...SKILLS.map((rel) => path.posix.dirname(rel)), ...['harness-prepare', 'harness-update'].map((n) => `.agents/skills/${n}/agents`)].sort();
      assert.deepEqual(JSON.parse(readFileSync(path.join(old.dir, '.harness', 'install.json'), 'utf8')).made, made, "the folders holding nothing but the kit's");
    }
    const r = cli(kitOld, ['uninstall', '--yes'], old);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(changes(beforeOld, snapshot(old.dir)), [], `as before that install, its first new step: ${first}`);
  }
  // What a write of the kit's that stopped left is known by the kit's own names alone: a file of his
  // named like one, in ~/.harness or beside an entry skill, stays.
  const st = home();
  const kitSt = cacheIn(st);
  installed(kitSt, st);
  const his = [path.join(st.dir, '.harness', 'budget.2026-1a2b3c4d.stale'), path.join(st.dir, '.harness', 'my-harness-refresh.lock.7-0badc0de.stale'), skill(st, '.claude/skills/harness-prepare/draft.7-0badc0de.stale')];
  for (const file of his) writeFileSync(file, 'his\n');
  const goneSt = cli(kitSt, ['uninstall', '--yes'], st);
  assert.equal(goneSt.status, 0, goneSt.stdout + goneSt.stderr);
  for (const file of his) assert.equal(readFileSync(file, 'utf8'), 'his\n', `${posix(file)}: his, kept`);
});

test('I19: a project prepared with the kit keeps working after the uninstall: its check and its guard need nothing from the machine', async () => {
  const h = home();
  const kit = cacheIn(h);
  installed(kit, h);
  const project = folder('project');
  await compose(project, { settings: {}, packs: [] });
  const r = cli(kit, ['uninstall', '--yes'], h);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(!existsSync(path.join(h.dir, '.harness')));
  const run = (script, args, input) => spawnSync(process.execPath, [path.join(project, '.harness', script), ...args], { cwd: project, env: h.env, input, encoding: 'utf8' });
  const check = run('check.mjs', []);
  assert.equal(check.status, 0, check.stdout + check.stderr);
  const event = (command) => JSON.stringify({ cwd: project, hook_event_name: 'PreToolUse', tool_name: 'Bash', tool_input: { command } });
  const allowed = run('guard.mjs', ['--agent', 'claude'], event('node --version'));
  assert.deepEqual([allowed.status, allowed.stdout], [0, ''], allowed.stderr);
  assert.equal(JSON.parse(run('guard.mjs', ['--agent', 'claude'], event('git reset --hard')).stdout).hookSpecificOutput.permissionDecision, 'deny');
  // Of every script the project holds, only the update notice looks for the machine's kit, and it is silent without it.
  const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]));
  for (const file of walk(path.join(project, '.harness')).filter((f) => /\.(mjs|js|cjs)$/.test(f) && path.basename(f) !== 'notice.mjs'))
    assert.doesNotMatch(readFileSync(file, 'utf8'), /'\.harness', 'kit'|\.harness\/kit|install\.json|skills\/harness-(prepare|update)/, posix(path.relative(project, file)));
});

test("I20: the uninstall runs from any folder, the cache's own included; what it cannot remove it leaves whole and names, and running it again finishes it, as it does a removal stopped half way, by its own uninstall left whole in ~/.harness before the cache is set aside, in a home on a long path or behind a link too", async () => {
  const h = home();
  const kit = cacheIn(h);
  installed(kit, h);
  // Its own process started from inside the cache steps out of it; a shell standing there is
  // another program standing in it, below.
  const inside = cli(kit, ['uninstall', '--yes'], h, { cwd: path.join(kit, 'mechanism') });
  assert.equal(inside.status, 0, inside.stdout + inside.stderr);
  assert.ok(!existsSync(kit), 'removed, though its own process started inside it');
  // A folder another program stands in (a shell standing in it too).
  const k = home();
  const kitK = cacheIn(k);
  installed(kitK, k);
  const holder = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { cwd: path.join(kitK, 'mechanism'), stdio: 'ignore' });
  try {
    const held = cli(kitK, ['uninstall', '--yes'], k);
    if (existsSync(kitK)) {
      assert.equal(held.status, 1, held.stdout + held.stderr);
      assert.match(held.stdout + held.stderr, /Could not remove[\s\S]*\.harness\/kit[\s\S]*then run this uninstall again/);
      assert.ok(existsSync(path.join(kitK, 'mechanism', 'bin', 'harness.mjs')), 'a folder it cannot remove is left whole, not in part');
    } else assert.equal(held.status, 0, 'a system that removes a folder in use removes it');
  } finally {
    holder.kill();
  }
  await new Promise((resolve) => setTimeout(resolve, 500));
  if (existsSync(kitK)) {
    const again = cli(kitK, ['uninstall', '--yes'], k);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.ok(!existsSync(path.join(k.dir, '.harness')), 'run again, it finishes');
  }
  // A removal stopped half way, after the cache was set aside: named, and finished by the next run.
  const s = home();
  const kitS = cacheIn(s);
  installed(kitS, s);
  let calls = 0;
  const stopping = (target, options) => {
    if (/kit\.removing-/.test(target) && ++calls === 1) {
      rmSync(path.join(target, 'README.md'), { force: true });
      throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    }
    return rmSync(target, options);
  };
  const stopped = uninstall({ home: s.dir, rm: stopping });
  assert.ok(stopped.left.some((l) => /kit\.removing-/.test(l.path)), JSON.stringify(stopped.left));
  // The kit's own command line is gone with the cache: what finishes it is the kit's uninstall, left
  // in ~/.harness, run by one line for each shell of the system, which checks again what is the
  // kit's before it removes anything.
  const lines = Object.fromEntries((stopped.finish ?? []).map((f) => [f.shell, f.line]));
  const finisher = path.join(s.dir, '.harness', 'finish', 'uninstall.mjs');
  assert.ok(existsSync(finisher), "the kit's uninstall, left to finish it");
  if (process.platform === 'win32') {
    assert.equal(lines.PowerShell, `node '${finisher}'`);
    assert.equal(lines.cmd, `node "${finisher}"`);
  }
  assert.equal(lines[process.platform === 'win32' ? 'Git Bash' : 'macOS, Linux'], `node '${posix(finisher)}'`);
  assert.ok(existsSync(path.join(s.dir, '.harness', 'install.json')), 'the record kept until the removal is whole');
  assert.ok(uninstallPlan({ home: s.dir }).remove.some((i) => /kit\.removing-/.test(i.path) && /stopped half way/.test(i.why)));
  // A file he put in it since is his: the removal waits, naming it, until it is gone.
  const aside = stopped.left.find((l) => /kit\.removing-/.test(l.path)).path;
  writeFileSync(path.join(aside, 'added-by-him.txt'), 'his\n');
  assert.match(uninstallPlan({ home: s.dir }).keep.find((i) => i.path === aside)?.why ?? '', /added-by-him\.txt/);
  rmSync(path.join(aside, 'added-by-him.txt'));
  // A record naming it by another folder's identity: not the folder the kit set aside, so kept.
  const recordS = path.join(s.dir, '.harness', 'install.json');
  const recS = JSON.parse(readFileSync(recordS, 'utf8'));
  const realId = recS.removing[0].id;
  recS.removing[0].id = '1:2';
  writeFileSync(recordS, JSON.stringify(recS));
  assert.match(uninstallPlan({ home: s.dir }).keep.find((i) => i.path === aside)?.why ?? '', /another folder of that name/);
  recS.removing[0].id = realId;
  writeFileSync(recordS, JSON.stringify(recS));
  // A file he put in the kit's uninstall left there: that folder is not as the kit left it, so kept.
  const hisInFinish = path.join(s.dir, '.harness', 'finish', 'his.txt');
  writeFileSync(hisInFinish, 'his\n');
  assert.match(uninstallPlan({ home: s.dir }).keep.find((i) => i.path === path.dirname(hisInFinish))?.why ?? '', /not as the kit left it/);
  assert.ok(!uninstallPlan({ home: s.dir }).remove.some((i) => i.path === path.dirname(hisInFinish)), 'not removed');
  rmSync(hisInFinish);
  const finished = uninstall({ home: s.dir });
  assert.deepEqual(finished.left, []);
  assert.ok(!existsSync(path.join(s.dir, '.harness')));
  // A removal its process never finished (a crash, a closed terminal) once the cache was set aside:
  // the kit's uninstall is in ~/.harness already, its record vouching for it, and finishes it.
  const z = home();
  const kitZ = cacheIn(z);
  installed(kitZ, z);
  const crash = path.join(folder('crash'), 'crash.mjs');
  writeFileSync(
    crash,
    `import { rmSync } from 'node:fs';\nimport { uninstall } from ${JSON.stringify(pathToFileURL(path.join(KIT, 'mechanism', 'lib', 'install.mjs')).href)};\n` +
      `uninstall({ home: process.argv[2], rm: (target, options) => { if (/kit\\.removing-/.test(target)) process.kill(process.pid, 'SIGKILL'); return rmSync(target, options); } });\n`,
  );
  const crashed = spawnSync(process.execPath, [crash, z.dir], { env: z.env, cwd: base, encoding: 'utf8' });
  assert.notEqual(crashed.status, 0, `the process ended mid-removal: ${crashed.stdout}${crashed.stderr}`);
  assert.ok(!existsSync(kitZ) && readdirSync(path.join(z.dir, '.harness')).some((n) => /^kit\.removing-/.test(n)), 'stopped with the cache set aside');
  const finisherZ = path.join(z.dir, '.harness', 'finish', 'uninstall.mjs');
  assert.ok(existsSync(finisherZ), "the kit's uninstall, left before the cache was set aside");
  // An option it does not know (a slip of the keys) is named, and nothing is removed on a guess.
  const slip = spawnSync(process.execPath, [finisherZ, '--yse'], { env: z.env, cwd: base, encoding: 'utf8' });
  assert.equal(slip.status, 2, slip.stdout + slip.stderr);
  assert.match(slip.stderr, /Unknown option "--yse"[\s\S]*Nothing was removed/);
  assert.ok(readdirSync(path.join(z.dir, '.harness')).some((n) => /^kit\.removing-/.test(n)), 'nothing removed');
  const finishZ = spawnSync(process.execPath, [finisherZ, '--yes'], { env: z.env, cwd: base, encoding: 'utf8' });
  assert.equal(finishZ.status, 0, finishZ.stdout + finishZ.stderr);
  assert.ok(!existsSync(path.join(z.dir, '.harness')), 'finished: nothing of the kit left');
  // A folder of that name the record does not name is not the kit's to remove.
  const n = home();
  const kitN = cacheIn(n);
  installed(kitN, n);
  put(path.join(n.dir, '.harness', 'kit.removing-1234', 'private.txt'), 'his\n');
  assert.ok(uninstallPlan({ home: n.dir }).keep.some((i) => /kit\.removing-1234/.test(i.path) && /not written by the kit/.test(i.why)));
  assert.equal(cli(kitN, ['uninstall', '--yes'], n).status, 0);
  assert.ok(existsSync(path.join(n.dir, '.harness', 'kit.removing-1234', 'private.txt')));
  // One the record names, a hand having written it there: not the folder the kit set aside, so his.
  const c = home();
  const kitC = cacheIn(c);
  installed(kitC, c);
  put(path.join(c.dir, '.harness', 'kit.removing-1234', 'private.txt'), 'his\n');
  const recordC = path.join(c.dir, '.harness', 'install.json');
  writeFileSync(recordC, JSON.stringify({ ...JSON.parse(readFileSync(recordC, 'utf8')), removing: ['kit.removing-1234'] }));
  assert.equal(cli(kitC, ['uninstall', '--yes'], c).status, 0);
  assert.equal(readFileSync(path.join(c.dir, '.harness', 'kit.removing-1234', 'private.txt'), 'utf8'), 'his\n');
  // Each shell's line, run as given: the kit's own goes, his profile and the folder holding it stay.
  const gitBash = process.platform === 'win32' ? path.resolve(git(base, '--exec-path'), '..', '..', '..', 'bin', 'bash.exe') : null;
  const shells =
    process.platform === 'win32'
      ? [
          ['PowerShell', (line) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', line], { encoding: 'utf8' })],
          ['cmd', (line) => spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { encoding: 'utf8', windowsVerbatimArguments: true })],
          ...(existsSync(gitBash) ? [['Git Bash', (line) => spawnSync(gitBash, ['-c', line], { encoding: 'utf8' })]] : []),
        ]
      : [['macOS, Linux', (line) => spawnSync('/bin/sh', ['-c', line], { encoding: 'utf8' })]];
  for (const [shell, run] of shells) {
    // A short name with a typographic quote mark in it: the lines' paths stay well short of what
    // PowerShell 5.1 reaches (260), however deep the tests' temp folder lies.
    const x = home('O’B');
    const kitX = cacheIn(x);
    installed(kitX, x);
    writeOwnProfile('# His\n\n- **A rule:** his.\n', x.dir);
    let first = true;
    const halted = uninstall({
      home: x.dir,
      rm: (target, options) => {
        if (/kit\.removing-/.test(target) && first) {
          first = false;
          throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        }
        return rmSync(target, options);
      },
    });
    const line = (halted.finish ?? []).find((f) => f.shell === shell)?.line;
    assert.ok(line, `${shell}: ${JSON.stringify(halted.finish)}`);
    // While a file there is held, it stops at it: the record that names what is left stays.
    const asideX = halted.left.find((l) => /kit\.removing-/.test(l.path)).path;
    const release = await holdAgainstRemoval(path.join(asideX, '.git', 'config'));
    if (release) {
      try {
        run(`${line} --yes`);
      } finally {
        release();
      }
      assert.ok(existsSync(path.join(x.dir, '.harness', 'install.json')) && existsSync(asideX), `${shell}: stopped at the held file, the record kept`);
    }
    const ran = run(`${line} --yes`);
    const left = readdirSync(path.join(x.dir, '.harness'));
    assert.deepEqual(left, ['profile.md'], `${shell}: ${left.join(', ')}\n${ran.stdout}${ran.stderr}`);
    assert.equal(ownProfile(x.dir), '# His\n\n- **A rule:** his.\n');
  }
  // A skill it could not remove, the cache gone: the kit's uninstall left behind finishes it, the
  // folders the install made around it too, once the skill is free.
  const g = home();
  const kitG = cacheIn(g);
  installed(kitG, g);
  const stuck = skill(g, '.claude/skills/harness-prepare/SKILL.md');
  const partly = uninstall({
    home: g.dir,
    rm: (target, options) => {
      if (path.resolve(target) === path.resolve(stuck)) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
      return rmSync(target, options);
    },
  });
  assert.ok(partly.finish, JSON.stringify(partly.left));
  const finishG = spawnSync(process.execPath, [path.join(g.dir, '.harness', 'finish', 'uninstall.mjs'), '--yes'], { env: g.env, cwd: base, encoding: 'utf8' });
  assert.equal(finishG.status, 0, finishG.stdout + finishG.stderr);
  assert.ok(!existsSync(path.join(g.dir, '.harness')) && !existsSync(path.join(g.dir, '.claude')), 'all of it gone, the folders around the skill too');
  // What he put in a removal stopped half way, or edited in a skill left, after the line was given,
  // is his: the kit's uninstall the line runs keeps it, named.
  const e2 = home();
  const kitE2 = cacheIn(e2);
  installed(kitE2, e2);
  const stuckE2 = skill(e2, '.claude/skills/harness-update/SKILL.md');
  let firstE2 = true;
  const haltedE2 = uninstall({
    home: e2.dir,
    rm: (target, options) => {
      if (path.resolve(target) === path.resolve(stuckE2)) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
      if (/kit\.removing-/.test(target) && firstE2) {
        firstE2 = false;
        throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
      }
      return rmSync(target, options);
    },
  });
  const asideE2 = haltedE2.left.find((l) => /kit\.removing-/.test(l.path)).path;
  writeFileSync(path.join(asideE2, 'his-since.txt'), 'his\n');
  writeFileSync(stuckE2, `${readFileSync(stuckE2, 'utf8')}a line of his\n`);
  const finishE2 = spawnSync(process.execPath, [path.join(e2.dir, '.harness', 'finish', 'uninstall.mjs'), '--yes'], { env: e2.env, cwd: base, encoding: 'utf8' });
  assert.match(finishE2.stdout + finishE2.stderr, /his-since\.txt/);
  assert.equal(readFileSync(path.join(asideE2, 'his-since.txt'), 'utf8'), 'his\n');
  assert.match(readFileSync(stuckE2, 'utf8'), /a line of his/);
  // The removal it keeps is still to finish, the kit's command line gone: its uninstall stays for it,
  // and once his file is gone, the same line finishes it.
  assert.ok(existsSync(path.join(e2.dir, '.harness', 'finish', 'uninstall.mjs')), `the kit's uninstall stays while a removal is left\n${finishE2.stdout}${finishE2.stderr}`);
  rmSync(path.join(asideE2, 'his-since.txt'));
  rmSync(stuckE2);
  const againE2 = spawnSync(process.execPath, [path.join(e2.dir, '.harness', 'finish', 'uninstall.mjs'), '--yes'], { env: e2.env, cwd: base, encoding: 'utf8' });
  assert.equal(againE2.status, 0, againE2.stdout + againE2.stderr);
  assert.ok(!existsSync(path.join(e2.dir, '.harness')), `finished\n${againE2.stdout}${againE2.stderr}`);
  // A name the record gives that is a link, to a folder of his: never removed through.
  const j = home();
  const kitJ = cacheIn(j);
  installed(kitJ, j);
  const his = folder('his-folder');
  writeFileSync(path.join(his, 'mine.txt'), 'his\n');
  link(his, path.join(j.dir, '.harness', 'kit.removing-77'));
  const recordJ = path.join(j.dir, '.harness', 'install.json');
  writeFileSync(recordJ, JSON.stringify({ ...JSON.parse(readFileSync(recordJ, 'utf8')), removing: ['kit.removing-77'] }));
  assert.ok(uninstallPlan({ home: j.dir }).keep.some((i) => /kit\.removing-77/.test(i.path) && /a link/.test(i.why)), JSON.stringify(uninstallPlan({ home: j.dir })));
  assert.equal(cli(kitJ, ['uninstall', '--yes'], j).status, 0);
  assert.equal(readFileSync(path.join(his, 'mine.txt'), 'utf8'), 'his\n');
  // Run from ~/.harness itself: it steps out, and the folder goes.
  const m = home();
  const kitM = cacheIn(m);
  installed(kitM, m);
  const fromHarness = cli(kitM, ['uninstall', '--yes'], m, { cwd: path.join(m.dir, '.harness') });
  assert.equal(fromHarness.status, 0, fromHarness.stdout + fromHarness.stderr);
  assert.ok(!existsSync(path.join(m.dir, '.harness')));
  // A folder the install made that a program stands in: named, never said to be gone.
  const f = home();
  const kitF = cacheIn(f);
  installed(kitF, f);
  const sitter = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 120000)'], { cwd: path.join(f.dir, '.agents', 'skills'), stdio: 'ignore' });
  try {
    const sat = cli(kitF, ['uninstall', '--yes'], f);
    if (existsSync(path.join(f.dir, '.agents', 'skills'))) {
      assert.equal(sat.status, 1, sat.stdout + sat.stderr);
      assert.match(sat.stdout + sat.stderr, /Could not remove[\s\S]*\.agents\/skills/);
      assert.doesNotMatch(sat.stdout, /The kit is off this machine/);
    }
  } finally {
    sitter.kill();
  }
  // In a home whose real path is long, reached through a link (as a Windows runner's temp folder is)
  // or not, the kit's uninstall left in ~/.harness finishes a removal: it works in the home as its
  // environment names it, and git sees its own files past Windows' limit. The real folder is long
  // enough that the set-aside cache's pack lies past 259 characters on its real path, the cache's
  // own pack within it: counted on the real path, whatever link the temp folder itself lies behind.
  {
    const packTail = (dir, name) => path.join(dir, '.harness', name, '.git', 'objects', 'pack', `pack-${'0'.repeat(40)}.pack`).length;
    const asideName = `kit.removing-${process.pid}`;
    // A temp folder whose own path leaves no room for the long name: nothing to try here.
    const longHome = () => {
      const stem = realpathSync.native(folder('r'));
      const room = 262 - packTail(path.join(stem, 'x', 'home'), asideName);
      if (room <= 0) return null;
      assert.ok(room < 200, `room for the long name: ${room}`);
      const dir = path.join(stem, 'x'.repeat(room + 1), 'home');
      mkdirSync(dir, { recursive: true });
      return dir;
    };
    const behind = longHome();
    const near = path.join(folder('j'), 'h');
    if (behind) link(path.dirname(behind), near);
    for (const [what, dir] of behind === null ? [] : [
      ['through the link', path.join(near, 'home')],
      ['on its real path', longHome()],
    ]) {
      const p = homeAt(dir);
      const real = realpathSync.native(p.dir);
      assert.ok(packTail(real, asideName) > 259 && packTail(real, 'kit') < 260, real);
      const beforeP = snapshot(p.dir);
      const kitP = cacheIn(p);
      installed(kitP, p);
      let firstP = true;
      const haltedP = uninstall({
        home: p.dir,
        rm: (target, options) => {
          if (/kit\.removing-/.test(target) && firstP) {
            firstP = false;
            throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
          }
          return rmSync(target, options);
        },
      });
      assert.ok(haltedP.left.some((l) => /kit\.removing-/.test(l.path)), JSON.stringify(haltedP.left));
      const doneP = spawnSync(process.execPath, [path.join(p.dir, '.harness', 'finish', 'uninstall.mjs'), '--yes'], { env: p.env, cwd: base, encoding: 'utf8' });
      assert.equal(doneP.status, 0, doneP.stdout + doneP.stderr);
      assert.deepEqual(changes(beforeP, snapshot(p.dir)), [], `${what}: the machine as before\n${doneP.stdout}${doneP.stderr}`);
    }
  }
  // The cache is set aside only once the kit's uninstall is whole in ~/.harness: one a stopped write
  // left there is put right, and a folder of his there keeps the cache.
  {
    const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');
    const stopOnce = () => {
      let first = true;
      return (target, options) => {
        if (/kit\.removing-/.test(target) && first) {
          first = false;
          throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        }
        return rmSync(target, options);
      };
    };
    // A write of it that stopped after its first file, before the record knew it: the kit's, put
    // right before the cache is set aside.
    const a = home();
    const kitA = cacheIn(a);
    installed(kitA, a);
    const finish = path.join(a.dir, '.harness', 'finish');
    put(path.join(finish, 'install.mjs'), readFileSync(path.join(KIT, 'mechanism', 'lib', 'install.mjs'), 'utf8'));
    const halted = uninstall({ home: a.dir, rm: stopOnce() });
    assert.ok(halted.left.some((l) => /kit\.removing-/.test(l.path)), JSON.stringify(halted.left));
    assert.deepEqual(readdirSync(finish).sort(), ['files.mjs', 'install.mjs', 'merge.mjs', 'uninstall.mjs'], 'whole');
    const record = JSON.parse(readFileSync(path.join(a.dir, '.harness', 'install.json'), 'utf8'));
    for (const name of readdirSync(finish)) assert.equal(record.finish?.[name], hash(readFileSync(path.join(finish, name))), name);
    const done = spawnSync(process.execPath, [path.join(finish, 'uninstall.mjs'), '--yes'], { env: a.env, cwd: base, encoding: 'utf8' });
    assert.equal(done.status, 0, done.stdout + done.stderr);
    assert.ok(!existsSync(path.join(a.dir, '.harness')), `${done.stdout}${done.stderr}`);
    // A folder of his at that name: nothing is written into it, and the cache stays where it is,
    // named, so a removal is never left with nothing to finish it.
    const b = home();
    const kitB = cacheIn(b);
    installed(kitB, b);
    put(path.join(b.dir, '.harness', 'finish', 'notes.txt'), 'his\n');
    const kept = uninstall({ home: b.dir });
    assert.ok(existsSync(path.join(kitB, 'mechanism', 'bin', 'harness.mjs')), 'the cache stays');
    assert.ok(kept.left.some((l) => path.resolve(l.path) === path.resolve(kitB) && /uninstall/.test(l.why)), JSON.stringify(kept.left));
    assert.deepEqual(readdirSync(path.join(b.dir, '.harness', 'finish')), ['notes.txt']);
  }
  // A removal whose folder he took away himself (as the kit asks where git can no longer vouch for
  // it): nothing is left to finish, so the rest goes, and nothing is said to be gone that is not.
  {
    const r = home();
    const kitR = cacheIn(r);
    installed(kitR, r);
    let firstR = true;
    const listedR = uninstallPlan({ home: r.dir }).remove.map((i) => path.resolve(i.path));
    const haltedR = uninstall({
      home: r.dir,
      rm: (target, options) => {
        if (/kit\.removing-/.test(target) && firstR) {
          firstR = false;
          throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        }
        return rmSync(target, options);
      },
    });
    const asideR = haltedR.left.find((l) => /kit\.removing-/.test(l.path))?.path;
    assert.ok(asideR && existsSync(asideR), JSON.stringify(haltedR.left));
    // Each thing it listed to remove is said removed, left or kept, with why: none goes unsaid.
    const said = new Set([...haltedR.removed, ...haltedR.left, ...haltedR.kept].map((i) => path.resolve(i.path)));
    assert.deepEqual(listedR.filter((p) => !said.has(p) && !(path.basename(p) === 'kit' && haltedR.left.some((l) => /kit\.removing-/.test(l.path)))), [], JSON.stringify({ removed: haltedR.removed, left: haltedR.left, kept: haltedR.kept }));
    assert.ok([...haltedR.left, ...haltedR.kept].every((i) => i.why), 'each with why');
    rmSync(asideR, { recursive: true, force: true });
    const doneR = spawnSync(process.execPath, [path.join(r.dir, '.harness', 'finish', 'uninstall.mjs'), '--yes'], { env: r.env, cwd: base, encoding: 'utf8' });
    assert.equal(doneR.status, 0, doneR.stdout + doneR.stderr);
    assert.ok(!existsSync(path.join(r.dir, '.harness')), `finished, nothing of the kit left\n${doneR.stdout}${doneR.stderr}`);
    assert.match(doneR.stdout, /The kit is off this machine/);
  }
  // A removal stopped inside the git folder, its checkout gone (a file there it cannot remove): git
  // can no longer vouch for what is left, but it had, and the record names that folder as going since
  // before any of it went, so running it again finishes it. His file put there since keeps it, named.
  {
    const stopInGit = () => {
      let first = true;
      return (target, options) => {
        if (first && /kit\.removing-\d+[\\/]\.git$/.test(target)) {
          first = false;
          rmSync(path.join(target, 'objects'), { recursive: true, force: true });
          throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        }
        return rmSync(target, options);
      };
    };
    const g = home();
    const kitG = cacheIn(g);
    installed(kitG, g);
    const haltedG = uninstall({ home: g.dir, rm: stopInGit() });
    const asideG = haltedG.left.find((l) => /kit\.removing-/.test(l.path))?.path;
    assert.ok(asideG && existsSync(asideG), JSON.stringify(haltedG.left));
    assert.notEqual(spawnSync('git', ['-C', asideG, 'cat-file', '-e', 'HEAD^{commit}'], { encoding: 'utf8' }).status, 0, 'git can no longer vouch for it');
    const shownG = () => {
      const plan = uninstallPlan({ home: g.dir });
      return plan.remove.find((i) => i.path === asideG) ?? plan.keep.find((i) => i.path === asideG);
    };
    assert.match(shownG().why, /stopped half way, finished now/);
    assert.deepEqual(readdirSync(asideG), ['.git']);
    // At any depth, where git's own names lie too.
    for (const rel of ['his.txt', '.git/his.txt', '.git/hooks/his.txt', '.git/hooks/pre-commit', '.git/info/his.txt', '.git/objects/his.txt', '.git/objects/info/his.txt', '.git/objects/pack/his.txt', '.git/objects/ab/his.txt', '.git/refs/his.txt', '.git/logs/his.txt', '.git/lfs/his.txt', '.git/work.lock/his.txt']) {
      const his = path.join(asideG, ...rel.split('/'));
      const there = existsSync(path.dirname(his));
      put(his, 'his\n');
      assert.match(shownG().why, new RegExp(`kept: [\\s\\S]*${path.basename(his).replace('.', '\\.')}`), rel);
      rmSync(his);
      if (!there) rmSync(path.dirname(his), { recursive: true });
    }
    const elsewhere = folder('elsewhere');
    link(elsewhere, path.join(asideG, '.git', 'refs', 'his-link'));
    assert.match(shownG().why, /kept: [\s\S]*his-link/, 'a link of his there');
    rmSync(path.join(asideG, '.git', 'refs', 'his-link'), { recursive: true });
    // Another folder in its place, or a link: not the one that was going, so nothing is removed on a guess.
    const recordG = path.join(g.dir, '.harness', 'install.json');
    const textG = readFileSync(recordG, 'utf8');
    const recG = JSON.parse(textG);
    assert.equal(typeof recG.removing[0].git, 'string', 'the record names the git folder that is going');
    recG.removing[0].git = '1:2';
    writeFileSync(recordG, JSON.stringify(recG));
    assert.match(shownG().why, /git cannot vouch for what is left of it/, 'another git folder');
    writeFileSync(recordG, textG);
    const moved = path.join(folder('moved'), 'git');
    renameSync(path.join(asideG, '.git'), moved);
    link(moved, path.join(asideG, '.git'));
    assert.match(shownG().why, /^a removal of the cache that stopped half way, kept/, 'a link in its place');
    rmSync(path.join(asideG, '.git'), { recursive: true });
    renameSync(moved, path.join(asideG, '.git'));
    assert.match(shownG().why, /stopped half way, finished now/, 'as it was, it is the removal again');
    const finishG = haltedG.finish.length ? path.join(g.dir, '.harness', 'finish', 'uninstall.mjs') : null;
    assert.ok(finishG, "the kit's uninstall, left to finish it");
    const doneG = spawnSync(process.execPath, [finishG, '--yes'], { env: g.env, cwd: base, encoding: 'utf8' });
    assert.equal(doneG.status, 0, doneG.stdout + doneG.stderr);
    assert.ok(!existsSync(path.join(g.dir, '.harness')), `finished, nothing of the kit left\n${doneG.stdout}${doneG.stderr}`);
    // One whose git folder something else took in part (he removed some of it) before the removal
    // reached it: kept, named, for the record names no git folder as going.
    const x = home();
    const kitX = cacheIn(x);
    installed(kitX, x);
    const haltedX = uninstall({
      home: x.dir,
      rm: (target, options) => {
        // Its whole checkout held, so the git folder is not reached.
        if (/kit\.removing-/.test(target)) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        return rmSync(target, options);
      },
    });
    const asideX = haltedX.left.find((l) => /kit\.removing-/.test(l.path))?.path;
    rmSync(path.join(asideX, '.git', 'objects'), { recursive: true, force: true });
    assert.match(uninstallPlan({ home: x.dir }).keep.find((i) => i.path === asideX)?.why ?? '', /git cannot vouch for what is left of it/);
    assert.ok(existsSync(path.join(asideX, 'README.md')), 'nothing of it removed on a guess');
  }
  // A record that cannot be written: the git folder does not begin to go, so git still vouches for it.
  {
    const y = home();
    const kitY = cacheIn(y);
    installed(kitY, y);
    let undoY = null;
    try {
      uninstall({
        home: y.dir,
        rm: (target, options) => {
          if (undoY === null && /kit\.removing-/.test(target)) undoY = jam(path.join(y.dir, '.harness'), 'install.json') ?? false;
          return rmSync(target, options);
        },
      });
    } catch {
      // Said as it is: the record could not be written.
    }
    if (undoY) {
      undoY();
      const nameY = readdirSync(path.join(y.dir, '.harness')).find((n) => n.startsWith('kit.removing-'));
      assert.equal(git(path.join(y.dir, '.harness', nameY), 'cat-file', '-t', 'HEAD'), 'commit', 'none of its git folder went');
      const doneY = spawnSync(process.execPath, [path.join(y.dir, '.harness', 'finish', 'uninstall.mjs'), '--yes'], { env: y.env, cwd: base, encoding: 'utf8' });
      assert.equal(doneY.status, 0, doneY.stdout + doneY.stderr);
      assert.ok(!existsSync(path.join(y.dir, '.harness')), `finished\n${doneY.stdout}${doneY.stderr}`);
    }
  }
  // A file of the git folder a program holds: what is left of it, whatever went, the next run finishes.
  if (process.platform === 'win32') {
    const w = home();
    const kitW = cacheIn(w);
    installed(kitW, w);
    let firstW = true;
    const haltedW = uninstall({
      home: w.dir,
      rm: (target, options) => {
        if (/kit\.removing-/.test(target) && firstW) {
          firstW = false;
          throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        }
        return rmSync(target, options);
      },
    });
    const asideW = haltedW.left.find((l) => /kit\.removing-/.test(l.path))?.path;
    const release = await holdAgainstRemoval(path.join(asideW, '.git', 'HEAD'));
    const finishW = path.join(w.dir, '.harness', 'finish', 'uninstall.mjs');
    let held;
    try {
      held = spawnSync(process.execPath, [finishW, '--yes'], { env: w.env, cwd: base, encoding: 'utf8' });
    } finally {
      release();
    }
    assert.equal(held.status, 1, held.stdout + held.stderr);
    assert.deepEqual(readdirSync(asideW), ['.git'], 'its checkout gone, the held file there');
    assert.ok(existsSync(path.join(asideW, '.git', 'HEAD')), held.stdout + held.stderr);
    const doneW = spawnSync(process.execPath, [finishW, '--yes'], { env: w.env, cwd: base, encoding: 'utf8' });
    assert.equal(doneW.status, 0, doneW.stdout + doneW.stderr);
    assert.ok(!existsSync(path.join(w.dir, '.harness')), `once let go, finished\n${doneW.stdout}${doneW.stderr}`);
  }
  // A set-aside cache git cannot read now (a program holds its git settings, sharing none): named so,
  // to close, never one git cannot vouch for, to remove by hand.
  if (process.platform === 'win32') {
    const q = home();
    const kitQ = cacheIn(q);
    installed(kitQ, q);
    let firstQ = true;
    const haltedQ = uninstall({
      home: q.dir,
      rm: (target, options) => {
        if (/kit\.removing-/.test(target) && firstQ) {
          firstQ = false;
          throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        }
        return rmSync(target, options);
      },
    });
    const asideQ = haltedQ.left.find((l) => /kit\.removing-/.test(l.path))?.path;
    assert.ok(asideQ, JSON.stringify(haltedQ.left));
    const config = path.join(asideQ, '.git', 'config');
    const holder = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$f = [System.IO.File]::Open('${config}', 'Open', 'Read', 'None'); Write-Output ready; Start-Sleep -Seconds 120`], { stdio: ['ignore', 'pipe', 'ignore'] });
    await new Promise((resolve) => holder.stdout.on('data', (d) => String(d).includes('ready') && resolve()));
    try {
      const why = uninstallPlan({ home: q.dir }).keep.find((i) => sameFolder(i.path, asideQ))?.why ?? '';
      assert.match(why, /git cannot read it now[\s\S]*close/, why);
      assert.doesNotMatch(why, /remove it yourself/, why);
    } finally {
      holder.kill();
    }
    pause(500);
    const doneQ = spawnSync(process.execPath, [path.join(q.dir, '.harness', 'finish', 'uninstall.mjs'), '--yes'], { env: q.env, cwd: base, encoding: 'utf8' });
    assert.equal(doneQ.status, 0, doneQ.stdout + doneQ.stderr);
    assert.ok(!existsSync(path.join(q.dir, '.harness')), `once let go, finished\n${doneQ.stdout}${doneQ.stderr}`);
  }
});

test("I21: the README's line for each shell clones the kit and installs it, runs again after a refusal without cloning twice, and its line removes it, in every shell this system has", () => {
  const readme = readFileSync(path.join(KIT, 'README.md'), 'utf8').replace(/\r\n/g, '\n');
  const section = (title) => readme.split(/^## /m).find((s) => s.startsWith(title)) ?? '';
  const lines = (text) => Object.fromEntries([...text.matchAll(/```(powershell|bat|bash)\n([^\n]+)\n```/g)].map((m) => [m[1], m[2]]));
  const installs = lines(section('On a new machine'));
  const removes = lines(section('To remove it'));
  const latests = lines(section('If the kit cannot update itself'));
  // The known limit of a stop as git writes the kit's own entry: the way out, said.
  assert.match(section('If the kit cannot update itself').replace(/\s+/g, ' '), /does not start at all[\s\S]*?remove `~\/\.harness\/kit`[\s\S]*?install line/, "the README's way out for a command line that cannot start");
  for (const tag of ['powershell', 'bat', 'bash']) {
    assert.match(latests[tag] ?? '', /fetch --no-tags origin main\W[\s\S]*checkout --no-overwrite-ignore --detach FETCH_HEAD/, `the ${tag} line that takes the kit's latest with git alone, never over a file of his`);
    assert.match(installs[tag] ?? '', /git clone --origin origin https:\/\/github\.com\/\S+ .*harness\.mjs" install/, `the ${tag} install line`);
    assert.match(removes[tag] ?? '', /harness\.mjs" uninstall\W[\s\S]*finish[\\/]uninstall\.mjs"/, `the ${tag} removal line, the kit's uninstall left in ~/.harness its fallback`);
  }
  const shells = [];
  const has = (command, args) => spawnSync(command, args, { encoding: 'utf8', timeout: 60000 }).status === 0;
  const ps = (exe) => ({ tag: 'powershell', home: 'Write-Output $HOME', run: (line, env) => spawnSync(exe, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', line], { env, cwd: base, encoding: 'utf8' }) });
  if (process.platform === 'win32') {
    shells.push({ name: 'PowerShell 5.1', ...ps('powershell.exe') });
    shells.push({ name: 'cmd', tag: 'bat', home: 'echo %USERPROFILE%', run: (line, env) => spawnSync(process.env.ComSpec ?? 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { env, cwd: base, encoding: 'utf8', windowsVerbatimArguments: true }) });
    const gitBash = path.resolve(git(base, '--exec-path'), '..', '..', '..', 'bin', 'bash.exe');
    // Git Bash keeps HOME of its own, which may not be the home Node and the agents use: the line names USERPROFILE first.
    if (existsSync(gitBash)) shells.push({ name: 'Git Bash', tag: 'bash', home: 'cygpath -w "${USERPROFILE:-$HOME}"', run: (line, env) => spawnSync(gitBash, ['-c', line], { env: { ...env, HOME: path.join(env.HOME, 'a-HOME-of-its-own') }, cwd: base, encoding: 'utf8' }) });
  } else {
    shells.push({ name: 'sh', tag: 'bash', home: 'echo "${USERPROFILE:-$HOME}"', run: (line, env) => spawnSync('/bin/sh', ['-c', line], { env, cwd: base, encoding: 'utf8' }) });
    if (has('bash', ['-c', 'true'])) shells.push({ name: 'bash', tag: 'bash', home: 'echo "${USERPROFILE:-$HOME}"', run: (line, env) => spawnSync('bash', ['-c', line], { env, cwd: base, encoding: 'utf8' }) });
  }
  if (has('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'])) shells.push({ name: 'PowerShell 7', ...ps('pwsh') });
  assert.ok(shells.length >= 1);
  for (const shell of shells) {
    // A home whose name holds a space and brackets, round and square, as a folder's may: the lines'
    // quoting holds, and PowerShell reads the path as it is, never as a wildcard.
    const made = home(`readme ${shell.name.replace(/\W+/g, '-')} (W) [b]`);
    // The shell's own state (PowerShell keeps a startup file in its local folder) stays the shell's:
    // APPDATA and LOCALAPPDATA lie outside the home here, as the tests' machine has them (I16 and
    // I18 hold the kit's own writes to the tools' folders). What it makes in the home of its own
    // accord (PowerShell 5.1 makes AppData\Roaming) is there before the kit's lines run, and what
    // PowerShell 7 rewrites there is left out (`shellsOwn`).
    const h = { dir: made.dir, env: { ...made.env, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA } };
    assert.equal(shell.run('exit 0', h.env).status, 0, `${shell.name} starts`);
    const before = snapshot(h.dir);
    const changed = () => changes(before, snapshot(h.dir)).filter((p) => !shellsOwn(p));
    // The shell's own variable names the test's home: checked first, so the lines never reach the real one.
    const said = shell.run(shell.home, h.env).stdout.trim();
    assert.ok(sameFolder(said.replace(/^\/([a-z])\//i, '$1:/'), h.dir), `${shell.name}: its home variable is the test's (${said})`);
    // The test's GitHub in place of the real one; the profile a terminal would ask for.
    const fill = (line) => line.replace(/https:\/\/github\.com\/\S+/, `"${posix(ORIGIN)}"`);
    const add = fill(installs[shell.tag]).replaceAll(/(harness\.mjs" install)\b/g, '$1 --profile default');
    if (shell.name === 'PowerShell 5.1') {
      // git not found, after another program succeeded in the same shell: the line stops there,
      // running no node on a kit that is not there.
      const nogit = spawnSync(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `node -e 0; ${add}`], { env: onlyNode(h.env), cwd: base, encoding: 'utf8' });
      assert.doesNotMatch(nogit.stdout + nogit.stderr, /Cannot find module/, nogit.stdout + nogit.stderr);
      assert.ok(!existsSync(path.join(h.dir, '.harness', 'kit')), 'nothing cloned, nothing run');
    }
    // A ~/.harness that is a link (a dotfiles manager's): refused before anything is cloned through it.
    const lh = home(`readme-link ${shell.name.replace(/\W+/g, '-')} (W) [b]`);
    const dots = folder('dotfiles-harness');
    link(dots, path.join(lh.dir, '.harness'));
    const viaLink = shell.run(add, { ...lh.env, APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA });
    assert.match(viaLink.stdout + viaLink.stderr, /\.harness (folder in your home )?is a link/, `${shell.name}: ${viaLink.stdout}${viaLink.stderr}`);
    assert.deepEqual(readdirSync(dots), [], `${shell.name}: nothing cloned through the link`);
    // A first run refused (a skill of his in the way) leaves the clone; the same line, run again, installs.
    const stranger = skill(h, '.claude/skills/harness-prepare/SKILL.md');
    put(stranger, '---\nname: harness-prepare\n---\nhis\n');
    const refused = shell.run(add, h.env);
    assert.notEqual(refused.status, 0, `${shell.name}: refused\n${refused.stdout}\n${refused.stderr}`);
    rmSync(path.join(h.dir, '.claude'), { recursive: true });
    const r = shell.run(add, h.env);
    assert.equal(r.status, 0, `${shell.name}: ${add}\n${r.stdout}\n${r.stderr}`);
    assert.doesNotMatch(r.stdout + r.stderr, /already exists/, `${shell.name}: not cloned twice`);
    const kit = path.join(h.dir, '.harness', 'kit');
    assert.equal(gitConfig(kit, 'harness.cache'), 'true', `${shell.name}: the cache is marked`);
    assert.deepEqual(present(h), SKILLS, `${shell.name}: the entry skills`);
    // The line that takes the kit's latest with git alone, for a kit that cannot update itself (I4).
    const latest = shell.run(latests[shell.tag], h.env);
    assert.equal(latest.status, 0, `${shell.name}: ${latests[shell.tag]}\n${latest.stdout}\n${latest.stderr}`);
    assert.equal(git(kit, 'rev-parse', 'HEAD'), git(kit, 'rev-parse', 'refs/remotes/origin/main'), `${shell.name}: at the kit's latest`);
    const remove = fill(removes[shell.tag]).replaceAll(/(node "[^"]*?(?:harness\.mjs" uninstall|finish[\\/]uninstall\.mjs"))/g, '$1 --yes');
    const gone = shell.run(remove, h.env);
    assert.equal(gone.status, 0, `${shell.name}: ${remove}\n${gone.stdout}\n${gone.stderr}`);
    assert.deepEqual(changed(), [], `${shell.name}: the machine as before`);
    // A removal stopped half way, the cache set aside and the kit's command line gone with it: the
    // same line, run again, finishes it.
    const again = cacheIn(h);
    installed(again, h);
    let firstRm = true;
    const halted = uninstall({
      home: h.dir,
      rm: (target, options) => {
        if (/kit\.removing-/.test(target) && firstRm) {
          firstRm = false;
          throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
        }
        return rmSync(target, options);
      },
    });
    assert.ok(halted.left.some((l) => /kit\.removing-/.test(l.path)) && !existsSync(again), `${shell.name}: stopped half way`);
    const finished = shell.run(remove, h.env);
    assert.equal(finished.status, 0, `${shell.name}: ${remove}\n${finished.stdout}\n${finished.stderr}`);
    assert.deepEqual(changed(), [], `${shell.name}: the machine as before, the stopped removal finished\n${finished.stdout}\n${finished.stderr}`);
    // Run again once nothing of the kit's is left to run: said in a line, never a stack trace.
    const nothing = shell.run(remove, h.env);
    assert.equal(nothing.status, 0, `${shell.name}: ${remove}\n${nothing.stdout}\n${nothing.stderr}`);
    assert.match(nothing.stdout + nothing.stderr, /Nothing of the kit is left to run/, `${shell.name}: ${nothing.stdout}${nothing.stderr}`);
    assert.doesNotMatch(nothing.stdout + nothing.stderr, /Cannot find module|^\s+at /m, `${shell.name}: no stack trace`);
    assert.deepEqual(changed(), [], `${shell.name}: the machine as before still`);
  }
});

test("I22: the entry skills run only when he calls them by name: Claude Code's frontmatter and Codex's agents/openai.yaml keep each from the agent, written, rewritten, recorded and removed with its skill", () => {
  const hash = (text) => createHash('sha256').update(text).digest('hex');
  const names = ['harness-prepare', 'harness-update'];
  const policy = (h, name) => skill(h, `.agents/skills/${name}/agents/openai.yaml`);
  const keptFromAgents = (h) => {
    for (const rel of SKILLS) {
      const front = /^---\n([\s\S]*?)\n---\n/.exec(readFileSync(skill(h, rel), 'utf8'))?.[1] ?? '';
      assert.match(front, /^disable-model-invocation: true$/m, `${rel}: Claude Code keeps it from the agent`);
    }
    for (const name of names) assert.match(readFileSync(policy(h, name), 'utf8'), /^policy:\n {2}allow_implicit_invocation: false$/m, `${name}: Codex keeps it from the agent`);
  };
  const gh = github();
  const h = home();
  const before = snapshot(h.dir);
  const kit = cacheIn(h, gh.origin);
  // Codex's policy is written before its skill, so an install that stops between the two never
  // leaves a skill without it.
  const order = installPlan({ kitRoot: kit, home: h.dir, channel: 'main' }).writes.map((w) => path.resolve(w.path));
  for (const name of names) {
    const [p, s] = [order.indexOf(path.resolve(policy(h, name))), order.indexOf(path.resolve(skill(h, `.agents/skills/${name}/SKILL.md`)))];
    assert.ok(p >= 0 && s > p, `${name}: its policy first (${p}, ${s})`);
  }
  const done = installed(kit, h);
  keptFromAgents(h);
  assert.match(done.stdout, /\.agents\/skills\/harness-prepare\/agents\/openai\.yaml: .*only when called by name/, done.stdout);
  // The record holds the text it wrote in each, and the folder it made for it.
  const recordFile = path.join(h.dir, '.harness', 'install.json');
  const record = JSON.parse(readFileSync(recordFile, 'utf8'));
  for (const name of names) {
    assert.equal(record.skills[`.agents/skills/${name}/agents/openai.yaml`], hash(readFileSync(policy(h, name), 'utf8')));
    assert.ok(record.made.includes(`.agents/skills/${name}/agents`), JSON.stringify(record.made));
  }
  // A machine whose entry skills the kit wrote before this (its text then, and no policy file,
  // which the kit never wrote there): the next refresh brings both.
  for (const rel of SKILLS) {
    const text = readFileSync(skill(h, rel), 'utf8').replace(/^disable-model-invocation: true\n/m, '');
    writeFileSync(skill(h, rel), text);
    record.skills[rel] = hash(text);
  }
  for (const name of names) {
    rmSync(path.dirname(policy(h, name)), { recursive: true });
    delete record.skills[`.agents/skills/${name}/agents/openai.yaml`];
  }
  writeFileSync(recordFile, JSON.stringify(record));
  const r = cli(kit, ['refresh'], h);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  keptFromAgents(h);
  assert.match(r.stdout, /Rewrote[\s\S]*\.agents\/skills\/harness-prepare\/agents\/openai\.yaml/, r.stdout);
  for (const rel of SKILLS) assert.equal(readFileSync(skill(h, rel), 'utf8'), entrySkill(kitIn(readFileSync(skill(h, rel), 'utf8')), rel.split('/')[2]), rel);
  // A machine whose refresh an older kit runs (its command line rewrites no skill): the procedures
  // the entry skills follow rewrite them first.
  for (const doc of ['prepare.md', 'update.md']) assert.match(readFileSync(path.join(KIT, 'mechanism', doc), 'utf8'), /harness\.mjs"\s+skills`/, `${doc} rewrites the entry skills first`);
  // A write stopped after the policy and before its record: the next refresh records it, the kit's
  // text there, so one he removes after is not put back.
  const stopped = JSON.parse(readFileSync(recordFile, 'utf8'));
  delete stopped.skills['.agents/skills/harness-update/agents/openai.yaml'];
  writeFileSync(recordFile, JSON.stringify(stopped));
  assert.equal(cli(kit, ['refresh'], h).status, 0);
  assert.equal(JSON.parse(readFileSync(recordFile, 'utf8')).skills['.agents/skills/harness-update/agents/openai.yaml'], hash(readFileSync(policy(h, 'harness-update'), 'utf8')), 'recorded');
  // His own word on Codex: a policy file he edited stays, named; one he removed is not put back.
  const his = policy(h, 'harness-prepare');
  writeFileSync(his, readFileSync(his, 'utf8').replace('allow_implicit_invocation: false', 'allow_implicit_invocation: true'));
  rmSync(policy(h, 'harness-update'));
  const again = cli(kit, ['refresh'], h);
  assert.equal(again.status, 0, again.stdout + again.stderr);
  assert.match(readFileSync(his, 'utf8'), /allow_implicit_invocation: true/, 'his edit stays');
  assert.match(again.stdout, /harness-prepare\/agents\/openai\.yaml: edited since the kit wrote it, left as it is/, again.stdout);
  assert.ok(!existsSync(policy(h, 'harness-update')), 'one he removed is not put back');
  // The uninstall keeps his, named, and removes the kit's own with its folder.
  assert.ok(uninstallPlan({ home: h.dir }).keep.some((i) => i.path === his && /edited since the kit wrote it/.test(i.why)), JSON.stringify(uninstallPlan({ home: h.dir }).keep));
  rmSync(his);
  const gone = cli(kit, ['uninstall', '--yes'], h);
  assert.equal(gone.status, 0, gone.stdout + gone.stderr);
  assert.deepEqual(changes(before, snapshot(h.dir)), [], 'the machine as before');
  // A file of his at that place before the install is never overwritten: the install stops, naming it.
  const h2 = home();
  const kit2 = cacheIn(h2, gh.origin);
  put(policy(h2, 'harness-prepare'), 'policy:\n  allow_implicit_invocation: true\n');
  assert.throws(() => library(kit2, h2), /harness-prepare\/agents\/openai\.yaml exists and was not written by the kit: nothing was installed/);
  // The uninstall takes a policy only with its skill, and after it: a skill he edited keeps its
  // policy (it still runs only when called), and one it could not remove keeps it till it can.
  const h3 = home();
  const kit3 = cacheIn(h3, gh.origin);
  installed(kit3, h3);
  const edited = skill(h3, '.agents/skills/harness-prepare/SKILL.md');
  writeFileSync(edited, `${readFileSync(edited, 'utf8')}a line of his\n`);
  const kept = cli(kit3, ['uninstall', '--yes'], h3);
  assert.equal(kept.status, 0, kept.stdout + kept.stderr);
  assert.ok(existsSync(edited) && existsSync(policy(h3, 'harness-prepare')), `his skill and its policy, kept together\n${kept.stdout}`);
  const h4 = home();
  const kit4 = cacheIn(h4, gh.origin);
  installed(kit4, h4);
  const held = skill(h4, '.agents/skills/harness-update/SKILL.md');
  const partly = uninstall({
    home: h4.dir,
    rm: (target, options) => {
      if (path.resolve(target) === path.resolve(held)) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
      return rmSync(target, options);
    },
  });
  assert.ok(existsSync(held) && existsSync(policy(h4, 'harness-update')), `the skill it could not remove keeps its policy\n${JSON.stringify(partly.left)}`);
  assert.ok(partly.left.some((l) => path.resolve(l.path) === path.resolve(policy(h4, 'harness-update'))), JSON.stringify(partly.left));
  const finished = spawnSync(process.execPath, [path.join(h4.dir, '.harness', 'finish', 'uninstall.mjs'), '--yes'], { env: h4.env, cwd: base, encoding: 'utf8' });
  assert.equal(finished.status, 0, finished.stdout + finished.stderr);
  assert.ok(!existsSync(held) && !existsSync(policy(h4, 'harness-update')), 'both gone, run again');
  // The procedures the entry skills follow begin only when he called them by name: an entry skill an
  // older kit wrote, which an agent may still run of its own accord, brings nothing in.
  for (const [doc, name] of [['prepare.md', 'harness-prepare'], ['update.md', 'harness-update']]) {
    const text = readFileSync(path.join(KIT, 'mechanism', doc), 'utf8').replace(/\r\n/g, '\n').replace(/\n/g, ' ');
    assert.match(text, new RegExp(`Begin only when he called it by name \\(\`/${name}\` in Claude Code, \`\\$${name}\` in Codex\\)\\. If you came to it of your own accord, stop here, change nothing`), doc);
    assert.ok(text.indexOf('Begin only when he called it by name') < text.indexOf('harness.mjs" skills'), `${doc}: before anything it runs`);
  }
});

test("a release's notes: the sections after the project's release, up to the kit's", () => {
  const changelog = '# Changelog\n\n## Unreleased\n\n- next\n\n## v0.3.0 (2026-12-01)\n\n- three\n\n## v0.2.1 (2026-11-20)\n\n- two, fixed\n\n## v0.2.0 (2026-11-18)\n\n- two\n';
  assert.deepEqual(releaseNotes(changelog, 'v0.2.0', 'v0.3.0'), ['v0.3.0 (2026-12-01)\n- three', 'v0.2.1 (2026-11-20)\n- two, fixed']);
  assert.deepEqual(releaseNotes(changelog, null, 'v0.2.0'), ['v0.2.0 (2026-11-18)\n- two'], "a project with no release yet gets all up to the kit's");
  assert.deepEqual(releaseNotes(changelog, 'v0.3.0', 'v0.3.0'), []);
});
