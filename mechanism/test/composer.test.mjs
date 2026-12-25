/**
 * The composer's situations (`mechanism/situations.md`, "The composer"), one test each, named by
 * its id. Real git repositories in temporary folders: the kit committed at each version it is
 * updated from and to, each project a repository of its own. Git's configuration is the test's
 * own and the home folder a fake one, so nothing on the machine is read or changed.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync, writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { answer, pathProblem, readLock } from '../lib/answers.mjs';
import { BEGIN, END, OLD_POINTER, sha256 } from '../lib/compose.mjs';
import { freshTempFolder, replaceFile } from '../lib/files.mjs';
import { apply, BASE_FILE, formatPlan, plan, SIZE_LIMIT, SIZE_MARGIN } from '../lib/plan.mjs';
import { materialize } from '../lib/versions.mjs';
import { checkProject } from '../project/check.mjs';
import { install } from '../project/hooks.mjs';
import { jam, UNJAMMABLE } from './jam.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const base = mkdtempSync(path.join(os.tmpdir(), 'composer-test-'));
after(() => rmSync(base, { recursive: true, force: true }));

// Git and the home are the test's own: no setting of the machine is read, none is written.
const home = path.join(base, 'home');
mkdirSync(home);
const GITCONFIG = path.join(base, 'gitconfig');
writeFileSync(GITCONFIG, '[user]\n\tname = composer test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n');
// npm too, which a hook the setup wires may call: its cache and app folders are the test's own.
for (const name of ['npm-cache', 'local', 'roaming']) mkdirSync(path.join(base, name));
Object.assign(process.env, { GIT_CONFIG_GLOBAL: GITCONFIG, GIT_CONFIG_NOSYSTEM: '1', HOME: home, USERPROFILE: home, npm_config_cache: path.join(base, 'npm-cache'), LOCALAPPDATA: path.join(base, 'local'), APPDATA: path.join(base, 'roaming') });
for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE']) delete process.env[name];

let made = 0;
const folder = (name) => {
  const dir = path.join(base, `${name}-${++made}`);
  mkdirSync(dir, { recursive: true });
  return dir;
};
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const file = (root, rel) => path.join(root, ...rel.split('/'));
const read = (root, rel) => readFileSync(file(root, rel), 'utf8');
const bytes = (root, rel) => readFileSync(file(root, rel));
const put = (root, rel, text) => {
  mkdirSync(path.dirname(file(root, rel)), { recursive: true });
  writeFileSync(file(root, rel), text);
};
/**
 * One exact text replaced, once, in the file's own line endings; throws when it is not there. The
 * kit's files are this checkout's, whose lines end in CRLF where git checks out Windows endings
 * (a Windows runner's git does).
 */
const edit = (root, rel, from, to) => {
  const text = read(root, rel);
  const ends = (s) => (text.includes('\r\n') ? s.replace(/\r?\n/g, '\r\n') : s);
  assert.ok(text.includes(ends(from)), `${rel} holds "${from}"`);
  writeFileSync(file(root, rel), text.replace(ends(from), () => ends(to)));
};
const commitAll = (root, message = 'work', date = null) => {
  git(root, 'add', '-A');
  const env = date ? { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date } : process.env;
  // No hook runs: a test that tests a hook runs it by itself.
  execFileSync('git', ['commit', '-q', '--no-verify', '-m', message], { cwd: root, env, stdio: ['ignore', 'pipe', 'pipe'] });
};
/** A folder linked into another place: a junction on Windows, a symbolic link elsewhere. */
const link = (target, at) => symlinkSync(target, at, 'junction');
const DAY = 24 * 60 * 60 * 1000;
const later = (days) => new Date(Date.now() + days * DAY).toISOString();

/** The kit at v1.0.0: this checkout's files, committed in a repository of their own. */
const SOURCE = path.join(base, 'kit-source');
mkdirSync(SOURCE);
for (const rel of git(KIT, 'ls-files', '-co', '--exclude-standard', '-z').split('\0').filter(Boolean)) {
  if (!existsSync(path.join(KIT, rel))) continue;
  mkdirSync(path.dirname(file(SOURCE, rel)), { recursive: true });
  cpSync(path.join(KIT, rel), file(SOURCE, rel));
}
git(SOURCE, 'init', '-q');
commitAll(SOURCE, 'kit v1');
git(SOURCE, 'tag', 'v1.0.0');

/** A clone of the kit, as a machine's cache is. */
const kitClone = (from = SOURCE) => {
  const dir = path.join(base, `kit-${++made}`);
  git(base, 'clone', '-q', from, dir);
  return dir;
};
/** The kit's next version: `change` edits the clone's files, then they are committed (dated, when given). */
const kitCommit = (kit, change, tag = null, date = null) => {
  change(kit);
  commitAll(kit, 'kit change', date);
  if (tag) git(kit, 'tag', tag);
  return kit;
};
/** A kit with a history of its own, which never held v1.0.0: this checkout's files, changed, committed later. */
const otherHistory = (change, days) => {
  const dir = folder('kit-elsewhere');
  cpSync(SOURCE, dir, { recursive: true, filter: (src) => !src.split(path.sep).includes('.git') });
  git(dir, 'init', '-q');
  change(dir);
  commitAll(dir, 'the kit, elsewhere', later(days));
  return dir;
};

// Lines of the kit's text the tests change: two far apart in the block, two in a generated file.
const GUIDE = '- **Guide:** in fields new to him, teach the right pattern before it is needed, technically';
const GUESS = '- **Never guess:** answer from what you read, ran or measured (in his conditions where it';
const QUALITY = "- **Quality first:** the most capable model the agent offers, at a high effort, for the lead's";
const SAY = '- **Say it, then ask:** recommend in one line with the reason; when the work needs a stronger';
const MODELS = 'docs/agents/rules/models.md';
const kitGuide = (k) => edit(k, 'rules/core.md', GUIDE, GUIDE.replace('teach the right pattern', 'teach the right pattern, with a worked example,'));
const kitQuality = (k) => edit(k, 'rules/models.md', QUALITY, QUALITY.replace('at a high effort', 'at a high effort (the kit)'));
const ownSay = (root) => edit(root, MODELS, SAY, SAY.replace('Say it, then ask', 'Say it, then ask (the project)'));

const ANSWERS = { settings: { replies: { language: 'message', arabic: true } }, packs: [] };

/** An empty project repository. */
const repo = () => {
  const dir = folder('project');
  git(dir, 'init', '-q');
  return dir;
};
/** Plans and applies, as after his review; the plan must stand. Returns the plan applied. */
async function compose(kit, root, options = {}) {
  const p = await plan(kit, root, { home, ...options });
  assert.deepEqual(p.refusals, [], 'the plan stands');
  const done = await apply(kit, root, p.id, { home, ...options });
  // The clone's hooks, as the procedures wire them after an apply.
  install(root);
  return done;
}
/** The project the defaults make, prepared once from the kit at v1.0.0: each test takes a copy. */
let template = null;
/**
 * A project prepared from the kit as it is now, with its own files first, all committed. With the
 * defaults, and the kit still at v1.0.0, it is a copy of one prepared project: the same files, the
 * same lock, its own repository.
 */
async function prepared(kit, { answers = ANSWERS, files = {}, options = {}, fresh = false } = {}) {
  const plain = answers === ANSWERS && !Object.keys(files).length && !Object.keys(options).length;
  if (plain && !fresh && git(kit, 'rev-parse', 'HEAD') === git(SOURCE, 'rev-parse', 'v1.0.0')) {
    template ??= await prepared(kitClone(), { fresh: true });
    const copy = folder('project');
    cpSync(template, copy, { recursive: true });
    return copy;
  }
  const root = repo();
  for (const [rel, text] of Object.entries(files)) put(root, rel, text);
  if (Object.keys(files).length) commitAll(root, 'the project');
  await compose(kit, root, { answers, ...options });
  commitAll(root, 'the kit');
  return root;
}
/** Every file of a project (its .git aside) with its bytes, git's status, and the apply's journal; a link as a link. */
function snapshot(root) {
  const files = {};
  const walk = (rel) => {
    for (const e of readdirSync(rel ? file(root, rel) : root, { withFileTypes: true })) {
      if (!rel && e.name === '.git') continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isSymbolicLink()) files[r] = 'a link';
      else if (e.isDirectory()) walk(r);
      else files[r] = readFileSync(file(root, r)).toString('base64');
    }
  };
  walk('');
  return { files, status: git(root, 'status', '--porcelain', '--untracked-files=all'), journal: existsSync(path.join(root, '.git', 'harness-apply.json')) };
}
/** The command line of a kit clone, run in a folder. */
const cli = (kit, cwd, ...args) => spawnSync(process.execPath, [path.join(kit, 'mechanism', 'bin', 'harness.mjs'), ...args], { cwd, encoding: 'utf8', env: process.env });
/** The setup as it runs: shown first, then written with the id of what was shown (F2). */
const setupCli = (kit, cwd) => {
  const shown = cli(kit, cwd, 'setup', '.');
  const id = /^setup ([0-9a-f]{16}): nothing was written/m.exec(shown.stdout)?.[1];
  return id ? cli(kit, cwd, 'setup', '.', id) : shown;
};
const changed = (p) => p.changes.map((c) => c.path).sort();
/** The paths git sees changed in a project. */
const statusPaths = (root) =>
  execFileSync('git', ['status', '--porcelain', '-z'], { cwd: root, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .map((entry) => entry.slice(3))
    .sort();
/** The kit's record, with its parts changed by `change`, committed. */
const reRecord = (root, change) => {
  const record = JSON.parse(read(root, BASE_FILE));
  change(record.parts);
  writeFileSync(file(root, BASE_FILE), JSON.stringify(record, null, 2) + '\n');
};
/** The lock, changed by `change`. */
const reLock = (root, change) => {
  const lock = JSON.parse(read(root, '.harness/lock.json'));
  change(lock);
  writeFileSync(file(root, '.harness/lock.json'), JSON.stringify(lock, null, 2) + '\n');
};

test('C1: a plan lists every write as a unified diff with a plan id, and writes nothing; one that something stops exits non-zero, with no command to apply it', async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
    put(k, '.claude/skills/set-handover/example.md', '# An example\n\nA handover, filled in.\n');
    rmSync(file(k, '.claude/skills/recover/read-codex-session.mjs'));
    edit(k, 'mechanism/lib/agents.mjs', "notice.mjs --agent claude', timeout: 15", "notice.mjs --agent claude', timeout: 20");
  });
  const before = snapshot(root);
  const p = await plan(kit, root, { home });
  assert.deepEqual(snapshot(root), before, 'the plan wrote nothing');
  assert.match(p.id, /^[0-9a-f]{16}$/);
  assert.deepEqual(changed(p), [
    '.claude/settings.json',
    '.claude/skills/recover/read-codex-session.mjs',
    '.claude/skills/set-handover/example.md',
    BASE_FILE,
    '.harness/lock.json',
    'AGENTS.md',
    MODELS,
  ]);
  const text = formatPlan(p, { project: '.' });
  for (const want of [
    /^\.harness\/base\.json: changed, the kit's record of its own text, \d+ parts \(the base of the next update; its lines are not shown\)\.$/m,
    /^diff --git a\/AGENTS\.md b\/AGENTS\.md$/m,
    /^\+- \*\*Guide:\*\* in fields new to him, teach the right pattern, with a worked example,/m,
    /^--- \/dev\/null\n\+\+\+ b\/\.claude\/skills\/set-handover\/example\.md$/m,
    /^--- a\/\.claude\/skills\/recover\/read-codex-session\.mjs\n\+\+\+ \/dev\/null$/m,
    /^diff --git a\/\.claude\/settings\.json b\/\.claude\/settings\.json$/m,
    /^\+ +"timeout": 20$/m,
    /^diff --git a\/docs\/agents\/rules\/models\.md b\/docs\/agents\/rules\/models\.md$/m,
    new RegExp(`plan ${p.id}: 1 to add, 5 to change, 1 to remove\\. Apply it, with the same options, by: harness\\.mjs apply \\. ${p.id}$`),
  ])
    assert.match(text, want);
  assert.doesNotMatch(text, /^diff --git a\/\.harness\/base\.json/m, "the record's lines are not shown");
  assert.match(text, /The kit: v1\.0\.0 \([0-9a-f]{7}\) -> [0-9a-f]{7}\./);
  // On the command line, a plan that stands exits 0, and one that something stops exits non-zero,
  // so a script or an agent knows it cannot be applied.
  assert.equal(cli(kit, root, 'plan', '.').status, 0);
  ownSay(root);
  const stopped = cli(kit, root, 'plan', '.');
  assert.equal(stopped.status, 1, 'a stopped plan exits non-zero');
  assert.match(stopped.stdout, /What stops it \(nothing can be applied until each is resolved\):\n- These files have uncommitted changes, and the plan would write them: docs\/agents\/rules\/models\.md \(changed\)/);
  // ...and offers no command to apply it.
  assert.match(stopped.stdout, /^plan [0-9a-f]{16}: \d+ to add, \d+ to change, \d+ to remove\. Nothing can be applied until each is resolved\.$/m);
  assert.doesNotMatch(stopped.stdout, /Apply it|harness\.mjs apply/);
});

test('C2: apply writes exactly the plan he saw, and refuses when the project or the kit changed in between, naming the other causes', async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  kitCommit(kit, kitGuide);
  const seen = await plan(kit, root, { home });
  // The project changed a file the plan writes, and committed it.
  edit(root, 'AGENTS.md', GUESS, GUESS.replace('Never guess', 'Never, ever guess'));
  commitAll(root);
  let before = snapshot(root);
  await assert.rejects(
    apply(kit, root, seen.id, { home }),
    /Nothing was written: the plan changed since it was shown \(it is [0-9a-f]{16} now\): the project or the kit changed, the options differ \(--answers, --with-unproven, --allow-dirty\), or the id was mistyped\./,
  );
  assert.deepEqual(snapshot(root), before);
  // The kit moved on.
  const again = await plan(kit, root, { home });
  kitCommit(kit, kitQuality);
  before = snapshot(root);
  await assert.rejects(apply(kit, root, again.id, { home }), /the plan changed since it was shown/);
  assert.deepEqual(snapshot(root), before);
  // Options other than the plan's.
  const now = await plan(kit, root, { home });
  await assert.rejects(apply(kit, root, now.id, { home, withUnproven: true }), /the plan changed since it was shown/);
  assert.deepEqual(snapshot(root), before);
  // The plan shown now is the plan written.
  const done = await apply(kit, root, now.id, { home });
  assert.equal(done.id, now.id);
  for (const c of now.changes) assert.deepEqual(existsSync(file(root, c.path)) ? bytes(root, c.path) : null, c.after, c.path);
});

test('C3: a file the plan writes with uncommitted changes is refused by name, its diff shown, and so is one there that git does not track, ignored or not, before it is read; other work and untracked files elsewhere are left alone', async () => {
  const kit = kitClone();
  const root = await prepared(kit, { files: { 'src/app.js': 'console.log("app");\n' } });
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  edit(root, MODELS, SAY, SAY.replace('Say it', 'Say it plainly'));
  let p = await plan(kit, root, { home });
  assert.match(p.refusals.join('\n'), /These files have uncommitted changes, and the plan would write them: docs\/agents\/rules\/models\.md \(changed\)/);
  assert.ok(!p.blocked && p.diff.includes('docs/agents/rules/models.md'), 'git tracks it: its diff is shown');
  const before = snapshot(root);
  await assert.rejects(apply(kit, root, p.id, { home }), /Nothing was written:\n- These files have uncommitted changes.*docs\/agents\/rules\/models\.md/);
  assert.deepEqual(snapshot(root), before, 'nothing written');
  git(root, 'checkout', '--', MODELS);
  // Work in progress elsewhere, and an untracked file.
  writeFileSync(file(root, 'src/app.js'), 'console.log("app");\n// work in progress\n');
  put(root, 'notes.txt', 'scratch\n');
  p = await plan(kit, root, { home });
  assert.deepEqual(p.refusals, []);
  await apply(kit, root, p.id, { home });
  assert.equal(read(root, 'src/app.js'), 'console.log("app");\n// work in progress\n');
  assert.equal(read(root, 'notes.txt'), 'scratch\n');
  assert.match(read(root, 'AGENTS.md'), /with a worked example/);
  commitAll(root);
  // A file already there that git does not track, ignored or not: git could not give it back.
  git(root, 'rm', '-q', '--cached', MODELS);
  writeFileSync(file(root, '.git/info/exclude'), `${MODELS}\n`);
  commitAll(root, 'the model guide out of git, ignored by this clone alone');
  edit(root, MODELS, SAY, SAY.replace('Say it', 'Say it, untracked'));
  kitCommit(kit, (k) => edit(k, 'rules/models.md', '(the kit)', '(the kit, again)'));
  const q = await plan(kit, root, { home });
  assert.ok(q.blocked, 'refused before it is read: the plan holds its refusals alone');
  assert.deepEqual(q.refusals, ['docs/agents/rules/models.md is there and ignored by git, so git holds no copy of it, and the plan would write over it: move it aside (keep its text elsewhere), then plan again.']);
  const kept = read(root, MODELS);
  await assert.rejects(apply(kit, root, q.id, { home }), /Nothing was written/);
  assert.equal(read(root, MODELS), kept, 'the local work is as it was');
  writeFileSync(file(root, '.git/info/exclude'), '');
  const u = await plan(kit, root, { home });
  assert.ok(u.blocked);
  assert.deepEqual(u.refusals, ['docs/agents/rules/models.md is there and git does not track it, so git holds no copy of it, and the plan would write over it: commit it, or move it aside, then plan again.'], 'and untracked, not ignored');
  // A folder git ignores whole (none of its files tracked), which git names instead of its files:
  // the plan's file there is refused by name all the same.
  writeFileSync(file(root, '.git/info/exclude'), 'docs/agents/rules/\n');
  const f = await plan(kit, root, { home });
  assert.ok(f.blocked);
  assert.match(f.refusals.join('\n'), /^docs\/agents\/rules\/models\.md is there and ignored by git, so git holds no copy of it/m);
  await assert.rejects(apply(kit, root, f.id, { home }), /Nothing was written/);
  assert.equal(read(root, MODELS), kept, 'the local work is as it was');
});

test('C4: an unknown or misspelled command or option is refused with the valid ones listed, as are a project that is no folder and a plan id in its place; --help writes nothing', async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  const before = snapshot(root);
  for (const [args, message] of [
    [['plna', '.'], /Unknown command "plna"\. The commands: install, uninstall, profile, refresh, skills, packs, plan, apply, answer,/],
    [['compose', '.'], /Unknown command "compose"/],
    [['diff', '.'], /Unknown command "diff"/],
    [['plan', '.', '--forse'], /Unknown option "--forse" for plan\. Its options: --answers, --with-unproven, --allow-dirty\./],
    [['apply', '.', '0123456789abcdef', '--force'], /Unknown option "--force" for apply/],
    [['plan', '.', '--answer', 'a.json'], /Unknown option "--answer" for plan/],
    [['check', '.', '--fix'], /Unknown option "--fix" for check\. It takes no option\./],
    [['apply', '.'], /apply takes <project> <plan-id>/],
    [['plan', '.', 'extra'], /plan takes <project>, not "extra"/],
    [['plan', '.', '--answers'], /--answers needs a value/],
    [['plan', 'nowhere'], /The project "nowhere" is not a folder\./],
    [['check', 'AGENTS.md'], /The project "AGENTS\.md" is not a folder\./],
    [['apply', '0123456789abcdef', '.'], /apply takes the project first: "0123456789abcdef" is a plan id, not a folder\./],
    [['apply', '.', 'not-an-id'], /apply takes <project> <plan-id>: "not-an-id" is not a plan id/],
  ]) {
    const r = cli(kit, root, ...args);
    assert.equal(r.status, 2, `${args.join(' ')}: ${r.stderr}`);
    assert.match(r.stderr, message);
  }
  for (const args of [['--help'], ['plan', '--help'], ['apply', '.', 'x', '--help'], ['answer', '-h']]) {
    const r = cli(kit, root, ...args);
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /harness\.mjs/);
  }
  assert.match(cli(kit, root, 'plan', '--help').stdout, /It shows every write the kit would make in the project, as a unified diff with a plan id, and writes nothing\./);
  assert.deepEqual(snapshot(root), before, 'nothing written by any of them');
});

test('C5: run from a subfolder, every command that takes a project finds the repository root and works as it does from the root', async () => {
  const kit = kitClone();
  const root = await prepared(kit, { files: { 'src/app.js': 'x\n' } });
  kitCommit(kit, kitGuide);
  const sub = path.join(root, 'src');
  for (const args of [['check', '.'], ['size', '.'], ['review', '.'], ['agents', '.'], ['audit', '.'], ['answer', '.', 'settings.replies'], ['plan', '.']]) {
    const top = cli(kit, root, ...args);
    const below = cli(kit, sub, ...args);
    assert.equal(top.status, 0, `${args.join(' ')} from the root: ${top.stderr}`);
    assert.deepEqual([below.status, below.stdout, below.stderr], [top.status, top.stdout, top.stderr], `${args.join(' ')} from src/`);
  }
  const id = /^plan ([0-9a-f]{16}):/m.exec(cli(kit, sub, 'plan', '.').stdout)[1];
  const done = cli(kit, sub, 'apply', '.', id);
  assert.equal(done.status, 0, done.stderr);
  assert.match(read(root, 'AGENTS.md'), /with a worked example/);
  commitAll(root);
  const setup = setupCli(kit, sub);
  assert.equal(setup.status, 0, setup.stderr);
  assert.ok(readLock(root).setup, 'the setup recorded in the root lock');
  assert.ok(!existsSync(path.join(sub, 'AGENTS.md')) && !existsSync(path.join(sub, '.harness')), 'nothing written in the subfolder');
  // An answers file named from the project's root, the way the procedures name it, from a subfolder.
  const fresh = repo();
  put(fresh, 'src/app.js', 'x\n');
  commitAll(fresh, 'the project');
  put(fresh, '.context/rounds/prepare-answers.json', JSON.stringify(ANSWERS));
  const named = '.context/rounds/prepare-answers.json';
  const fromRoot = cli(kit, fresh, 'plan', '.', '--answers', named);
  const fromSub = cli(kit, path.join(fresh, 'src'), 'plan', '.', '--answers', named);
  assert.equal(fromRoot.status, 0, fromRoot.stderr);
  assert.deepEqual([fromSub.status, fromSub.stdout, fromSub.stderr], [fromRoot.status, fromRoot.stdout, fromRoot.stderr]);
  const missing = cli(kit, path.join(fresh, 'src'), 'plan', '.', '--answers', 'nowhere.json');
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /The answers file "nowhere\.json" is not found from this folder \(.+src\) or from the project's root \(.+\)\./);
});

test("C6: the project's text outside the kit's block in AGENTS.md is kept byte for byte", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  const text = read(root, 'AGENTS.md');
  const head = '# My project  \r\n\r\nWhat this is:\ttabs, trailing spaces   \r\n\r\n';
  const tail = '\n## Commands\r\n\r\n- `npm test`  \n- the last line, without a newline';
  writeFileSync(file(root, 'AGENTS.md'), head + text.slice(text.indexOf(BEGIN)) + tail);
  commitAll(root);
  kitCommit(kit, kitGuide);
  await compose(kit, root);
  const after = read(root, 'AGENTS.md');
  assert.ok(after.startsWith(head), 'the text before the block');
  assert.ok(after.endsWith(tail), 'the text after the block');
  assert.match(after, /with a worked example/);
});

test("C7: the project's edits inside the kit's block and in a generated file are kept and merged with the kit's changes", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  edit(root, 'AGENTS.md', GUESS, GUESS.replace('Never guess', 'Never guess (the project)'));
  ownSay(root);
  commitAll(root);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  const p = await compose(kit, root);
  assert.deepEqual(p.conflicts, []);
  const agents = read(root, 'AGENTS.md');
  assert.match(agents, /Never guess \(the project\)/);
  assert.match(agents, /with a worked example/);
  const models = read(root, MODELS);
  assert.match(models, /Say it, then ask \(the project\)/);
  assert.match(models, /at a high effort \(the kit\)/);
  assert.deepEqual(checkProject(root), [], 'the check passes: the merge is what the kit wrote');
});

test("C8: the same lines changed by both are a conflict, shown with the three texts; apply exits non-zero and lists it; markers in Markdown only, outside its frontmatter, the check refusing them committed; any other file takes the kit's other changes; a file resolved to the kit's text passes at once", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  const SCRIPT = '.claude/skills/recover/read-session.mjs';
  const LINE = '// Read-only. Prints typed prompts, assistant text and tool names; never tool results.';
  const WIDTH = "const width = Number(opt('--width', 300));";
  edit(root, 'AGENTS.md', GUIDE, GUIDE.replace('teach the right pattern', 'teach the pattern we use'));
  edit(root, SCRIPT, LINE, LINE.replace('Read-only.', 'Read-only (the project).'));
  // A line of the project's own inside the kit's section of .gitignore, beside one the kit changes.
  edit(root, '.gitignore', '.claude/worktrees/\n', '.claude/worktrees/\n.claude/worktrees-old/\n');
  commitAll(root);
  kitCommit(
    kit,
    (k) => {
      kitGuide(k);
      // In the script, the line the project changed (a conflict) and one far from it (none).
      edit(k, SCRIPT, LINE, LINE.replace('Read-only.', 'Read-only, always.'));
      edit(k, SCRIPT, WIDTH, WIDTH.replace('300', '400'));
      // In the section, the line beside the project's (a conflict) and a new pattern elsewhere (none).
      edit(k, 'mechanism/lib/scaffold.mjs', "    '.claude/worktrees/',\n", "    '.claude/worktrees/*',\n");
      edit(k, 'mechanism/lib/scaffold.mjs', "    '.harness/run.json',\n", "    '.harness/run.json',\n    '.harness/secrets.local.json',\n");
    },
    'v1.1.0',
  );
  const p = await plan(kit, root, { home });
  assert.deepEqual([...new Set(p.conflicts.map((c) => c.path))].sort(), ['.claude/skills/recover/read-session.mjs', '.gitignore', 'AGENTS.md']);
  const shown = formatPlan(p);
  assert.match(shown, /^\+<<<<<<< project\n[ +]- \*\*Guide:\*\* in fields new to him, teach the pattern we use/m);
  assert.match(shown, /^\+\|\|\|\|\|\|\| kit v1\.0\.0 \([0-9a-f]{7}\) \(previous\)\n\+- \*\*Guide:\*\* in fields new to him, teach the right pattern before/m);
  assert.match(shown, /^\+=======\n\+- \*\*Guide:\*\* in fields new to him, teach the right pattern, with a worked example,/m);
  assert.match(shown, /^\+>>>>>>> kit v1\.1\.0 \([0-9a-f]{7}\) \(new\)$/m);
  const listed = p.conflicts.find((c) => c.path === SCRIPT).text;
  assert.match(listed, /read-session\.mjs: 1 conflict\(s\) between the project's text and the kit's\. A program reads this file, so no conflict markers are written into it: the kit's other changes are taken, the project's lines are kept where the two conflict, and the kit's lines below are not taken/);
  assert.match(listed, /\|\|\|\|\|\|\| kit v1\.0\.0[\s\S]*Read-only, always\./, 'the hunk with the three texts');
  assert.doesNotMatch(listed, /--width/, 'the change that does not conflict is taken, not listed');
  assert.match(shown, /^\+\s*const width = Number\(opt\('--width', 400\)\);$/m, 'and shown in the diff');
  const r = cli(kit, root, 'apply', '.', p.id);
  assert.equal(r.status, 1, 'apply exits non-zero');
  assert.match(r.stdout, /Conflicts: markers written into a Markdown file; any other file took the kit's other changes and kept the project's lines where the two conflict/);
  assert.match(read(root, 'AGENTS.md'), /^<<<<<<< project$/m);
  const script = read(root, SCRIPT);
  assert.match(script, /Read-only \(the project\)\./, "the script keeps the project's line where the two conflict");
  assert.match(script, /opt\('--width', 400\)/, "and takes the kit's change that does not conflict");
  assert.doesNotMatch(script, /^<{7}/m, 'with no markers');
  const ignore = read(root, '.gitignore');
  assert.match(ignore, /^\.claude\/worktrees\/\n\.claude\/worktrees-old\/$/m, "the project's lines where the two conflict");
  assert.match(ignore, /^\.harness\/secrets\.local\.json$/m, "the kit's new pattern, taken");
  assert.doesNotMatch(ignore, /^<{7}/m);
  const problems = checkProject(root).join('\n');
  assert.match(problems, /AGENTS\.md holds the markers of a conflict the kit's update left/);
  assert.doesNotMatch(problems, /read-session\.mjs holds the markers|\.gitignore holds the markers/);

  // Resolved as he decides (the kit's line in AGENTS.md), and committed: the record moved on with
  // the kit, so its next change to the line the project never touched merges without a conflict.
  writeFileSync(file(root, 'AGENTS.md'), read(root, 'AGENTS.md').replace(/^<{7} project\n[\s\S]*?^={7}\n([\s\S]*?)^>{7} .*\n/m, '$1'));
  commitAll(root, 'resolved');
  // Resolved to the kit's new text, it passes the check at once, and the next plan names no edit.
  assert.doesNotMatch(checkProject(root).join('\n'), /AGENTS\.md/);
  assert.doesNotMatch((await plan(kit, root, { home })).notes.join('\n'), /AGENTS\.md: the kit's block was edited/);
  kitCommit(kit, (k) => edit(k, SCRIPT, "opt('--width', 400)", "opt('--width', 500)"), 'v1.2.0');
  const q = await plan(kit, root, { home });
  assert.deepEqual(q.conflicts, []);
  await apply(kit, root, q.id, { home });
  assert.match(read(root, SCRIPT), /Read-only \(the project\)\.[\s\S]*opt\('--width', 500\)/);
  commitAll(root);

  // A conflict in a Markdown file's frontmatter, which agents parse: merged as a program's file is,
  // the kit's other change taken, the project's line kept, and no markers in it.
  const SKILL = '.claude/skills/set-handover/SKILL.md';
  const description = /^description: .*$/m.exec(read(root, SKILL))[0];
  edit(root, SKILL, description, `${description} (the project)`);
  commitAll(root, 'our description');
  kitCommit(
    kit,
    (k) => {
      edit(k, SKILL, description, `${description} (the kit)`);
      edit(k, SKILL, '\n# set-handover\n', '\n# set-handover, the kit\n');
    },
    'v1.3.0',
  );
  const f = await plan(kit, root, { home });
  const listing = f.conflicts.find((c) => c.path === SKILL)?.text ?? '';
  assert.match(listing, /set-handover\/SKILL\.md: 1 conflict\(s\) between the project's text and the kit's\. Agents parse this file's frontmatter, where the two conflict, so no conflict markers are written into it/);
  assert.match(listing, /\(the kit\)/, "the kit's line, listed");
  await apply(kit, root, f.id, { home });
  const skill = read(root, SKILL);
  assert.doesNotMatch(skill, /^<{7}/m, 'no markers');
  assert.match(skill, /^description: .*\(the project\)$/m);
  assert.match(skill, /^# set-handover, the kit$/m, "the kit's other change taken");
});

test('C9: the same change made by the project and by the kit is no conflict', async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  edit(root, 'AGENTS.md', GUIDE, GUIDE.replace('teach the right pattern', 'teach the right pattern, with a worked example,'));
  edit(root, MODELS, QUALITY, QUALITY.replace('at a high effort', 'at a high effort (the kit)'));
  commitAll(root);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  const p = await compose(kit, root);
  assert.deepEqual(p.conflicts, []);
  assert.equal(read(root, 'AGENTS.md').split('with a worked example').length, 2, 'the change stands once');
  assert.deepEqual(checkProject(root), []);
});

test("C10: an agent's JSON settings merge by key: the project's own kept, the kit's merged, a key both changed a conflict, the indentation kept, a file not strict JSON refused", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  const own = JSON.parse(read(root, '.claude/settings.json'));
  own.model = 'opus';
  own.permissions = { allow: ['Bash(npm test)'] };
  own.hooks.PreToolUse.push({ matcher: 'Write', hooks: [{ type: 'command', command: 'node fmt.mjs' }] });
  own.hooks.PreToolUse[0].hooks[0].timeout = 60;
  writeFileSync(file(root, '.claude/settings.json'), JSON.stringify(own, null, 4) + '\n');
  commitAll(root);
  kitCommit(kit, (k) => {
    edit(k, 'mechanism/lib/agents.mjs', "process.env.CLAUDE_PROJECT_DIR || '.'\", 2), timeout: 30", "process.env.CLAUDE_PROJECT_DIR || '.'\", 2), timeout: 45");
    edit(k, 'mechanism/lib/agents.mjs', "notice.mjs --agent claude', timeout: 15", "notice.mjs --agent claude', timeout: 20");
  });
  const p = await compose(kit, root);
  assert.deepEqual(p.conflicts.map((c) => c.path), ['.claude/settings.json']);
  assert.match(p.conflicts[0].text, /at \/hooks\/PreToolUse\/\[kit:guard\]\/hooks\/\[kit:guard\]\/timeout: the project holds 60; the kit held 30 and now holds 45\. The project's value is kept/);
  const text = read(root, '.claude/settings.json');
  assert.match(text, /^ {4}"model": "opus",$/m, 'four spaces, as the project indents it');
  const now = JSON.parse(text);
  assert.equal(now.model, 'opus');
  assert.deepEqual(now.permissions, { allow: ['Bash(npm test)'] });
  assert.equal(now.hooks.PreToolUse.length, 2);
  assert.equal(now.hooks.PreToolUse[0].hooks[0].timeout, 60, 'never overwritten');
  assert.match(now.hooks.PreToolUse[0].hooks[0].command, /\.harness\/guard\.mjs/);
  assert.deepEqual(now.hooks.PreToolUse[1], { matcher: 'Write', hooks: [{ type: 'command', command: 'node fmt.mjs' }] });
  assert.equal(now.hooks.SessionStart[0].hooks[0].timeout, 20, "the kit's own change merged");
  commitAll(root);
  // A file that is not strict JSON is refused by name, and nothing is written.
  writeFileSync(file(root, '.codex/hooks.json'), '{\n  // the project\'s note\n  "hooks": {}\n}\n');
  commitAll(root);
  kitCommit(kit, kitGuide);
  const before = snapshot(root);
  await assert.rejects(plan(kit, root, { home }), /\.codex\/hooks\.json is not strict JSON .*nothing was written/);
  assert.deepEqual(snapshot(root), before);
});

test("C11: in .codex/config.toml the project's own lines are kept byte for byte; only the kit's marked section changes, and it mirrors .mcp.json only when git tracks it", async () => {
  const kit = kitClone();
  const mine = '# The project\'s Codex settings\r\nmodel = "gpt-x"   \r\n\r\n[profiles.deep]\r\nmodel_reasoning_effort = "high"\r\n';
  const servers = (names) => JSON.stringify({ mcpServers: Object.fromEntries(names.map((n) => [n, { command: 'npx', args: [`${n}-mcp@1.0.0`] }])) }, null, 2) + '\n';
  const root = await prepared(kit, { files: { '.codex/config.toml': mine, '.mcp.json': servers(['browser']) }, options: { withUnproven: true } });
  assert.ok(read(root, '.codex/config.toml').startsWith(mine));
  assert.match(read(root, '.codex/config.toml'), /\[mcp_servers\.browser\]/);
  // The project's .mcp.json grows; the kit's section follows it.
  writeFileSync(file(root, '.mcp.json'), servers(['browser', 'docs']));
  commitAll(root);
  await compose(kit, root, { withUnproven: true });
  let config = read(root, '.codex/config.toml');
  assert.ok(config.startsWith(mine), "the project's lines, byte for byte");
  assert.match(config, /\[mcp_servers\.docs\]/);
  commitAll(root);
  // The kit renames its own marker line: the section is found by the old one and replaced.
  kitCommit(kit, (k) => edit(k, 'mechanism/project/check.mjs', 'mirrored for Codex by compose; edit .mcp.json, never this section', 'mirrored for Codex by the kit; edit .mcp.json, never this section'));
  await compose(kit, root, { withUnproven: true });
  config = read(root, '.codex/config.toml');
  assert.ok(config.startsWith(mine));
  assert.match(config, /mirrored for Codex by the kit/);
  assert.doesNotMatch(config, /mirrored for Codex by compose/);
  assert.equal(config.split('[mcp_servers.browser]').length, 2, 'one section, not two');
  commitAll(root);
  // Mirrored only from a .mcp.json git tracks (C46): taken out of git, it is not read, and the
  // kit's section stays as it is, with a note.
  git(root, 'rm', '-q', '--cached', '.mcp.json');
  git(root, 'commit', '-q', '--no-verify', '-m', '.mcp.json out of git');
  writeFileSync(file(root, '.mcp.json'), servers(['browser', 'docs', 'planted-fake-server']));
  const untracked = await plan(kit, root, { home, withUnproven: true });
  assert.deepEqual(untracked.refusals, []);
  assert.ok(!changed(untracked).includes('.codex/config.toml'), "the kit's section stays as it is");
  assert.match(untracked.notes.join('\n'), /^\.mcp\.json is not tracked by git, so the kit does not read it, and the kit's section of \.codex\/config\.toml stays as it is/m);
  assert.ok(!JSON.stringify(untracked).includes('planted-fake-server'), 'nothing of it is read');
});

test("C12: line endings are kept, CRLF in the working tree or stored, and the kit's text is written with the file's own", async () => {
  const kit = kitClone();
  const origin = await prepared(kit);
  // A fresh Windows clone: stored LF, CRLF in the working tree (git's core.autocrlf, on any system).
  const clone = folder('clone');
  git(base, 'clone', '-q', '-c', 'core.autocrlf=true', origin, clone);
  assert.match(read(clone, 'AGENTS.md'), /\r\n/);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  await compose(kit, clone);
  for (const rel of ['AGENTS.md', MODELS]) {
    const text = read(clone, rel);
    assert.match(text, /with a worked example|\(the kit\)/, rel);
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /\n/, `${rel}: CRLF throughout, the kit's new lines too`);
  }
  assert.deepEqual(statusPaths(clone), [BASE_FILE, '.harness/lock.json', 'AGENTS.md', MODELS], 'the files left alone are untouched');
  // Stored CRLF in the repository.
  const stored = await prepared(kitClone());
  for (const rel of ['AGENTS.md', MODELS]) writeFileSync(file(stored, rel), read(stored, rel).replaceAll('\n', '\r\n'));
  commitAll(stored);
  await compose(kitClone(kit), stored);
  for (const rel of ['AGENTS.md', MODELS]) {
    const text = read(stored, rel);
    assert.match(text, /with a worked example|\(the kit\)/, rel);
    assert.doesNotMatch(text.replaceAll('\r\n', ''), /\n/, `${rel}: stored CRLF kept`);
  }
});

test('C13: a byte-order mark at the start of a file is kept', async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  for (const rel of ['AGENTS.md', '.claude/settings.json', MODELS]) writeFileSync(file(root, rel), `\uFEFF${read(root, rel)}`);
  commitAll(root);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
    edit(k, 'mechanism/lib/agents.mjs', "notice.mjs --agent claude', timeout: 15", "notice.mjs --agent claude', timeout: 20");
  });
  const p = await compose(kit, root);
  assert.deepEqual(changed(p), ['.claude/settings.json', BASE_FILE, '.harness/lock.json', 'AGENTS.md', MODELS]);
  for (const rel of ['AGENTS.md', '.claude/settings.json', MODELS]) assert.deepEqual([...bytes(root, rel).subarray(0, 3)], [0xef, 0xbb, 0xbf], rel);
  assert.match(read(root, '.claude/settings.json'), /"timeout": 20/);
});

test("C14: a file the project deleted stays deleted, reported at every plan and remembered; a starter file is written once; the kit's machinery is put back", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  git(root, 'rm', '-q', MODELS, '.worktreeinclude', '.harness/guard.mjs');
  commitAll(root);
  kitCommit(kit, kitQuality);
  const p = await compose(kit, root);
  const notes = p.notes.join('\n');
  assert.ok(!existsSync(file(root, MODELS)));
  assert.match(notes, /docs\/agents\/rules\/models\.md: the project deleted it, so it stays deleted \(the kit changed it since\)/);
  assert.ok(!existsSync(file(root, '.worktreeinclude')), 'a starter file is written once');
  assert.match(notes, /\.worktreeinclude: a starter file the kit writes once; the project deleted it, so it stays deleted/);
  assert.ok(existsSync(file(root, '.harness/guard.mjs')), "the fence is put back");
  assert.match(notes, /\.harness\/guard\.mjs: deleted in the project; the plan puts it back/);
  const lock = readLock(root);
  assert.deepEqual(lock.deleted, [MODELS], 'remembered in the lock');
  assert.ok(lock.seeded.includes('.worktreeinclude'));
  assert.ok(!Object.hasOwn(lock.generated, MODELS), 'not recorded as written');
  assert.ok(Object.hasOwn(JSON.parse(read(root, BASE_FILE)).parts, MODELS), "the record keeps the kit's text of it");
  commitAll(root);
  const again = await plan(kit, root, { home });
  assert.deepEqual(changed(again), [], 'the next plan writes nothing back');
  assert.match(again.notes.join('\n'), /docs\/agents\/rules\/models\.md: the project deleted it, so it stays deleted/, 'reported at every plan');
  // Remembered even when the lock names a kit version the clone lacks.
  reLock(root, (l) => (l.kit.commit = 'e'.repeat(40)));
  commitAll(root);
  assert.ok(!changed(await plan(kit, root, { home })).includes(MODELS));
});

test('C15: a file the kit no longer generates is removed when the project never edited it, kept and reported when it did', async () => {
  const kit = kitClone();
  const untouched = await prepared(kit);
  const edited = await prepared(kit);
  const reader = '.claude/skills/recover/read-codex-session.mjs';
  writeFileSync(file(edited, reader), `${read(edited, reader)}// the project's own fix\n`);
  commitAll(edited);
  kitCommit(kit, (k) => rmSync(file(k, reader)));
  const a = await compose(kit, untouched);
  assert.ok(!existsSync(file(untouched, reader)));
  assert.match(a.notes.join('\n'), /read-codex-session\.mjs: removed, since the kit no longer writes it/);
  const b = await compose(kit, edited);
  assert.match(read(edited, reader), /the project's own fix/, 'kept');
  assert.match(b.notes.join('\n'), /read-codex-session\.mjs: the kit no longer writes it, but the project edited it, so it stays/);
});

test("C16: a file the kit renamed, declared by the kit, moves to its new path with the project's edits", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  ownSay(root);
  commitAll(root);
  kitCommit(kit, (k) => {
    const compose = read(k, 'mechanism/lib/compose.mjs');
    writeFileSync(file(k, 'mechanism/lib/compose.mjs'), compose.replaceAll("at('models.md')", "at('model-guide.md')"));
    put(k, 'mechanism/renames.json', JSON.stringify({ renames: { [MODELS]: 'docs/agents/rules/model-guide.md' } }, null, 2) + '\n');
    kitQuality(k);
  });
  const p = await compose(kit, root);
  assert.deepEqual(p.conflicts, []);
  assert.ok(!existsSync(file(root, MODELS)));
  const moved = read(root, 'docs/agents/rules/model-guide.md');
  assert.match(moved, /Say it, then ask \(the project\)/);
  assert.match(moved, /at a high effort \(the kit\)/);
  assert.match(p.notes.join('\n'), /docs\/agents\/rules\/models\.md -> docs\/agents\/rules\/model-guide\.md: moved by the kit, with the project's edits/);
  assert.match(read(root, 'AGENTS.md'), /`docs\/agents\/rules\/model-guide\.md`/);
});

test("C17: when the kit's record lacks a part, the plan says so: a part the lock proves unedited takes the new text, one the kit left as it was keeps the project's, any other that differs is a conflict; a kit section takes the kit's text, its old patterns kept above it", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  ownSay(root);
  commitAll(root);
  // The record loses the block's part and the model guide's.
  reRecord(root, (parts) => {
    delete parts['AGENTS.md#block'];
    delete parts[MODELS];
  });
  commitAll(root);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  const p = await plan(kit, root, { home });
  assert.match(p.notes.join('\n'), /The kit's record of its last text \(\.harness\/base\.json\) lacks AGENTS\.md, docs\/agents\/rules\/models\.md: each part the lock proves the project never edited takes the new text; any other that differs from the new rendering is shown as a conflict, never overwritten\./);
  assert.deepEqual(p.conflicts.map((c) => c.path), [MODELS], 'the block, never edited, is no conflict');
  await apply(kit, root, p.id, { home });
  assert.match(read(root, 'AGENTS.md'), /with a worked example/, 'the unedited block takes the new text');
  const models = read(root, MODELS);
  assert.match(models, /<<<<<<< project\n- \*\*Say it, then ask \(the project\):\*\*[^\n]*\n=======\n- \*\*Say it, then ask:\*\*[^\n]*\n>>>>>>> kit/, "the project's lines kept in the conflict");
  assert.match(models, /<<<<<<< project\n- \*\*Quality first:\*\* the most capable model the agent offers, at a high effort, for/);
  assert.match(checkProject(root).join('\n'), /docs\/agents\/rules\/models\.md holds the markers of a conflict/);

  // A part whose new text is the one the lock recorded (the kit changed nothing there) keeps the
  // project's text, with no conflict.
  const steady = kitClone();
  const kept = await prepared(steady);
  ownSay(kept);
  commitAll(kept);
  reRecord(kept, (parts) => delete parts[MODELS]);
  commitAll(kept);
  kitCommit(steady, kitGuide);
  const q = await plan(steady, kept, { home });
  assert.deepEqual(q.conflicts, [], "the kit changed nothing in the model guide: the project's edit stands");
  assert.ok(!changed(q).includes(MODELS));
  // A kit section the record lacks takes the kit's text: a pattern of the old section the new one
  // lacks moves into the project's own lines above it; a "!" line it lacks is dropped; each named.
  edit(kept, '.gitignore', '.harness/run.json\n', '.harness/run.json\nsecrets/\n!keep.env\n');
  commitAll(kept, 'lines of its own inside the kit section');
  reRecord(kept, (parts) => delete parts['.gitignore#section']);
  commitAll(kept, 'the section lost from the record');
  const s = await plan(steady, kept, { home });
  assert.deepEqual([s.refusals, s.conflicts.filter((c) => c.path === '.gitignore')], [[], []]);
  const notes = s.notes.join('\n');
  assert.match(notes, /\.gitignore: the kit's record of its last text lacks its section there, so the section takes the kit's new text\./);
  assert.match(notes, /\.gitignore: secrets\/, in the old section and not in the new, moves into the project's own lines above it\./);
  assert.match(notes, /\.gitignore: !keep\.env, in the old section and not in the new, is dropped: a "!" line there would let back into git what the kit's section keeps out\./);
  await apply(steady, kept, s.id, { home });
  const ignore = read(kept, '.gitignore');
  assert.ok(ignore.indexOf('secrets/\n') < ignore.indexOf('# >>> agents-harness'), "the pattern now the project's own, above the section");
  assert.doesNotMatch(ignore, /^!keep\.env$/m);
  git(kept, 'check-ignore', '-q', 'secrets/x');
});

test("C18: a new project gets AGENTS.md holding the kit's block, and CLAUDE.md importing it only when absent; one that is not UTF-8 is named in a note, never refused", async () => {
  const kit = kitClone();
  const root = repo();
  const p = await plan(kit, root, { home, answers: ANSWERS });
  assert.ok(changed(p).includes('AGENTS.md') && changed(p).includes('CLAUDE.md'));
  await apply(kit, root, p.id, { home, answers: ANSWERS });
  assert.ok(read(root, 'AGENTS.md').startsWith(`# ${path.basename(root)}\n\n${BEGIN}\n`));
  assert.ok(read(root, 'AGENTS.md').endsWith(`${END}\n`));
  assert.equal(read(root, 'CLAUDE.md'), '@AGENTS.md\n');
  const own = "# Claude\n\nThe project's own notes for Claude Code.\n";
  const other = await prepared(kit, { files: { 'CLAUDE.md': own } });
  assert.equal(read(other, 'CLAUDE.md'), own, 'never changed');
  assert.match((await plan(kit, other, { home })).notes.join('\n'), /CLAUDE\.md does not import the rule book \(a line "@AGENTS\.md"\), and the kit never changes it/);
  // Saved as UTF-16 (PowerShell 5.1's ">" writes it so): read for a note only, never refused.
  const wide = repo();
  writeFileSync(file(wide, 'CLAUDE.md'), Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('@AGENTS.md\r\n', 'utf16le')]));
  put(wide, 'README.md', '# p\n');
  commitAll(wide, 'the project');
  const q = await plan(kit, wide, { home, answers: ANSWERS });
  assert.deepEqual(q.refusals, []);
  assert.ok(!changed(q).includes('CLAUDE.md'), 'never changed');
  assert.match(q.notes.join('\n'), /CLAUDE\.md is not UTF-8 text \(.*\): the kit cannot tell whether it imports the rule book, and Claude Code may not read it\. Save it as UTF-8, with a line "@AGENTS\.md"\./);
});

test("C19: an existing AGENTS.md without the kit's markers: the plan shows the block added at its end, written only on apply", async () => {
  const kit = kitClone();
  const root = repo();
  const mine = '# Mine\n\nMy rules, written long ago.\n';
  put(root, 'AGENTS.md', mine);
  commitAll(root);
  const p = await plan(kit, root, { home, answers: ANSWERS });
  assert.equal(read(root, 'AGENTS.md'), mine, 'the plan wrote nothing');
  const diff = /^diff --git a\/AGENTS\.md b\/AGENTS\.md\n[\s\S]*?(?=^diff --git |(?![\s\S]))/m.exec(p.diff)[0];
  assert.match(diff, /^@@ -1,3 \+1,\d+ @@\n # Mine\n \n My rules, written long ago\.\n\+\n\+<!-- harness:begin/m, "the project's three lines, then the block added after them");
  assert.doesNotMatch(diff.replace(/^--- a\/AGENTS\.md$/m, ''), /^-/m, "none of the project's lines removed");
  await apply(kit, root, p.id, { home, answers: ANSWERS });
  const after = read(root, 'AGENTS.md');
  assert.ok(after.startsWith(`${mine}\n${BEGIN}`));
  assert.deepEqual(checkProject(root).filter((x) => /AGENTS/.test(x)), []);
});

test('C20: a file at a path the kit generates that the kit did not write is never overwritten: JSON settings merge by key, any other is a conflict for his decision', async () => {
  const kit = kitClone();
  const settings = { permissions: { allow: ['Bash(npm test)'] }, hooks: { PreToolUse: [{ matcher: 'Write', hooks: [{ type: 'command', command: 'node fmt.mjs' }] }] } };
  const theirs = '# Our model notes\n\nWe use the small model for docs.\n';
  const root = repo();
  put(root, '.claude/settings.json', JSON.stringify(settings, null, 2) + '\n');
  put(root, MODELS, theirs);
  commitAll(root);
  const p = await plan(kit, root, { home, answers: ANSWERS });
  assert.match(p.conflicts.map((c) => c.text).join('\n'), /docs\/agents\/rules\/models\.md is the project's own, at a path the kit writes: where its text and the kit's differ, they are shown as a conflict, for his decision/);
  await apply(kit, root, p.id, { home, answers: ANSWERS });
  const merged = JSON.parse(read(root, '.claude/settings.json'));
  assert.deepEqual(merged.permissions, settings.permissions);
  assert.match(merged.hooks.PreToolUse[0].hooks[0].command, /\.harness\/guard\.mjs/, "the kit's entry first");
  assert.deepEqual(merged.hooks.PreToolUse[1], settings.hooks.PreToolUse[0], "the project's own entry kept");
  const models = read(root, MODELS);
  assert.match(models, /^<<<<<<< project\n# Our model notes\n/m, "the project's text kept, in the conflict");
  assert.match(models, /^We use the small model for docs\.\n=======\n/m);
  assert.match(models, /# Choosing a model and its effort/);
});

test("C21: the kit's section of .gitignore only adds patterns; it never re-includes a path the project's own lines ignore, nor any env file (.env, .env.*, *.env): the template it keeps open is a template's own name, read from the root; it ignores .context whatever it is", async () => {
  const kit = kitClone();
  const root = await prepared(kit, { files: { '.gitignore': 'node_modules/\n.env*\n.vscode/*\n' } });
  const ignore = read(root, '.gitignore');
  assert.ok(ignore.startsWith('node_modules/\n.env*\n.vscode/*\n'));
  assert.doesNotMatch(ignore, /^!\.env\.example$/m);
  assert.doesNotMatch(ignore, /^!\.vscode\//m);
  for (const p of ['.env.example', '.vscode/settings.json', '.vscode/launch.json', '.context/x.md', '.env.local']) git(root, 'check-ignore', '-q', p);
  // Without such lines of its own, the project keeps the template and an editor's shared settings open.
  const plain = await prepared(kit, { files: { '.gitignore': 'node_modules/\n' } });
  assert.match(read(plain, '.gitignore'), /^!\.env\.example$/m);
  for (const p of ['.env.example', '.vscode/settings.json']) assert.throws(() => git(plain, 'check-ignore', '-q', p));
  // The template it keeps open is a template's own name, never a pattern that would let every env
  // file in: refused by the answer command and by the plan alike.
  put(plain, '.env.local', 'SECRET=1\n');
  const glob = cli(kit, plain, 'answer', '.', 'envTemplate', '.env*');
  assert.equal(glob.status, 1);
  assert.match(glob.stderr, /The answers: envTemplate is not an env template's own name: it is the template's path, at the root or in a folder, its last part \.env\.example, \.env\.sample, \.env\.template, with no pattern character/);
  for (const bad of ['!.env.local', '.env.local', 'apps/.env.[a-z]*', ' .env.example'])
    await assert.rejects(plan(kit, plain, { home, answers: { ...ANSWERS, envTemplate: bad } }), /The answers: envTemplate is not an env template's own name/, bad);
  git(plain, 'check-ignore', '-q', '.env.local');
  // A template's own name, in a folder, is taken.
  const folderTemplate = cli(kit, plain, 'answer', '.', 'envTemplate', 'apps/web/.env.sample');
  assert.equal(folderTemplate.status, 0, folderTemplate.stderr);

  // It ignores env files named <name>.env too, and the private context whatever it is.
  for (const p of ['production.env', 'config/staging.env', '.env', '.env.local', '.context', '.context/handover.md']) git(plain, 'check-ignore', '-q', p);
  // A link named .context (a junction here) stays out of git, the link itself included.
  const linked = await prepared(kit);
  const elsewhere = folder('private-context');
  put(elsewhere, 'handover.md', '# private\n');
  rmSync(file(linked, '.context'), { recursive: true, force: true });
  link(elsewhere, file(linked, '.context'));
  git(linked, 'add', '-A');
  assert.equal(git(linked, 'diff', '--cached', '--name-only', '--', '.context'), '', 'nothing of it staged');
  assert.doesNotMatch(checkProject(linked).join('\n'), /\.context/);
  // Files of it git tracks (committed before the kit came) are named with the way out.
  const tracked = repo();
  put(tracked, '.context/rounds/notes.md', '# notes\n');
  commitAll(tracked, 'the project, its private context committed by mistake');
  await compose(kit, tracked, { answers: ANSWERS });
  assert.match(checkProject(tracked).join('\n'), /\.context holds files tracked by git: it is private and never committed\. Take them out of git \(git rm -r --cached \.context\), then commit\./);
  // A template in a folder is read from the root: its folder's template, and no other.
  const STACK = '# The stack\n\n## Needs\n\n- A site.\n\n## Options\n\n### Astro\n\nIts strengths, costs and sources.\n\n### Next.js\n\nIts strengths, costs and sources.\n\n## Choice\n\nAstro.\n';
  const web = await prepared(kit, {
    answers: { ...ANSWERS, packs: [{ id: 'astro', roots: ['apps/web'] }], stack: '.context/rounds/stack-decision.md', envTemplate: 'apps/web/.env.example' },
    files: { '.gitignore': '.context/\n', '.context/rounds/stack-decision.md': STACK, 'apps/web/package.json': '{}\n' },
  });
  put(web, 'apps/web/.env.example', 'API_URL=\n');
  put(web, 'apps/web/.env', 'API_URL=http://localhost\n');
  commitAll(web, 'the template');
  assert.ok(git(web, 'ls-files', 'apps/web/.env.example'), 'the template is committed');
  assert.doesNotMatch(checkProject(web).join('\n'), /\.env/);
});

test("C22: a project skill's one source is .agents/skills/<name>/, whoever leads; its Claude copy is never merged, links and other files are left out, a Claude-only skill is named; the kit's own skills keep a text per agent", async () => {
  const kit = kitClone();
  const skill = '---\nname: playtest\ndescription: Play a match through.\n---\n\n# playtest\n\nThe steps.\n';
  const lead = (name) => ({ ...ANSWERS, settings: { ...ANSWERS.settings, agents: { lead: name, workers: [] } } });
  const kitText = (dir, name) => readFileSync(path.join(KIT, ...dir.split('/'), name, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n');
  for (const answers of [lead('Claude Code'), lead('Codex')]) {
    const root = await prepared(kit, { answers, files: { '.agents/skills/playtest/SKILL.md': skill, '.agents/skills/playtest/run.mjs': 'export const run = () => 1;\n' } });
    for (const rel of ['SKILL.md', 'run.mjs']) assert.equal(read(root, `.claude/skills/playtest/${rel}`), read(root, `.agents/skills/playtest/${rel}`), rel);
    // The kit's own skills: each agent's folder its own text, recover's readers Claude Code's alone.
    for (const name of ['set-handover', 'get-handover', 'harness-review', 'recover']) {
      assert.equal(read(root, `.claude/skills/${name}/SKILL.md`), kitText('.claude/skills', name), name);
      assert.equal(read(root, `.agents/skills/${name}/SKILL.md`), kitText('.agents/skills', name), name);
    }
    assert.ok(existsSync(file(root, '.claude/skills/recover/read-session.mjs')) && !existsSync(file(root, '.agents/skills/recover/read-session.mjs')));
    // The source changes: the copy follows.
    writeFileSync(file(root, '.agents/skills/playtest/SKILL.md'), skill.replace('The steps.', 'The steps, revised.'));
    commitAll(root);
    const p = await compose(kit, root);
    assert.deepEqual(changed(p), ['.claude/skills/playtest/SKILL.md', BASE_FILE, '.harness/lock.json']);
    assert.equal(read(root, '.claude/skills/playtest/SKILL.md'), read(root, '.agents/skills/playtest/SKILL.md'));
  }
  // The check reads the agents the answers name: both, here.
  const both = { ...ANSWERS, settings: { ...ANSWERS.settings, agents: { lead: 'Claude Code', workers: ['Codex'] } } };
  const root = await prepared(kit, { answers: both, files: { '.agents/skills/playtest/SKILL.md': skill, '.claude/skills/deploy/SKILL.md': '---\nname: deploy\ndescription: Deploy.\n---\n\n# deploy\n' } });
  // An edit made in the copy is refused by name, to be made in the source.
  edit(root, '.claude/skills/playtest/SKILL.md', 'The steps.', 'The steps, as Claude Code runs them.');
  commitAll(root);
  const refused = await plan(kit, root, { home });
  assert.match(refused.refusals.join('\n'), /\.claude\/skills\/playtest\/SKILL\.md, Claude Code's copy of a project skill, differs from its source and from what the kit last wrote there: the copy is never merged\. Make the edit in its source, \.agents\/skills\/playtest\/SKILL\.md/);
  // The check refuses a copy that differs from its source.
  put(root, 'docs/agents/tools.md', '| Tool | Kind | Agents | For | Source | Version | Checked |\n| --- | --- | --- | --- | --- | --- | --- |\n| playtest | skill | all | playing | this project | 1 | 2026-11-17 |\n| deploy | skill | all | deploying | this project | 1 | 2026-11-17 |\n');
  git(root, 'add', 'docs/agents/tools.md');
  assert.match(checkProject(root).join('\n'), /Claude Code's copy in \.claude\/skills\/playtest\/ is missing or differs from its source/);
  // The edit moved to the source: the copy matches, nothing to merge.
  edit(root, '.agents/skills/playtest/SKILL.md', 'The steps.', 'The steps, as Claude Code runs them.');
  // A skill only in Claude Code's folder is named; a link and a file that is not text are left out.
  const outside = folder('shared-assets');
  put(outside, 'notes.md', '# shared\n');
  link(outside, file(root, '.agents/skills/playtest/assets'));
  writeFileSync(file(root, '.agents/skills/playtest/logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2]));
  commitAll(root);
  const p = await plan(kit, root, { home });
  assert.deepEqual(p.refusals, []);
  const notes = p.notes.join('\n');
  assert.match(notes, /\.claude\/skills\/deploy\/ is a skill with no source in \.agents\/skills\/deploy\/: move it there/);
  assert.match(notes, /\.agents\/skills\/playtest\/assets is a link: the kit never follows one .* so it is left out of the copy/);
  assert.match(notes, /\.agents\/skills\/playtest\/logo\.png is not text: .* left out of the copy/);
  assert.ok(!p.changes.some((c) => /\.claude\/skills\/playtest\/(assets|logo)/.test(c.path)), 'neither is copied');
  // A file whose name holds "#" is left out too (the kit's record names a part of a file by it),
  // and a skill folder that is a link is named; the apply and the next plan stand.
  writeFileSync(file(root, '.agents/skills/playtest/notes#json'), 'plain notes\n');
  link(outside, file(root, '.agents/skills/shared'));
  commitAll(root);
  const q = await plan(kit, root, { home });
  assert.deepEqual(q.refusals, []);
  assert.match(q.notes.join('\n'), /\.agents\/skills\/playtest\/notes#json: its name holds "#", .* so it is left out of the copy/);
  assert.match(q.notes.join('\n'), /\.agents\/skills\/shared is a link: the kit never follows one .* so no copy of it is written/);
  assert.ok(!q.changes.some((c) => c.path.includes('#') || c.path.startsWith('.claude/skills/shared')));
  await apply(kit, root, q.id, { home });
  commitAll(root);
  assert.deepEqual((await plan(kit, root, { home })).refusals, []);
  // The kit's own rendering never names a path holding "#".
  const marked = kitClone();
  kitCommit(marked, (k) => put(k, '.claude/skills/set-handover/notes#json', 'x\n'));
  await assert.rejects(plan(marked, root, { home }), /The kit would write "\.claude\/skills\/set-handover\/notes#json", whose name holds "#"/);

  // One rule, which the check shares. The copy holds only the files git tracks in the source: a file
  // git does not track is never read, never copied; a draft not added yet is named, a secret the
  // project's rules ignore is left out without a word (private by those rules); a tracked file the
  // repository's own rules would ignore at the copy is left out; a machine's own excludes never
  // decide; two names one letter case apart are left out, named.
  const TOOLS = '| Tool | Kind | Agents | For | Source | Version | Checked |\n| --- | --- | --- | --- | --- | --- | --- |\n| deploy | skill | all | deploying | this project | 1 | 2026-11-18 |\n';
  const shared = await prepared(kit, {
    files: {
      '.gitignore': '# the deploy skill keeps its credentials local, and one note out of its copies\n.agents/skills/deploy/credentials.json\n.claude/skills/deploy/local.md\n',
      '.agents/skills/deploy/SKILL.md': '---\nname: deploy\ndescription: Deploys.\n---\n\n# deploy\n\nStep one.\n',
      '.agents/skills/deploy/notes#1.md': '# Notes\n',
      '.agents/skills/deploy/local.md': '# Local\n',
      '.agents/skills/deploy/notes.local.md': '# Notes, kept\n',
      'docs/agents/tools.md': TOOLS,
    },
  });
  assert.ok(!existsSync(file(shared, '.claude/skills/deploy/notes#1.md')));
  assert.ok(existsSync(file(shared, '.claude/skills/deploy/notes.local.md')));
  assert.deepEqual(checkProject(shared), [], "the check leaves out what the kit's copy leaves out");
  const dir = file(shared, '.agents/skills/deploy');
  writeFileSync(path.join(dir, 'credentials.json'), '{ "token": "s3cr3t-value" }\n');
  writeFileSync(path.join(dir, 'draft.md'), '# Not added yet\n');
  // This machine's own excludes hold *.local.md: they decide nothing (the same on every machine).
  writeFileSync(file(shared, '.git/info/exclude'), '*.local.md\n');
  // Two names one letter case apart, in git's index (as a Linux machine commits them).
  for (const name of ['Guide.md', 'guide.md']) {
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: shared, input: `# ${name}\n`, encoding: 'utf8' }).trim();
    git(shared, 'update-index', '--add', '--cacheinfo', `100644,${blob},.agents/skills/deploy/${name}`);
  }
  const odd = await plan(kit, shared, { home });
  assert.deepEqual(odd.refusals, [], 'never a refusal, never a throw');
  const oddNotes = odd.notes.join('\n');
  assert.match(oddNotes, /\.agents\/skills\/deploy\/draft\.md is not tracked by git, so it is not copied: add it to git to have it copied\./);
  assert.doesNotMatch(oddNotes, /credentials\.json/, 'a file the rules ignore is private by them: left out, never named');
  assert.doesNotMatch(formatPlan(odd), /s3cr3t-value/, 'a file git does not track is never read, never printed');
  assert.ok(!JSON.stringify(odd).includes('s3cr3t-value'), 'nor held in the plan');
  assert.match(oddNotes, /\.claude\/skills\/deploy\/local\.md would be ignored by the repository's own rules \(\.gitignore:3: \.claude\/skills\/deploy\/local\.md\), so it would never reach the project's commits, its clones or its worktrees: it is left out of the copy/);
  assert.match(oddNotes, /\.agents\/skills\/deploy\/Guide\.md and \.agents\/skills\/deploy\/guide\.md differ only in letter case, which Windows and macOS hold as one file: neither is copied/);
  assert.doesNotMatch(oddNotes, /the kit needs a fix/);
  assert.ok(!odd.changes.some((c) => c.path.startsWith('.claude/skills/deploy/')), 'the copy as it was');
  assert.deepEqual(checkProject(shared).filter((p) => /deploy/.test(p)), [], 'and the check agrees');
  // A skill's own .gitignore travels with its copy, and a file it ignores is never copied: the next
  // plan is empty (steady), and a clone checks clean.
  writeFileSync(file(shared, '.git/info/exclude'), '');
  git(shared, 'rm', '-q', '--cached', '.agents/skills/deploy/Guide.md', '.agents/skills/deploy/guide.md');
  put(shared, '.agents/skills/deploy/.gitignore', 'scratch.md\n');
  put(shared, '.agents/skills/deploy/scratch.md', 'private scratch\n');
  commitAll(shared, 'the skill keeps its scratch out of git');
  await compose(kit, shared);
  commitAll(shared, 'the copy');
  assert.ok(existsSync(file(shared, '.claude/skills/deploy/.gitignore')) && !existsSync(file(shared, '.claude/skills/deploy/scratch.md')));
  assert.deepEqual(changed(await plan(kit, shared, { home })), [], 'steady');
  const clone = path.join(base, `clone-${++made}`);
  git(base, 'clone', '-q', shared, clone);
  assert.deepEqual(checkProject(clone).filter((p) => /deploy/.test(p)), [], 'a clone checks clean');
  // With no agents named, the check compares the copies for the kit's default agents: a source
  // edited, the copy left stale, is named.
  edit(shared, '.agents/skills/deploy/SKILL.md', 'Step one.', 'Step one, then two.');
  assert.match(checkProject(shared).join('\n'), /Claude Code's copy in \.claude\/skills\/deploy\/ is missing or differs from its source/);
});

test("C23: an answer changed through the kit's command and applied re-renders the project, without preparing again; the command writes whole, never through a link", async (t) => {
  const kit = kitClone();
  const root = await prepared(kit);
  assert.doesNotMatch(read(root, 'AGENTS.md'), /Dev servers:/);
  const r = cli(kit, root, 'answer', '.', 'settings.ports', '{"web":5173}');
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /settings\.ports: not set -> \{"web":5173\}, in \.harness\/answers\.json/);
  assert.deepEqual(JSON.parse(read(root, '.harness/answers.json')).settings.ports, { web: 5173 });
  assert.equal(cli(kit, root, 'answer', '.', 'settings.ports.web').stdout.trim(), 'settings.ports.web: 5173');
  const bad = cli(kit, root, 'answer', '.', 'settings.ports', '{"web":80}');
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /ports\.web must be a whole number from 1024 to 65535/, 'checked like the whole');
  commitAll(root);
  const p = await compose(kit, root);
  assert.deepEqual(changed(p), [BASE_FILE, '.harness/lock.json', 'AGENTS.md']);
  assert.match(read(root, 'AGENTS.md'), /Dev servers: web on port 5173/);
  assert.deepEqual(readLock(root).inputs.settings.ports, { web: 5173 });
  commitAll(root);
  assert.deepEqual(changed(await plan(kit, root, { home })), []);

  // The command writes the answers file whole, as every write is made: a hard link there is broken.
  const outside = folder('shared-answers');
  const shared = path.join(outside, 'answers.json');
  writeFileSync(shared, read(root, '.harness/answers.json'));
  rmSync(file(root, '.harness/answers.json'));
  linkSync(shared, file(root, '.harness/answers.json'));
  const before = readFileSync(shared, 'utf8');
  const linkedSet = cli(kit, root, 'answer', '.', 'settings.digits', 'native');
  assert.equal(linkedSet.status, 0, linkedSet.stderr);
  assert.equal(readFileSync(shared, 'utf8'), before, 'the file outside the project is as it was');
  assert.match(read(root, '.harness/answers.json'), /"digits": "native"/);
  // A junction at .harness: refused by name, before anything behind it is read.
  const elsewhere = folder('harness-elsewhere');
  cpSync(file(root, '.harness'), elsewhere, { recursive: true });
  writeFileSync(path.join(elsewhere, 'answers.json'), '{ "settings": { "constraints": ["SECRET_TOKEN=planted-fake-value-456"] } }\n');
  rmSync(file(root, '.harness'), { recursive: true, force: true });
  link(elsewhere, file(root, '.harness'));
  const behind = readFileSync(path.join(elsewhere, 'answers.json'), 'utf8');
  for (const args of [['answer', '.'], ['answer', '.', 'settings.digits', 'latin']]) {
    const r = cli(kit, root, ...args);
    assert.equal(r.status, 1, args.join(' '));
    assert.match(r.stderr, /Nothing was read or written:\n- \.harness\/answers\.json lies under \.harness, a link/);
    assert.doesNotMatch(r.stdout + r.stderr, /planted-fake-value-456/, 'nothing behind it is read');
  }
  assert.equal(readFileSync(path.join(elsewhere, 'answers.json'), 'utf8'), behind);
  // A file link at the answers file, where this system makes one.
  await t.test('a file link at the answers file is refused, and nothing is written through it', async (st) => {
    const kitAgain = kitClone();
    const linked = await prepared(kitAgain);
    const away = folder('linked-answers');
    const target = path.join(away, 'answers.json');
    writeFileSync(target, read(linked, '.harness/answers.json'));
    rmSync(file(linked, '.harness/answers.json'));
    try {
      symlinkSync(target, file(linked, '.harness/answers.json'), 'file');
    } catch (error) {
      return st.skip(`this system makes no file link here (${error.code})`);
    }
    const kept = readFileSync(target, 'utf8');
    const r = cli(kitAgain, linked, 'answer', '.', 'settings.digits', 'native');
    assert.equal(r.status, 1);
    assert.match(r.stderr, /\.harness\/answers\.json lies under \.harness\/answers\.json, a link/);
    assert.equal(readFileSync(target, 'utf8'), kept);
  });
});

test("C24: the lock records the kit's commit, tag and channel; a path leaving the project or holding a control character, and a lock or record that is not JSON, are refused before anything is written; a git merge's markers name the way out", async () => {
  const kit = kitClone();
  git(kit, 'config', 'harness.channel', 'release');
  const root = await prepared(kit, { fresh: true });
  const lock = readLock(root);
  assert.deepEqual({ commit: lock.kit.commit, version: lock.kit.version, channel: lock.kit.channel }, { commit: git(kit, 'rev-parse', 'HEAD'), version: 'v1.0.0', channel: 'release' });
  const original = { lock: read(root, '.harness/lock.json'), answers: read(root, '.harness/answers.json') };
  const refused = async (change, message) => {
    change();
    commitAll(root, 'planted');
    const before = snapshot(root);
    await assert.rejects(plan(kit, root, { home }), message);
    assert.deepEqual(snapshot(root), before, 'nothing written');
    writeFileSync(file(root, '.harness/lock.json'), original.lock);
    writeFileSync(file(root, '.harness/answers.json'), original.answers);
    commitAll(root, 'back');
  };
  await refused(() => reLock(root, (l) => (l.generated['../outside.md'] = 'sha256:0')), /\.harness\/lock\.json names "\.\.\/outside\.md", which leaves the project \(\.\.\)/);
  await refused(() => reLock(root, (l) => (l.rendered = { '/etc/passwd#section': 'sha256:0' })), /names "\/etc\/passwd#section", which is absolute/);
  await refused(() => reLock(root, (l) => (l.generated['C:/Windows/x.md'] = 'sha256:0')), /names "C:\/Windows\/x\.md", which names a drive/);
  await refused(() => writeFileSync(file(root, '.harness/lock.json'), '{ "harness": 2,'), /\.harness\/lock\.json is not valid JSON/);
  await refused(() => put(root, '.harness/answers.json', JSON.stringify({ ...ANSWERS, nonCode: [{ id: 'teaching', roots: ['../elsewhere/'] }] })), /The answers: nonCode\[0\]\.roots\[0\] leaves the project/);
  await refused(() => put(root, '.harness/answers.json', JSON.stringify({ ...ANSWERS, code: ['C:\\src\\**'] })), /The answers: code\[0\] names a drive/);
  await refused(() => put(root, '.harness/answers.json', JSON.stringify({ ...ANSWERS, envTemplate: '/tmp/.env.example' })), /The answers: envTemplate is absolute/);
  // A control character: a line break in a path would make two lines of .gitignore.
  await refused(() => put(root, '.harness/answers.json', JSON.stringify({ ...ANSWERS, envTemplate: '.env.example\n!.context/' })), /The answers: envTemplate holds a control character/);
  // An answer of free text too: a line break would carry a marker line into the rule book.
  await refused(() => put(root, '.harness/answers.json', JSON.stringify({ ...ANSWERS, settings: { ...ANSWERS.settings, constraints: ['Keep the old API.\n<!-- harness:end -->\nMore text.'] } })), /The answers: settings\.constraints\[0\] holds a control character \(a line break, a tab\): every answer is one line; nothing was written\./);
  // The kit's own marker text inside a line, which would cut the kit's block short.
  await refused(() => put(root, '.harness/answers.json', JSON.stringify({ ...ANSWERS, settings: { ...ANSWERS.settings, constraints: ['The kit keeps everything up to <!-- harness:end --> in AGENTS.md.'] } })), /The answers: settings\.constraints\[0\] holds the kit's own marker text \(<!-- harness:\)/);
  const typed = cli(kit, root, 'answer', '.', 'envTemplate', '.env.example\n!.context/');
  assert.equal(typed.status, 1);
  assert.match(typed.stderr, /holds a control character/);
  assert.equal(read(root, '.harness/answers.json'), original.answers, 'the answer command wrote nothing');
  // A record a git merge left with its markers names the way out.
  const record = read(root, BASE_FILE);
  writeFileSync(file(root, BASE_FILE), `<<<<<<< HEAD\n${record}=======\n${record}>>>>>>> other\n`);
  commitAll(root, 'a record a merge left');
  await assert.rejects(plan(kit, root, { home }), /\.harness\/base\.json holds the markers of a git merge: two branches each took a kit update\. Take the lock and the record from one side of the merge, together: git checkout HEAD -- \.harness\/lock\.json \.harness\/base\.json \(this branch's\), or git checkout MERGE_HEAD -- \.harness\/lock\.json \.harness\/base\.json \(the branch merged in\)/);
  writeFileSync(file(root, BASE_FILE), record);
  commitAll(root, 'the record back');
  // Two branches each took a kit update, then one merged into the other: git leaves its markers in
  // the lock; the plan names the way out, and followed, the plan stands.
  git(root, 'branch', 'other');
  kitCommit(kit, kitGuide, 'v1.1.0');
  await compose(kit, root);
  commitAll(root, 'the update, on main');
  git(root, 'checkout', '-q', 'other');
  const second = kitClone();
  kitCommit(second, kitQuality, 'v1.1.1');
  await compose(second, root);
  commitAll(root, 'the update, on another branch');
  git(root, 'checkout', '-q', 'main');
  assert.notEqual(spawnSync('git', ['merge', '--no-edit', 'other'], { cwd: root }).status, 0, 'the merge stops on the lock');
  await assert.rejects(plan(kit, root, { home }), /\.harness\/lock\.json holds the markers of a git merge/);
  git(root, 'checkout', 'HEAD', '--', '.harness/lock.json', BASE_FILE);
  commitAll(root, 'merged, the lock and the record from main');
  const merged = await plan(kit, root, { home });
  assert.deepEqual([merged.refusals, merged.conflicts], [[], []]);
  await apply(kit, root, merged.id, { home });
  assert.match(read(root, MODELS), /at a high effort \(the kit\)/, "the other branch's kit text, kept as the project's edit");
  assert.match(read(root, 'AGENTS.md'), /with a worked example/);
});

test('C25: AGENTS.md is measured as stored for every chain from the root to a folder, refused past a margin under 32,768 bytes; AGENTS.override.md is flagged', async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  const block = Buffer.byteLength(read(root, 'AGENTS.md'));
  const limit = SIZE_LIMIT - SIZE_MARGIN;
  // A nested rule book: the chain root + docs/ passes the limit though each file alone does not.
  put(root, 'docs/AGENTS.md', `# Docs\n\n${'- A rule for the docs.\n'.repeat(Math.ceil((limit - block + 200) / 22))}`);
  commitAll(root);
  kitCommit(kit, kitGuide);
  let p = await plan(kit, root, { home });
  assert.match(p.refusals.join('\n'), /The rule book Codex reads in docs\/ \(AGENTS\.md \+ docs\/AGENTS\.md\) would be \d+ bytes as stored, past 31744/);
  await assert.rejects(apply(kit, root, p.id, { home }), /Nothing was written/);
  git(root, 'rm', '-q', 'docs/AGENTS.md');
  commitAll(root);
  // CRLF counts: a rule book under the limit with LF and over it as stored with CRLF.
  const text = read(root, 'AGENTS.md');
  const lines = text.split('\n').length - 1;
  const pad = limit - Buffer.byteLength(text) - lines - 40;
  const own = `${'- '.padEnd(60, 'x')}\n`.repeat(Math.floor(pad / 61));
  const grown = text.replace(`${END}\n`, `${END}\n${own}`);
  assert.ok(Buffer.byteLength(grown) < limit && Buffer.byteLength(grown) + grown.split('\n').length - 1 > limit, 'under the limit with LF only');
  writeFileSync(file(root, 'AGENTS.md'), grown.replaceAll('\n', '\r\n'));
  commitAll(root);
  p = await plan(kit, root, { home });
  assert.match(p.refusals.join('\n'), /The rule book Codex reads in the root \(AGENTS\.md\) would be \d+ bytes as stored, past 31744 \(Codex's 32768 less a margin of 1024\)/);
  writeFileSync(file(root, 'AGENTS.md'), text);
  commitAll(root);
  // An override is flagged, and does not stop the plan.
  put(root, 'sub/AGENTS.override.md', '# Override\n');
  commitAll(root);
  p = await plan(kit, root, { home });
  assert.deepEqual(p.refusals, []);
  assert.match(p.notes.join('\n'), /sub\/AGENTS\.override\.md: Codex reads it in place of the AGENTS\.md beside it/);
  assert.equal(p.size, Buffer.byteLength(read(root, 'AGENTS.md')) + ', with a worked example,'.length);
});

test("C26: applying a second time changes nothing: the plan is empty, also after the kit's setup wrote its part of the lock", async () => {
  const kit = kitClone();
  const root = await prepared(kit, { files: { '.gitignore': 'node_modules/\n', '.claude/settings.json': '{\n\t"model": "opus"\n}\n' } });
  const before = snapshot(root);
  const p = await plan(kit, root, { home });
  assert.deepEqual(p.changes, []);
  assert.match(formatPlan(p), new RegExp(`plan ${p.id}: nothing to change; the project holds what the kit writes\\.$`));
  await apply(kit, root, p.id, { home });
  assert.deepEqual(snapshot(root), before);
  // The setup writes its part of the lock through the plan's own writer, in the file's own form.
  writeFileSync(file(root, '.harness/lock.json'), read(root, '.harness/lock.json').replace(/\n/g, '\r\n'));
  commitAll(root, 'a lock with CRLF line endings');
  assert.deepEqual(changed(await plan(kit, root, { home })), []);
  const setup = setupCli(kit, root);
  assert.equal(setup.status, 0, setup.stderr);
  assert.ok(readLock(root).setup, 'the setup recorded its wires');
  assert.match(read(root, '.harness/lock.json'), /\r\n/);
  assert.doesNotMatch(read(root, '.harness/lock.json'), /[^\r]\n/, 'its line endings kept');
  commitAll(root, 'the setup');
  assert.deepEqual(changed(await plan(kit, root, { home })), []);
});

test("C27: only committed kit content reaches a project: changed tracked files refused outside the kit's proofs, untracked files neither block nor reach it, a clone missing an object refused by name", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  kitGuide(kit);
  const before = snapshot(root);
  await assert.rejects(plan(kit, root, { home }), /The kit's clone holds uncommitted changes to its tracked files: only committed kit content reaches a project/);
  const r = cli(kit, root, 'plan', '.');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /uncommitted changes/);
  assert.deepEqual(snapshot(root), before);
  // The kit's own proofs render its working tree, and the lock says so.
  await compose(kit, root, { allowDirty: true });
  assert.match(read(root, 'AGENTS.md'), /with a worked example/);
  assert.equal(readLock(root).kit.dirty, true);
  // A file the system wrote in the clone, untracked: it neither blocks nor reaches the project.
  const clean = kitClone();
  const other = await prepared(clean);
  put(clean, '.DS_Store', 'binary');
  put(clean, 'rules/notes-in-progress.md', '# Not committed\n');
  const p = await plan(clean, other, { home });
  assert.deepEqual(p.refusals, []);
  assert.ok(!p.changes.some((c) => /notes-in-progress|DS_Store/.test(c.path)));
  // A clone missing an object of the commit it renders.
  kitCommit(clean, kitQuality);
  const oid = git(clean, 'rev-parse', 'HEAD:rules/models.md');
  rmSync(path.join(clean, '.git', 'objects', oid.slice(0, 2), oid.slice(2)), { force: true });
  await assert.rejects(plan(clean, other, { home }), /The kit's clone lacks rules\/models\.md of commit [0-9a-f]{40} \(object [0-9a-f]{40} is missing\): it is damaged or partial; refresh it, or clone the kit again\. Nothing was written\./);
});

test('C28: an apply stopped half way leaves the project so that the next plan and apply finish it, losing nothing', async (t) => {
  const kit = kitClone();
  const twin = await prepared(kit);
  const root = await prepared(kit);
  for (const r of [root, twin]) {
    ownSay(r);
    commitAll(r);
  }
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  const undo = jam(root, MODELS);
  if (!undo) return t.skip(UNJAMMABLE);
  try {
    const p = await plan(kit, root, { home });
    await assert.rejects(apply(kit, root, p.id, { home }), /The apply stopped at docs\/agents\/rules\/models\.md \(E[A-Z]+\)\. Nothing is lost: .* plan and apply again: they finish it/);
    assert.match(read(root, 'AGENTS.md'), /with a worked example/, 'what it wrote holds the merge');
    assert.match(read(root, MODELS), /Say it, then ask \(the project\)/, "the project's file as it was");
    assert.equal(readLock(root).kit.commit, readLock(twin).kit.commit, 'the lock still names the previous version');
  } finally {
    undo();
  }
  const resumed = await plan(kit, root, { home });
  assert.match(resumed.notes.join('\n'), /An apply stopped half way \(plan [0-9a-f]{16}\): 1 change\(s\) written, 3 still to write/);
  await apply(kit, root, resumed.id, { home });
  await compose(kit, twin);
  // Each project names its own folder in AGENTS.md's title; below it, the two are the same.
  const body = (r, rel) => (rel === 'AGENTS.md' ? read(r, rel).slice(read(r, rel).indexOf(BEGIN)) : read(r, rel));
  for (const rel of Object.keys(snapshot(twin).files)) assert.equal(body(root, rel), body(twin, rel), rel);
  assert.deepEqual(Object.keys(snapshot(root).files).sort(), Object.keys(snapshot(twin).files).sort());
  assert.ok(!snapshot(root).journal, 'the journal is gone');
  commitAll(root);
  assert.deepEqual(changed(await plan(kit, root, { home })), []);
});

test('C29: the base of the merge is the kit\'s own text recorded in the project: a change outside the kit adds no conflict, and an update needs no older kit version', async () => {
  // His own profile changes between two updates, with the project's edit in the block and the kit's elsewhere.
  const kit = kitClone();
  const profile = path.join(home, '.harness', 'profile.md');
  mkdirSync(path.dirname(profile), { recursive: true });
  const text = read(kit, 'rules/working-with-the-developer.md');
  writeFileSync(profile, text);
  try {
    const root = await prepared(kit, { answers: { ...ANSWERS, profile: 'own' } });
    assert.ok(Object.hasOwn(JSON.parse(read(root, BASE_FILE)).parts, 'AGENTS.md#block'), 'the record holds the block');
    edit(root, 'AGENTS.md', GUESS, GUESS.replace('Never guess', 'Never guess (the project)'));
    commitAll(root);
    kitCommit(kit, kitGuide);
    writeFileSync(profile, text.replace('Deliver in the chat;', 'Deliver in the chat, always;'));
    const p = await compose(kit, root);
    assert.deepEqual(p.conflicts, []);
    const agents = read(root, 'AGENTS.md');
    for (const want of [/Never guess \(the project\)/, /with a worked example/, /Deliver in the chat, always;/]) assert.match(agents, want);
  } finally {
    rmSync(path.dirname(profile), { recursive: true, force: true });
  }
  // A kit clone that never held the version the project holds: the project's edits merge all the same.
  const root = await prepared(kitClone());
  ownSay(root);
  commitAll(root);
  const elsewhere = otherHistory(kitQuality, 1);
  const q = await compose(elsewhere, root);
  assert.deepEqual(q.conflicts, []);
  assert.match(q.notes.join('\n'), /The kit's clone lacks the version this project holds \(v1\.0\.0 \([0-9a-f]{7}\)\); its own \([0-9a-f]{7}\) is newer, so the plan goes on/);
  assert.match(read(root, MODELS), /Say it, then ask \(the project\)/);
  assert.match(read(root, MODELS), /at a high effort \(the kit\)/);
});

test('C30: the composer never writes, moves or deletes through a link: a path under one is refused by name, also when an apply resumes, before anything behind it is read, and nothing outside is touched', async (t) => {
  const kit = kitClone();
  const outside = folder('shared-claude-config');
  // A fake secret stands for what lies outside: nothing of it is read, so none of it is shown.
  const SECRET = 'planted-fake-value-321';
  put(outside, 'settings.json', JSON.stringify({ model: 'opus', env: { SECRET_TOKEN: SECRET } }, null, 2) + '\n');
  const root = repo();
  put(root, '.gitignore', '.claude\n');
  put(root, 'README.md', '# p\n');
  link(outside, file(root, '.claude'));
  commitAll(root);
  const listing = () => readdirSync(outside).map((n) => [n, readFileSync(path.join(outside, n), 'utf8')]);
  const before = listing();
  const p = await plan(kit, root, { home, answers: ANSWERS });
  assert.match(p.refusals.join('\n'), /\.claude\/settings\.json lies under \.claude, a link: the composer never writes, moves or deletes through a link/);
  await assert.rejects(apply(kit, root, p.id, { home, answers: ANSWERS }), /Nothing was written/);
  assert.deepEqual(listing(), before, 'the folder outside is as it was');
  assert.ok(!existsSync(file(root, 'AGENTS.md')));
  assert.ok(p.blocked && !JSON.stringify(p).includes(SECRET), 'a plan a link stops holds its refusals alone');
  // The same in a prepared project, through the command line, with the lock or a file the kit
  // writes behind the link: the plan reads none of it, and prints only what stops it.
  for (const [at, name] of [['.harness', 'guard.mjs'], ['docs/agents/rules', 'models.md']]) {
    const linked = await prepared(kit);
    const away = folder('linked-elsewhere');
    cpSync(file(linked, at), away, { recursive: true });
    writeFileSync(path.join(away, name), `SECRET_TOKEN=${SECRET}\n`);
    rmSync(file(linked, at), { recursive: true, force: true });
    link(away, file(linked, at));
    put(linked, '.gitignore', `${read(linked, '.gitignore')}\n${at}\n`);
    commitAll(linked, `${at} linked`);
    const q = await plan(kit, linked, { home });
    assert.ok(q.blocked, at);
    assert.ok(q.refusals.some((r) => r.includes(`lies under ${at}, a link`)), at);
    assert.deepEqual([q.changes, q.conflicts, q.notes, q.diff], [[], [], [], ''], 'no change, conflict, note or diff');
    assert.ok(!JSON.stringify(q).includes(SECRET), `nothing behind ${at} is in the plan`);
    const r = cli(kit, linked, 'plan', '.');
    assert.equal(r.status, 1, at);
    assert.match(r.stdout, /^What stops it \(nothing can be applied until each is resolved\):\n- /);
    assert.ok(!(r.stdout + r.stderr).includes(SECRET), `nothing behind ${at} is printed`);
    await assert.rejects(apply(kit, linked, q.id, { home }), /Nothing was written/);
    assert.equal(readFileSync(path.join(away, name), 'utf8'), `SECRET_TOKEN=${SECRET}\n`, 'the folder outside is as it was');
  }
  // A project's own pack is read whole: a link in it is refused before a byte behind it is read.
  const STACK = '# The stack\n\n## Needs\n\n- A server.\n\n## Options\n\n### Node\n\nIts strengths, costs and sources.\n\n### Deno\n\nIts strengths, costs and sources.\n\n## Choice\n\nNode.\n';
  const PACK = '# Mine pack\n\n> The short block.\n\n- **One rule;** kept short.\n';
  const own = await prepared(kit, {
    answers: { ...ANSWERS, packs: [{ id: 'mine', local: true }], stack: '.context/rounds/stack-decision.md' },
    files: { '.gitignore': '.context/\n', '.context/rounds/stack-decision.md': STACK, 'docs/agents/packs/mine/pack.md': PACK },
  });
  assert.match(read(own, 'AGENTS.md'), /One rule;\*\* kept short\./);
  const packAway = folder('pack-elsewhere');
  writeFileSync(path.join(packAway, 'pack.md'), PACK.replace('kept short.', `kept short. SECRET_TOKEN=${SECRET}`));
  rmSync(file(own, 'docs/agents/packs/mine'), { recursive: true, force: true });
  link(packAway, file(own, 'docs/agents/packs/mine'));
  put(own, '.gitignore', `${read(own, '.gitignore')}\ndocs/agents/packs/mine\n`);
  commitAll(own, 'the pack linked');
  const o = await plan(kit, own, { home });
  assert.ok(o.blocked);
  assert.match(o.refusals.join('\n'), /docs\/agents\/packs\/mine lies under docs\/agents\/packs\/mine, a link/);
  assert.ok(!JSON.stringify(o).includes(SECRET), 'nothing of the pack behind the link is in the plan');
  // The commands that only read the project stop the same way: the review checklist, the agents.
  for (const args of [['review', '.'], ['agents', '.']]) {
    const r = cli(kit, own, ...args);
    if (args[0] === 'review') assert.equal(r.status, 1, `${args[0]}: ${r.stdout}${r.stderr}`);
    assert.ok(!(r.stdout + r.stderr).includes(SECRET), `${args[0]} prints nothing behind the link`);
  }
  assert.match(cli(kit, own, 'review', '.').stderr, /^Nothing was read:\n- docs\/agents\/packs\/mine lies under docs\/agents\/packs\/mine, a link/);
  // The answer command checks the answers against what it reads of the project, its own packs and
  // the stack record, never through a link: a pack behind one, in a form its reader would refuse
  // quoting the line it stops at, is never read.
  writeFileSync(path.join(packAway, 'pack.md'), `---\nSECRET_TOKEN=${SECRET}\n---\n\n# Mine pack\n`);
  const answersBefore = read(own, '.harness/answers.json');
  const answered = cli(kit, own, 'answer', '.', 'settings.digits', 'latin');
  assert.equal(answered.status, 1, answered.stdout);
  assert.match(answered.stderr, /^Nothing was read or written:\n- docs\/agents\/packs\/mine lies under docs\/agents\/packs\/mine, a link/);
  assert.ok(!(answered.stdout + answered.stderr).includes(SECRET), 'nothing behind the link is read');
  assert.equal(read(own, '.harness/answers.json'), answersBefore, 'nothing written');
  // An apply stopped half way; then a folder on the way of a write it still owes is made a link:
  // the resumed plan refuses it as a fresh plan would, and nothing is written through it.
  const stopped = await prepared(kit);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  const undo = jam(stopped, MODELS);
  if (!undo) return t.skip(UNJAMMABLE);
  try {
    await apply(kit, stopped, (await plan(kit, stopped, { home })).id, { home }).catch(() => null);
  } finally {
    undo();
  }
  const elsewhere = folder('rules-elsewhere');
  cpSync(file(stopped, 'docs/agents/rules'), elsewhere, { recursive: true });
  rmSync(file(stopped, 'docs/agents/rules'), { recursive: true, force: true });
  link(elsewhere, file(stopped, 'docs/agents/rules'));
  const kept = readFileSync(path.join(elsewhere, 'models.md'), 'utf8');
  const resumed = await plan(kit, stopped, { home });
  assert.ok(resumed.resumed, 'the apply resumes');
  assert.match(resumed.refusals.join('\n'), /docs\/agents\/rules\/models\.md lies under docs\/agents\/rules, a link: the composer never writes, moves or deletes through a link/);
  await assert.rejects(apply(kit, stopped, resumed.id, { home }), /Nothing was written/);
  assert.equal(readFileSync(path.join(elsewhere, 'models.md'), 'utf8'), kept, 'the folder outside is as it was');
  // A project reached through a link above its root (a temp folder under a linked parent, as
  // macOS keeps /var under /private): allowed, and every path it names is the project's own, as git
  // names them. A stopped apply's journal is named from the root; a tracked rule is copied.
  const realParent = folder('real-parent');
  const linkedParent = path.join(base, `linked-parent-${++made}`);
  symlinkSync(realParent, linkedParent, process.platform === 'win32' ? 'junction' : 'dir');
  cpSync(await prepared(kitClone()), path.join(realParent, 'project'), { recursive: true });
  const reached = path.join(linkedParent, 'project');
  const parentKit = kitClone();
  kitCommit(parentKit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  const undoReached = jam(reached, MODELS);
  if (!undoReached) return t.skip(UNJAMMABLE);
  try {
    await apply(parentKit, reached, (await plan(parentKit, reached, { home })).id, { home }).catch(() => null);
  } finally {
    undoReached();
  }
  assert.ok(existsSync(path.join(reached, '.git', 'harness-apply.json')), 'the apply stopped half way');
  put(reached, 'docs/agents/rules/shared.md', '---\npaths:\n  - "src/**"\n---\n\n# Shared\n\n- A rule of its own.\n');
  commitAll(reached, 'the project moved on');
  const moved = await plan(parentKit, reached, { home });
  assert.match(moved.notes.join('\n'), /^\.git\/harness-apply\.json: an apply that stopped half way left this journal, and the project moved on since/m);
  const viaLink = spawnSync(process.execPath, [path.join(reached, '.harness', 'check.mjs'), '--copies'], { cwd: reached, encoding: 'utf8' });
  assert.equal(viaLink.status, 0, viaLink.stderr);
  assert.ok(existsSync(path.join(reached, '.claude', 'rules', 'shared.md')), 'the tracked rule is copied');
});

test('C31: a path with a .git segment, in any letter case, is refused from every source; a file is removed only when the record holds it', async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  const before = snapshot(root);
  reLock(root, (l) => (l.generated['.git/config'] = sha256(read(root, '.git/config'))));
  commitAll(root, 'a lock edited by hand');
  await assert.rejects(plan(kit, root, { home }), /\.harness\/lock\.json names "\.git\/config", which lies in \.git, the repository itself/);
  git(root, 'reset', '-q', '--hard', 'HEAD~1');
  await assert.rejects(plan(kit, root, { home, answers: { ...ANSWERS, packs: [], nonCode: [{ id: 'teaching', roots: ['.GIT/hooks/'] }] } }), /The answers: nonCode\[0\]\.roots\[0\] lies in \.git/);
  reRecord(root, (parts) => (parts['.Git/hooks/pre-commit'] = ['exit 0']));
  commitAll(root);
  await assert.rejects(plan(kit, root, { home }), /\.harness\/base\.json names "\.Git\/hooks\/pre-commit", which lies in \.git/);
  git(root, 'reset', '-q', '--hard', 'HEAD~1');
  const renamed = kitClone();
  kitCommit(renamed, (k) => put(k, 'mechanism/renames.json', JSON.stringify({ renames: { [MODELS]: '.git/hooks/post-checkout' } }, null, 2) + '\n'));
  await assert.rejects(plan(renamed, root, { home }), /The kit would write "\.git\/hooks\/post-checkout", which lies in \.git/);
  assert.deepEqual(snapshot(root).files, before.files, 'nothing written');
  // A path the lock alone names (no record of the kit's text of it) is never removed.
  put(root, 'docs/old-kit-file.md', '# Old\n');
  reLock(root, (l) => (l.generated['docs/old-kit-file.md'] = sha256('# Old\n')));
  commitAll(root);
  const p = await plan(kit, root, { home });
  assert.ok(!p.changes.some((c) => c.path === 'docs/old-kit-file.md'));
  assert.match(p.notes.join('\n'), /docs\/old-kit-file\.md: the kit no longer writes it, and its record of its last text does not hold it, so it stays as it is \(only the lock names it\)/);
});

test('C32: an apply stopped half way, after which the project moved on, is set aside with a note naming it, and a fresh plan follows; nothing advises discarding work', async (t) => {
  const kit = kitClone();
  const root = await prepared(kit);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  const undo = jam(root, MODELS);
  if (!undo) return t.skip(UNJAMMABLE);
  try {
    await apply(kit, root, (await plan(kit, root, { home })).id, { home }).catch(() => null);
  } finally {
    undo();
  }
  assert.ok(existsSync(path.join(root, '.git', 'harness-apply.json')));
  // He commits what is there, and goes on working; the kit moves on.
  commitAll(root, 'the working tree as it is');
  edit(root, 'AGENTS.md', GUESS, GUESS.replace('Never guess', 'Never guess (ours)'));
  commitAll(root, 'our own edit');
  kitCommit(kit, (k) => edit(k, 'rules/core.md', '- **Report only what is true:**', '- **Report only what is true, always:**'));
  const before = snapshot(root);
  const p = await plan(kit, root, { home });
  assert.deepEqual(snapshot(root), before, 'the plan writes nothing, the journal included');
  assert.deepEqual(p.refusals, []);
  assert.ok(!p.resumed);
  assert.match(p.notes[0], /^\.git\/harness-apply\.json: an apply that stopped half way left this journal, and the project moved on since \(a commit, or a branch switched\), so it is set aside: nothing is undone/);
  assert.doesNotMatch(formatPlan(p), /git restore|git checkout --|discard/i);
  await apply(kit, root, p.id, { home });
  assert.ok(!existsSync(path.join(root, '.git', 'harness-apply.json')), 'the next apply replaced it');
  for (const want of [/Report only what is true, always:/, /Never guess \(ours\)/, /with a worked example/]) assert.match(read(root, 'AGENTS.md'), want);
  assert.match(read(root, MODELS), /at a high effort \(the kit\)/);
});

test("C33: what the plan shows is what apply writes, whatever the machine's git settings or a repository around the kit's scratch folder; a resumed apply checks its bytes and its id", async (t) => {
  const kit = kitClone();
  const root = await prepared(kit);
  kitCommit(kit, kitGuide);
  const plain = await plan(kit, root, { home });
  // A textconv for Markdown and other diff settings in his global git config.
  const attributes = path.join(base, 'attributes-textconv');
  writeFileSync(attributes, '*.md diff=hide\n');
  const settings = path.join(base, 'gitconfig-textconv');
  writeFileSync(settings, `[user]\n\tname = t\n\temail = t@example.invalid\n[core]\n\tautocrlf = false\n\tattributesFile = ${attributes.replaceAll('\\', '/')}\n[diff "hide"]\n\ttextconv = sed -e s/worked/WORKED/g\n[diff]\n\tnoprefix = true\n\tcontext = 9\n[color]\n\tui = always\n`);
  process.env.GIT_CONFIG_GLOBAL = settings;
  let other;
  try {
    other = await plan(kit, root, { home });
  } finally {
    process.env.GIT_CONFIG_GLOBAL = GITCONFIG;
  }
  assert.equal(other.id, plain.id);
  assert.equal(other.diff, plain.diff, 'the same diff shown');
  assert.doesNotMatch(other.diff, /WORKED/);
  // A repository around the temporary folder (a home folder kept in git), with diff settings of
  // its own: never found, so the diff shown and a two-way merge's bytes stay the same.
  const own = repo();
  const lines = read(KIT, 'rules/models.md').replace(/\r\n/g, '\n').split('\n');
  put(own, MODELS, lines.map((l, i) => (i === 10 || i === 30 ? `${l} (ours)` : l)).join('\n'));
  commitAll(own, 'the project');
  const ownPlain = await plan(kit, own, { home, answers: ANSWERS });
  const around = folder('home-in-git');
  git(around, 'init', '-q');
  git(around, 'config', 'diff.context', '9');
  git(around, 'config', 'diff.interHunkContext', '40');
  const temp = path.join(around, 'Temp');
  mkdirSync(temp);
  const saved = { TEMP: process.env.TEMP, TMP: process.env.TMP, TMPDIR: process.env.TMPDIR };
  Object.assign(process.env, { TEMP: temp, TMP: temp, TMPDIR: temp });
  let inside;
  let ownInside;
  try {
    assert.equal(os.tmpdir(), temp, 'the scratch folders are made inside that repository');
    inside = await plan(kit, root, { home });
    ownInside = await plan(kit, own, { home, answers: ANSWERS });
  } finally {
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  assert.equal(inside.id, plain.id);
  assert.equal(inside.diff, plain.diff, 'the same diff shown');
  assert.equal(ownInside.id, ownPlain.id, 'the same bytes to write');
  assert.equal(ownInside.changes.find((c) => c.path === MODELS).after.toString('utf8'), ownPlain.changes.find((c) => c.path === MODELS).after.toString('utf8'));
  // A resumed apply: its journal's bytes no longer match their digest.
  kitCommit(kit, kitQuality);
  const undo = jam(root, MODELS);
  if (!undo) return t.skip(UNJAMMABLE);
  try {
    await apply(kit, root, (await plan(kit, root, { home })).id, { home }).catch(() => null);
  } finally {
    undo();
  }
  const journalFile = path.join(root, '.git', 'harness-apply.json');
  const journal = JSON.parse(readFileSync(journalFile, 'utf8'));
  journal.changes.find((c) => c.path === MODELS).data = Buffer.from('# replaced\n').toString('base64');
  writeFileSync(journalFile, JSON.stringify(journal));
  const p = await plan(kit, root, { home });
  assert.ok(!p.resumed);
  assert.match(p.notes[0], /harness-apply\.json: .* the bytes it recorded do not match their digests, so it is set aside/);
  await apply(kit, root, p.id, { home });
  assert.doesNotMatch(read(root, MODELS), /# replaced/);
  assert.match(read(root, MODELS), /at a high effort \(the kit\)/);
});

test('C34: the kit renames each old path to one new path, writes no two paths that differ only in case, and the plan refuses to write one path twice', async () => {
  const root = await prepared(kitClone());
  const A = '.claude/skills/recover/read-session.mjs';
  const B = '.claude/skills/recover/read-codex-session.mjs';
  const C = '.claude/skills/recover/readers.mjs';
  const two = kitCommit(kitClone(), (k) => {
    put(k, C, read(k, A) + read(k, B));
    rmSync(file(k, A));
    rmSync(file(k, B));
    put(k, 'mechanism/renames.json', JSON.stringify({ renames: { [A]: C, [B]: C } }, null, 2) + '\n');
  });
  const before = snapshot(root);
  await assert.rejects(plan(two, root, { home }), /The kit's renames move two files to \.claude\/skills\/recover\/readers\.mjs: a rename maps one old path to one new path/);
  const caseOnly = (declared) =>
    kitCommit(kitClone(), (k) => {
      writeFileSync(file(k, 'mechanism/lib/compose.mjs'), read(k, 'mechanism/lib/compose.mjs').replaceAll("at('models.md')", "at('Models.md')"));
      if (declared) put(k, 'mechanism/renames.json', JSON.stringify({ renames: { [MODELS]: 'docs/agents/rules/Models.md' } }, null, 2) + '\n');
    });
  await assert.rejects(plan(caseOnly(true), root, { home }), /The kit's renames move docs\/agents\/rules\/models\.md to docs\/agents\/rules\/Models\.md, its own name in another letter case/);
  // Undeclared: a case-sensitive file system sees two paths, a case-insensitive one the old file under the new name.
  const p = await plan(caseOnly(false), root, { home });
  assert.match(p.refusals.join('\n'), /two paths that differ only in letter case|docs\/agents\/rules\/Models\.md: the project holds it as docs\/agents\/rules\/models\.md, in another letter case/);
  assert.deepEqual(snapshot(root), before, 'nothing written');
  // A rendering that names one path as two of its parts.
  const twice = kitCommit(kitClone(), (k) => edit(k, 'mechanism/lib/render.mjs', '    files: out.files,', "    files: { ...out.files, '.gitignore': 'node_modules/\\n' },"));
  await assert.rejects(plan(twice, repo(), { home, answers: ANSWERS }), /The plan would write \.gitignore twice: the kit's rendering names it as two of its parts\. Nothing was written/);
});

test('C35: a file the plan writes that the project holds under another letter case is refused by name, and C3 holds whatever the case', async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  git(root, 'config', 'core.ignorecase', 'true');
  git(root, 'mv', 'AGENTS.md', 'agents.md');
  commitAll(root, 'renamed by the project');
  edit(root, 'agents.md', GUESS, GUESS.replace('Never guess', 'Never guess (work in progress)'));
  kitCommit(kit, kitGuide);
  const p = await plan(kit, root, { home });
  const refusals = p.refusals.join('\n');
  assert.match(refusals, /AGENTS\.md: the project holds it as agents\.md, in another letter case\. Give it the kit's name \(git mv\), commit, then plan again\./);
  assert.match(refusals, /These files have uncommitted changes, and the plan would write them: agents\.md \(changed\)/);
  const before = snapshot(root);
  await assert.rejects(apply(kit, root, p.id, { home }), /Nothing was written/);
  assert.deepEqual(snapshot(root), before);
});

test('C36: a kit clone older than the version the project holds is refused, with the advice to refresh it; one that lacks it and is newer goes on, with a note', async () => {
  const newer = kitCommit(kitClone(), (k) => {
    kitGuide(k);
    kitQuality(k);
  }, null, later(1));
  const root = await prepared(newer);
  // The clone holds the project's version but stands on an older one.
  const behind = kitClone(newer);
  git(behind, 'checkout', '-q', '--detach', 'v1.0.0');
  const before = snapshot(root);
  await assert.rejects(plan(behind, root, { home }), /The kit's clone \(v1\.0\.0 \([0-9a-f]{7}\)\) is older than the version this project holds \([0-9a-f]{7}\): refresh the kit \(the entry skill's first step\), then plan again\. Nothing was written\./);
  // The clone never fetched the project's version, and its own is older.
  await assert.rejects(plan(kitClone(), root, { home }), /is older than the version this project holds/);
  assert.deepEqual(snapshot(root), before);
  // A clone that lacks the project's version, with a newer one of its own.
  const p = await plan(otherHistory(kitGuide, 2), root, { home });
  assert.match(p.notes.join('\n'), /The kit's clone lacks the version this project holds \([0-9a-f]{7}\); its own \([0-9a-f]{7}\) is newer, so the plan goes on/);
});

test('C37: a file the kit creates gets the line endings git would check it out with, so git add takes it', async () => {
  const kit = kitClone();
  const origin = await prepared(kit);
  // A project whose own .gitattributes says LF for Markdown: it speaks before core.autocrlf.
  const attributed = await prepared(kit, { files: { '.gitattributes': '*.md text eol=lf\n' } });
  kitCommit(kit, (k) => {
    kitGuide(k);
    put(k, '.claude/skills/set-handover/example.md', '# An example\n\nA handover, filled in.\n');
  });
  // A Windows clone: core.autocrlf, and core.safecrlf, which refuses an LF file autocrlf would turn.
  const windows = (from) => {
    const dir = folder('clone');
    git(base, 'clone', '-q', '-c', 'core.autocrlf=true', '-c', 'core.safecrlf=true', from, dir);
    return dir;
  };
  const clone = windows(origin);
  const p = await compose(kit, clone);
  assert.deepEqual(p.changes.filter((c) => !c.folder && c.before === null && !c.path.startsWith('.context/')).map((c) => c.path), ['.claude/skills/set-handover/example.md']);
  assert.equal(read(clone, '.claude/skills/set-handover/example.md'), '# An example\r\n\r\nA handover, filled in.\r\n', 'CRLF, as core.autocrlf checks it out');
  const add = spawnSync('git', ['add', '-A'], { cwd: clone, encoding: 'utf8' });
  assert.equal(add.status, 0, add.stderr);
  const lf = windows(attributed);
  await compose(kit, lf);
  assert.equal(read(lf, '.claude/skills/set-handover/example.md'), '# An example\n\nA handover, filled in.\n', 'LF, as the attributes say');
  const addLf = spawnSync('git', ['add', '-A'], { cwd: lf, encoding: 'utf8' });
  assert.equal(addLf.status, 0, addLf.stderr);
});

test("C38: the check refuses only the markers an update writes, and only in the kit's own text; the project's own text may show them", async () => {
  const kit = kitClone();
  const example = '\n## A conflict, as git shows it\n\n```text\n<<<<<<< HEAD\nours\n=======\ntheirs\n>>>>>>> feature\n```\n';
  const update = '\n<<<<<<< project\nours\n=======\ntheirs\n>>>>>>> kit v9 (abcdef0) (new)\n';
  const skill = `---\nname: resolve-merge\ndescription: Resolve a merge conflict.\n---\n\n# resolve-merge\n${example}${update}`;
  const root = await prepared(kit, { files: { '.agents/skills/resolve-merge/SKILL.md': skill } });
  // The project's own text: a skill and its copy, and AGENTS.md outside the kit's block.
  writeFileSync(file(root, 'AGENTS.md'), read(root, 'AGENTS.md') + example + update);
  assert.deepEqual(checkProject(root).filter((p) => /markers/.test(p)), []);
  // Another tool's markers inside the kit's block are not the update's.
  const agents = read(root, 'AGENTS.md');
  writeFileSync(file(root, 'AGENTS.md'), agents.replace(`${END}\n`, `<<<<<<< HEAD\nx\n=======\ny\n>>>>>>> other\n${END}\n`));
  assert.deepEqual(checkProject(root).filter((p) => /markers/.test(p)), []);
  // The update's own markers in the kit's text are refused.
  writeFileSync(file(root, 'AGENTS.md'), agents.replace(`${END}\n`, `<<<<<<< project\nx\n=======\ny\n>>>>>>> kit v2 (abcdef0) (new)\n${END}\n`));
  assert.match(checkProject(root).join('\n'), /AGENTS\.md holds the markers of a conflict the kit's update left/);
});

test("the kit's answer and apply set the guard's record of the project's levels as they run, key by key (G14), and only the levels they change", async (t) => {
  const kit = kitClone();
  const root = await prepared(kit);
  const record = () => JSON.parse(readFileSync(file(root, '.git/harness-levels.json'), 'utf8')).levels;
  // Run as he runs it, in his terminal: no agent's shell, whatever shell runs these tests.
  const agents = Object.keys(process.env).filter((k) => k === 'CLAUDECODE' || /^CODEX_(SANDBOX|THREAD_ID)/.test(k));
  const saved = Object.fromEntries(agents.map((k) => [k, process.env[k]]));
  for (const k of agents) delete process.env[k];
  t.after(() => Object.assign(process.env, saved));
  assert.deepEqual(record(), { grants: [], buttons: [], refused: [] }, 'the apply set it from what it composed');
  answer(kit, root, 'settings.refused', '["tags"]');
  assert.deepEqual(record().refused, ['tags']);
  // The answers widened by hand, then another answer: the record stays as the kit's commands set it.
  const answers = JSON.parse(readFileSync(file(root, '.harness/answers.json'), 'utf8'));
  answers.settings.refused = [];
  writeFileSync(file(root, '.harness/answers.json'), JSON.stringify(answers));
  answer(kit, root, 'settings.replies.arabic', 'true');
  assert.deepEqual(record().refused, ['tags'], 'another answer leaves it');
  answer(kit, root, 'settings.buttons', 'push');
  assert.deepEqual([record().refused, record().buttons], [['tags'], ['push']], 'key by key');
});

test("an apply whose record of the levels cannot be written says so, and is finished by the next plan and apply", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  const record = file(root, '.git/harness-levels.json');
  rmSync(record, { force: true });
  mkdirSync(record);
  const p = await plan(kit, root, { home });
  await assert.rejects(apply(kit, root, p.id, { home }), /The files were written, but the guard's record of the project's levels was not .*: plan and apply again to finish it./);
  rmSync(record, { recursive: true, force: true });
  const q = await plan(kit, root, { home });
  await apply(kit, root, q.id, { home });
  assert.deepEqual(JSON.parse(readFileSync(record, 'utf8')).levels, { grants: [], buttons: [], refused: [] });
});

test("C39: the kit's machinery in .harness/ is the kit's alone: an edit there is shown and put back, never merged, and the check refuses it until then; the answers file there is the project's", async () => {
  const kit = kitClone();
  const root = await prepared(kit);
  const GUARD = '.harness/guard.mjs';
  const CALL = '    reply = answer(verdict);';
  const kitGuard = read(root, GUARD);
  // Committed by a route the guard does not see: another branch merged, a tool it does not watch.
  edit(root, GUARD, CALL, "    reply = { decision: 'allow' }; // answer(judge(event, ctx));");
  commitAll(root, 'the guard switched off');
  assert.match(checkProject(root).join('\n'), /\.harness\/guard\.mjs was edited by hand\. The kit's machinery in \.harness\/ is the kit's alone \(the agents' fence, the project's checks\) and never merged: the next plan and apply put the kit's text back\./);
  assert.doesNotMatch(checkProject(root).join('\n'), /guard\.mjs.*keep it/);
  kitCommit(kit, kitGuide);
  const p = await plan(kit, root, { home });
  assert.ok(changed(p).includes(GUARD), 'the guard is in the plan');
  assert.match(p.diff, /^-    reply = \{ decision: 'allow' \}; \/\/ answer\(judge\(event, ctx\)\);\n\+    reply = answer\(verdict\);$/m);
  assert.match(p.notes.join('\n'), /\.harness\/guard\.mjs: edited in the project\. The kit's machinery in \.harness\/ is the kit's alone \(the agents' fence, the project's checks\) and never merged, so the plan puts the kit's text back, as the diff shows/);
  assert.deepEqual(p.conflicts, []);
  await apply(kit, root, p.id, { home });
  assert.equal(read(root, GUARD), kitGuard, "the kit's text, whole");
  commitAll(root);
  assert.deepEqual(checkProject(root), []);
  // An update of the machinery the project never touched is no edit: written, with no note.
  kitCommit(kit, (k) => edit(k, 'mechanism/project/guard.mjs', CALL, `${CALL} // the kit's own change`));
  const q = await plan(kit, root, { home });
  assert.ok(changed(q).includes(GUARD));
  assert.doesNotMatch(q.notes.join('\n'), /guard\.mjs: edited in the project/);
  await apply(kit, root, q.id, { home });
  commitAll(root);
  // The answers file there is the project's: changed through the kit's command, never put back.
  const set = cli(kit, root, 'answer', '.', 'settings.replies.arabic', 'false');
  assert.equal(set.status, 0, set.stderr);
  commitAll(root, 'an answer');
  const s = await plan(kit, root, { home });
  assert.ok(!changed(s).includes('.harness/answers.json'));
  assert.doesNotMatch(s.notes.join('\n'), /answers\.json: edited in the project/);
  await apply(kit, root, s.id, { home });
  assert.equal(readLock(root).inputs.settings.replies.arabic, false);
  // A file the kit did not write at a path of its machinery takes the kit's text too, named: C20
  // gives way to C39 in the kit's own folder (an older kit's guard, before its record of its text).
  const fresh = repo();
  put(fresh, '.harness/task.mjs', '// an older tool of the project\n');
  commitAll(fresh, 'the project');
  const f = await plan(kit, fresh, { home, answers: ANSWERS });
  assert.ok(changed(f).includes('.harness/task.mjs'));
  assert.deepEqual(f.conflicts.filter((c) => c.path === '.harness/task.mjs'), [], 'no conflict: the kit decides there');
  assert.match(f.notes.join('\n'), /\.harness\/task\.mjs: holds a file the kit did not write\. The kit's machinery in \.harness\/ is the kit's alone \(the agents' fence, the project's checks\) and never merged, so the plan puts the kit's text there/);
  await apply(kit, fresh, f.id, { home, answers: ANSWERS });
  assert.notEqual(read(fresh, '.harness/task.mjs'), '// an older tool of the project\n');
});

test("C40: every file the kit writes reaches the project's commits, judged by the ignore rules as the plan leaves them: a kit file they would ignore is refused by name, with the rule, a project skill's file is left out of its copy; only the private context stays out of git", async (t) => {
  const kit = kitClone();
  const root = repo();
  put(root, '.gitignore', 'node_modules/\n.claude/\n');
  put(root, 'README.md', '# p\n');
  commitAll(root, 'the project');
  const p = await plan(kit, root, { home, answers: ANSWERS });
  const refusals = p.refusals.join('\n');
  assert.match(refusals, /^\.claude\/settings\.json would be ignored by git \(\.gitignore:2: \.claude\/\), so it would never reach the project's commits, its clones or its worktrees: narrow that rule so it leaves \.claude\/settings\.json to git/m);
  assert.match(refusals, /^\.claude\/skills\/recover\/SKILL\.md would be ignored by git/m);
  assert.doesNotMatch(refusals, /\.context\//, 'the private context stays out of git');
  await assert.rejects(apply(kit, root, p.id, { home, answers: ANSWERS }), /Nothing was written/);
  assert.ok(!existsSync(file(root, 'AGENTS.md')));
  // The repository's own exclude file counts too.
  put(root, '.gitignore', 'node_modules/\n');
  commitAll(root, 'the rule narrowed');
  put(root, '.git/info/exclude', 'docs/agents/\n');
  const q = await plan(kit, root, { home, answers: ANSWERS });
  assert.match(q.refusals.join('\n'), /^docs\/agents\/rules\/models\.md would be ignored by git \(\.git\/info\/exclude:1, a file git does not track, so its rule is not quoted\)/m);
  writeFileSync(file(root, '.git/info/exclude'), '');
  const r = await plan(kit, root, { home, answers: ANSWERS });
  assert.deepEqual(r.refusals, []);
  await apply(kit, root, r.id, { home, answers: ANSWERS });
  commitAll(root, 'the kit');
  assert.ok(git(root, 'ls-files', '.claude/settings.json'), 'the kit files reach the commit');
  // A rule added later never counts for a file git already tracks; a new kit file under it is refused.
  writeFileSync(file(root, '.gitignore'), `.claude/\n${read(root, '.gitignore')}`);
  commitAll(root, 'a rule over the kit folder');
  kitCommit(kit, (k) => {
    edit(k, 'mechanism/lib/agents.mjs', "notice.mjs --agent claude', timeout: 15", "notice.mjs --agent claude', timeout: 20");
    put(k, '.claude/skills/set-handover/example.md', '# An example\n');
  });
  const s = await plan(kit, root, { home });
  assert.ok(changed(s).includes('.claude/settings.json'));
  assert.doesNotMatch(s.refusals.join('\n'), /\.claude\/settings\.json would be ignored/, 'a file git tracks is never ignored');
  assert.match(s.refusals.join('\n'), /^\.claude\/skills\/set-handover\/example\.md would be ignored by git \(\.gitignore:1: \.claude\/\)/m);

  // Judged by the rules as the plan leaves them: a rule of the kit's current section that this plan
  // takes out refuses nothing.
  const v = kitClone();
  kitCommit(v, (k) => edit(k, 'mechanism/lib/scaffold.mjs', "    '.harness/run.json',\n", "    '.harness/run.json',\n    '.claude/skills/set-handover/example.md',\n"), 'v1.0.1');
  const shipped = await prepared(v);
  assert.match(read(shipped, '.gitignore'), /^\.claude\/skills\/set-handover\/example\.md$/m);
  kitCommit(v, (k) => {
    edit(k, 'mechanism/lib/scaffold.mjs', "    '.claude/skills/set-handover/example.md',\n", '');
    put(k, '.claude/skills/set-handover/example.md', '# An example\n');
  }, 'v1.1.0');
  const w = await plan(v, shipped, { home });
  assert.deepEqual(w.refusals, []);
  assert.ok(changed(w).includes('.claude/skills/set-handover/example.md'));
  // ...and a rule the plan's own section adds counts: a project skill's env sample is left out of
  // its copy, with a note, in a first composition.
  const skillRoot = repo();
  put(skillRoot, '.agents/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Deploys.\n---\n\n# deploy\n');
  put(skillRoot, '.agents/skills/deploy/.env.sample', 'API_URL=\n');
  commitAll(skillRoot, 'the project');
  const x = await plan(kit, skillRoot, { home, answers: ANSWERS });
  assert.deepEqual(x.refusals, []);
  assert.ok(changed(x).includes('.claude/skills/deploy/SKILL.md') && !changed(x).includes('.claude/skills/deploy/.env.sample'));
  assert.match(x.notes.join('\n'), /\.claude\/skills\/deploy\/\.env\.sample would be ignored by the repository's own rules \(\.gitignore:\d+: \.env\.\*\), so it would never reach the project's commits, its clones or its worktrees: it is left out of the copy/);
  // A machine's own excludes refuse a kit file (the plan's rules: C40), never a skill's copy (C22).
  const machine = repo();
  put(machine, '.agents/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Deploys.\n---\n\n# deploy\n');
  put(machine, '.agents/skills/deploy/notes.local.md', '# Notes\n');
  commitAll(machine, 'the project');
  writeFileSync(file(machine, '.git/info/exclude'), '*.local.md\n');
  const y = await plan(kit, machine, { home, answers: ANSWERS });
  assert.deepEqual(y.refusals, []);
  assert.ok(changed(y).includes('.claude/skills/deploy/notes.local.md'), 'copied: the same on every machine');
  // The project's own line inside the kit's section counts as the merge keeps it: the guard, taken
  // out of git and ignored there, then edited, is refused first as a file git holds no copy of,
  // before it is read (C3, C46), its local work kept; moved aside, its path is refused by that
  // rule (C40).
  const k = kitClone();
  const own = await prepared(k);
  git(own, 'rm', '-q', '--cached', '.harness/guard.mjs');
  edit(own, '.gitignore', '# <<< agents-harness', '.harness/guard.mjs\n# <<< agents-harness');
  commitAll(own, 'the guard out of git, ignored inside the kit section');
  writeFileSync(file(own, '.harness/guard.mjs'), `${read(own, '.harness/guard.mjs')}// local work, never committed\n`);
  const work = read(own, '.harness/guard.mjs');
  kitCommit(k, kitGuide);
  const z = await plan(k, own, { home });
  assert.ok(z.blocked);
  assert.match(z.refusals.join('\n'), /^\.harness\/guard\.mjs is there and ignored by git, so git holds no copy of it, and the plan would write over it/m);
  await assert.rejects(apply(k, own, z.id, { home }), /Nothing was written/);
  assert.equal(read(own, '.harness/guard.mjs'), work, 'the local work is as it was');
  rmSync(file(own, '.harness/guard.mjs'));
  assert.match((await plan(k, own, { home })).refusals.join('\n'), /^\.harness\/guard\.mjs would be ignored by git \(\.gitignore:\d+: \.harness\/guard\.mjs\)/m);
  // An excludes file named by a relative path is read from the project's root, where git reads it
  // (measured with git 2.55, from the root and from a folder below it).
  const kx = kitClone();
  const relative = await prepared(kx);
  git(relative, 'config', 'core.excludesFile', 'local.ignore');
  writeFileSync(file(relative, 'local.ignore'), 'example.md\n');
  kitCommit(kx, (kk) => put(kk, '.claude/skills/set-handover/example.md', '# An example\n'));
  const e = await plan(kx, relative, { home });
  assert.match(e.refusals.join('\n'), /^\.claude\/skills\/set-handover\/example\.md would be ignored by git \(.*local\.ignore:1, a file git does not track, so its rule is not quoted\)/m);
  // A .gitignore of the working tree that is a link: git never follows one, nor does the plan,
  // which reads nothing behind a link (C30).
  await t.test('a .gitignore that is a link is read by neither git nor the plan', async (st) => {
    const rules = path.join(folder('rules-elsewhere'), 'rules');
    writeFileSync(rules, 'set-handover/example.md\n');
    const kl = kitClone();
    const linkedRules = await prepared(kl);
    try {
      symlinkSync(rules, file(linkedRules, '.claude/skills/.gitignore'), 'file');
    } catch (error) {
      return st.skip(`this system makes no file link here (${error.code})`);
    }
    kitCommit(kl, (kk) => put(kk, '.claude/skills/set-handover/example.md', '# An example\n'));
    const n = await plan(kl, linkedRules, { home });
    assert.ok(changed(n).includes('.claude/skills/set-handover/example.md'));
    assert.doesNotMatch(n.refusals.join('\n'), /would be ignored/);
  });
});

test("C41: the composer writes only into the project's own repository: a submodule, a nested repository, a path git stores as a link, and a path that resolves inside the git folder are refused by name", async (t) => {
  const kit = kitClone();
  // docs/ is a submodule: the kit's docs/agents/ would land in another repository.
  const docs = repo();
  put(docs, 'README.md', '# docs\n');
  commitAll(docs, 'docs');
  const root = repo();
  put(root, 'README.md', '# p\n');
  commitAll(root, 'the project');
  git(root, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', docs, 'docs');
  commitAll(root, 'docs as a submodule');
  const p = await plan(kit, root, { home, answers: ANSWERS });
  assert.match(p.refusals.join('\n'), /^docs\/agents\/rules\/models\.md lies in docs, a submodule \(a repository of its own\): the composer writes only into the project's own repository/m);
  await assert.rejects(apply(kit, root, p.id, { home, answers: ANSWERS }), /Nothing was written/);
  assert.ok(!existsSync(file(root, 'docs/agents')));
  // A repository of its own inside the project, not a submodule.
  const nested = repo();
  put(nested, 'README.md', '# p\n');
  commitAll(nested, 'the project');
  mkdirSync(file(nested, 'docs'));
  git(file(nested, 'docs'), 'init', '-q');
  const q = await plan(kit, nested, { home, answers: ANSWERS });
  assert.match(q.refusals.join('\n'), /^docs\/agents\/rules\/models\.md lies in docs, which holds a repository of its own \(\.git\)/m);
  // AGENTS.md stored by git as a link, checked out as a small text file (core.symlinks=false).
  const origin = repo();
  put(origin, 'CLAUDE.md', '# Mine\n\nMy rules.\n');
  git(origin, 'add', 'CLAUDE.md');
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: origin, input: 'CLAUDE.md', encoding: 'utf8' }).trim();
  git(origin, 'update-index', '--add', '--cacheinfo', `120000,${blob},AGENTS.md`);
  git(origin, 'commit', '-q', '-m', 'AGENTS.md links to CLAUDE.md');
  const clone = path.join(base, `clone-${++made}`);
  git(base, 'clone', '-q', '-c', 'core.symlinks=false', origin, clone);
  const r = await plan(kit, clone, { home, answers: ANSWERS });
  assert.match(r.refusals.join('\n'), /^AGENTS\.md is stored by git as a link \(mode 120000\), whatever this checkout made of it: the composer never writes, moves or deletes through a link/m);
  // The spellings Windows reads as .git, from any source.
  for (const [rel, why] of [['.git./hooks/x', /ending in a dot or a space/], ['.git /hooks/x', /ending in a dot or a space/], ['.git::$INDEX_ALLOCATION/hooks/x', /holds a colon/]]) assert.match(pathProblem(rel), why, rel);
  // A record and a lock naming a file of the git folder by its short name: refused, never removed.
  const prepped = await prepared(kit);
  if (!existsSync(file(prepped, 'GIT~1/HEAD'))) return t.skip('this file system gives no short names (GIT~1): that part of C41 is not run here');
  const head = read(prepped, '.git/HEAD');
  reRecord(prepped, (parts) => (parts['GIT~1/HEAD'] = head.split('\n')));
  reLock(prepped, (l) => {
    l.generated['GIT~1/HEAD'] = sha256(head);
    l.generated[BASE_FILE] = sha256(read(prepped, BASE_FILE));
  });
  commitAll(prepped, 'a record naming the git folder by its short name');
  const s = await plan(kit, prepped, { home });
  assert.match(s.refusals.join('\n'), /^GIT~1\/HEAD resolves inside the repository's git folder, whatever its spelling: the composer never writes, moves or deletes there/m);
  await assert.rejects(apply(kit, prepped, s.id, { home }), /Nothing was written/);
  assert.equal(read(prepped, '.git/HEAD'), head);
});

test("C42: every write the kit makes, the setup's and the answer command's included, replaces the file whole, the new file waiting in the git folder: a short write is written on or refused, a hard link at the path is never written through, and a write that stops leaves the old file or the new one", async (t) => {
  const kit = kitClone();
  const root = await prepared(kit);
  // The project's file, a hard link to a file outside it (shared rule files, the same bytes).
  const outside = folder('shared');
  const shared = path.join(outside, 'models.md');
  linkSync(file(root, MODELS), shared);
  rmSync(file(root, MODELS));
  linkSync(shared, file(root, MODELS));
  assert.equal(statSync(shared).nlink, 2);
  const before = readFileSync(shared, 'utf8');
  kitCommit(kit, kitQuality);
  const p = await plan(kit, root, { home });
  assert.deepEqual(p.refusals, []);
  await apply(kit, root, p.id, { home });
  assert.equal(readFileSync(shared, 'utf8'), before, 'the file outside the project is as it was');
  assert.match(read(root, MODELS), /at a high effort \(the kit\)/, "the project's file holds the kit's change");
  assert.equal(statSync(shared).nlink, 1, 'the link is broken, never written through');
  commitAll(root);
  // A write that takes fewer bytes than asked is written on from where it stopped; one that takes
  // none stops it, and leaves the old file whole and nothing in the git folder.
  const tmp = freshTempFolder(root);
  const short = path.join(outside, 'short.txt');
  writeFileSync(short, 'the old text\n');
  const text = Buffer.from('a new text, longer than a few bytes at a time\n');
  let calls = 0;
  const threeAtATime = (fd, buffer, offset, length) => {
    calls++;
    return writeSync(fd, buffer, offset, Math.min(3, length));
  };
  replaceFile(short, text, tmp, { write: threeAtATime });
  assert.equal(readFileSync(short, 'utf8'), text.toString(), 'every byte, written on');
  assert.equal(calls, Math.ceil(text.length / 3));
  const stopsAfterFour = (fd, buffer, offset) => (offset ? 0 : writeSync(fd, buffer, offset, 4));
  assert.throws(() => replaceFile(short, Buffer.from('never whole\n'), tmp, { write: stopsAfterFour }), { code: 'ESHORTWRITE', message: /stopped after 4 of 12 bytes/ });
  assert.equal(readFileSync(short, 'utf8'), text.toString(), 'the old file, whole');
  assert.deepEqual(readdirSync(tmp), [], 'nothing left in the git folder');
  rmSync(tmp, { recursive: true, force: true });
  // A write that stops leaves the old file whole, and nothing beside it.
  kitCommit(kit, kitGuide);
  kitCommit(kit, (k) => edit(k, 'rules/models.md', '(the kit)', '(the kit, again)'));
  const old = read(root, MODELS);
  const undo = jam(root, MODELS);
  if (!undo) return t.skip(UNJAMMABLE);
  try {
    await assert.rejects(apply(kit, root, (await plan(kit, root, { home })).id, { home }), /The apply stopped at docs\/agents\/rules\/models\.md/);
  } finally {
    undo();
  }
  assert.equal(read(root, MODELS), old, 'the old file, whole');
  assert.deepEqual(readdirSync(file(root, 'docs/agents/rules')).filter((n) => n.includes('harness-new')), [], 'no new file left beside it');
  // The new files wait in the git folder, where git never commits them; the next apply clears what
  // a stopped one left there, and leaves nothing.
  const waiting = path.join(root, '.git', 'harness-tmp');
  mkdirSync(waiting, { recursive: true });
  writeFileSync(path.join(waiting, '.models.md.0123456789ab.harness-new'), 'a stopped write\n');
  const finished = await plan(kit, root, { home });
  await apply(kit, root, finished.id, { home });
  assert.ok(!existsSync(waiting), 'the temp folder is gone');
  assert.match(read(root, MODELS), /\(the kit, again\)/);
  commitAll(root);
  // The setup writes its part of the lock the same way: a hard link at the lock is broken, never
  // written through.
  const lockLinked = path.join(outside, 'lock.json');
  linkSync(file(root, '.harness/lock.json'), lockLinked);
  const lockBefore = readFileSync(lockLinked, 'utf8');
  const setup = setupCli(kit, root);
  assert.equal(setup.status, 0, setup.stderr);
  assert.ok(readLock(root).setup, 'the setup recorded its wires');
  assert.equal(readFileSync(lockLinked, 'utf8'), lockBefore, 'the file outside the project is as it was');
  assert.ok(!existsSync(waiting), 'and nothing left in the git folder');
  commitAll(root);
  // Every other file the setup writes too: a .prettierignore shared by a hard link stays as it was
  // outside the project.
  const STACK = '# The stack\n\n## Needs\n\n- A server.\n\n## Options\n\n### Node\n\nIts strengths, costs and sources.\n\n### Deno\n\nIts strengths, costs and sources.\n\n## Choice\n\nNode.\n';
  const server = await prepared(kit, {
    answers: { ...ANSWERS, packs: [{ id: 'node-server' }], stack: '.context/rounds/stack-decision.md' },
    files: { '.gitignore': '.context/\n', '.context/rounds/stack-decision.md': STACK, 'package.json': '{ "name": "server", "private": true }\n' },
  });
  const sharedIgnore = path.join(outside, 'prettierignore');
  writeFileSync(sharedIgnore, '# shared across projects\ndist/\n');
  linkSync(sharedIgnore, file(server, '.prettierignore'));
  // Committed, as the project's own file: the setup reads only what git tracks (C46).
  commitAll(server, 'a shared .prettierignore');
  const serverSetup = setupCli(kit, server);
  assert.equal(serverSetup.status, 0, serverSetup.stderr);
  assert.match(read(server, '.prettierignore'), /^# >>> agents-harness/m, "the setup wrote its section");
  assert.equal(readFileSync(sharedIgnore, 'utf8'), '# shared across projects\ndist/\n', 'the file outside the project is as it was');
  // The file keeps its mode where the system has one.
  if (process.platform === 'win32') return;
  const SCRIPT = '.claude/skills/recover/read-session.mjs';
  chmodSync(file(root, SCRIPT), 0o755);
  commitAll(root);
  kitCommit(kit, (k) => edit(k, SCRIPT, "opt('--width', 300)", "opt('--width', 400)"));
  await apply(kit, root, (await plan(kit, root, { home })).id, { home });
  assert.match(read(root, SCRIPT), /opt\('--width', 400\)/);
  assert.equal(statSync(file(root, SCRIPT)).mode & 0o777, 0o755);
});

test('C43: a lock from before the kit kept its record of its text (format 1) is read as a lock whose record is missing; a lock missing while the record is there is refused, with the way to restore it from git', async () => {
  const kit = kitClone();
  const STACK = '# The stack\n\n## Needs\n\n- A site.\n\n## Options\n\n### Astro\n\nIts strengths, costs and sources.\n\n### Next.js\n\nIts strengths, costs and sources.\n\n## Choice\n\nAstro.\n';
  const answers = { ...ANSWERS, packs: [{ id: 'astro' }], stack: '.context/rounds/stack-decision.md' };
  const root = repo();
  put(root, 'README.md', '# site\n');
  put(root, '.context/rounds/stack-decision.md', STACK);
  put(root, '.gitignore', '.context/\n');
  commitAll(root, 'the project');
  await compose(kit, root, { answers });
  commitAll(root, 'the kit');
  // As the kit before its record left a project: a lock of format 1 (its hashes, its inputs, its
  // kit), no record, no answers file; one kit file the project edited since.
  const lock = readLock(root);
  const generated = Object.fromEntries(Object.entries(lock.generated).filter(([rel]) => rel !== BASE_FILE));
  writeFileSync(file(root, '.harness/lock.json'), JSON.stringify({ harness: 1, inputs: lock.inputs, kit: { origin: lock.kit.origin, commit: lock.kit.commit, dirty: false }, adapters: lock.adapters, generated }, null, 2) + '\n');
  rmSync(file(root, BASE_FILE));
  rmSync(file(root, '.harness/answers.json'));
  ownSay(root);
  commitAll(root, "the old kit's project");
  // On another machine: a fresh clone, so its stack record (in the private context) is not there.
  const clone = path.join(base, `clone-${++made}`);
  git(base, 'clone', '-q', root, clone);
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  }, 'v1.1.0');
  const p = await plan(kit, clone, { home });
  assert.deepEqual(p.refusals, [], 'its packs stay held: no stack record is asked for');
  assert.deepEqual(p.conflicts.map((c) => c.path), [MODELS], 'only the file the project edited, never overwritten');
  assert.match(p.notes.join('\n'), /\.harness\/answers\.json: the answers move out of the lock \(format 1\) into a file of their own, the project's from now on/);
  assert.ok(p.commits?.length, "its version names the kit's changes since");
  await apply(kit, clone, p.id, { home });
  assert.match(read(clone, 'AGENTS.md'), /with a worked example/, "the kit's new text, where its hashes prove the project never edited");
  assert.match(read(clone, MODELS), /Say it, then ask \(the project\)/);
  assert.equal(readLock(clone).harness, 2);
  assert.deepEqual(JSON.parse(read(clone, '.harness/answers.json')), lock.inputs);

  // The lock lost, the record still there: refused, never a first composition, with the way back.
  const lost = await prepared(kit);
  rmSync(file(lost, '.harness/lock.json'));
  commitAll(lost, 'the lock gone');
  const gone = git(lost, 'rev-parse', 'HEAD').slice(0, 12);
  const before = snapshot(lost);
  await assert.rejects(
    plan(kit, lost, { home }),
    new RegExp(`\\.harness/lock\\.json is missing, while \\.harness/base\\.json and \\.harness/answers\\.json are there: the kit composed this project before, and a first composition would take every file it wrote for the project's own\\. Restore the lock from git \\(git checkout ${gone}\\^ -- \\.harness/lock\\.json\\), then plan again\\. Nothing was written\\.$`),
  );
  assert.deepEqual(snapshot(lost), before, 'nothing written');
  git(lost, 'checkout', `${gone}^`, '--', '.harness/lock.json');
  commitAll(lost, 'the lock restored');
  assert.deepEqual((await plan(kit, lost, { home })).refusals, []);
  // An answers file alone, written before any composition, is no lost lock.
  const early = repo();
  put(early, 'README.md', '# p\n');
  put(early, '.harness/answers.json', JSON.stringify(ANSWERS, null, 2) + '\n');
  commitAll(early, 'the answers first');
  assert.deepEqual((await plan(kit, early, { home })).refusals, []);
  // An older kit's pointer where a skill's one source now lives (its source still in Claude Code's
  // folder): one note names the move, and none says otherwise.
  const pointed = await prepared(kit);
  put(pointed, '.claude/skills/deploy/SKILL.md', '---\nname: deploy\ndescription: Deploys.\n---\n\n# deploy\n');
  put(pointed, '.agents/skills/deploy/SKILL.md', `${OLD_POINTER}.claude/skills/deploy/SKILL.md -->\n# deploy\n`);
  reLock(pointed, (l) => (l.generated['.agents/skills/deploy/SKILL.md'] = sha256(read(pointed, '.agents/skills/deploy/SKILL.md'))));
  commitAll(pointed, 'an older kit wrote the pointer');
  const about = (await plan(kit, pointed, { home })).notes.filter((n) => /skills\/deploy/.test(n));
  assert.equal(about.length, 1, about.join('\n'));
  assert.match(about[0], /^\.agents\/skills\/deploy\/SKILL\.md is the pointer the kit wrote before each skill had one source: move the skill's folder from \.claude\/skills\/deploy\/ to \.agents\/skills\/deploy\/ in its place \(the pointer goes\)/);
  // A lock lost before any commit held one: nothing to restore, so the refusal names the way on.
  const unborn = repo();
  put(unborn, 'README.md', '# p\n');
  commitAll(unborn, 'the project');
  await compose(kit, unborn, { answers: ANSWERS });
  rmSync(file(unborn, '.harness/lock.json'));
  await assert.rejects(
    plan(kit, unborn, { home }),
    /\.harness\/lock\.json is missing, while \.harness\/base\.json and \.harness\/answers\.json are there: .* No commit holds a lock to restore\. Set the record and the answers aside \(move \.harness\/base\.json and \.harness\/answers\.json out of the project, the answers to a file to plan with\), then plan \. --answers <that file>: every file the kit would write is then shown for his decision, never overwritten\. Nothing was written\./,
  );
});

test("C44: a kit section is found by the kit's own marker lines, whatever their wording in any kit version, by the plan and the setup alike; a section whose record is missing never stops a plan on its markers", async () => {
  const kit = kitClone();
  const mcp = JSON.stringify({ mcpServers: { browser: { command: 'npx', args: ['browser-mcp@1.0.0'] } } }, null, 2) + '\n';
  const root = await prepared(kit, { files: { '.mcp.json': mcp }, options: { withUnproven: true } });
  rmSync(file(root, BASE_FILE));
  commitAll(root, 'the record deleted');
  // The kit words its section's begin marker anew.
  kitCommit(kit, (k) => edit(k, 'mechanism/project/check.mjs', 'mirrored for Codex by compose; edit .mcp.json, never this section', 'mirrored for Codex by the kit; edit .mcp.json, never this section'));
  const p = await plan(kit, root, { home, withUnproven: true });
  assert.deepEqual(p.refusals, []);
  await apply(kit, root, p.id, { home, withUnproven: true });
  const toml = read(root, '.codex/config.toml');
  assert.equal(toml.split('[mcp_servers.browser]').length - 1, 1, 'the old section replaced, not a second one added');
  assert.match(toml, /^# >>> agents-harness: the MCP servers of \.mcp\.json, mirrored for Codex by the kit; edit \.mcp\.json, never this section$/m);
  commitAll(root);
  // The project's own check, the kit's new version of it, finds the section as the kit now words it.
  const own = await import(pathToFileURL(file(root, '.harness/check.mjs')).href);
  assert.doesNotMatch(own.checkProject(root).join('\n'), /config\.toml/);
  // The setup's own section of .gitignore stands beside the plan's: the plan finds its own.
  const stack = "# >>> agents-harness: the stack's tool files (node, from github/gitignore@8ba69a4220df)\nnode_modules/\n# <<< end of the stack files (agents-harness)\n";
  writeFileSync(file(root, '.gitignore'), stack + read(root, '.gitignore'));
  commitAll(root, "the setup's section");
  kitCommit(kit, (k) => edit(k, 'mechanism/lib/scaffold.mjs', "    '.harness/run.json',\n", "    '.harness/run.json',\n    '.harness/secrets.local.json',\n"));
  const q = await plan(kit, root, { home, withUnproven: true });
  assert.deepEqual(q.refusals, []);
  await apply(kit, root, q.id, { home, withUnproven: true });
  assert.ok(read(root, '.gitignore').startsWith(stack), "the setup's section as it was");
  assert.match(read(root, '.gitignore'), /^\.harness\/secrets\.local\.json$/m);
  commitAll(root);
  // Markers that stand twice still stop the plan, by name.
  writeFileSync(file(root, '.gitignore'), `${read(root, '.gitignore')}# >>> agents-harness: a copy\n.context/\n# <<< agents-harness\n`);
  commitAll(root, 'a second section');
  await assert.rejects(plan(kit, root, { home, withUnproven: true }), /\.gitignore: the kit's markers must stand once each, its begin before its end/);

  // The setup finds the kit's section of .gitignore as the plan does, whatever its wording: its own
  // section of the stack's files goes before it, so the kit's section keeps the last word.
  const STACK = '# The stack\n\n## Needs\n\n- A server.\n\n## Options\n\n### Node\n\nIts strengths, costs and sources.\n\n### Deno\n\nIts strengths, costs and sources.\n\n## Choice\n\nNode.\n';
  const server = await prepared(kit, {
    answers: { ...ANSWERS, packs: [{ id: 'node-server' }], stack: '.context/rounds/stack-decision.md' },
    files: { '.context/rounds/stack-decision.md': STACK, 'package.json': '{ "name": "server", "private": true }\n' },
  });
  const worded = read(server, '.gitignore').replace(/^# >>> agents-harness: .*$/m, '# >>> agents-harness: an older wording of the begin line');
  writeFileSync(file(server, '.gitignore'), worded);
  commitAll(server, 'the section as an older kit worded it');
  const setup = setupCli(kit, server);
  assert.equal(setup.status, 0, setup.stderr);
  const after = read(server, '.gitignore');
  assert.ok(after.indexOf('# <<< end of the stack files (agents-harness)') < after.indexOf('# >>> agents-harness: an older wording'), "the stack's section before the kit's");
  assert.equal(after.split('# >>> agents-harness: an older wording').length - 1, 1, "the kit's section once");
});

test("C45: the private context is the developer's: kept as a link or as a repository of its own, the kit writes nothing in it, says so, and never stops a plan", async () => {
  const kit = kitClone();
  // His private repository of the context, cloned in: git keeps no empty folder, so the kit's
  // starter folders are not there.
  const root = await prepared(kit);
  const own = folder('private-context');
  git(own, 'init', '-q');
  put(own, 'README.md', read(root, '.context/README.md'));
  put(own, 'handover.md', '# Handover\n');
  commitAll(own, 'the context');
  rmSync(file(root, '.context'), { recursive: true, force: true });
  git(root, 'clone', '-q', own, '.context');
  const before = readdirSync(file(root, '.context')).sort();
  const p = await plan(kit, root, { home });
  assert.deepEqual(p.refusals, [], 'never a refusal');
  assert.ok(!p.changes.some((c) => c.path.startsWith('.context/')), 'nothing written in it');
  assert.match(p.notes.join('\n'), /^\.context is a repository of its own: the private context is the developer's, so the kit writes nothing in it \(\d+ of its starter folders and files are missing there, and stay missing\)\.$/m);
  await apply(kit, root, p.id, { home });
  assert.deepEqual(readdirSync(file(root, '.context')).sort(), before);
  assert.equal(cli(kit, root, 'plan', '.').status, 0);
  // A link into a folder he syncs, one starter folder missing there.
  const linked = await prepared(kit);
  const synced = folder('synced-context');
  cpSync(file(linked, '.context'), synced, { recursive: true });
  rmSync(path.join(synced, 'archive'), { recursive: true });
  rmSync(file(linked, '.context'), { recursive: true, force: true });
  link(synced, file(linked, '.context'));
  const q = await plan(kit, linked, { home });
  assert.deepEqual(q.refusals, []);
  assert.match(q.notes.join('\n'), /^\.context is a link: the private context is the developer's, so the kit writes nothing in it \(1 of its starter folders and files are missing there, and stay missing\)\.$/m);
  await apply(kit, linked, q.id, { home });
  assert.ok(!existsSync(path.join(synced, 'archive')), 'nothing written through the link');
});

test('C46: the composer reads from the project only what git tracks there: a file git does not track is never read, rendered or printed, one at a path the plan writes is refused by name before it is read, and a path any source names holds "/" only', async (t) => {
  const kit = kitClone();
  const SECRET = 'planted-fake-value-46';
  const STACK = '# The stack\n\n## Needs\n\n- A server.\n\n## Options\n\n### Node\n\nIts strengths, costs and sources.\n\n### Deno\n\nIts strengths, costs and sources.\n\n## Choice\n\nNode.\n';
  // A path any source names holds "/" only: a backslash would hide every part before it from the
  // checks (here a link on its way), so it is refused by name, from each source.
  const fresh = repo();
  put(fresh, 'README.md', '# p\n');
  commitAll(fresh, 'the project');
  const away = folder('stack-elsewhere');
  writeFileSync(path.join(away, 'stack.md'), STACK.replace('Node.\n', `Node. SECRET_TOKEN=${SECRET}\n`));
  link(away, file(fresh, 'notes'));
  const answersAt = path.join(folder('answers'), 'answers.json');
  writeFileSync(answersAt, JSON.stringify({ ...ANSWERS, packs: [{ id: 'node-server' }], stack: 'notes\\stack.md' }));
  const viaBackslash = cli(kit, fresh, 'plan', '.', '--answers', answersAt);
  assert.equal(viaBackslash.status, 1, viaBackslash.stdout);
  assert.match(viaBackslash.stderr, /The answers: stack holds a backslash/);
  assert.ok(!(viaBackslash.stdout + viaBackslash.stderr).includes(SECRET), 'nothing behind the link is read');
  const root = await prepared(kit);
  reLock(root, (l) => (l.generated['docs\\agents\\rules\\models.md'] = sha256(read(root, MODELS))));
  commitAll(root, 'a lock naming a path with a backslash');
  await assert.rejects(plan(kit, root, { home }), /\.harness\/lock\.json names "docs\\agents\\rules\\models\.md", which holds a backslash/);
  git(root, 'reset', '-q', '--hard', 'HEAD~1');
  reRecord(root, (parts) => (parts['docs\\agents\\x.md'] = ['x']));
  commitAll(root, 'a record naming a path with a backslash');
  await assert.rejects(plan(kit, root, { home }), /\.harness\/base\.json names "docs\\agents\\x\.md", which holds a backslash/);
  git(root, 'reset', '-q', '--hard', 'HEAD~1');
  const renamed = kitClone();
  kitCommit(renamed, (k) => put(k, 'mechanism/renames.json', JSON.stringify({ renames: { [MODELS]: 'docs\\agents\\rules\\models-old.md' } }, null, 2) + '\n'));
  await assert.rejects(plan(renamed, root, { home }), /The kit would write "docs\\agents\\rules\\models-old\.md", which holds a backslash/);

  // A file there that git does not track, at a path the plan writes, is refused by name before it is
  // read, and the plan then holds its refusals alone: here an ignored local settings file holding a
  // token on one line, which a merge would otherwise show whole in the diff.
  const local = repo();
  put(local, '.gitignore', '.claude/settings.json\n');
  put(local, 'README.md', '# p\n');
  commitAll(local, 'the project');
  put(local, '.claude/settings.json', JSON.stringify({ env: { API_TOKEN: SECRET } }));
  const ignored = await plan(kit, local, { home, answers: ANSWERS });
  assert.ok(ignored.blocked);
  assert.deepEqual(ignored.refusals, ['.claude/settings.json is there and ignored by git, so git holds no copy of it, and the plan would write over it: move it aside (keep its text elsewhere), then plan again.']);
  assert.deepEqual([ignored.changes, ignored.conflicts, ignored.notes, ignored.diff], [[], [], [], ''], 'no change, conflict, note or diff');
  assert.ok(!JSON.stringify(ignored).includes(SECRET), 'nothing of it is in the plan');
  writeFileSync(answersAt, JSON.stringify(ANSWERS));
  const shown = cli(kit, local, 'plan', '.', '--answers', answersAt);
  assert.equal(shown.status, 1);
  assert.match(shown.stdout, /^What stops it \(nothing can be applied until each is resolved\):\n- \.claude\/settings\.json is there and ignored by git/);
  assert.ok(!(shown.stdout + shown.stderr).includes(SECRET), 'nothing of it is printed');

  // The project's own packs are read from the files git tracks alone: a draft not added yet is
  // named, a file the project's rules ignore left out without a word, and neither is read (each
  // in a form the pack's reader would refuse, quoting the line it stops at).
  const PACK = '# Mine pack\n\n> The short block.\n\n- **One rule;** kept short.\n';
  const packed = await prepared(kit, {
    answers: { ...ANSWERS, packs: [{ id: 'mine', local: true }], stack: '.context/rounds/stack-decision.md' },
    files: { '.gitignore': '.context/\ndocs/agents/packs/mine/private.md\n', '.context/rounds/stack-decision.md': STACK, 'docs/agents/packs/mine/pack.md': PACK },
  });
  put(packed, 'docs/agents/packs/mine/private.md', `---\nSECRET_TOKEN=${SECRET}\n---\n\n# Mine: private\n`);
  put(packed, 'docs/agents/packs/mine/draft.md', `---\nDRAFT_TOKEN=${SECRET}\n---\n\n# Mine: draft\n`);
  const tracked = await plan(kit, packed, { home });
  assert.deepEqual(tracked.refusals, []);
  assert.match(tracked.notes.join('\n'), /^docs\/agents\/packs\/mine\/draft\.md is not tracked by git, so the kit does not read it: add it to git to have it composed\.$/m);
  assert.doesNotMatch(tracked.notes.join('\n'), /private\.md/, 'an ignored file, without a word');
  assert.ok(!JSON.stringify(tracked).includes(SECRET), 'neither is read');

  // The two private files are read only to check them, and no message quotes them: an answers
  // file he names, the stack record the answers name.
  writeFileSync(answersAt, `{ "settings": { "constraints": [SECRET_TOKEN=${SECRET}] } }`);
  const unparsed = cli(kit, fresh, 'plan', '.', '--answers', answersAt);
  assert.equal(unparsed.status, 1);
  assert.match(unparsed.stderr, /answers\.json is not valid JSON; nothing was written\./);
  assert.ok(!(unparsed.stdout + unparsed.stderr).includes('SECRET_TOKEN'), 'the parser quotes nothing of it');
  writeFileSync(answersAt, JSON.stringify({ ...ANSWERS, settings: { ...ANSWERS.settings, constraints: [`Keep ${SECRET}\nout.`] } }));
  const valued = cli(kit, fresh, 'plan', '.', '--answers', answersAt);
  assert.equal(valued.status, 1);
  assert.match(valued.stderr, /The answers: settings\.constraints\[0\] holds a control character \(a line break, a tab\)/);
  assert.ok(!(valued.stdout + valued.stderr).includes(SECRET), 'named by its key, never by its value');
  writeFileSync(file(fresh, 'stack.md'), `${STACK.replace('## Choice\n\nNode.\n', '')}SECRET_TOKEN=${SECRET}\n`);
  writeFileSync(answersAt, JSON.stringify({ ...ANSWERS, packs: [{ id: 'node-server' }], stack: 'stack.md' }));
  const unchosen = cli(kit, fresh, 'plan', '.', '--answers', answersAt);
  assert.equal(unchosen.status, 1);
  assert.match(unchosen.stderr, /The stack record the answers name \(stack\) needs ## Choice, each with its text\./);
  assert.ok(!(unchosen.stdout + unchosen.stderr).includes(SECRET), 'nothing of the record is quoted');
  // No message quotes a value of the answers: it names the field and what is allowed.
  for (const [given, field] of [
    [{ packs: [{ id: SECRET }] }, /The answers: packs\[0\]\.id names no stack pack the kit holds/],
    [{ packs: [{ id: SECRET, local: true }] }, /The answers: packs\[0\]\.id, with "local": true, names none of the project's own packs/],
    [{ nonCode: [{ id: SECRET }] }, /The answers: nonCode\[0\]\.id names no non-code pack the kit holds/],
    [{ settings: { ...ANSWERS.settings, ports: { [SECRET.toUpperCase()]: 5173 } } }, /Setting ports: each app is named with lowercase letters, digits and hyphens/],
  ]) {
    writeFileSync(answersAt, JSON.stringify({ ...ANSWERS, ...given }));
    const r = cli(kit, fresh, 'plan', '.', '--answers', answersAt);
    assert.equal(r.status, 1, JSON.stringify(given));
    assert.match(r.stderr, field);
    assert.ok(!(r.stdout + r.stderr).toLowerCase().includes(SECRET), 'never the value given');
  }
  // The review checklist, from an answers file he names: a bad root is named by its field alone.
  writeFileSync(answersAt, JSON.stringify({ ...ANSWERS, software: true, packs: [{ id: 'vite-ts', roots: [`${SECRET}/../src`] }] }));
  const reviewed = cli(kit, fresh, 'review', '.', '--answers', answersAt);
  assert.equal(reviewed.status, 1, reviewed.stdout);
  assert.match(reviewed.stderr, /The answers: packs\[0\]\.roots\[0\] is not a folder inside the project/);
  assert.ok(!(reviewed.stdout + reviewed.stderr).includes(SECRET), 'never the value given');
  // The commands that only read the project read its answers and its lock only as git tracks them.
  const readers = await prepared(kit);
  git(readers, 'rm', '-q', '--cached', '.harness/answers.json');
  git(readers, 'commit', '-q', '--no-verify', '-m', 'the answers out of git');
  writeFileSync(file(readers, '.harness/answers.json'), JSON.stringify({ ...ANSWERS, settings: { ...ANSWERS.settings, agents: { lead: SECRET, workers: [] } } }, null, 2));
  for (const args of [['agents', '.'], ['review', '.']]) {
    const r = cli(kit, readers, ...args);
    assert.equal(r.status, 0, `${args[0]}: ${r.stderr}`);
    assert.match(r.stderr, /\.harness\/answers\.json is not tracked by git yet, so it is not read: commit it, or pass --answers/);
    assert.ok(!(r.stdout + r.stderr).includes(SECRET), `${args[0]} reads nothing git does not track`);
  }
  git(readers, 'add', '.harness/answers.json');
  git(readers, 'rm', '-q', '--cached', '.harness/lock.json');
  git(readers, 'commit', '-q', '--no-verify', '-m', 'the lock out of git');
  assert.match(cli(kit, readers, 'review', '.').stderr, /\.harness\/lock\.json is not tracked by git yet, so it is not read: commit it, or pass --answers/);
  // The check copies the project's own rules only from the files git tracks, never through a link,
  // and finds the agents' tools only in the files git tracks.
  const checked = await prepared(kit);
  put(checked, 'docs/agents/rules/shared.md', '---\npaths:\n  - "src/**"\n---\n\n# Shared\n\n- A rule of its own.\n');
  commitAll(checked, 'a rule of its own');
  writeFileSync(file(checked, '.git/info/exclude'), 'docs/agents/rules/private.md\n.mcp.json\n');
  put(checked, 'docs/agents/rules/private.md', `---\npaths:\n  - "src/**"\n---\n\n# Private\n\n- ${SECRET}\n`);
  put(checked, '.mcp.json', JSON.stringify({ mcpServers: { [SECRET]: { command: 'npx', args: ['x@1.0.0'] } } }));
  const copier = (root, ...args) => spawnSync(process.execPath, [file(root, '.harness/check.mjs'), ...args], { cwd: root, encoding: 'utf8' });
  const copied = copier(checked, '--copies');
  assert.equal(copied.status, 0, copied.stderr);
  assert.ok(existsSync(file(checked, '.claude/rules/shared.md')), 'a tracked rule is copied');
  assert.ok(!existsSync(file(checked, '.claude/rules/private.md')), 'an ignored one never is');
  const looked = copier(checked);
  assert.ok(!(copied.stdout + copied.stderr + looked.stdout + looked.stderr).includes(SECRET), 'nothing git does not track is read');
  const awayCopies = folder('copies-elsewhere');
  rmSync(file(checked, '.claude/rules'), { recursive: true, force: true });
  link(awayCopies, file(checked, '.claude/rules'));
  const through = copier(checked, '--copies');
  assert.equal(through.status, 1, through.stdout);
  assert.match(through.stderr, /\.claude\/rules\/shared\.md lies under \.claude\/rules, a link/);
  assert.deepEqual(readdirSync(awayCopies), [], 'nothing written through the link');
  // A file of the project's own pack that git stores as a link is refused before it is read.
  const STORED_PACK = '# Mine pack\n\n> The short block.\n\n- **One rule;** kept short.\n';
  const storing = await prepared(kit, {
    answers: { ...ANSWERS, packs: [{ id: 'mine', local: true }], stack: '.context/rounds/stack-decision.md' },
    files: { '.gitignore': '.context/\n', '.context/rounds/stack-decision.md': STACK, 'docs/agents/packs/mine/pack.md': STORED_PACK },
  });
  const target = path.join(folder('stored-elsewhere'), 'notes.md');
  writeFileSync(target, `# Notes\n\n- ${SECRET}\n`);
  const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: storing, input: target, encoding: 'utf8' }).trim();
  git(storing, 'update-index', '--add', '--cacheinfo', `120000,${blob},docs/agents/packs/mine/notes.md`);
  git(storing, 'commit', '-q', '--no-verify', '-m', 'a pack file stored as a link');
  writeFileSync(file(storing, 'docs/agents/packs/mine/notes.md'), target);
  const stored = await plan(kit, storing, { home });
  assert.ok(stored.blocked);
  assert.match(stored.refusals.join('\n'), /docs\/agents\/packs\/mine\/notes\.md is stored by git as a link \(mode 120000\)/);
  assert.ok(!JSON.stringify(stored).includes(SECRET));
  // A journal naming one is set aside, never resumed: an apply records "/" only.
  kitCommit(kit, (k) => {
    kitGuide(k);
    kitQuality(k);
  });
  const undo = jam(root, MODELS);
  if (!undo) return t.skip(UNJAMMABLE);
  try {
    await apply(kit, root, (await plan(kit, root, { home })).id, { home }).catch(() => null);
  } finally {
    undo();
  }
  const journalFile = path.join(root, '.git', 'harness-apply.json');
  const journal = JSON.parse(readFileSync(journalFile, 'utf8'));
  journal.changes.find((c) => c.path === MODELS).path = MODELS.replaceAll('/', '\\');
  const entries = journal.changes.map((c) => [c.path, c.folder ? 'folder' : c.before, c.folder ? null : c.after]);
  journal.id = createHash('sha256').update(JSON.stringify({ changes: entries, conflicts: journal.conflicts.map((c) => c?.text) })).digest('hex').slice(0, 16);
  writeFileSync(journalFile, JSON.stringify(journal));
  const set = await plan(kit, root, { home });
  assert.ok(!set.resumed, 'the journal is set aside');
  assert.match(set.notes.join('\n'), /an apply that stopped half way left this journal, and it is not what an apply records, so it is set aside/);
});
