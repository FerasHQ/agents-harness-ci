/**
 * The gate (`mechanism/situations.md`, "The gate"): what git's hooks run before a commit and a push,
 * through git itself, in scratch repositories whose hooks are the kit's.
 */

import { commitAll, compose } from './composed.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { install as installMain, prePush as prePushMain, state as stateOfMain } from '../../.github/main-gate.mjs';
import { check as checkCopy, push as pushCopy } from '../../.github/public-copy.mjs';
import { audit } from '../lib/audit.mjs';
import { checkProject } from '../project/check.mjs';
import { setup } from '../lib/setup.mjs';
import { judge as judge_ } from '../project/guard.mjs';
import { gate as judge, GATE_RECORD, hookState, install, installCommand, othersRunLintStaged, ownEnv, packageManager, preCommit, shim, usesLfs } from '../project/hooks.mjs';
import { includedFiles, listTasks, prepareTree } from '../project/task.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// The project's check asks nothing of the hooks in CI, where no clone commits; these tests run as a developer's clone.
delete process.env.CI;
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const tmp = (prefix) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const put = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
};
/** One run of git as a person types it: its status, and all it said. */
const git = (cwd, ...args) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { status: r.status, out: `${r.stdout}${r.stderr}`.trim() };
};
const ok = (cwd, ...args) => {
  const r = git(cwd, ...args);
  assert.equal(r.status, 0, `git ${args.join(' ')}\n${r.out}`);
  return r.out;
};

/** A shell call of an agent's, and the lead's context in a folder, as the guard reads them. */
const bashOf = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const contextOf = (root) => ({ cwd: root, root, role: 'lead', tempDirs: [path.join(root, 'tmp')], lines: { working: 'dev', release: ['main'] }, packs: [], agent: 'claude', mode: 'auto', lead: 'claude', levels: { grants: [], buttons: [], refused: [] }, commands: [] });

/** What a test of the project's does: a repository of its own, its settings and its commit, in a folder of its own. */
const OWN_REPOSITORY = `const { execFileSync } = require('node:child_process');
const { mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const path = require('node:path');
const dir = mkdtempSync(path.join(require('node:os').tmpdir(), 'their-test-'));
const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'ignore' });
git('init', '-q');
git('config', 'user.name', 'a test of theirs');
writeFileSync(path.join(dir, 'theirs.txt'), 'theirs');
if (process.env.THEIR_COMMIT !== 'no') {
  git('add', '-A');
  git('commit', '-q', '-m', 'theirs');
}
rmSync(dir, { recursive: true, force: true });
`;

test('Q1: the gate, and all it runs, works on the folder it runs in and never on another repository, from a worktree too', () => {
  const root = path.join(tmp('gate-own-'), 'app');
  mkdirSync(root);
  const origin = tmp('gate-origin-');
  ok(origin, 'init', '-q', '--bare');
  ok(root, 'init', '-q', '-b', 'dev');
  for (const name of ['hooks.mjs', 'check.mjs', 'guard.mjs']) {
    mkdirSync(path.join(root, '.harness'), { recursive: true });
    copyFileSync(path.join(KIT, 'mechanism', 'project', name), path.join(root, '.harness', name));
  }
  put(root, 'package.json', '{ "name": "app", "private": true, "packageManager": "npm@11.0.0", "scripts": { "check": "node theirs.cjs .harness/check.mjs" } }\n');
  put(root, 'theirs.cjs', OWN_REPOSITORY);
  put(root, '.lintstagedrc.json', '{ "*": "lint" }\n');
  put(root, '.gitignore', 'node_modules/\n');
  put(root, 'a.txt', 'good\n');
  // A stand-in for lint-staged: it runs a command that makes a repository, then refuses a staged file that says bad, as git says it is staged.
  const tool = (at) => {
    const bin = `#!/usr/bin/env node\nconst { execFileSync } = require('node:child_process');\nexecFileSync(process.execPath, ['theirs.cjs'], { stdio: 'ignore' });\nconst git = (...args) => execFileSync('git', args, { encoding: 'utf8' });\nfor (const f of git('diff', '--cached', '--name-only', '-z').split('\\0').filter(Boolean)) if (git('show', ':' + f).includes('bad')) process.exit(1);\n`;
    put(at, 'node_modules/lint-staged/package.json', '{ "name": "lint-staged", "version": "0.0.0", "bin": "bin.js" }\n');
    put(at, 'node_modules/lint-staged/bin.js', bin);
    put(at, 'node_modules/.bin/lint-staged', bin);
    chmodSync(path.join(at, 'node_modules/.bin/lint-staged'), 0o755);
    put(at, 'node_modules/.bin/lint-staged.cmd', '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\nnode "%dp0%\\..\\lint-staged\\bin.js" %*\r\n');
  };
  tool(root);
  ok(root, 'add', '-A');
  ok(root, 'commit', '-q', '-m', 'one');
  ok(root, 'remote', 'add', 'origin', origin);
  const tree = path.join(path.dirname(root), 'tree');
  ok(root, 'worktree', 'add', '-q', '-b', 'task/x', tree);
  tool(tree);
  assert.deepEqual(install(root).written, ['pre-commit', 'pre-push']);
  // Git records a branch's upstream there on a push with -u alone: nothing here may change it.
  const config = readFileSync(path.join(root, '.git', 'config'), 'utf8');
  const whole = (what) => {
    assert.equal(readFileSync(path.join(root, '.git', 'config'), 'utf8'), config, `${what}: the main repository's settings`);
    for (const at of [root, tree]) assert.equal(git(at, 'status', '--porcelain').status, 0, `${what}: git still works in ${path.basename(at)}`);
  };
  for (const at of [root, tree]) {
    const where = path.basename(at);
    // A command of the staged files may commit in its own repository where git hands the hook the plain index.
    for (const [how, args, theirs] of [
      ['add, commit', ['commit', '-q', '-m', 'x'], 'yes'],
      ['commit -a', ['commit', '-q', '-a', '-m', 'x'], 'no'],
      ['commit <path>', ['commit', '-q', '-m', 'x', 'a.txt'], 'no'],
    ]) {
      process.env.THEIR_COMMIT = theirs;
      try {
        for (const [text, refused] of [['bad', true], [`good ${how}`, false]]) {
          const before = ok(at, 'rev-parse', 'HEAD');
          put(at, 'a.txt', `${text}\n`);
          if (args.length === 4) ok(at, 'add', 'a.txt');
          const r = git(at, ...args);
          assert.equal(r.status !== 0, refused, `${where}, ${how}, "${text}": ${r.out}`);
          whole(`${where}, ${how}`);
          assert.equal(ok(at, 'rev-parse', 'HEAD') === before, refused);
          if (!refused) assert.equal(ok(at, 'show', '--name-only', '--format=', 'HEAD'), 'a.txt', 'the commit holds its own file alone');
          ok(at, 'reset', '-q', '--hard');
        }
      } finally {
        delete process.env.THEIR_COMMIT;
      }
    }
    const branch = ok(at, 'branch', '--show-current');
    ok(at, 'push', '-q', 'origin', branch);
    whole(`${where}, push`);
    assert.equal(ok(origin, 'rev-parse', branch), ok(at, 'rev-parse', 'HEAD'));
  }
  // The plain index under another spelling of its path is the plain index still.
  const link = path.join(path.dirname(root), 'link');
  if (process.platform !== 'win32') symlinkSync(root, link);
  const spelled = process.platform === 'win32' ? path.join(root, '.git', 'index').toUpperCase() : path.join(link, '.git', 'index');
  const kept = (env) => Object.keys(ownEnv(root, env)).sort();
  assert.deepEqual(kept({ PATH: 'p', GIT_DIR: path.join(root, '.git'), GIT_PREFIX: '', GIT_INDEX_FILE: spelled }), ['PATH']);
  // What a sandbox tells git for this run stays: without it git refuses a folder of another account's.
  const told = { GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'safe.directory', GIT_CONFIG_VALUE_0: '*' };
  // What was said to this one push (`git -c remote.origin.pushurl=…`) does not: a repository of a test's has an origin too.
  assert.deepEqual(kept({ ...told, GIT_WORK_TREE: root, GIT_CONFIG_PARAMETERS: "'remote.origin.pushurl'='elsewhere'" }), Object.keys(told).sort());
});

/**
 * A repository whose hooks are the kit's, its lines on a bare origin beside it. Its gate says what it
 * read and where, then passes unless code.txt says broken; its script names the kit's check, which has
 * its own test (Q5), so that the hook adds nothing.
 */
function gated(files = {}) {
  const base = tmp('gate-');
  const root = path.join(base, 'app');
  const log = path.join(base, 'log.jsonl');
  mkdirSync(root);
  ok(base, 'init', '-q', '--bare', 'origin.git');
  ok(root, 'init', '-q', '-b', 'dev');
  for (const name of ['hooks.mjs', 'check.mjs', 'guard.mjs']) {
    mkdirSync(path.join(root, '.harness'), { recursive: true });
    copyFileSync(path.join(KIT, 'mechanism', 'project', name), path.join(root, '.harness', name));
  }
  put(root, '.harness/guard.json', JSON.stringify({ working: 'dev', release: ['main'] }));
  put(root, 'package.json', JSON.stringify({ name: 'app', private: true, packageManager: 'npm@11.0.0', scripts: { check: 'node gate.mjs .harness/check.mjs' } }));
  put(root, '.gitignore', 'node_modules/\n');
  put(root, 'code.txt', 'sound\n');
  put(root, 'gate.mjs', `import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
const code = readFileSync('code.txt', 'utf8').trim();
appendFileSync(${JSON.stringify(log)}, JSON.stringify({ code, cwd: process.cwd(), dep: existsSync('node_modules/dep/index.js') }) + '\\n');
if (existsSync('meddles')) writeFileSync('code.txt', 'meddled\\n');
process.exit(code.includes('broken') ? 1 : 0);
`);
  for (const [rel, text] of Object.entries(files)) put(root, rel, text);
  ok(root, 'add', '-A');
  ok(root, 'commit', '-q', '-m', 'one');
  ok(root, 'remote', 'add', 'origin', path.join(base, 'origin.git'));
  install(root);
  return {
    root,
    origin: path.join(base, 'origin.git'),
    commit: (text, name = text) => {
      put(root, 'code.txt', `${text}\n`);
      ok(root, 'commit', '-q', '-a', '-m', name);
      return ok(root, 'rev-parse', 'HEAD');
    },
    /** What the gate read since the last asking, each with where: in the folder (`here`) or apart. */
    ran: () => {
      const lines = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [];
      rmSync(log, { force: true });
      return lines.map(({ code, cwd, dep }) => `${code}${realpathSync.native(root) === (existsSync(cwd) ? realpathSync.native(cwd) : cwd) ? ', here' : ', apart'}${dep ? ', its packages there' : ''}`);
    },
    /** Nothing of a worktree of the gate's is left: not in git, not on the disk. */
    clean: () => {
      assert.equal(ok(root, 'worktree', 'list', '--porcelain').match(/^worktree /gm).length, 1);
      assert.ok(!existsSync(path.join(base, 'app.worktrees')), 'no folder of it stays');
    },
  };
}

test('Q2: what passes is what is pushed: the folder where it is the commit, else the commit apart', () => {
  const { root, origin, commit, ran, clean } = gated();
  ok(root, 'push', '-q', 'origin', 'dev');
  assert.deepEqual(ran(), ['sound, here']);

  // A broken commit, its fix uncommitted: refused, and the fix left as it lies.
  commit('broken');
  put(root, 'code.txt', 'fixed, not committed\n');
  let r = git(root, 'push', 'origin', 'dev');
  assert.notEqual(r.status, 0, r.out);
  assert.deepEqual(ran(), ['broken, apart']);
  assert.match(r.out, /is judged apart, in a worktree of its own: files in this folder hold changes that are not committed/);
  assert.match(r.out, /does not pass as it is committed/);
  assert.equal(readFileSync(path.join(root, 'code.txt'), 'utf8'), 'fixed, not committed\n');
  clean();

  // A sound one beside work of another's in the same folder: it goes through, the work untouched.
  const sound = commit('sound again');
  put(root, 'code.txt', 'broken, half done\n');
  r = git(root, 'push', 'origin', 'dev');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(ran(), ['sound again, apart']);
  assert.equal(ok(origin, 'rev-parse', 'dev'), sound);
  assert.equal(readFileSync(path.join(root, 'code.txt'), 'utf8'), 'broken, half done\n');
  clean();
  ok(root, 'checkout', '-q', '--', '.');

  // Another branch than the one checked out, and a tag, each judged as it is.
  ok(root, 'switch', '-q', '-c', 'task/broken');
  commit('broken there');
  ok(root, 'tag', '-a', 'v1', '-m', 'one');
  ok(root, 'switch', '-q', 'dev');
  for (const ref of ['task/broken', 'v1']) {
    r = git(root, 'push', 'origin', ref);
    assert.notEqual(r.status, 0, ref);
    assert.match(r.out, /another commit is checked out in this folder/);
    assert.deepEqual(ran(), ['broken there, apart']);
  }
  clean();

  // A file git does not track is named and stops nothing, and what needs it does not pass for it.
  commit('sound third');
  put(root, 'notes of mine.txt', 'x');
  r = git(root, 'push', 'origin', 'dev');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /this folder holds files git does not track, which are not in what is pushed: notes of mine\.txt\./);
  assert.deepEqual(ran(), ['sound third, apart']);
  const gate = readFileSync(path.join(root, 'gate.mjs'), 'utf8');
  put(root, 'gate.mjs', `import './forgotten.mjs';\n${gate}`);
  put(root, 'forgotten.mjs', '');
  commit('needs a file never added');
  r = git(root, 'push', 'origin', 'dev');
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /Cannot find module/);
  ok(root, 'reset', '-q', '--hard', 'HEAD~1');
  for (const name of ['forgotten.mjs', 'notes of mine.txt']) rmSync(path.join(root, name));

  // The folder changed while the gate ran: what it saw proves nothing of the commit.
  put(root, '.git/info/exclude', 'meddles\n');
  put(root, 'meddles', 'x');
  commit('sound fourth');
  r = git(root, 'push', 'origin', 'dev');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(ran(), ['sound fourth, here', 'sound fourth, apart']);
  clean();

  // Its packages are installed from the lockfile there; with none, the push stops and says what gets it through.
  put(root, 'vendor/dep/package.json', '{ "name": "dep", "version": "1.0.0", "main": "index.js" }');
  put(root, 'vendor/dep/index.js', 'module.exports = 1;');
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  put(root, 'package.json', JSON.stringify({ ...pkg, dependencies: { dep: 'file:vendor/dep' } }));
  rmSync(path.join(root, 'meddles'));
  ok(root, 'add', '-A');
  ok(root, 'commit', '-q', '-m', 'a package, and no lockfile');
  put(root, 'code.txt', 'half done\n');
  r = git(root, 'push', 'origin', 'dev');
  assert.notEqual(r.status, 0, r.out);
  assert.match(r.out, /could not judge [0-9a-f]{10}: files in this folder hold changes that are not committed, and apart, no lockfile says which packages it needs\. Check [0-9a-f]{10} out here with nothing left to commit, then run `node \.harness\/hooks\.mjs gate` and push again/);
  clean();
  ok(root, 'checkout', '-q', '--', '.');
  // With nothing but such a file beside it, the folder is judged, and that is not kept as the commit's.
  put(root, 'notes of mine.txt', 'x');
  ran();
  for (let i = 0; i < 2; i++) {
    r = git(root, 'push', 'origin', `dev:refs/heads/task/${i}`);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /could not judge it apart \(no lockfile says which packages it needs\), so it is judged in this folder, those files with it/);
  }
  assert.equal(ran().length, 2);
  rmSync(path.join(root, 'notes of mine.txt'));
  assert.equal(spawnSync('npm install --offline --package-lock-only --no-audit --no-fund', { cwd: root, shell: true }).status, 0);
  ok(root, 'add', '-A');
  commit('sound with a package');
  put(root, 'code.txt', 'half done\n');
  ran();
  r = git(root, 'push', 'origin', 'dev');
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(ran(), ['sound with a package, apart, its packages there']);
  clean();

  // One a stopped gate left is taken away by the next.
  ok(root, 'checkout', '-q', '--', '.');
  const left = path.join(path.dirname(root), 'app.worktrees', '.gate', '0123456789-999999999');
  ok(root, 'worktree', 'add', '-q', '--detach', left, 'HEAD');
  const notTheGates = path.join(path.dirname(root), 'app.worktrees', '.gate', 'my notes');
  put(notTheGates, 'kept.txt', 'mine');
  assert.deepEqual(listTasks(root), [], "the runner's list holds its own tasks alone");
  ok(root, 'switch', '-q', '-c', 'task/other');
  commit('sound fifth');
  ok(root, 'switch', '-q', 'dev');
  ok(root, 'push', '-q', 'origin', 'task/other');
  assert.deepEqual(ran(), ['sound fifth, apart, its packages there']);
  assert.ok(!existsSync(left));
  assert.equal(readFileSync(path.join(notTheGates, 'kept.txt'), 'utf8'), 'mine', "a folder that is not the gate's");
  rmSync(path.join(path.dirname(root), 'app.worktrees'), { recursive: true });
  clean();

  // Where the gate's folder is a link, nothing is written or cleared through it.
  const elsewhere = tmp('gate-elsewhere-');
  mkdirSync(path.join(path.dirname(root), 'app.worktrees'));
  symlinkSync(elsewhere, path.join(path.dirname(root), 'app.worktrees', '.gate'), 'junction');
  ok(root, 'switch', '-q', '-c', 'task/linked');
  const linked = commit('sound sixth');
  ok(root, 'switch', '-q', 'dev');
  // The run's own name, should a folder stand there by it: the gate in this process, judged by its pid.
  put(elsewhere, `${linked.slice(0, 10)}-${process.pid}/kept.txt`, 'mine');
  const said = [];
  assert.equal(judge(root, linked, { say: (line) => said.push(line) }), 1);
  assert.match(said.join('\n'), /\.gate is a link, and nothing is written or cleared through one/);
  assert.equal(readFileSync(path.join(elsewhere, `${linked.slice(0, 10)}-${process.pid}`, 'kept.txt'), 'utf8'), 'mine');
  rmSync(path.join(path.dirname(root), 'app.worktrees', '.gate'));
  put(path.dirname(root), `app.worktrees/.gate/${linked.slice(0, 10)}-${process.pid}/kept.txt`, 'mine');
  assert.equal(judge(root, linked, { say: (line) => said.push(line) }), 1);
  assert.match(said.join('\n'), /is there already/);
  assert.equal(readFileSync(path.join(path.dirname(root), 'app.worktrees', '.gate', `${linked.slice(0, 10)}-${process.pid}`, 'kept.txt'), 'utf8'), 'mine');
  rmSync(path.join(path.dirname(root), 'app.worktrees'), { recursive: true });
  clean();

  // A list of such files longer than a child's default output is read whole: 1.05 MB of names, the commit judged apart.
  ran();
  const many = path.join(root, 'd'.repeat(60));
  mkdirSync(many);
  for (let i = 0; i < 6800; i++) writeFileSync(path.join(many, `${String(i).padStart(5, '0')}${'f'.repeat(90)}`), '');
  commit('sound seventh');
  r = git(root, 'push', 'origin', 'dev');
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /, and 6790 more\./);
  assert.deepEqual(ran(), ['sound seventh, apart, its packages there']);
  rmSync(many, { recursive: true });

  // Each package manager's own command, named in package.json or known by its lockfile.
  const folder = tmp('gate-manager-');
  const command = (pkg, ...locks) => {
    for (const name of ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', '.yarnrc.yml', 'bun.lock']) rmSync(path.join(folder, name), { force: true });
    for (const name of locks) put(folder, name, '');
    put(folder, 'package.json', JSON.stringify(pkg));
    return installCommand(folder);
  };
  const deps = { dependencies: { a: '1.0.0' } };
  assert.equal(command(deps, 'pnpm-lock.yaml'), 'pnpm install --frozen-lockfile --prefer-offline');
  assert.equal(command(deps, 'package-lock.json'), 'npm ci --prefer-offline --no-audit --no-fund');
  assert.equal(command(deps, 'yarn.lock'), 'yarn install --frozen-lockfile');
  assert.equal(command(deps, 'yarn.lock', '.yarnrc.yml'), 'yarn install --immutable');
  assert.equal(command({ ...deps, packageManager: 'yarn@4.5.0' }, 'yarn.lock'), 'yarn install --immutable');
  assert.equal(command(deps, 'bun.lock'), 'bun install --frozen-lockfile');
  assert.equal(command({ ...deps, packageManager: 'pnpm@12.16.1' }, 'package-lock.json'), undefined, "another manager's lockfile says nothing");
  assert.equal(command({}), null, 'no packages');
  // The same one runs the project's check.
  for (const [lock, manager] of [['yarn.lock', 'yarn'], ['bun.lock', 'bun'], ['pnpm-lock.yaml', 'pnpm'], ['package-lock.json', 'npm']]) {
    command(deps, lock);
    assert.equal(packageManager(folder), manager);
  }
});

test('Q3: a commit the gate passed is not judged again in this clone, on the same Node; a failure is never kept', () => {
  const { root, commit, ran } = gated();
  ok(root, 'push', '-q', 'origin', 'dev');
  assert.deepEqual(ran(), ['sound, here']);
  const promoted = git(root, 'push', 'origin', 'dev:main');
  assert.equal(promoted.status, 0, promoted.out);
  assert.match(promoted.out, /passed before, so it is not judged again/);
  ok(root, 'push', '-q', 'origin', 'dev:refs/heads/task/same');
  const tree = path.join(path.dirname(root), 'tree');
  ok(root, 'worktree', 'add', '-q', '-b', 'task/there', tree);
  ok(tree, 'push', '-q', 'origin', 'task/there');
  assert.deepEqual(ran(), [], 'a promotion, another branch, another worktree');
  // What a worktree's gate passed holds in the main folder too.
  put(tree, 'code.txt', 'from the worktree\n');
  ok(tree, 'commit', '-q', '-a', '-m', 'there');
  ok(tree, 'push', '-q', 'origin', 'task/there');
  ok(root, 'merge', '-q', '--ff-only', 'task/there');
  ok(root, 'push', '-q', 'origin', 'dev');
  assert.equal(ran().length, 1);
  // A failure is judged each time.
  commit('broken');
  for (let i = 0; i < 2; i++) assert.notEqual(git(root, 'push', 'origin', 'dev').status, 0);
  assert.deepEqual(ran(), ['broken, here', 'broken, here']);
  ok(root, 'reset', '-q', '--hard', 'HEAD~1');
  // Another Node is another judge; a record that cannot be read is none.
  const record = path.join(root, '.git', GATE_RECORD);
  put(root, '.git/' + GATE_RECORD, readFileSync(record, 'utf8').replaceAll(process.version, 'v1.0.0'));
  ok(root, 'push', '-q', 'origin', 'dev:refs/heads/task/two');
  put(root, '.git/' + GATE_RECORD, '{ cut sh');
  ok(root, 'push', '-q', 'origin', 'dev:refs/heads/task/three');
  assert.equal(ran().length, 2);
});

test('Q4: the gate runs by one command before the push, which then waits on nothing', () => {
  const { root, commit, ran } = gated();
  const gate = (...args) => {
    const r = spawnSync(process.execPath, ['.harness/hooks.mjs', 'gate', ...args], { cwd: root, encoding: 'utf8' });
    return { status: r.status, out: `${r.stdout}${r.stderr}` };
  };
  assert.equal(gate().status, 0);
  assert.deepEqual(ran(), ['sound, here']);
  ok(root, 'push', '-q', 'origin', 'dev');
  assert.deepEqual(ran(), [], 'the push after it judges nothing again');
  commit('broken');
  assert.equal(gate().status, 1);
  assert.equal(gate('HEAD~1').status, 0, 'a commit by its name');
  assert.deepEqual(ran(), ['broken, here']);
  const unknown = gate('nowhere');
  assert.equal(unknown.status, 1);
  assert.match(unknown.out, /git knows no commit by the name nowhere/);
});

test("Q5: the kit's own check is in every project's gate, named by its script or not, with the setup or without", async () => {
  const root = path.join(tmp('gate-kit-'), 'app');
  mkdirSync(root);
  const origin = tmp('gate-origin-');
  ok(origin, 'init', '-q', '--bare');
  put(root, 'README.md', 'A project of no code.\n');
  await compose(root, { settings: { branches: { working: 'dev', release: ['main'] } }, packs: [] });
  assert.deepEqual(checkProject(root), []);
  // A clone whose hooks are not wired is named, though no setup ran.
  for (const hook of ['pre-commit', 'pre-push']) rmSync(path.join(root, '.git', 'hooks', hook));
  assert.match(checkProject(root).join('\n'), /The pre-commit hook is not wired in this clone[\s\S]*The pre-push hook is not wired in this clone: run `node \.harness\/hooks\.mjs install`/);
  install(root);
  ok(root, 'remote', 'add', 'origin', origin);
  const push = (name) => {
    const r = git(root, 'push', 'origin', `HEAD:refs/heads/task/${name}`);
    return { passed: r.status === 0, out: r.out };
  };
  assert.ok(push('clean').passed);
  const guard = readFileSync(path.join(root, '.harness', 'guard.mjs'), 'utf8');
  for (const [name, pkg] of [
    ['no-package', null],
    ['no-script', { name: 'app', private: true }],
    ['script-without-it', { name: 'app', private: true, scripts: { check: 'node -e 0' } }],
  ]) {
    if (pkg) put(root, 'package.json', JSON.stringify(pkg));
    put(root, '.harness/guard.mjs', `${guard}\n// edited\n`);
    commitAll(root);
    const bad = push(`${name}-bad`);
    assert.ok(!bad.passed, name);
    assert.match(bad.out, /\.harness\/guard\.mjs was edited by hand/, name);
    put(root, '.harness/guard.mjs', guard);
    commitAll(root);
    const good = push(`${name}-good`);
    assert.ok(good.passed, good.out);
  }
  // The project's own gate first, its failure enough.
  put(root, 'package.json', JSON.stringify({ name: 'app', private: true, scripts: { check: 'node -e process.exit(3)' } }));
  commitAll(root);
  assert.ok(!push('own-fails').passed);
});

test("Q8: an install of the packages where the kit's folder is not there goes on, and a prepare the setup once wrote is brought up to date", async () => {
  const root = path.join(tmp('gate-image-'), 'app');
  mkdirSync(root);
  put(root, 'pnpm-workspace.yaml', 'packages:\n  - apps/*\n');
  put(root, '.gitignore', '.context/\n');
  put(root, '.context/rounds/s.md', '# S\n\n## Needs\n\n- A.\n\n## Options\n\n### One\n\nIts strengths, costs and sources.\n\n### Two\n\nIts strengths, costs and sources.\n\n## Choice\n\nOne.\n');
  put(root, 'package.json', JSON.stringify({ name: 'app', private: true, scripts: { prepare: 'node .harness/hooks.mjs install' } }));
  put(root, 'apps/web/package.json', '{ "name": "web", "private": true }');
  await compose(root, { settings: { ports: { client: 5173 } }, packs: [{ id: 'pnpm-monorepo' }, { id: 'vite-ts', roots: ['apps/web/'] }], stack: '.context/rounds/s.md' });
  const script = () => JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts.prepare;
  assert.doesNotMatch(setup(KIT, root).notes.join('\n'), /"prepare"/);
  // The image: the manifest alone, its packages installed with no network needed.
  const image = tmp('gate-image-');
  const install = (prepare) => {
    put(image, 'package.json', JSON.stringify({ name: 'app', private: true, scripts: { prepare } }));
    return spawnSync('npm install --offline --no-audit --no-fund', { cwd: image, shell: true, encoding: 'utf8' }).status;
  };
  assert.notEqual(install('node .harness/hooks.mjs install'), 0, 'as the setup wrote it before');
  assert.equal(install(script()), 0);
  // The hooks are wired by it where the kit is.
  for (const hook of ['pre-commit', 'pre-push']) rmSync(path.join(root, '.git', 'hooks', hook), { force: true });
  assert.equal(spawnSync(script(), { cwd: root, shell: true }).status, 0);
  assert.ok(existsSync(path.join(root, '.git', 'hooks', 'pre-push')));
  // One of the project's own stays, and is named.
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  pkg.scripts.prepare = 'node .harness/hooks.mjs install && node build.mjs';
  put(root, 'package.json', JSON.stringify(pkg));
  commitAll(root);
  assert.match(setup(KIT, root).notes.join('\n'), /the "prepare" script stays as it is: where an image installs the packages without the kit's folder/);
  assert.equal(script(), 'node .harness/hooks.mjs install && node build.mjs');
});

test('Q10: the rule books of a chain are measured together, as Codex reads them, by the check as by the plan', async () => {
  const root = path.join(tmp('gate-books-'), 'app');
  mkdirSync(root);
  put(root, 'README.md', 'x\n');
  await compose(root, { settings: {}, packs: [] });
  const size = readFileSync(path.join(root, 'AGENTS.md')).length;
  const room = 32768 - size;
  const said = () => checkProject(root).filter((p) => /rule books/.test(p));
  put(root, 'apps/api/AGENTS.md', 'x'.repeat(room));
  assert.deepEqual(said(), [], 'to the last byte');
  put(root, 'apps/api/AGENTS.md', 'x'.repeat(room + 1));
  assert.deepEqual(said(), [`The rule books Codex reads in apps/api/ (AGENTS.md + apps/api/AGENTS.md) are 32769 bytes, over Codex's 32768: Codex would cut the rest off. Move their details into rule files read on demand (docs/agents/rules/).`]);
  // A folder between adds its own; one beside is a chain of its own; an override stands in place of the book beside it.
  put(root, 'apps/api/AGENTS.md', 'x'.repeat(room - 5));
  put(root, 'apps/AGENTS.md', 'x'.repeat(10));
  put(root, 'docs/AGENTS.md', 'x'.repeat(room));
  assert.match(said().join('\n'), /^The rule books Codex reads in apps\/api\/ \(AGENTS\.md \+ apps\/AGENTS\.md \+ apps\/api\/AGENTS\.md\) are 32773 bytes[^\n]*$/);
  put(root, 'apps/api/AGENTS.override.md', 'short');
  assert.deepEqual(said(), []);
  // One git ignores is no rule book of the project's.
  put(root, '.git/info/exclude', 'vendor/\n');
  put(root, 'vendor/x/AGENTS.md', 'x'.repeat(room + 1));
  assert.deepEqual(said(), []);
});

test("Q14: a run on the kit's public copy, on a commit holding the very same files, speaks for the commit; nothing private is sent there", () => {
  const root = path.join(tmp('gate-copy-'), 'kit');
  mkdirSync(root);
  ok(root, 'init', '-q', '-b', 'main');
  put(root, '.github/workflows/test.yml', 'on: workflow_dispatch\n');
  put(root, 'mechanism/proofs.md', '# Proofs\n');
  const commit = (rel, text) => {
    put(root, rel, text);
    ok(root, 'add', '-A');
    ok(root, 'commit', '-q', '-m', rel);
    return ok(root, 'rev-parse', 'HEAD');
  };
  const tip = commit('a.txt', 'one');
  const tree = ok(root, 'rev-parse', `${tip}^{tree}`);
  const COPY = 'someone/kit-copy';
  // The copy's commits, each with its tree; its runs, by the copy's own commits.
  let copied = [];
  let runs = [];
  const asked = [];
  const ask = (_, query, repo = null) => (asked.push(`${repo ?? 'here'} ${query}`), runs.filter((r) => (r.repo ?? null) === repo && (query === 'branch=main' ? r.branch === 'main' : query === `head_sha=${r.sha}`)));
  const copy = (_, repo) => (repo === COPY ? copied : []);
  const pass = (sha, repo = null) => ({ path: '.github/workflows/test.yml', event: 'workflow_dispatch', status: 'completed', conclusion: 'success', number: 7, started: '2026-12-22T00:00:00Z', sha, repo });
  const push = (url = null) => {
    const said = [];
    return `${prePushMain(root, `refs/heads/main ${tip} refs/heads/main ${'0'.repeat(40)}\n`, { ask, copy, url, say: (l) => said.push(l) })} ${said.join('\n')}`;
  };
  // No copy named: as before, a run here alone speaks.
  copied = [{ sha: 'c0ffee', tree }];
  runs = [pass('c0ffee', COPY)];
  assert.match(push(), /^1 [\s\S]*test\.yml never ran on it[\s\S]*gh workflow run test\.yml --ref <branch>/);
  put(root, '.github/public-copy.json', JSON.stringify({ repository: COPY }));
  assert.equal(push(), '0 ', "the copy's run on the same files");
  assert.ok(asked.includes(`${COPY} head_sha=c0ffee`));
  // On other files, or failing, it speaks for nothing; and the refusal says how to test it there.
  copied = [{ sha: 'beef', tree: '0'.repeat(40) }];
  runs = [pass('beef', COPY)];
  assert.match(push(), /^1 [\s\S]*test\.yml never ran on it \(\w+\): push its files to the public copy and run them there \(node \.github\/public-copy\.mjs push \w+\)/);
  copied = [{ sha: 'c0ffee', tree }];
  runs = [{ ...pass('c0ffee', COPY), conclusion: 'failure' }];
  assert.match(push(), /test\.yml ended in failure/);
  // A push to the copy itself is no push of main.
  assert.equal(push(`https://github.com/${COPY}.git`), '0 ');
  assert.match(push('https://github.com/someone/other.git'), /^1 /);
  // What a session's start says, judged the same way.
  const origin = tmp('gate-copy-origin-');
  ok(origin, 'init', '-q', '--bare', '-b', 'main');
  ok(root, 'remote', 'add', 'origin', origin);
  ok(root, 'push', '-q', 'origin', 'main');
  runs = [pass('c0ffee', COPY)];
  assert.match(stateOfMain(root, ask, copy).text, /^ok {4}\.github\/workflows\/test\.yml: ended in success on c0ffee/);
  // Nothing private is sent: with no list written, nothing at all; a file naming a listed name, refused by its place.
  assert.match(checkCopy(root).refusals.join('\n'), /lists no name to keep out of the copy/);
  assert.throws(() => pushCopy(root), /Nothing was sent:[\s\S]*lists no name/);
  put(root, '.context/agents/public-deny.txt', '# the names\nSecret Client\n');
  put(root, '.gitignore', '.context/\n');
  const named = commit('notes.md', 'one\nmade for secret client, once\n');
  assert.match(checkCopy(root, named).refusals.join('\n'), /These files name what the private context keeps out of the copy[^:]*: notes\.md:2\. Take the name out/);
  assert.doesNotMatch(checkCopy(root, named).refusals.join('\n'), /secret client/i, 'the name itself is not printed again');
  assert.deepEqual(checkCopy(root, tip).refusals, [], 'the commit before it sends');
});

test("Q11: the kit's own main moves only to a commit every one of its workflows passed on, as GitHub says", () => {
  const root = path.join(tmp('gate-main-'), 'kit');
  mkdirSync(root);
  ok(root, 'init', '-q', '-b', 'main');
  for (const name of ['test.yml', 'proof.yaml']) put(root, `.github/workflows/${name}`, 'on: push\n');
  put(root, '.github/workflows/README.md', 'no workflow\n');
  put(root, 'mechanism/proofs.md', '# Proofs\n');
  const commit = (rel, text) => {
    put(root, rel, text);
    ok(root, 'add', '-A');
    ok(root, 'commit', '-q', '-m', rel);
    return ok(root, 'rev-parse', 'HEAD');
  };
  const first = commit('a.txt', 'one');
  let runs = [];
  const asked = [];
  const ask = (_, query) => (asked.push(query), runs.filter((r) => !query.startsWith('head_sha=') || query.endsWith(r.sha)));
  const run = (name, conclusion, number, more = {}) => ({ path: `.github/workflows/${name}@main`, event: 'workflow_dispatch', status: conclusion ? 'completed' : 'in_progress', conclusion, number, started: `2026-12-12T00:00:0${number}Z`, sha: first, ...more });
  const push = (sha, was = '0'.repeat(40), ref = 'refs/heads/main') => {
    const said = [];
    const status = prePushMain(root, `refs/heads/x ${sha} ${ref} ${was}\n`, { ask, say: (line) => said.push(line) });
    return `${status} ${said.join('\n')}`;
  };
  assert.match(push(first), /^1 [\s\S]*\.github\/workflows\/proof\.yaml never ran on it[\s\S]*\.github\/workflows\/test\.yml never ran on it/);
  assert.equal(asked.at(-1), `head_sha=${first}`);
  // One of them unread, running, cancelled, red, or green once and red since: each holds main.
  runs = [run('test.yml', 'success', 1)];
  assert.match(push(first), /^1 (?![\s\S]*test\.yml)[\s\S]*proof\.yaml never ran on it/);
  for (const [last, why] of [[null, /proof\.yaml is in_progress/], ['failure', /proof\.yaml ended in failure/], ['cancelled', /proof\.yaml ended in cancelled/]]) {
    runs = [run('test.yml', 'success', 1), run('proof.yaml', last, 3)];
    assert.match(push(first), why);
  }
  runs = [run('test.yml', 'success', 1), run('proof.yaml', 'success', 2), run('proof.yaml', 'failure', 3)];
  assert.match(push(first), /proof\.yaml ended in failure/);
  // An older run run again is the newest word, under its old number.
  runs = [run('test.yml', 'success', 1), run('proof.yaml', 'success', 3), run('proof.yaml', 'failure', 2, { started: '2026-12-13T00:00:00Z' })];
  assert.match(push(first), /proof\.yaml ended in failure/);
  // A pull request's run is filed under the commit, and tested its merge into another branch.
  runs = [run('test.yml', 'success', 1), run('proof.yaml', 'failure', 2), run('proof.yaml', 'success', 3, { event: 'pull_request' })];
  assert.match(push(first), /proof\.yaml ended in failure/);
  runs = [run('test.yml', 'success', 1), run('proof.yaml', 'success', 3, { event: 'pull_request' })];
  assert.match(push(first), /proof\.yaml never ran on it/);
  // A run a later push cancelled says nothing of the commit: what it passed before stands.
  runs = [run('test.yml', 'success', 1), run('proof.yaml', 'success', 2), run('proof.yaml', 'cancelled', 3)];
  assert.equal(push(first), '0 ');
  runs = [run('test.yml', 'success', 1), run('proof.yaml', 'failure', 2), run('proof.yaml', 'success', 3)];
  assert.equal(push(first), '0 ');
  assert.equal(push(first, undefined, 'refs/heads/ci/trial'), '0 ', 'any other branch, a trial above all');
  // The record of the runs goes by the commit it stands on; anything beside it is a change to test.
  const record = commit('mechanism/proofs.md', '# Proofs\n\nGreen.\n');
  assert.equal(push(record, first), '0 ');
  assert.equal(asked.at(-1), `head_sha=${first}`);
  const other = commit('rules/core.md', 'a rule');
  runs = [];
  assert.match(push(other, record), new RegExp(`never ran on it \\(${other.slice(0, 7)}\\)`));
  // Never back, never gone, and held where GitHub does not answer.
  assert.match(push(first, other), /main only moves forward/);
  assert.match(push('0'.repeat(40), other), /main is never deleted/);
  assert.match(`${prePushMain(root, `x ${first} refs/heads/main ${'0'.repeat(40)}\n`, { ask: () => { throw new Error('GitHub did not answer (gh: no token)'); }, say: () => {} })}`, /^1$/);
  // Wired in the clone, through git itself: another branch goes out, and a hook of another's is left alone.
  put(root, '.github/main-gate.mjs', readFileSync(path.join(KIT, '.github', 'main-gate.mjs'), 'utf8'));
  const origin = tmp('gate-origin-');
  ok(origin, 'init', '-q', '--bare');
  ok(root, 'remote', 'add', 'origin', origin);
  assert.equal(installMain(root), null);
  ok(root, 'push', '-q', 'origin', 'main:ci/trial');
  const held = git(root, 'push', 'origin', 'main');
  assert.notEqual(held.status, 0);
  assert.match(held.out, /Push refused by the kit's own gate/);
  // Whatever commit is checked out: one without the script still holds main, and nothing else.
  rmSync(path.join(root, '.github', 'main-gate.mjs'));
  const without = git(root, 'push', 'origin', 'main');
  assert.notEqual(without.status, 0);
  assert.match(without.out, /main is held by \.github\/main-gate\.mjs, which the commit checked out here lacks/);
  ok(root, 'push', '-q', 'origin', 'main:ci/other');
  put(root, '.git/hooks/pre-push', '#!/bin/sh\nexit 0\n');
  assert.match(installMain(root), /a pre-push hook of another's stands at/);
  // This repository wires it as its packages are installed, and says the state by one command.
  const { scripts } = JSON.parse(readFileSync(path.join(KIT, 'package.json'), 'utf8'));
  assert.equal(scripts.prepare, 'node .github/main-gate.mjs install');
  assert.equal(scripts.ci, 'node .github/main-gate.mjs state');
});

test('Q13: a change is tested on GitHub once, on its trial branch, and what is said of main is what its commit passed', () => {
  // This repository's own workflows: none runs because main moved, and each can be started on a branch.
  const folder = path.join(KIT, '.github', 'workflows');
  const files = readdirSync(folder).filter((name) => /\.ya?ml$/.test(name));
  assert.ok(files.length);
  for (const name of files) {
    const on = /^on:\n((?:[ #].*\n|\n)+)/m.exec(readFileSync(path.join(folder, name), 'utf8').replaceAll('\r\n', '\n'))?.[1] ?? '';
    assert.match(on, /^ {2}workflow_dispatch:/m, `${name} can be started by hand on a branch`);
    // A new one, which GitHub starts by hand only once it is on main, is tried by a push of its trial branch.
    assert.doesNotMatch(on.replace(/^ {2}push:\n {4}branches: \['ci\/\*\*'\]\n/m, ''), /^ {2}push:/m, `${name} runs again when main moves`);
  }

  const root = path.join(tmp('gate-once-'), 'kit');
  mkdirSync(root);
  ok(root, 'init', '-q', '-b', 'main');
  for (const name of ['proof.yaml', 'test.yml']) put(root, `.github/workflows/${name}`, 'on: workflow_dispatch\n');
  const commit = (rel, text) => {
    put(root, rel, text);
    ok(root, 'add', '-A');
    ok(root, 'commit', '-q', '-m', rel);
    return ok(root, 'rev-parse', 'HEAD');
  };
  const origin = tmp('gate-once-origin-');
  ok(origin, 'init', '-q', '--bare', '-b', 'main');
  ok(root, 'remote', 'add', 'origin', origin);
  const old = commit('mechanism/proofs.md', '# Proofs\n');
  const tip = commit('a.txt', 'one');
  ok(root, 'push', '-q', 'origin', 'main');
  let runs = [];
  // GitHub's two questions: the runs of a commit, on whatever branch; the runs on main, of whatever commit.
  const ask = (_, query) => runs.filter((r) => (query === 'branch=main' ? r.branch === 'main' : query === `head_sha=${r.sha}`));
  const run = (name, conclusion, number, sha, branch) => ({ path: `.github/workflows/${name}`, event: branch === 'main' ? 'schedule' : 'workflow_dispatch', status: conclusion ? 'completed' : 'in_progress', conclusion, number, started: `2026-12-12T00:00:0${number}Z`, sha, branch });
  const passed = (sha, from = 1) => [run('proof.yaml', 'success', from, sha, 'ci/trial'), run('test.yml', 'success', from + 1, sha, 'ci/trial')];
  const said = () => {
    const { red, text } = stateOfMain(root, ask);
    return `${red ? 'red' : 'ok'}\n${text}`;
  };
  const short = (sha) => sha.slice(0, 7);

  // Its trial speaks for it, though nothing ran on main; an older red there is past.
  runs = [run('test.yml', 'failure', 1, old, 'main'), ...passed(tip, 2)];
  assert.equal(said(), `ok\nok    .github/workflows/proof.yaml: ended in success on ${short(tip)} (run 2)\nok    .github/workflows/test.yml: ended in success on ${short(tip)} (run 3)`);
  // A commit pushed around the gate: no run of its own, whatever ran on main before or since.
  runs = [...passed(tip).slice(0, 1), run('test.yml', 'success', 5, old, 'main')];
  assert.equal(said(), `red\nok    .github/workflows/proof.yaml: ended in success on ${short(tip)} (run 1)\nRED   .github/workflows/test.yml: never ran on ${short(tip)}, where main stands`);
  // Its own last word is red, or not said yet.
  runs = [...passed(tip), run('test.yml', 'failure', 7, tip, 'ci/trial')];
  assert.match(said(), new RegExp(`^red\nok [^\n]*\nRED {3}\\.github/workflows/test\\.yml: ended in failure on ${short(tip)} \\(run 7\\)$`));
  runs = [...passed(tip).slice(0, 1), run('test.yml', null, 7, tip, 'ci/trial')];
  assert.match(said(), /^red\nok [^\n]*\nRED {3}\.github\/workflows\/test\.yml: is in_progress/);
  // A run on main that failed since, on this commit or on the one main stood on then (a weekly one); one
  // that passed, or was cancelled, changes nothing.
  for (const sha of [tip, old]) {
    for (const word of ['failure', 'timed_out']) {
      runs = [...passed(tip), run('proof.yaml', word, 9, sha, 'main')];
      assert.match(said(), new RegExp(`^red\nRED {3}\\.github/workflows/proof\\.yaml: ended in ${word} on ${short(sha)} \\(run 9\\)\nok {4}`));
    }
    for (const word of ['success', 'cancelled']) {
      runs = [...passed(tip), run('proof.yaml', word, 9, sha, 'main')];
      assert.match(said(), /^ok\n/, `${word} on ${sha}`);
    }
  }
  // A pull request's run neither clears a red one nor makes one: it tested its merge into another branch.
  for (const [word, verdict] of [['success', 'red'], ['failure', 'ok']]) {
    runs = [...passed(tip), run('proof.yaml', verdict === 'red' ? 'failure' : 'success', 7, tip, 'main'), { ...run('proof.yaml', word, 9, tip, 'main'), event: 'pull_request' }];
    assert.equal(said().split('\n')[0], verdict);
  }
  // The record of the runs goes by the commit it stands on, and a run that failed on it is still said.
  const record = commit('mechanism/proofs.md', '# Proofs\n\nGreen.\n');
  const ahead = commit('b.txt', 'not pushed');
  runs = [...passed(tip), run('test.yml', 'failure', 9, ahead, 'ci/trial')];
  assert.match(said(), /^ok\n/, 'main is where GitHub holds it, not where this clone does');
  ok(root, 'push', '-q', 'origin', `${record}:refs/heads/main`);
  assert.match(said(), new RegExp(`^ok\nok {4}[^\n]* on ${short(tip)} `));
  runs = [...passed(tip), run('test.yml', 'failure', 9, record, 'main')];
  assert.match(said(), new RegExp(`^red\nok [^\n]*\nRED {3}\\.github/workflows/test\\.yml: ended in failure on ${short(record)} \\(run 9\\)$`));
  // A commit another clone pushed, which this one does not hold, and a remote that does not answer: said, not guessed.
  const other = path.join(path.dirname(root), 'other');
  ok(path.dirname(root), 'clone', '-q', origin, other);
  put(other, 'c.txt', 'two');
  ok(other, 'add', '-A');
  ok(other, 'commit', '-q', '-m', 'c');
  ok(other, 'push', '-q', 'origin', 'main');
  assert.throws(() => stateOfMain(root, ask), new RegExp(`main stands on ${short(ok(other, 'rev-parse', 'HEAD'))} at GitHub, which this clone does not hold: git fetch`));
  ok(root, 'remote', 'set-url', 'origin', path.join(origin, 'gone'));
  assert.throws(() => stateOfMain(root, ask), /GitHub did not say where main stands/);
});

test("Q6: the kit's hooks run beside another's, which is left as it is, and either one stops what it refuses", () => {
  const { root, commit, ran } = gated({ '.harness/lock.json': '{}' });
  const theirs = path.join(path.dirname(root), 'theirs.log');
  const hook = (name, more = '') => `#!/bin/sh\necho ${name} >> '${theirs.replaceAll('\\', '/')}'\n${more}[ ! -f refuse-${name} ]\n`;
  const others = () => {
    const said = existsSync(theirs) ? readFileSync(theirs, 'utf8').trim().split('\n') : [];
    rmSync(theirs, { force: true });
    return said;
  };
  const write = (rel, text) => {
    put(root, rel, text);
    chmodSync(path.join(root, rel), 0o755);
  };
  const configured = () => git(root, 'config', '--local', '--get-regexp', '^hook\\.').out.split('\n').filter(Boolean);
  const push = (name) => git(root, 'push', 'origin', `HEAD:refs/heads/task/${name}`);
  const shimAt = (name) => readFileSync(path.join(root, '.git', 'hooks', name), 'utf8');
  put(root, '.git/info/exclude', 'refuse-*\n');
  assert.deepEqual(configured(), [], 'a free folder takes the files alone');

  // Husky's way: core.hooksPath in the project. The files in git's folder no longer run; the kit's are configured.
  for (const name of ['pre-commit', 'pre-push']) write(`.husky/_/${name}`, hook(name));
  ok(root, 'add', '-A');
  ok(root, 'commit', '-q', '-m', 'husky');
  ok(root, 'config', 'core.hooksPath', '.husky/_');
  assert.equal(hookState(root).wired, false);
  assert.match(hookState(root).problems.join('\n'), /The pre-commit hook is not wired in this clone: run `node \.harness\/hooks\.mjs install`/);
  const { written, notes } = install(root);
  assert.deepEqual(written, ['pre-commit', 'pre-push']);
  assert.match(notes.join('\n'), /pre-push: wired beside another's \(core\.hooksPath is "\.husky\/_"\), as a hook git configures: hook\.agents-harness-pre-push in this clone's settings/);
  assert.equal(ok(root, 'config', '--get', 'core.hooksPath'), '.husky/_', 'left as it is');
  assert.equal(readFileSync(path.join(root, '.husky/_/pre-push'), 'utf8'), hook('pre-push'));
  assert.deepEqual(hookState(root), { dir: null, wired: true, problems: [] });
  const twice = configured();
  install(root);
  assert.deepEqual(configured(), twice, 'a second install changes nothing');
  assert.equal(push('husky').status, 0);
  assert.deepEqual([ran(), others()], [['sound, here'], ['pre-push']], 'both ran, the gate once');
  put(root, 'refuse-pre-push', '');
  assert.notEqual(push('theirs-refuses').status, 0);
  rmSync(path.join(root, 'refuse-pre-push'));
  commit('broken');
  others();
  ran();
  const refused = push('ours-refuses');
  assert.notEqual(refused.status, 0);
  assert.deepEqual(ran(), ['broken, here']);
  // From a worktree and a folder below, and aside where a branch has no kit.
  const tree = path.join(path.dirname(root), 'شجرة');
  ok(root, 'worktree', 'add', '-q', '-b', 'task/tree', tree, 'HEAD~1');
  mkdirSync(path.join(tree, 'below'));
  put(tree, 'code.txt', 'sound there\n');
  ok(tree, 'commit', '-q', '-a', '-m', 'there');
  ran();
  ok(path.join(tree, 'below'), 'push', '-q', 'origin', 'task/tree');
  assert.deepEqual(ran(), ['sound there, apart']);
  ok(tree, 'rm', '-q', '-r', '.harness');
  ok(tree, 'commit', '-q', '-m', 'no kit');
  ok(tree, 'push', '-q', 'origin', 'task/tree');
  ok(root, 'worktree', 'remove', '--force', tree);
  ok(root, 'reset', '-q', '--hard', 'HEAD~1');

  // Husky gone: the files again, and nothing configured is left to run them twice.
  ok(root, 'config', '--unset', 'core.hooksPath');
  assert.deepEqual(install(root).written, ['pre-commit', 'pre-push']);
  assert.deepEqual(configured(), []);
  assert.equal(shimAt('pre-push'), shim('pre-push'));
  assert.ok(hookState(root).wired);

  // A hook of the project's own in git's folder, one event of the two: beside it there, the file for the other.
  write('.git/hooks/pre-push', hook('pre-push'));
  assert.match(install(root).notes.join('\n'), /pre-push: wired beside another's \(\.git\/hooks\/pre-push\)/);
  assert.equal(shimAt('pre-push'), hook('pre-push'));
  assert.equal(shimAt('pre-commit'), shim('pre-commit'));
  assert.deepEqual([...new Set(configured().map((l) => l.split(/\.(?:event|command)/)[0]))], ['hook.agents-harness-pre-push']);
  commit('sound after');
  others();
  ran();
  assert.equal(push('own').status, 0);
  assert.deepEqual([ran(), others()], [['sound after, here'], ['pre-push']]);

  // Switched off in git's settings, it is named, by the check too; what the guard asks is git's own answer.
  ok(root, 'config', 'hook.agents-harness-pre-push.enabled', 'false');
  assert.match(hookState(root).problems.join('\n'), /The pre-push hook is switched off in git's settings \(hook\.agents-harness-pre-push\.enabled, or hook\.pre-push\.enabled\): take that out/);
  const asked = (command) => judge_(bashOf(command), contextOf(root));
  assert.match(asked('git push origin --delete task/own').reason ?? '', /pre-push hook, which is not wired in this clone/);
  const off = install(root);
  assert.deepEqual(off.written, ['pre-commit'], 'one switched off is not said to be wired');
  assert.match(off.notes.join('\n'), /pre-push: another's hook is in place \(\.git\/hooks\/pre-push\), and the kit's beside it is switched off in git's settings/);
  ok(root, 'config', '--unset', 'hook.agents-harness-pre-push.enabled');
  // Every hook of the event switched off is the kit's too.
  ok(root, 'config', 'hook.pre-push.enabled', 'false');
  assert.match(hookState(root).problems.join('\n'), /The pre-push hook is switched off in git's settings/);
  ok(root, 'config', '--unset', 'hook.pre-push.enabled');
  assert.doesNotMatch(asked('git push origin --delete task/own').reason ?? '', /not wired/);

  // A git that runs no such hook: said, and nothing of it left in the settings.
  ok(root, 'config', '--remove-section', 'hook.agents-harness-pre-push');
  const old = install(root, { listed: () => null });
  assert.deepEqual(old.written, ['pre-commit']);
  assert.match(old.notes.join('\n'), /pre-push: another's hook is in place \(\.git\/hooks\/pre-push\), and this git \([^)]+\) runs none beside it; git 2\.54 and later do: update git, then run `node \.harness\/hooks\.mjs install`/);
  assert.deepEqual(configured(), []);

  // Worktrees with settings of their own: Husky in one alone, and an install in either leaves the other's be.
  rmSync(path.join(root, '.git/hooks/pre-push'));
  install(root);
  ok(root, 'config', 'extensions.worktreeConfig', 'true');
  const apart = path.join(path.dirname(root), 'apart');
  ok(root, 'worktree', 'add', '-q', '-b', 'task/apart', apart);
  ok(apart, 'config', '--worktree', 'core.hooksPath', '.husky/_');
  for (const at of [root, apart, root]) install(at);
  for (const at of [root, apart]) assert.deepEqual(hookState(at).problems, [], at);
  assert.deepEqual(configured(), [], "the clone's own settings hold none");
  assert.equal(git(root, 'hook', 'list', 'pre-push').out.includes('agents-harness'), false, 'not twice in the first');
  put(apart, 'code.txt', 'broken apart\n');
  ok(apart, 'commit', '-q', '-a', '-m', 'apart');
  assert.notEqual(git(apart, 'push', 'origin', 'task/apart').status, 0);

  // lint-staged once: by the other hook where that one runs it, by the kit's where it does not.
  const runs = (files, hooksPath = null) => {
    const at = path.join(tmp('gate-staged-'), 'app');
    mkdirSync(at);
    ok(at, 'init', '-q');
    if (hooksPath) ok(at, 'config', 'core.hooksPath', hooksPath);
    for (const [rel, text] of Object.entries({ 'package.json': '{ "packageManager": "none-such@1.0.0" }', '.lintstagedrc.json': '{ "*": "x" }', ...files })) put(at, rel, text);
    const theirs = othersRunLintStaged(at);
    // No such package manager is here, so the kit's own run of it fails, and one left to the other hook does not.
    assert.equal(preCommit(at) === 0, theirs, 'the kit runs it where the other does not');
    return theirs;
  };
  assert.equal(runs({ '.husky/_/pre-commit': '. h', '.husky/pre-commit': 'pnpm exec lint-staged\n' }, '.husky/_'), true, 'Husky 9');
  assert.equal(runs({ '.husky/pre-commit': '#!/bin/sh\nnpx lint-staged\n' }, '.husky'), true, 'Husky before it');
  assert.equal(runs({ '.husky/_/pre-commit': '. h', '.husky/pre-commit': '# npx lint-staged\npnpm test\n' }, '.husky/_'), false, 'a comment runs nothing');
  assert.equal(runs({ '.husky/pre-commit': 'npx lint-staged\n' }), false, "a file of Husky's nobody runs");
  assert.equal(runs({ '.git/hooks/pre-commit': 'call_lefthook run "pre-commit" "$@"\n', 'lefthook.yml': 'pre-commit:\n  commands:\n    staged:\n      run: npx lint-staged\n' }), true, 'lefthook');
  const lefthook = 'call_lefthook run "pre-commit" "$@"\n';
  assert.equal(runs({ '.git/hooks/pre-commit': lefthook, 'lefthook.yml': 'pre-commit:\n  commands:\n    types:\n      run: tsc\npre-push:\n  commands:\n    staged:\n      run: npx lint-staged\n' }), false, 'of another event');
  assert.equal(runs({ '.git/hooks/pre-commit': lefthook, 'lefthook.yml': 'pre-commit:\n  commands:\n    staged:\n      skip: true\n      run: npx lint-staged\n' }), false, 'one it may skip');
  assert.equal(runs({ '.git/hooks/pre-commit': lefthook, 'lefthook.yml': 'pre-commit:\n  commands:\n    staged: {skip: true, run: npx lint-staged}\n' }), false, 'said on one line');
  assert.equal(runs({ '.git/hooks/pre-commit': lefthook, 'lefthook.json': '{ "pre-commit": { "commands": { "s": { "run": "npx lint-staged" } } } }' }), true, 'in JSON');
  assert.equal(runs({ '.git/hooks/pre-commit': lefthook, 'lefthook.toml': '[pre-commit.commands.s]\nrun = "npx lint-staged"\n' }), true, 'in TOML');
  assert.equal(runs({ '.git/hooks/pre-commit': lefthook, 'lefthook.toml': '[pre-commit.commands.s]\nrun = "tsc"\n[pre-push.commands.s]\nrun = "npx lint-staged"\n' }), false);
  assert.equal(runs({ '.git/hooks/pre-commit': shim('pre-commit'), 'lefthook.yml': 'run: npx lint-staged\n' }), false, "the kit's own file there");
  assert.equal(runs({ '.git/hooks/pre-commit': 'exec pre-commit hook-impl\n', '.pre-commit-config.yaml': 'entry: npx lint-staged\n' }), true, 'pre-commit');
});

test("Q7: switching the kit's hooks off is refused to agents in each of git's spellings; reading, and the project's own hooks, are free", () => {
  const root = path.join(tmp('gate-off-'), 'app');
  mkdirSync(root);
  ok(root, 'init', '-q', '-b', 'dev');
  const keys = ['core.hooksPath', 'hook.agents-harness-pre-push.enabled', 'HOOK.agents-harness-pre-commit.command', 'hook.pre-push.enabled', 'include.path', 'includeIf.gitdir:x.path'];
  for (const role of ['lead', 'worker']) {
    const ctx = { ...contextOf(root), role, branch: 'task/x' };
    const verdict = (command) => judge_(bashOf(command), ctx);
    for (const key of keys)
      for (const command of [
        `git config ${key} x`,
        `git config --local --replace-all ${key} x`,
        `git config --add ${key} x`,
        `git config --unset ${key}`,
        `git config --unset-all ${key}`,
        `git config set ${key} x`,
        `git config set --local ${key} x`,
        `git config unset ${key}`,
        `git config --file .git/config ${key} x`,
        `git -c ${key}=x push origin task/x`,
        `git -C . -c user.name=x -c ${key}=x commit -m x`,
        `git --config-env=${key}=OFF push origin task/x`,
        `git --config-env ${key}=OFF push origin task/x`,
        `GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=${key} GIT_CONFIG_VALUE_0=x git push origin task/x`,
        `env GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=${key} GIT_CONFIG_VALUE_0=x git push origin task/x`,
        `export GIT_CONFIG_KEY_0=${key}; git push origin task/x`,
        `$env:GIT_CONFIG_KEY_0 = '${key}'; git push origin task/x`,
        `GIT_CONFIG_PARAMETERS="'${key}'='x'" git push origin task/x`,
        `env -u HOME A=1 GIT_CONFIG_KEY_0=${key} git push origin task/x`,
        `declare -x GIT_CONFIG_KEY_0=${key}`,
        `Set-Item Env:GIT_CONFIG_COUNT 1; Set-Item Env:GIT_CONFIG_KEY_0 ${key}; git push origin task/x`,
        `New-Item -Path Env:GIT_CONFIG_KEY_0 -Value '${key}'`,
        `env GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=${key} sh -c 'git push origin task/x'`,
        `GIT_CONFIG_KEY_0=${key} bash -c 'git push origin task/x'`,
        `$env:GIT_CONFIG_KEY_0= '${key}'; git push origin task/x`,
        `$env:GIT_CONFIG_KEY_0 ='${key}'; git push origin task/x`,
        `Set-Item -Value ${key} -Path Env:GIT_CONFIG_KEY_0`,
        `[Environment]::SetEnvironmentVariable('GIT_CONFIG_KEY_0', '${key}')`,
        `cmd /c "set GIT_CONFIG_KEY_0=${key}&& git push origin task/x"`,
      ]) {
        const said = verdict(command);
        assert.equal(said.verdict, 'deny', `${role}: ${command}`);
        assert.match(said.reason, /hooks/, command);
      }
    for (const command of ['git config --remove-section hook.agents-harness-pre-push', 'git config remove-section hook.pre-push', 'git config --rename-section core x', 'git config --remove-section include', 'git config --edit', 'git config edit', 'git config -e']) assert.equal(verdict(command).verdict, 'deny', `${role}: ${command}`);
    for (const command of [
      ...keys.flatMap((key) => [`git config --get ${key}`, `git config get ${key}`, `git config ${key}`, `git config --get-all ${key}`]),
      'git config --list',
      'git config list --show-origin',
      "git config --get-regexp '^hook'",
      'git hook list pre-push',
      'git config hook.our-notes.command "node notes.mjs"',
      'git config user.name x',
      'git -c user.name=x log',
      'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=user.name GIT_CONFIG_VALUE_0=x git log',
      'GIT_CONFIG_GLOBAL=/dev/null git log',
      "git commit -m 'say why hook.agents-harness-pre-push.enabled=false is refused'",
      'rg "GIT_CONFIG_KEY_0=core.hooksPath" mechanism',
      'git commit -m "GIT_CONFIG_KEY_0=core.hooksPath"',
      'Set-Item Env:GIT_CONFIG_KEY_0 user.name',
      "Set-Content notes.txt 'GIT_CONFIG_KEY_0=core.hooksPath'",
    ])
      assert.equal(verdict(command).verdict, 'allow', `${role}: ${command}`);
  }
});

test('Q12: the setup says which line endings a checkout takes, only where no committed file changes by it', async () => {
  const stack = '# S\n\n## Needs\n\n- A.\n\n## Options\n\n### One\n\nIts strengths, costs and sources.\n\n### Two\n\nIts strengths, costs and sources.\n\n## Choice\n\nOne.\n';
  const project = async (files = {}) => {
    const root = path.join(tmp('gate-lines-'), 'app');
    mkdirSync(root);
    put(root, 'pnpm-workspace.yaml', 'packages:\n  - apps/*\n');
    put(root, '.gitignore', '.context/\n');
    put(root, '.context/rounds/s.md', stack);
    put(root, 'package.json', '{ "name": "app", "private": true }\n');
    put(root, 'apps/web/package.json', '{ "name": "web", "private": true }\n');
    put(root, 'apps/web/src/a.ts', 'export const a = 1;\nexport const b = 2;\n');
    put(root, 'picture.bin', Buffer.from([0, 13, 10, 0, 255]));
    for (const [rel, text] of Object.entries(files)) put(root, rel, text);
    await compose(root, { settings: { ports: { client: 5173 } }, packs: [{ id: 'pnpm-monorepo' }, { id: 'vite-ts', roots: ['apps/web/'] }], stack: '.context/rounds/s.md' });
    const { notes } = setup(KIT, root);
    return { root, notes: notes.filter((n) => /line endings|CRLF/.test(n)), text: existsSync(path.join(root, '.gitattributes')) ? readFileSync(path.join(root, '.gitattributes'), 'utf8') : null };
  };
  const lines = '* text=auto eol=lf\n*.bat text eol=crlf\n*.cmd text eol=crlf\n';
  const plain = await project();
  assert.ok(plain.text.endsWith(lines), plain.text);
  assert.deepEqual(plain.notes, []);
  // No committed file changes by it, and Git for Windows as it installs checks out what is committed.
  commitAll(plain.root);
  ok(plain.root, 'add', '--renormalize', '.');
  assert.equal(ok(plain.root, 'status', '--porcelain'), '');
  const clone = path.join(tmp('gate-clone-'), 'app');
  ok(path.dirname(clone), '-c', 'core.autocrlf=true', 'clone', '-q', plain.root, clone);
  assert.equal(readFileSync(path.join(clone, 'apps/web/src/a.ts'), 'utf8'), 'export const a = 1;\nexport const b = 2;\n');
  assert.deepEqual([...readFileSync(path.join(clone, 'picture.bin'))], [0, 13, 10, 0, 255]);
  setup(KIT, plain.root);
  assert.equal(readFileSync(path.join(plain.root, '.gitattributes'), 'utf8'), plain.text, 'a second run changes nothing');
  // The project's own lines stay, after the kit's, so that they win.
  const own = await project({ '.gitattributes': '*.svg -text\n*.blend filter=lfs diff=lfs merge=lfs -text\n' });
  assert.ok(own.text.endsWith(`${lines}\n*.svg -text\n*.blend filter=lfs diff=lfs merge=lfs -text\n`), own.text);
  // A byte-order mark stays first, so that the project's first line keeps its pattern.
  const marked = await project({ '.gitattributes': '\uFEFF*.psd filter=lfs diff=lfs merge=lfs -text\n' });
  assert.ok(marked.text.startsWith('\uFEFF# ') && marked.text.lastIndexOf('\uFEFF') === 0, marked.text);
  assert.match(ok(marked.root, 'check-attr', 'filter', 'eol', '--', 'a.psd', 'a.ts'), /a\.psd: filter: lfs[\s\S]*a\.ts: eol: lf/);
  // One that says it already, its own way, is left; a file committed with CRLF stops it, counted.
  const said = await project({ '.gitattributes': '* text=auto\n' });
  assert.equal(said.text, '* text=auto\n');
  const crlf = await project({ 'old.txt': 'one\r\ntwo\r\n', 'mixed.txt': 'one\r\ntwo\n' });
  assert.equal(crlf.text, null);
  assert.match(crlf.notes.join('\n'), /2 file\(s\) are committed with CRLF line endings \(mixed\.txt, old\.txt\), so \.gitattributes was left without the line that asks for LF/);
});

test("Q9: what the kit reads of git's lists it reads whole, whatever the letters of a name", async () => {
  const root = path.join(tmp('gate-names-'), 'app');
  mkdirSync(root);
  put(root, 'package.json', '{ "name": "app", "private": true }\n');
  await compose(root, { settings: { branches: { working: 'dev', release: ['main'] } }, packs: [] });
  assert.deepEqual(checkProject(root), []);
  assert.equal(usesLfs(root), false);
  const files = { 'إعدادات/.env': 'KEY=x\n', 'docs/مثال/live.env': 'KEY=x\n', 'صور/Thumbs.db': 'x', 'docs/مثال/ملف.md': 'one\nsee .context/nowhere here\n', 'صور/.gitattributes': '*.png filter=lfs diff=lfs merge=lfs -text\n', 'خادم/AGENTS.md': '# A server\n' };
  for (const [rel, text] of Object.entries(files)) put(root, rel, text);
  ok(root, 'add', '-f', ...Object.keys(files));
  const problems = checkProject(root);
  for (const said of ['إعدادات/.env is an env file tracked by git', 'docs/مثال/live.env is an env file tracked by git', 'صور/Thumbs.db was written by the operating system', 'docs/مثال/ملف.md:2 cites .context/nowhere'])
    assert.equal(problems.filter((p) => p.startsWith(said)).length, 1, `${said}\n${problems.join('\n')}`);
  assert.equal(problems.length, 4, problems.join('\n'));
  assert.equal(usesLfs(root), true, "the files kept in Git LFS, whose upload the kit's pre-push makes");
  const report = audit(KIT, root, { home: tmp('gate-home-') });
  assert.deepEqual(report.trackedEnv.sort(), ['docs/مثال/live.env', 'إعدادات/.env'].sort());
  assert.ok(JSON.stringify(report).includes('خادم/AGENTS.md'), 'the rule book of a folder');
  // A name that begins with a space, the first of its list.
  const spaced = path.join(tmp('gate-space-'), 'app');
  mkdirSync(spaced);
  ok(spaced, 'init', '-q');
  put(spaced, '.worktreeinclude', '*.mine\n');
  put(spaced, '.gitignore', '*.mine\n');
  put(spaced, ' خاص/a.mine', 'x');
  put(spaced, ' خاص/.env', 'KEY=x\n');
  put(spaced, ' خاص/.gitattributes', '*.png filter=lfs diff=lfs merge=lfs -text\n');
  ok(spaced, 'add', '-A');
  assert.equal(usesLfs(spaced), true);
  assert.deepEqual(audit(KIT, spaced, { home: tmp('gate-home-') }).trackedEnv, [' خاص/.env']);
  assert.deepEqual(includedFiles(spaced), [' خاص/a.mine']);
  // And what he reads of them names them as they are.
  ok(root, 'commit', '-q', '--no-verify', '-m', 'names');
  put(root, 'docs/مثال/ملف.md', 'changed\n');
  put(root, '.context/rounds/brief.md', '# Brief\n');
  assert.deepEqual(prepareTree(root, { name: 'names', brief: '.context/rounds/brief.md' }).uncommitted, ['M docs/مثال/ملف.md']);
  assert.ok(existsSync(path.join(path.dirname(root), 'app.worktrees', 'names')));
});
