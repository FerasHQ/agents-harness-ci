/**
 * The project's own choices (`mechanism/situations.md`, "The project's own choices"): what he changes
 * in a project by talking to its agent, through the files a project holds, as its agents and git run
 * them. No kit stands beside them but where an update is what is tested.
 */

import './isolate.mjs';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENTS } from '../lib/agents.mjs';
import { plan, apply } from '../lib/plan.mjs';
import { agentSettings } from '../lib/render.mjs';
import { checkProject } from '../project/check.mjs';
import { holdsInWords, numbersIn } from '../project/choices.mjs';
import { HEARS, context, isMade, judge, makeChoice, parseChoice, recordLevels, seedRecord } from '../project/guard.mjs';
import { commitAll, compose } from './composed.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const tmp = (prefix) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const git = (cwd, ...args) => spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
const ok = (cwd, ...args) => {
  const r = git(cwd, ...args);
  assert.equal(r.status, 0, `git ${args.join(' ')}\n${r.stdout}${r.stderr}`);
  return r.stdout.trim();
};
const read = (root, rel) => readFileSync(path.join(root, ...rel.split('/')), 'utf8');
const json = (root, rel) => JSON.parse(read(root, rel).replace(/^\uFEFF/, ''));
const put = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, ...rel.split('/'))), { recursive: true });
  writeFileSync(path.join(root, ...rel.split('/')), text);
};

/** The agents' shells as the kit knows them, and his own terminal, whatever runs these tests. */
const shellOf = (who) => {
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key === 'CLAUDECODE' || /^CODEX_(SANDBOX|THREAD_ID)/.test(key)) delete env[key];
  return { ...env, ...({ claude: { CLAUDECODE: '1' }, codex: { CODEX_THREAD_ID: 't' }, him: {} }[who]) };
};

/**
 * A project with the files an agent meets there, its lines dev → main, its own origin, on `dev`, and
 * git's hooks of the kit's: what the composer writes, less what these tests do not read.
 */
function project({ lead = 'claude', answers = {} } = {}) {
  const base = tmp('choices-');
  const root = path.join(base, 'app');
  mkdirSync(root);
  ok(root, 'init', '-q', '-b', 'dev');
  for (const name of ['guard', 'choices', 'hooks', 'check']) {
    mkdirSync(path.join(root, '.harness'), { recursive: true });
    copyFileSync(path.join(KIT, 'mechanism', 'project', `${name}.mjs`), path.join(root, '.harness', `${name}.mjs`));
  }
  put(root, '.harness/guard.json', JSON.stringify({ working: 'dev', release: ['main'], lead, grants: [], buttons: [], refused: [], packs: [] }));
  put(root, '.harness/answers.json', `${JSON.stringify(answers, null, 2)}\n`);
  // Its gate passes: the script names the kit's check, which this bare project has nothing for.
  put(root, 'package.json', JSON.stringify({ scripts: { check: 'node -e 0 .harness/check.mjs' } }));
  put(root, 'a.txt', 'one');
  ok(root, 'add', '-A');
  ok(root, 'commit', '-q', '-m', 'one');
  const origin = path.join(base, 'origin.git');
  ok(base, 'init', '-q', '--bare', origin);
  ok(root, 'remote', 'add', 'origin', origin);
  ok(root, 'push', '-q', 'origin', 'dev', 'dev:main');
  assert.equal(spawnSync(process.execPath, ['.harness/hooks.mjs', 'install'], { cwd: root, env: shellOf('him') }).status, 0);
  return root;
}

/** A project composed from these answers, as the kit writes it. */
async function composed(answers) {
  const root = tmp('choices-composed-');
  const done = await compose(root, answers);
  return { root, done };
}

/** The project's command, run in a shell of `who`'s: its status, and what it said. */
const choose = (root, who, ...words) => {
  const r = spawnSync(process.execPath, [path.join(root, '.harness', 'choices.mjs'), ...words], { cwd: root, encoding: 'utf8', env: shellOf(who) });
  return { status: r.status, out: `${r.stdout}${r.stderr}` };
};

/** What the guard answers an agent's command: `allow`, `ask` or `deny`, with its reason. */
function guard(root, command, { agent = 'claude', mode = 'default', session = 's1', cwd = root } = {}) {
  const r = spawnSync(process.execPath, [path.join(root, '.harness', 'guard.mjs'), '--agent', agent], { cwd, encoding: 'utf8', input: JSON.stringify({ cwd, session_id: session, permission_mode: mode, tool_name: 'Bash', tool_input: { command } }) });
  const said = r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  return { verdict: said?.permissionDecision ?? 'allow', reason: said?.permissionDecisionReason ?? '' };
}
const v = (...args) => guard(...args).verdict;

/** An agent's command as it goes: the guard first, his button clicked where it shows, then the command. */
function run(root, words, { agent = 'claude', click = true, ...more } = {}) {
  const command = `node .harness/choices.mjs ${words.map((w) => (/^[\w.:/=-]+$/.test(w) ? w : `"${w}"`)).join(' ')}`;
  const { verdict, reason } = guard(root, command, { agent, ...more });
  if (verdict === 'deny' || (verdict === 'ask' && !click)) return { verdict, reason, out: '' };
  return { verdict, reason, ...choose(root, agent, ...words) };
}

/**
 * A real push of an agent's, its guard asked first: whether each let it through. Where his button shows
 * he does not click, and the push is tried all the same, after another command, as in a spelling the
 * guard cannot read: git's hook has the last word.
 */
function push(root, args, { agent = 'claude', ...more } = {}) {
  const { verdict } = guard(root, `git push ${args}`, { agent, ...more });
  if (verdict === 'ask') guard(root, 'node --version', { agent, ...more });
  const r = spawnSync('git', ['push', ...args.split(' ')], { cwd: root, encoding: 'utf8', env: shellOf(agent) });
  return `${verdict} ${r.status === 0 ? 'pushed' : 'held'}`;
}
const record = (root) => json(root, '.git/harness-levels.json');
/** The round's end brought to now: its hour is past. */
const pastItsHour = (root) => {
  const kept = record(root);
  put(root, '.git/harness-levels.json', JSON.stringify({ ...kept, given: kept.given.map((g) => ({ ...g, until: g.until && new Date(Date.now() - 1000).toISOString() })) }));
};

test('P1: one command of the project, with no kit on the machine, says what holds and moves acts to a level, in its answers and from that command on', () => {
  const root = project({ answers: { settings: { agents: { lead: 'Claude Code' } }, packs: [] } });
  const before = choose(root, 'claude');
  assert.equal(before.status, 0);
  assert.match(before.out, /On his word, with nothing to click: commits, branches, merges and pull requests; pushing dev, forward only; deleting a remote branch already on dev\./);
  assert.match(before.out, /His word, then his button, last in the round after its report: promoting dev to main; tags; another remote; hosted databases, storage, functions and secrets; a Claude Code plugin in the project\./);
  assert.doesNotMatch(before.out, /Refused to agents|Given|own scripts/, 'what is not so is not said');

  assert.equal(v(root, 'git push origin v1'), 'allow', 'a branch by that name, for all the guard knows');
  ok(root, 'tag', 'v1');
  assert.equal(v(root, 'git push origin v1'), 'ask');
  // Several at once, a kind of what is never done, and a command of the project's own.
  assert.match(choose(root, 'him', 'word', 'tags, reset-hard').out, /^Done: reset-hard \(git reset --hard\), tags: on his word, with nothing to click, for this project, until changed\.\nIt is in \.harness\/answers\.json: commit that file on his word/);
  assert.equal(choose(root, 'him', 'refused', 'cmd:gh pr merge,push').status, 0);
  assert.deepEqual(json(root, '.harness/answers.json'), { settings: { agents: { lead: 'Claude Code' }, grants: ['reset-hard', 'tags'], refused: ['cmd:gh pr merge', 'push'] }, packs: [] }, 'his other answers untouched');
  assert.deepEqual(record(root).levels, { grants: ['reset-hard', 'tags'], buttons: [], refused: ['cmd:gh pr merge', 'push'] });
  for (const [command, verdict] of [['git push origin v1', 'allow'], ['git reset --hard', 'allow'], ['git push origin dev', 'deny'], ['gh pr merge 3', 'deny']]) assert.equal(v(root, command), verdict, command);
  assert.equal(push(root, 'origin v1'), 'allow pushed', "git's hook holds the same");
  // Each act has one level: moved, it leaves the other; `default` names it nowhere; a command on his word is one no list names.
  assert.equal(choose(root, 'him', 'button', 'tags').status, 0);
  assert.equal(choose(root, 'him', 'default', 'push,reset-hard').status, 0);
  assert.equal(choose(root, 'him', 'word', 'cmd:gh pr merge').status, 0);
  assert.deepEqual(json(root, '.harness/answers.json').settings, { agents: { lead: 'Claude Code' }, grants: [], buttons: ['tags'], refused: [] });
  // The file's own form is kept: a byte-order mark, CRLF, its indent.
  put(root, '.harness/answers.json', '\uFEFF{\r\n\t"settings": {\r\n\t\t"refused": "tags"\r\n\t}\r\n}\r\n');
  assert.equal(choose(root, 'him', 'refused', 'remotes').status, 0);
  assert.equal(read(root, '.harness/answers.json'), '\uFEFF{\r\n\t"settings": {\r\n\t\t"refused": [\r\n\t\t\t"tags",\r\n\t\t\t"remotes"\r\n\t\t]\r\n\t}\r\n}\r\n');

  // What it cannot read changes nothing, and says what it takes.
  const held = [read(root, '.harness/answers.json'), read(root, '.git/harness-levels.json')];
  for (const [words, why] of [
    [['allow', 'tags'], /"allow" is no choice: say word, button, refused or default/],
    [['word'], /word takes the acts it moves: push, delete-merged, tags/],
    [['word', 'deploy'], /"deploy" is none of the acts here/],
    [['word', 'promote:staging'], /"promote:staging" is none of the acts here/],
    [['word', 'cmd:'], /"cmd:" is none of the acts here/],
    [['word', 'tags', '--forever'], /"--forever" is no option here/],
    [['word', 'tags', '--round', '169'], /a round lasts from 1 to 168 hours \(not "169"\)/],
    [['word', 'tags', '--round=0'], /a round lasts from 1 to 168 hours/],
    [['word', 'tags', '--round=soon'], /a round lasts from 1 to 168 hours/],
    [['word', 'force-push', '--on'], /--on takes the one case/],
    [['word', 'force-push', '--on', '--round'], /--on takes the one case/],
    [['word', 'force-push', '--on', 'task/*'], /--on names one branch, tag or remote, plainly/],
    [['word', 'force-push', '--on', 'HEAD'], /--on names one branch/],
    [['word', 'outside,tags', '--on', 'x'], /choose them apart/],
    [['end', 'tags'], /end takes nothing more/],
    [['own', '.harness/hooks.mjs'], /own takes the reason after the file/],
    [['own'], /own names a script of the kit's/],
    [['kit', '.harness/hooks.mjs', 'x'], /kit takes the file alone/],
  ]) {
    const said = choose(root, 'him', ...words);
    assert.equal(said.status, 2, words.join(' '));
    assert.match(said.out, why);
    assert.match(said.out, /^Nothing changed: /);
  }
  assert.deepEqual([read(root, '.harness/answers.json'), read(root, '.git/harness-levels.json')], held);
  // A project older than its answers file is told so; a round's permission needs none.
  rmSync(path.join(root, '.harness', 'answers.json'));
  assert.match(choose(root, 'him', 'word', 'tags').out, /Nothing changed: this project keeps no \.harness\/answers\.json yet/);
  assert.equal(choose(root, 'him', 'word', 'tags', '--round').status, 0);
});

test("P2: a permission for one round holds in the guard and in git's hook alike, in every worktree, until it ends or its hour, then the project's level is back; in no committed file", () => {
  const root = project();
  ok(root, 'commit', '-q', '--allow-empty', '-m', 'two');
  assert.equal(push(root, 'origin dev'), 'allow pushed');
  const answers = read(root, '.harness/answers.json');
  assert.equal(push(root, 'origin origin/dev:main'), 'ask held', 'main takes his button, and none was clicked');
  // For the round: one button as it is given, then none for the act, however often.
  assert.equal(run(root, ['word', 'promote:main,tags', '--round']).verdict, 'ask');
  assert.equal(push(root, 'origin origin/dev:main'), 'allow pushed');
  const { given, levels } = record(root);
  assert.deepEqual(given.map(({ act, level, on }) => [act, level, on]), [['promote:main', 'word', null], ['tags', 'word', null]]);
  const hours = (Date.parse(given[0].until) - Date.now()) / 3600000;
  assert.ok(hours > 23.9 && hours <= 24, `24 hours where none are said (${hours})`);
  assert.deepEqual(levels, { grants: [], buttons: [], refused: [] }, "the project's levels are as they were");
  assert.equal(read(root, '.harness/answers.json'), answers);
  assert.equal(ok(root, 'status', '--porcelain'), '', 'nothing to commit');
  assert.match(choose(root, 'claude').out, /Given for this round, until `end` or 20\d\d-\d\d-\d\d \d\d:\d\d UTC: promoting dev to main: on his word\./);
  // In another worktree of the clone too.
  const other = path.join(path.dirname(root), 'other');
  ok(root, 'worktree', 'add', '-q', '-b', 'side', other);
  ok(other, 'tag', 'v1');
  assert.equal(push(other, 'origin v1'), 'allow pushed');
  // Ended, on his word alone: his button is back.
  const over = run(other, ['end']);
  assert.deepEqual([over.verdict, over.status], ['allow', 0]);
  ok(root, 'tag', 'v2');
  assert.equal(push(root, 'origin v2'), 'ask held');
  // Its hour past, it is over by itself, in both.
  run(root, ['word', 'tags', '--round', '2']);
  assert.equal(v(root, 'git push origin v2'), 'allow');
  pastItsHour(root);
  assert.equal(push(root, 'origin v2'), 'ask held');
  assert.doesNotMatch(choose(root, 'claude').out, /Given/);
  // A round can narrow, with nothing to click, and gives the act back at its end.
  assert.equal(run(root, ['refused', 'push', '--round']).verdict, 'allow');
  ok(root, 'commit', '-q', '--allow-empty', '-m', 'three');
  assert.equal(push(root, 'origin dev'), 'deny held');
  for (const words of ['word push --round 1', 'word push', 'default push']) assert.equal(v(root, `node .harness/choices.mjs ${words}`), 'ask', `not undone unasked: ${words}`);
  run(root, ['end']);
  assert.equal(push(root, 'origin dev'), 'allow pushed');
  // A road the project named takes the round's level too, and one named for the round alone is held.
  assert.equal(choose(root, 'him', 'button', 'cmd:vercel deploy').status, 0);
  run(root, ['word', 'cmd:vercel deploy', '--round']);
  assert.equal(v(root, 'vercel deploy --prod'), 'allow');
  run(root, ['refused', 'cmd:gh pr merge', '--round']);
  assert.equal(v(root, 'gh pr merge 4'), 'deny');
  run(root, ['end']);
  assert.deepEqual([v(root, 'vercel deploy --prod'), v(root, 'gh pr merge 4')], ['ask', 'allow']);
});

test('P3: a permission for one case covers that branch, tag, remote, file or folder and nothing else, and goes before a wider one', () => {
  const root = project();
  const diverge = (name) => {
    ok(root, 'switch', '-q', '-c', name, 'dev');
    ok(root, 'commit', '-q', '--allow-empty', '-m', `${name} one`);
    assert.equal(push(root, `origin ${name}`), 'allow pushed');
    ok(root, 'commit', '-q', '--amend', '--allow-empty', '-m', `${name} two`);
  };
  for (const name of ['task/x', 'task/y']) diverge(name);
  assert.equal(push(root, '--force origin task/x'), 'deny held');
  assert.equal(run(root, ['word', 'force-push', '--on', 'task/x']).verdict, 'ask');
  // The branch the act names, whatever is checked out; by each spelling; and no other, in one command with it either.
  for (const [command, verdict] of [
    ['git push --force origin task/x', 'allow'], ['git push origin +task/x', 'allow'], ['git push -f origin HEAD:refs/heads/task/x', 'allow'],
    ['git push --force origin task/y', 'deny'], ['git push --force', 'deny'], ['git push -f origin task/x task/y', 'deny'], ['git push origin +task/y', 'deny'], ['git push --force --all origin', 'deny'],
    ['git reset --hard', 'deny'],
  ]) assert.equal(v(root, command), verdict, command);
  assert.equal(push(root, '--force origin task/y'), 'deny held');
  assert.equal(push(root, '--force origin task/x'), 'allow pushed', "git's hook knows the case too");
  assert.match(choose(root, 'claude').out, /Given until taken back, for task\/x alone: a forced push: on his word\./);
  // An act that names nothing goes by the branch checked out, the one the command moves to first with it.
  run(root, ['word', 'reset-hard', '--on', 'task/x', '--round']);
  assert.equal(v(root, 'git reset --hard'), 'deny', 'task/y is checked out');
  assert.equal(v(root, 'git switch task/x && git reset --hard'), 'allow');
  ok(root, 'switch', '-q', 'task/x');
  assert.equal(v(root, 'git reset --hard HEAD~1'), 'allow');
  assert.equal(v(root, 'git switch task/y && git reset --hard'), 'deny');
  assert.equal(push(root, '--force origin task/y'), 'deny held', 'what the push names, in both, though task/x is checked out');
  choose(root, 'him', 'word', 'mass-push', '--round');
  assert.equal(v(root, 'git push --force --all origin'), 'deny', 'every branch at once is no one case');
  // A tag, a remote, a line.
  ok(root, 'tag', 'v1');
  ok(root, 'tag', 'v2');
  run(root, ['word', 'tags', '--on', 'v1']);
  run(root, ['word', 'remotes', '--on', 'mirror']);
  assert.deepEqual(['git push origin v1', 'git push origin v2', 'git push origin --tags', 'git push mirror task/x', 'git push upstream task/x'].map((c) => v(root, c)), ['allow', 'ask', 'ask', 'allow', 'ask']);
  assert.equal(push(root, 'origin v1'), 'allow pushed');
  assert.equal(push(root, 'origin v2'), 'ask held');
  // A file or a folder, for the kinds about paths, and what is in it.
  const outside = tmp('choices-outside-').replaceAll('\\', '/');
  const ctx = (cwd) => ({ ...context(cwd, { agent: 'claude', mode: 'default' }), tempDirs: [] });
  const write = (file) => judge({ tool_name: 'Write', tool_input: { file_path: file, content: 'x' } }, ctx(root)).verdict;
  assert.equal(write(`${outside}/exports/a.csv`), 'deny');
  assert.equal(choose(root, 'him', 'word', 'outside', '--on', `${outside}/exports`, '--round').status, 0);
  assert.deepEqual([`${outside}/exports/a.csv`, `${outside}/exports/deep/b.csv`, `${outside}/exports2/a.csv`, `${outside}/a.csv`].map(write), ['allow', 'allow', 'deny', 'deny']);
  assert.equal(write(`${outside}/exports/../a.csv`), 'deny');
  const caseOf = (on) => parseChoice(['word', 'outside', '--on', on], { working: 'dev', release: ['main'] }, root);
  assert.equal(caseOf('~/exports').on, path.join(os.homedir(), 'exports').replace(/^[a-z](?=:)/, (d) => d.toUpperCase()));
  if (process.platform === 'win32') assert.equal(caseOf('/c/exports/x').on, 'C:\\exports\\x', "Git Bash's way");
  for (const on of ['$HOME/x', '%APPDATA%/x', '$env:APPDATA/x', 'C:/x/*']) assert.match(caseOf(on).problem, /--on takes the path written whole/, on);
  // `.git`, lifted, is written as any file inside the folder; another repository's is outside still.
  assert.equal(write(path.join(root, '.git', 'info', 'exclude')), 'deny');
  choose(root, 'him', 'word', 'git-folder', '--on', '.git/info/exclude', '--round');
  assert.deepEqual([path.join(root, '.git', 'info', 'exclude'), path.join(root, '.git', 'config'), `${outside}/.git/info/exclude`].map(write), ['allow', 'deny', 'deny']);
  // The case goes before the round's: all branches for the round, but one.
  run(root, ['refused', 'force-push', '--on', 'task/y']);
  run(root, ['word', 'force-push', '--round']);
  assert.deepEqual(['git push --force origin task/z', 'git push --force origin task/y', 'git push --force origin task/z task/y'].map((c) => v(root, c)), ['allow', 'deny', 'deny']);
  // A case given before, and narrowed for every case since, is narrowed with the rest while that lasts.
  run(root, ['end']);
  assert.equal(v(root, 'git push --force origin task/x'), 'allow');
  run(root, ['refused', 'force-push', '--round']);
  ok(root, 'switch', '-q', 'task/x');
  ok(root, 'commit', '-q', '--amend', '--allow-empty', '-m', 'task/x three');
  assert.equal(push(root, '--force origin task/x'), 'deny held');
  run(root, ['end']);
  assert.equal(v(root, 'git push --force origin task/x'), 'allow');
  // Where the command moves to another folder or branch, the case is that one's; where its words do not say, none that widens.
  const tree = path.join(path.dirname(root), 'tree').replaceAll('\\', '/');
  ok(root, 'worktree', 'add', '-q', tree, 'task/y');
  ok(root, 'switch', '-q', 'task/x');
  for (const act of ['reset-hard', 'hosted']) choose(root, 'him', 'word', act, '--on', 'task/x');
  for (const [command, verdict] of [
    ['git reset --hard', 'allow'], [`cd "${tree}" && git reset --hard`, 'deny'], ['cd "$SOMEWHERE" && git reset --hard', 'deny'], ['git switch - && git reset --hard', 'deny'],
    ['git switch dev && git reset --hard', 'deny'], ['git switch -c task/new && git reset --hard', 'deny'], ['git checkout HEAD~1 && git reset --hard', 'deny'],
    ['git checkout a.txt && git reset --hard', 'allow'], [`cd "${root.replaceAll('\\', '/')}" && git reset --hard`, 'allow'], ['cd .harness && git reset --hard', 'allow'],
  ]) assert.equal(v(root, command), verdict, command);
  const onSupabase = (command) => judge({ tool_name: 'Bash', tool_input: { command } }, { ...context(root, { agent: 'claude', mode: 'default' }), packs: ['supabase'] }).verdict;
  choose(root, 'him', 'word', 'hosted');
  choose(root, 'him', 'refused', 'hosted', '--on', 'task/x');
  assert.deepEqual(['supabase db push', 'git checkout a.txt && supabase db push', 'git switch - && supabase db push', 'git switch dev && supabase db push'].map(onSupabase), ['deny', 'deny', 'deny', 'allow'], 'a narrowing holds where the branch is not known');
  // For the project, a narrowing ends the rounds and the cases that went further, his yes or not.
  for (const [given, narrowed, command] of [[['word', 'push', '--on', 'dev'], ['refused', 'push'], 'git push origin dev'], [['word', 'reset-hard', '--on', 'task/x'], ['default', 'reset-hard'], 'git reset --hard'], [['word', 'tags', '--round'], ['refused', 'tags'], 'git push origin v2']]) {
    choose(root, 'him', ...given);
    assert.equal(v(root, command), 'allow', given.join(' '));
    assert.equal(run(root, narrowed).verdict, 'allow', narrowed.join(' '));
    assert.equal(v(root, command), 'deny', narrowed.join(' '));
    choose(root, 'him', 'default', given[1]);
  }
  // By the kit's own command too.
  choose(root, 'him', 'word', 'tags', '--round');
  recordLevels(root, { refused: ['tags'] }, ['refused']);
  assert.equal(v(root, 'git push origin v2'), 'deny');
  recordLevels(root, { refused: [] }, ['refused']);
  run(root, ['word', 'tags', '--on', 'v1']);
  // It outlives the round, until taken back, on his word alone.
  run(root, ['end']);
  assert.equal(v(root, 'git push origin v1'), 'allow');
  assert.equal(run(root, ['default', 'tags', '--on', 'v1']).verdict, 'allow');
  assert.equal(v(root, 'git push origin v1'), 'ask');
});

test('P4: what narrows or ends passes on his word; what widens takes his button, for exactly that change; a worker and another agent choose nothing', () => {
  const root = project();
  const command = (words) => `node .harness/choices.mjs ${words}`;
  // Narrowing, ending, giving back, asking: nothing to click.
  for (const words of ['', 'show', 'refused tags', 'button push', 'button "cmd:gh pr merge"', 'end', 'default "push"', 'default tags --on v1', 'refused push --round 48', 'kit .harness/hooks.mjs', 'refused "promote:main" --on main']) assert.equal(v(root, command(words)), 'allow', words);
  // Widening, on each of its ways: a level up, for good, for a round, for a case; a script made the project's own.
  for (const words of ['word tags', 'button reset-hard', 'word tags --round', 'word force-push --on task/x', 'word "promote:main" --on main --round 3', 'own .harness/hooks.mjs "our own gate"']) {
    const said = guard(root, command(words));
    assert.equal(said.verdict, 'ask', words);
    assert.match(said.reason, /takes his button in this project\. Asked once, now: the round then goes on without it\./);
    assert.equal(v(root, command(words), { mode: 'bypassPermissions' }), 'deny', `nothing judges whether he said it: ${words}`);
    assert.equal(v(root, command(words), { agent: 'codex' }), 'deny', `not the lead: ${words}`);
  }
  assert.match(guard(root, command('word force-push --on task/x --round 5')).reason, /force-push \(a forced push\): on his word, with nothing to click, for task\/x alone, for this round, 5 hours at most\) takes his button/);
  // Declined, or run where no button showed for it, it changes nothing.
  assert.equal(run(root, ['word', 'tags', '--round'], { click: false }).verdict, 'ask');
  const unasked = project();
  assert.match(choose(unasked, 'claude', 'word', 'tags', '--round').out, /Nothing changed: it goes further than he allowed so far, and his yes was not given for it in this command/);
  assert.equal(existsSync(path.join(unasked, '.git', 'harness-levels.json')), false);
  // His button shown for one change is none for another: more acts, another case, more hours, for good.
  for (const other of [['word', 'tags,hosted', '--round'], ['word', 'tags'], ['word', 'tags', '--round', '48'], ['word', 'force-push', '--round']]) {
    guard(root, command('word tags --round'));
    assert.equal(choose(root, 'claude', ...other).status, 1, other.join(' '));
  }
  // Given for a case or a round, it widens again to be for every case, for longer, or for good; the same again does not.
  assert.equal(run(root, ['word', 'force-push', '--on', 'task/x', '--round', '5']).status, 0);
  for (const [words, verdict] of [
    [['word', 'force-push', '--on', 'task/x', '--round', '5'], 'allow'],
    [['word', 'force-push', '--on', 'task/x', '--round', '2'], 'allow'],
    [['button', 'force-push', '--on', 'task/x', '--round', '3'], 'allow'],
    [['word', 'force-push', '--on', 'task/y', '--round', '5'], 'ask'],
    [['word', 'force-push', '--round', '5'], 'ask'],
    [['word', 'force-push', '--on', 'task/x', '--round', '12'], 'ask'],
    [['word', 'force-push', '--on', 'task/x'], 'ask'],
    [['word', 'force-push'], 'ask'],
  ]) assert.equal(v(root, command(words.join(' '))), verdict, words.join(' '));
  // The same again, with no yes, leaves the end where his yes put it.
  const end = record(root).given[0].until;
  assert.equal(choose(root, 'claude', 'word', 'force-push', '--on', 'task/x', '--round', '5').status, 0);
  assert.equal(record(root).given[0].until, end);
  // Nor does a narrower case, taken from what was given for more, outlive it.
  const wider = project();
  run(wider, ['word', 'tags', '--round', '3']);
  const kept = record(wider);
  const soon = new Date(Date.now() + 2.5 * 3600000).toISOString();
  put(wider, '.git/harness-levels.json', JSON.stringify({ ...kept, given: kept.given.map((g) => ({ ...g, until: soon })) }));
  assert.equal(v(wider, command('word tags --on v1 --round 3')), 'allow');
  assert.equal(choose(wider, 'claude', 'word', 'tags', '--on', 'v1', '--round', '3').status, 0);
  assert.deepEqual(record(wider).given.map((g) => [g.on, g.until]), [[null, soon], ['v1', soon]]);
  // A case with no end lends none to the round it stands beside.
  run(wider, ['word', 'tags', '--on', 'v2']);
  assert.equal(v(wider, command('word tags --round 12')), 'ask');
  // Two in one command are one button that says both.
  const both = guard(wider, `${command('word hosted --round')} && ${command('word force-push --on task/x')}`);
  assert.equal(both.verdict, 'ask');
  assert.match(both.reason, /\(hosted: on his word[\s\S]*\n[^\n]*\(force-push \(a forced push\): on his word/);
  // The kit's own command reads the same: a round's permission is no reason to make it the project's unasked.
  run(root, ['word', 'tags', '--round']);
  assert.equal(v(root, 'node /kit/mechanism/bin/harness.mjs answer . settings.grants tags'), 'ask');
  assert.equal(v(root, command('word tags')), 'ask', "nor is it for the project's own");
  // Written from the project's root first, as agents do; another checkout's, or after a move elsewhere, is refused.
  const here = root.replaceAll('\\', '/');
  assert.equal(v(root, `cd "${here}" && node .harness/choices.mjs refused hosted`), 'allow');
  assert.equal(v(root, `node "${here}/.harness/choices.mjs" word hosted`), 'ask');
  for (const c of [`cd "${here}" && node .harness/choices.mjs refused hosted`, 'cd ../.. && node .harness/choices.mjs refused hosted', `Set-Location "${here}"; node .harness/choices.mjs refused hosted`, 'node ../../.harness/choices.mjs refused hosted']) {
    mkdirSync(path.join(root, 'apps', 'web'), { recursive: true });
    assert.equal(v(root, c, { cwd: path.join(root, 'apps', 'web') }), 'allow', `from a folder of the project: ${c}`);
  }
  const elsewhere = project().replaceAll('\\', '/');
  for (const c of [`node "${elsewhere}/.harness/choices.mjs" refused tags`, `cd "${elsewhere}" && node .harness/choices.mjs refused tags`]) assert.match(guard(root, c).reason, /another checkout's choices are made in a session of its own/, c);
  // A worker chooses nothing, not even less; no agent speaks for him.
  assert.match(guard(root, command('hear --agent codex')).reason, /only what he types in the conversation is his number/);
  put(root, '.harness/run.json', JSON.stringify({ branch: 'task/x' }));
  for (const words of ['refused tags', 'word tags', 'end']) assert.match(guard(root, command(words)).reason, /is the lead's to change, on his word/, words);
  assert.equal(v(root, command('')), 'allow', 'it may read them');
});

test("P4, by what a choice leaves: after another in its command, for fewer hours, and where a wider round stands under it", () => {
  const root = project();
  ok(root, 'tag', 'v1');
  const command = (words) => `node .harness/choices.mjs ${words}`;
  // Choices chained: the second is judged after the first, and so is what the command does next.
  run(root, ['word', 'tags', '--round']);
  assert.equal(v(root, 'git push origin v1'), 'allow');
  assert.equal(v(root, `${command('end')} && ${command('word tags --round 24')}`), 'ask', 'given again after its end is given anew');
  assert.equal(v(root, `${command('end')} && git push origin v1`), 'ask');
  assert.equal(v(root, `${command('refused push')} && git push origin dev`), 'deny');
  assert.equal(v(root, command('word tags --round 24')), 'allow', 'the same again, alone, is the same permission');
  run(root, ['end']);
  // A narrowing for fewer hours than one that stands asks nothing, and lifts nothing sooner.
  run(root, ['refused', 'push', '--round', '48']);
  assert.equal(run(root, ['refused', 'push', '--round', '1']).verdict, 'allow');
  assert.ok((Date.parse(record(root).given[0].until) - Date.now()) / 3600000 > 47);
  run(root, ['end']);
  // A case he refused, given back while a round has every other on his word: no further than the project's level unasked.
  run(root, ['refused', 'tags', '--on', 'v1']);
  run(root, ['word', 'tags', '--round']);
  assert.equal(v(root, 'git push origin v1'), 'deny');
  assert.equal(run(root, ['default', 'tags', '--on', 'v1'], { click: false }).verdict, 'ask');
  run(root, ['end']);
  assert.equal(run(root, ['default', 'tags', '--on', 'v1']).verdict, 'allow');
  assert.equal(v(root, 'git push origin v1'), 'ask');
});

test('P5: a lead that shows no button asks for his number; typed by him in that session it is his yes, once, and nothing an agent sends is', () => {
  const root = project({ lead: 'codex' });
  const codex = { agent: 'codex' };
  /** What he types in the conversation, as Codex hands it to the project's hook. */
  const types = (prompt, { session = 's1', who = 'him' } = {}) => {
    const r = spawnSync(process.execPath, ['.harness/choices.mjs', 'hear', '--agent', 'codex'], { cwd: root, encoding: 'utf8', env: shellOf(who), input: JSON.stringify({ session_id: session, hook_event_name: 'UserPromptSubmit', prompt }) });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput.additionalContext : '';
  };
  const asks = (command, more = {}) => {
    const { verdict, reason } = guard(root, command, { ...codex, ...more });
    assert.equal(verdict, 'deny', command);
    return /typing (\d{4}), alone, in this conversation says yes/.exec(reason)?.[1] ?? reason;
  };
  // A choice: done as he types it, by the hook, for Codex's shell may not write the git folder.
  const choice = 'node .harness/choices.mjs word "promote:main" --round 48';
  const number = asks(choice);
  assert.match(number, /^\d{4}$/);
  assert.match(guard(root, choice, codex).reason, /it is done as he types it, with nothing to run again/);
  assert.equal(asks(choice), number, 'the same number while it waits');
  // Not a yes: the number in a question, in a no, or in a text he pasted.
  for (const prompt of [`what does ${number} do?`, `${number}?`, `لا ${number}`, `no, not ${number}`, `the log says ${number} was refused`, `${number} لا`, `x${number}`, `${number}-`]) assert.equal(types(prompt), '', prompt);
  // Not his: another number, another session, an agent's own shell.
  const wrong = number === '3141' ? '2718' : '3141';
  assert.equal(types(`yes ${wrong}`), '');
  assert.equal(types(number, { session: 's2' }), '');
  for (const who of ['claude', 'codex']) assert.equal(types(number, { who }), '', who);
  assert.equal(existsSync(path.join(root, '.git', 'harness-levels.json')) && record(root).given.length > 0, false);
  assert.match(types(`نعم ${number}`), new RegExp(`^He typed ${number}: done, promote:main: on his word, with nothing to click, for this round, 48 hours at most\\.$`));
  assert.deepEqual(record(root).given.map((g) => [g.act, g.level]), [['promote:main', 'word']]);
  assert.equal(types(number), '', 'a number is spent once');
  ok(root, 'commit', '-q', '--allow-empty', '-m', 'two');
  assert.equal(push(root, 'origin dev', codex), 'allow pushed');
  assert.equal(push(root, 'origin origin/dev:main', codex), 'allow pushed');
  // An act: his number lets that act by once, in git's hook too; another act, and the next time, ask again.
  ok(root, 'tag', 'v1');
  ok(root, 'tag', 'v2');
  assert.equal(push(root, 'origin v1', codex), 'deny held');
  const tag = asks('git push origin v1');
  assert.match(types(tag.replace(/\d/g, (d) => String.fromCharCode(0x0660 + Number(d)))), /run that same command again, alone; it passes once/, 'in his own digits');
  assert.match(asks('git push origin v2'), /^\d{4}$/);
  // Two commands at one level are two questions: the yes to one lets no other by, nor is it spent by it.
  const create = asks('gh release create v1');
  const remove = asks('gh release delete v2 --yes');
  assert.notEqual(create, remove);
  types(create);
  assert.equal(v(root, 'gh release delete v2 --yes', codex), 'deny');
  assert.equal(v(root, 'gh release create v1', codex), 'allow');
  assert.equal(v(root, 'gh release create v1', codex), 'deny');
  // Nor does the yes to one edit let another by.
  // Outside the folder and outside every temp folder (Linux counts all of /tmp as one): the guard only judges it, nothing is written.
  const outside = path.join(KIT, '.choices-elsewhere').replaceAll('\\', '/');
  choose(root, 'him', 'button', 'outside');
  const patch = (name) => {
    const r = spawnSync(process.execPath, ['.harness/guard.mjs', '--agent', 'codex'], { cwd: root, encoding: 'utf8', input: JSON.stringify({ cwd: root, session_id: 's1', permission_mode: 'default', tool_name: 'apply_patch', tool_input: { patch: `*** Begin Patch\n*** Add File: ${outside}/${name}\n+x\n*** End Patch` } }), env: { ...process.env, TEMP: root, TMP: root, TMPDIR: root } });
    return r.stdout ? /typing (\d{4})/.exec(r.stdout)?.[1] : 'allow';
  };
  const [one, two] = [patch('one'), patch('two')];
  assert.match(`${one} ${two}`, /^\d{4} \d{4}$/);
  assert.notEqual(one, two);
  types(one);
  assert.deepEqual([/^\d{4}$/.test(patch('two')), patch('one')], [true, 'allow']);
  // Two choices in one command are one question, which says both.
  const both = 'node .harness/choices.mjs word hosted --round && node .harness/choices.mjs word plugins --round';
  assert.match(guard(root, both, codex).reason, /\(hosted: on his word[^;]*; and a change of what agents may do here \(plugins: on his word[^;]* takes his yes\. Tell him plainly all it does/);
  assert.equal(push(root, 'origin v1', codex), 'allow pushed');
  ok(root, 'push', '-q', '--no-verify', 'origin', ':v1');
  assert.equal(push(root, 'origin v1', codex), 'deny held', 'once');
  // One that could change nothing says so.
  const none = asks('node .harness/choices.mjs word tags');
  const answers = read(root, '.harness/answers.json');
  rmSync(path.join(root, '.harness', 'answers.json'));
  assert.match(types(none), /and it changed nothing \(tags: on his word[^)]*\): this project keeps no \.harness\/answers\.json yet/);
  put(root, '.harness/answers.json', answers);
  // A round ended and given anew in one command is given anew: his number is asked, and both are done as he types it, in their order.
  choose(root, 'him', 'end');
  types(asks('node .harness/choices.mjs word tags,plugins --round 2'));
  assert.deepEqual(record(root).given.map((g) => g.act).sort(), ['plugins', 'tags']);
  // The hook makes what it makes as the agent's: what widens waits for his yes there too.
  assert.equal(makeChoice(root, parseChoice(['word', 'remotes'], { working: 'dev', release: ['main'] }, root), { agent: true }), 'unconfirmed');
  const anew = asks('node .harness/choices.mjs end && node .harness/choices.mjs word tags --round 24');
  assert.match(anew, /^\d{4}$/);
  assert.equal(record(root).given.length, 2, 'nothing made before his yes');
  assert.match(types(anew), /done, ending the round's permissions; tags: on his word/);
  assert.deepEqual(record(root).given.map((g) => g.act), ['tags']);
  run(root, ['end'], codex);
  // What needs no yes is made by the hook as well, and the command says what holds.
  assert.equal(v(root, 'node .harness/choices.mjs refused push --round', codex), 'allow');
  assert.equal(v(root, 'git push origin dev', codex), 'deny');
  assert.equal(v(root, 'node .harness/choices.mjs end', codex), 'allow');
  assert.equal(v(root, 'git push origin dev', codex), 'allow');
  // A day old, it is no one's; with no session named, none is given.
  const old = asks('git push origin v2');
  const kept = json(root, '.git/harness-numbers.json');
  put(root, '.git/harness-numbers.json', JSON.stringify(kept.map((n) => ({ ...n, at: new Date(Date.now() - 25 * 3600000).toISOString() }))));
  assert.equal(types(old), '');
  assert.match(asks('git push origin v2', { session: '' }), /shows no button: carry on with the rest of the round, and give him the command/);
  // Where nothing judges, and for an agent that does not lead, no number either; Claude Code keeps its button.
  assert.doesNotMatch(guard(root, choice, { ...codex, mode: 'bypassPermissions' }).reason, /in this conversation/);
  assert.doesNotMatch(guard(root, choice, { agent: 'claude' }).reason, /in this conversation/);
  assert.equal(v(project(), 'node .harness/choices.mjs word tags'), 'ask');
  // A message that says yes: the number, or several, alone or with a plain yes; never a part of something longer.
  assert.deepEqual(numbersIn('OK 4821.'), ['4821']);
  assert.deepEqual(numbersIn('نعم، \u0664\u0668\u0662\u0661 \u06f4\u06f8\u06f2\u06f2'), ['4821', '4822']);
  for (const text of ['v1.4821', '48210', 'a4821', '4821x', '4821 and then run it', '', 'yes']) assert.deepEqual(numbersIn(text), [], text);
});

test("P6: the rule book copies no level and names the command that says them; each session of the lead's starts with what holds then", async () => {
  const { root } = await composed({ settings: { refused: ['tags'] }, packs: [] });
  const book = () => read(root, 'AGENTS.md');
  assert.match(book(), /- Outward acts: what passes on his word, takes his button or is refused is told as each session starts; `node \.harness\/choices\.mjs` says and changes it\./);
  assert.doesNotMatch(book(), /Refused to agents here|Passes on his word, with nothing to click/);
  const before = book();
  assert.equal(choose(root, 'him', 'word', 'tags').status, 0);
  assert.equal(book(), before, 'nothing there to go stale');
  assert.deepEqual(checkProject(root).filter((p) => !/hooks/.test(p)), [], "the project's own check still passes");
  /** A session's start, by the hook the kit wires for this agent: what it is told. */
  const starts = (agent) => {
    const r = spawnSync(process.execPath, ['.harness/choices.mjs', 'start', '--agent', agent], { cwd: root, encoding: 'utf8', input: '{"source":"compact"}' });
    return r.stdout ? JSON.parse(r.stdout).hookSpecificOutput : null;
  };
  const told = starts('claude');
  assert.equal(told.hookEventName, 'SessionStart');
  assert.match(told.additionalContext, /^What agents may do in this project now \(his to change here by a word: `node \.harness\/choices\.mjs`\):\n- On his word, with nothing to click: [^\n]*; tags\.\n/);
  choose(root, 'him', 'word', 'promote:main', '--round');
  assert.match(starts('claude').additionalContext, /Given for this round, until `end` or [^\n]*: promoting dev to main: on his word\./);
  assert.equal(starts('codex'), null, 'not the lead');
  put(root, '.harness/run.json', '{"branch":"task/x"}');
  assert.equal(starts('claude'), null, 'a worker has no choices');
  // Wired for the lead alone, after the hooks already there, so Codex keeps trusting those; a compact's start too.
  const claude = json(root, '.claude/settings.json').hooks;
  assert.deepEqual(claude.SessionStart.map((e) => /\.harness\/(\w+)\.mjs/.exec(e.hooks[0].command)[1]), ['notice', 'choices']);
  assert.equal(claude.SessionStart[1].matcher, 'startup|resume|clear|compact');
  assert.equal(claude.UserPromptSubmit, undefined, 'his button is his yes there');
  assert.doesNotMatch(JSON.stringify(json(root, '.codex/hooks.json')), /choices/);
  const led = agentSettings(['claude', 'codex'], ['claude', 'codex'], false, 'codex');
  assert.deepEqual(led['.codex/hooks.json'].hooks.UserPromptSubmit, [AGENTS.codex.choices.hear.entry]);
  assert.deepEqual(led['.codex/hooks.json'].hooks.SessionStart, [AGENTS.codex.notice.entry, AGENTS.codex.choices.start.entry]);
  assert.deepEqual([...HEARS], Object.keys(AGENTS).filter((id) => AGENTS[id].choices.hear?.proven), 'the guard gives a number only where the hook that hears it was proven');
  assert.doesNotMatch(JSON.stringify(led['.claude/settings.json']), /choices/);
});

test('P7: a clone with no record takes his word from the answers as committed, at its first call; from then on any other change only narrows', () => {
  const first = project();
  ok(first, 'tag', 'v1');
  choose(first, 'him', 'word', 'tags');
  choose(first, 'him', 'own', '.harness/hooks.mjs', 'our own gate');
  ok(first, 'add', '-A');
  ok(first, 'commit', '-q', '-m', 'his word');
  ok(first, 'push', '-q', 'origin', 'dev');
  const clone = path.join(path.dirname(first), 'clone');
  ok(path.dirname(first), 'clone', '-q', '-b', 'dev', path.join(path.dirname(first), 'origin.git'), clone);
  ok(clone, 'tag', 'v1');
  assert.equal(v(clone, 'git push origin v1'), 'allow', 'his word came with the project');
  assert.deepEqual([record(clone).levels.grants, record(clone).own], [['tags'], ['.harness/hooks.mjs']]);
  // So it does where the first thing run there is his command, or a push, and not the guard.
  const third = path.join(path.dirname(first), 'third');
  ok(path.dirname(first), 'clone', '-q', '-b', 'dev', path.join(path.dirname(first), 'origin.git'), third);
  assert.match(choose(third, 'him').out, /On his word, with nothing to click: [^\n]*; tags\./);
  assert.equal(choose(third, 'him', 'end').status, 0);
  assert.deepEqual([record(third).levels.grants, record(third).own], [['tags'], ['.harness/hooks.mjs']]);
  // Cloned standing on a release line, which may be behind: his word as the working line holds it.
  const released = path.join(path.dirname(first), 'released');
  ok(path.dirname(first), 'clone', '-q', '-b', 'main', path.join(path.dirname(first), 'origin.git'), released);
  ok(released, 'checkout', '-q', 'origin/dev', '--', '.harness');
  v(released, 'git switch dev');
  assert.deepEqual([record(released).levels.grants, record(released).own], [['tags'], ['.harness/hooks.mjs']]);
  // Widened by hand after that, the record holds; narrowed by hand, the answers do.
  put(clone, '.harness/answers.json', JSON.stringify({ settings: { grants: ['tags', 'promote:main'] } }));
  assert.equal(v(clone, 'git push origin dev:main'), 'ask');
  put(clone, '.harness/answers.json', JSON.stringify({ settings: { refused: ['tags'] } }));
  assert.equal(v(clone, 'git push origin v1'), 'deny');
  // What the checkout holds beyond the commit is no word of his: the first call takes the commit's.
  const second = path.join(path.dirname(first), 'second');
  ok(path.dirname(first), 'clone', '-q', '-b', 'dev', path.join(path.dirname(first), 'origin.git'), second);
  put(second, '.harness/answers.json', JSON.stringify({ settings: { grants: ['promote:main'] } }));
  assert.equal(v(second, 'git push origin dev:main'), 'ask');
  assert.deepEqual(record(second).levels.grants, ['tags']);
  // No answers committed: the composed copy holds, as before, and nothing is recorded.
  const older = project();
  ok(older, 'rm', '-q', '--cached', '.harness/answers.json');
  ok(older, 'commit', '-q', '-m', 'an older kit');
  assert.equal(seedRecord(older, path.join(older, '.git')), false);
  assert.equal(v(older, 'git push origin origin/dev:main'), 'ask');
  assert.equal(existsSync(path.join(older, '.git', 'harness-levels.json')), false);
});

test("P8: a script he made the project's own is edited by the lead, let stand by the check, and merged by an update, never put back; the kit's records and the rules' text never", async () => {
  // The kit, committed in a clone of its own, so that it can move on.
  const kit = tmp('choices-kit-');
  for (const rel of ok(KIT, 'ls-files', '-co', '--exclude-standard').split('\n').filter((name) => existsSync(path.join(KIT, name)))) put(kit, rel, readFileSync(path.join(KIT, rel)));
  const moves = (change) => {
    change?.();
    if (!existsSync(path.join(kit, '.git'))) ok(kit, 'init', '-q', '-b', 'main');
    ok(kit, 'add', '-A');
    ok(kit, 'commit', '-q', '-m', 'the kit');
  };
  moves();
  const root = tmp('choices-own-');
  commitAll(root, 'the project');
  const update = async (options = {}) => {
    const p = await plan(kit, root, options);
    assert.deepEqual(p.refusals, []);
    await apply(kit, root, p.id, options);
    return p;
  };
  await update({ answers: { settings: {}, packs: [] }, allowDirty: true });
  const file = '.harness/notice.mjs';
  const edit = (rel, agent = 'claude') => judge({ tool_name: 'Edit', tool_input: { file_path: path.join(root, ...rel.split('/')), old_string: 'a', new_string: 'b' } }, context(root, { agent, mode: 'default' }));
  const problems = () => checkProject(root).filter((p) => p.includes('.harness/'));
  commitAll(root);
  assert.deepEqual(problems().filter((p) => !/hook/.test(p)), []);
  assert.match(edit(file).reason, /a script of the kit's becomes the project's own there too \(own\)/);
  // The kit's alone: an edit is named by the check, with the way to keep it, and the update puts it back.
  const own = read(root, file).replace('const DAY_MS = 20 * 60 * 60 * 1000;', 'const DAY_MS = 7 * 24 * 60 * 60 * 1000;');
  put(root, file, own);
  assert.match(problems().join('\n'), /\.harness\/notice\.mjs was edited by hand\.[^\n]*make the script the project's own: node \.harness\/choices\.mjs own \.harness\/notice\.mjs "why"/);
  // On his word it is the project's: the check lets it stand at once, its lead edits it, and no one else.
  assert.equal(run(root, ['own', file, 'once a week is enough here']).verdict, 'ask');
  assert.deepEqual(json(root, '.harness/answers.json').own, { [file]: 'once a week is enough here' });
  assert.doesNotMatch(problems().join('\n'), /notice/);
  assert.equal(edit(file).verdict, 'allow');
  assert.equal(edit('.harness/guard.mjs').verdict, 'deny', 'that one script alone');
  assert.equal(edit(file, 'codex').verdict, 'deny', 'its lead alone');
  assert.match(choose(root, 'claude').out, /The project's own scripts, no longer the kit's: \.harness\/notice\.mjs\./);
  commitAll(root);
  // An update merges into it: the kit's change comes in, the project's stays.
  moves(() => ['notice', 'task'].forEach((name) => put(kit, `mechanism/project/${name}.mjs`, `${read(kit, `mechanism/project/${name}.mjs`)}\n// a newer kit\n`)));
  assert.deepEqual((await update()).conflicts, []);
  assert.match(read(root, file), /const DAY_MS = 7 \* 24/);
  assert.match(read(root, file), /\/\/ a newer kit/);
  assert.match(read(root, '.harness/task.mjs'), /\/\/ a newer kit/);
  assert.doesNotMatch(problems().join('\n'), /notice/);
  commitAll(root);
  // Where both changed one line, the project's stays and the kit's is shown.
  moves(() => put(kit, 'mechanism/project/notice.mjs', read(kit, 'mechanism/project/notice.mjs').replace('const DAY_MS = 20 * 60 * 60 * 1000;', 'const DAY_MS = 12 * 60 * 60 * 1000;')));
  assert.match((await update()).conflicts.map((c) => c.text).join('\n'), /DAY_MS = 12/);
  assert.match(read(root, file), /const DAY_MS = 7 \* 24/);
  commitAll(root);
  // Given back, on his word alone: the kit's text returns with the next update, and the check asks for it.
  assert.equal(run(root, ['kit', file]).verdict, 'allow');
  assert.equal(json(root, '.harness/answers.json').own, undefined);
  await update({ allowDirty: true });
  assert.match(read(root, file), /const DAY_MS = 12/);
  // Never the kit's records there, a rule's text, or a file outside.
  for (const rel of ['.harness/guard.json', '.harness/lock.json', '.harness/answers.json', '.harness/base.json', '.harness/review.md', '.harness/enforce/eslint.mjs', 'AGENTS.md', 'docs/agents/rules/models.md', '../x.mjs', '.harness/../a.mjs'])
    assert.match(parseChoice(['own', rel, 'why'], { working: 'dev', release: ['main'] }, root).problem ?? '', /none of the scripts a project may make its own/, rel);
  assert.match(choose(root, 'him', 'own', '.harness/notices.mjs', 'a slip').out, /Nothing changed: \.harness\/notices\.mjs is none of the kit's scripts here: \.harness\/check\.mjs/);
  put(root, '.harness/guard.json', `${read(root, '.harness/guard.json')}\n`);
  assert.match(problems().join('\n'), /\.harness\/guard\.json was edited by hand\.[^\n]*belongs in the project's own files\.(\n|$)/, 'what may not be owned is not offered');
  // An entry by hand that names none of them, or says no reason, is named by the check.
  put(root, '.harness/answers.json', JSON.stringify({ own: { '.harness/lock.json': 'x', '.harness/task.mjs': ' ' } }));
  assert.match(problems().join('\n'), /makes "\.harness\/lock\.json" the project's own, which is none of the kit's scripts here/);
  assert.match(problems().join('\n'), /makes \.harness\/task\.mjs the project's own with no reason/);
});

/** A project on Supabase, with two hosted projects the tests speak of: one for development, one for production. */
const DEV = 'abcdefghijklmnopqrst';
const PROD = 'zyxwvutsrqponmlkjihg';
function onSupabase(more) {
  const root = project(more);
  put(root, '.harness/guard.json', JSON.stringify({ ...json(root, '.harness/guard.json'), packs: ['supabase', 'storage-media'] }));
  return root;
}
const CHANGES = ['db push --yes', 'migration repair 20260101 --status applied', 'migration up', 'db query --file seed.sql', 'functions deploy notify', 'functions delete notify', 'secrets set --env-file .env.dev', 'storage rm ss:///a/b', 'config push --yes', 'seed buckets'];
const WIPES = ['db reset --yes', 'migration down --last 1', 'backups restore', 'branches delete x'];

test("P10: one hosted project has a level of its own, the development one's on his word and every other's at his button; what wipes one never goes further than `hosted`", () => {
  const root = onSupabase();
  const all = (commands, ref, options) => [...new Set(commands.map((c) => v(root, `supabase ${c} --remote=${ref}`, options)))].join(' ');
  assert.equal(all([...CHANGES, ...WIPES], DEV), 'ask', 'his button, by default');
  // His yes once, with the page that shows which project it is; not given, nothing changes.
  const asked = run(root, ['word', `hosted:${DEV}`], { click: false });
  assert.equal(asked.verdict, 'ask');
  assert.match(asked.reason, new RegExp(`hosted:${DEV} \\(every change of this Supabase project, its data included; see which project it is: https://supabase\\.com/dashboard/project/${DEV}\\): on his word, with nothing to click \\(but to reset, restore or delete a project whole: that stays at the level of \`hosted\`\\), for this project`));
  v(root, 'node --version');
  assert.equal(choose(root, 'claude', 'word', `hosted:${DEV}`).status, 1, 'run with no button shown');
  assert.equal(all(CHANGES, DEV), 'ask');
  assert.equal(run(root, ['word', `hosted:${DEV}`]).status, 0);
  assert.deepEqual([json(root, '.harness/answers.json').settings, record(root).levels.grants], [{ grants: [`hosted:${DEV}`] }, [`hosted:${DEV}`]]);
  // The development project's pass; every other's, and what wipes, take his button, and say where they land.
  assert.deepEqual([all(CHANGES, DEV), all(CHANGES, PROD), all(WIPES, DEV), all(WIPES, PROD), v(root, `supabase projects delete ${DEV}`), v(root, 'aws s3 rm s3://b/k')], ['allow', 'ask', 'ask', 'ask', 'ask', 'ask']);
  assert.match(guard(root, `supabase db push --remote=${PROD}`).reason, new RegExp(`supabase db push, which changes a hosted project, on the hosted project ${PROD} takes his button`));
  assert.equal(all(CHANGES, DEV, { agent: 'codex' }), 'deny', "the lead's alone");
  assert.equal(all(CHANGES, DEV, { mode: 'bypassPermissions' }), 'deny');
  const shown = choose(root, 'claude').out;
  assert.match(shown, new RegExp(`On his word, with nothing to click: [^\\n]*; the hosted project ${DEV} \\(but to reset, restore or delete it whole\\)\\.`));
  assert.match(shown, /then his button[^\n]*; every other change of hosted databases, storage, functions and secrets;/);
  // It travels with the project: a fresh clone takes it from the answers as committed; a hand that edits them widens nothing.
  ok(root, 'add', '-A');
  ok(root, 'commit', '-q', '-m', 'levels');
  const clone = path.join(tmp('choices-clone-'), 'app');
  ok(path.dirname(clone), 'clone', '-q', root, clone);
  assert.deepEqual([v(clone, `supabase db push --remote=${DEV}`), v(clone, `supabase db push --remote=${PROD}`)], ['allow', 'ask']);
  put(clone, '.harness/answers.json', JSON.stringify({ settings: { grants: [`hosted:${DEV}`, `hosted:${PROD}`] } }));
  assert.equal(v(clone, `supabase db push --remote=${PROD}`), 'ask');

  // A round of its own, and one for every project: it covers this one too, but what he narrowed by its ref.
  const both = () => [DEV, PROD].map((ref) => v(root, `supabase db push --remote=${ref}`)).join(' ');
  assert.equal(run(root, ['word', `hosted:${PROD}`, '--round']).verdict, 'ask');
  assert.deepEqual([both(), v(root, `supabase db reset --remote=${PROD}`)], ['allow allow', 'ask']);
  assert.match(choose(root, 'claude').out, new RegExp(`Given for this round, [^\\n]*: the hosted project ${PROD} \\(but to reset, restore or delete it whole\\): on his word\\.`));
  run(root, ['end']);
  assert.equal(both(), 'allow ask');
  assert.equal(run(root, ['refused', 'hosted', '--round']).verdict, 'allow');
  assert.equal(both(), 'deny deny', "a round's narrowing holds for every project");
  assert.equal(run(root, ['word', `hosted:${DEV}`, '--round']).verdict, 'ask', 'and is not undone unasked');
  assert.equal(both(), 'allow deny', 'his later word for one goes before it');
  run(root, ['end']);
  assert.equal(run(root, ['word', 'hosted', '--round']).verdict, 'ask');
  assert.equal(both(), 'allow allow');
  assert.equal(run(root, ['word', `hosted:${PROD}`, '--round', '12']).verdict, 'allow', 'given already, for every project');
  run(root, ['end']);
  assert.equal(run(root, ['button', `hosted:${PROD}`]).verdict, 'allow');
  run(root, ['word', 'hosted', '--round']);
  assert.deepEqual([both(), v(root, 'supabase db push --remote=aaaaaaaaaaaaaaaaaaaa')], ['allow ask', 'allow']);
  run(root, ['end']);

  // For the project: what he narrows for `hosted` takes back the projects that went further, a round's with them; what he widens undoes nothing he narrowed by ref.
  run(root, ['word', 'hosted']);
  assert.equal(both(), 'allow ask');
  assert.equal(run(root, ['default', `hosted:${PROD}`], { click: false }).verdict, 'ask', 'back to the level of `hosted`: a widening here');
  run(root, ['word', `hosted:${DEV}`, '--round']);
  assert.equal(run(root, ['default', 'hosted']).verdict, 'allow');
  assert.deepEqual([both(), record(root).given], ['ask ask', []]);
  assert.deepEqual(json(root, '.harness/answers.json').settings, { grants: [], buttons: [`hosted:${PROD}`] });
  run(root, ['word', `hosted:${DEV}`]);
  run(root, ['refused', 'hosted']);
  assert.deepEqual([both(), json(root, '.harness/answers.json').settings], ['deny deny', { grants: [], buttons: [], refused: [`hosted:${PROD}`, 'hosted'] }]);
  run(root, ['word', `hosted:${DEV}`]);
  assert.deepEqual([both(), all(WIPES, DEV)], ['allow deny', 'deny']);
  // The kit's own command: a change that widens with no button shown keeps each project's level by its ref.
  assert.equal(recordLevels(root, { grants: ['hosted'], buttons: [`hosted:${PROD}`], refused: [] }), true, 'his own run');
  process.env.CLAUDECODE = '1';
  try {
    assert.equal(recordLevels(root, { grants: ['hosted', 'tags'], buttons: [`hosted:${PROD}`], refused: [] }), 'narrowed');
  } finally {
    delete process.env.CLAUDECODE;
  }
  assert.deepEqual(record(root).levels, { grants: ['hosted'], buttons: [`hosted:${PROD}`], refused: [] });

  // Back to nothing named; then the orders in which a round, a case and a project's own level meet.
  const fresh = (...choices) => {
    for (const act of ['hosted', `hosted:${DEV}`, `hosted:${PROD}`]) for (const on of [[], ['--on', 'task/x']]) choose(root, 'him', 'default', act, ...on);
    choose(root, 'him', 'end');
    for (const words of choices) choose(root, 'him', ...words.split(' '));
    return both();
  };
  const asks = (words) => run(root, words.split(' '), { click: false }).verdict;
  const [dev, prod] = [DEV, PROD].map((ref) => `hosted:${ref}`);
  assert.equal(fresh(), 'ask ask');
  // A wide round under what he held to his button by its ref: no longer, and no further, unasked.
  fresh(`button ${prod}`, 'word hosted --round 48', `word ${prod} --round 2`);
  assert.equal(asks(`word ${prod} --round 48`), 'ask', 'more hours than that one was given');
  fresh(`button ${prod}`, 'word hosted --round');
  assert.equal(asks(`default ${prod}`), 'ask');
  fresh(`refused ${prod} --round`, 'word hosted --round');
  assert.equal(asks(`default ${prod} --round`), 'ask');
  // Widened again after a narrowing of all, the one he held by its ref is still held.
  assert.equal(fresh('word hosted', `button ${prod}`, 'refused hosted', 'word hosted'), 'allow deny');
  // Two in one command: the second widens only once the first is made, and he is told both.
  fresh(`button ${prod}`);
  assert.match(guard(root, `node .harness/choices.mjs word hosted && node .harness/choices.mjs default ${prod}`).reason, new RegExp(`\\(hosted: on his word[^]*\\n[^]*\\(${prod} [^]*: back to the level of \`hosted\``));
  fresh('word hosted', `button ${prod}`);
  const back = parseChoice(['default', prod], { working: 'dev', release: ['main'] }, root);
  assert.equal(isMade(root, back), false);
  assert.equal(run(root, ['default', prod]).verdict, 'ask');
  assert.deepEqual([isMade(root, back), both()], [true, 'allow allow']);
  ok(root, 'switch', '-q', '-c', 'task/x');
  // A case of all, refused on this branch, is not undone by a round for one; nor does a round that narrows all pass an older case by.
  fresh('word hosted', 'refused hosted --on task/x');
  assert.equal(run(root, ['word', prod, '--round']).verdict, 'allow');
  assert.equal(both(), 'deny deny');
  assert.equal(fresh('refused hosted --on task/x', `word ${dev} --round`, 'refused hosted --round'), 'deny deny');
  assert.equal(fresh(`word ${dev} --on task/x`, 'button hosted --round'), 'ask ask');
  assert.equal(fresh('button hosted --on task/x', `word ${dev} --on task/x`), 'allow ask');
  // His later yes for one, in a round that narrowed all, holds where it had a case of its own too.
  assert.equal(fresh(`word ${prod} --on task/x`, 'refused hosted --round', `word ${prod} --round`), 'deny allow');
  ok(root, 'switch', '-q', 'dev');
  // Two acts narrowed together for fewer hours than one of them had been: neither goes further sooner.
  fresh(`word ${dev}`, `button hosted,${dev} --round 48`);
  assert.equal(run(root, ['refused', `hosted,${dev}`, '--round', '24']).verdict, 'allow');
  const left = record(root);
  assert.ok(left.given.every((g) => Date.parse(g.until) - Date.now() > 47 * 3600000), JSON.stringify(left.given));
  // For the project, while a round refuses every one: his yes holds at once.
  assert.equal(fresh('refused hosted --round', `word ${dev}`), 'allow deny');
  assert.doesNotMatch(choose(root, 'claude').out, /Given for this round[^\n]*\n[^]*Given for this round[^\n]*${DEV}[^\n]*refused/);
  // A project held narrower than the rest is told whole, its reset with it.
  fresh(`refused ${prod}`);
  assert.match(choose(root, 'claude').out, new RegExp(`Refused to agents, [^\\n]*: the hosted project ${PROD}\\.`));
  assert.match(run(root, ['default', prod], { click: false }).reason, /: back to the level of `hosted`, for this project, until changed\) takes his button/);

  for (const [words, why] of [
    [['word', 'hosted:dev'], /"hosted:dev" is none of the acts here: [^\n]*hosted:<one Supabase project's ref, its 20 letters>/],
    [['word', `hosted:${DEV.toUpperCase()}`], /is none of the acts here/],
    [['word', 'hosted', '--on', DEV], new RegExp(`one hosted project is an act of its own: hosted:${DEV}, with no --on`)],
  ]) {
    const r = choose(root, 'him', ...words);
    assert.equal(r.status, 2, words.join(' '));
    assert.match(r.out, why);
  }
});

test("P11: a command is a project's own only where it names it once and whole; with none named it is refused with how to, with no button; unread, it takes the narrowest level", () => {
  const root = onSupabase();
  const unnamed = ['db push', 'db push --remote', 'db push --linked --yes', 'db push --remote=true', `db push --remote ${DEV}`, 'functions deploy notify', 'secrets set A=1', `secrets set A=1 -- --remote=${DEV}`];
  const unread = ['db push --remote=$REF', 'db push --remote=dev-branch', `db push --remote=${DEV.toUpperCase()}`, `db push --remote=${DEV}x`, `db push --remote=${DEV} --remote=${PROD}`, `db push --remote=${DEV} --linked`, `functions deploy notify --project-ref ${DEV}`, `db push --db-url postgresql://postgres.${DEV}:x@h/postgres`];
  const each = (commands, options) => [...new Set(commands.map((c) => v(root, `supabase ${c}`, options)))].join(' ');
  assert.equal(each([...unnamed, ...unread]), 'ask', 'with no project of its own, as before');
  choose(root, 'him', 'word', `hosted:${DEV}`);
  for (const command of unnamed) {
    const { verdict, reason } = guard(root, `supabase ${command}`);
    assert.equal(verdict, 'deny', command);
    assert.match(reason, /without saying which project: [^]*Name it whole, `--remote=<ref>`, its 20 letters after the "="/, command);
  }
  for (const command of unread) {
    const { verdict, reason } = guard(root, `supabase ${command}`);
    assert.equal(verdict, 'ask', command);
    assert.match(reason, /on a project the guard cannot tell from its words \(`--remote=<ref>` names one\) takes his button/, command);
  }
  assert.deepEqual([v(root, `supabase db push --remote=${DEV} --remote=${DEV}`), v(root, 'supabase db push --local')], ['allow', 'allow']);
  // What resets or deletes one is refused as well with none named, and says which where it is; what lands on the account names none there is.
  assert.equal(each(['db reset --remote --yes', 'backups restore --yes', 'branches delete x --yes']), 'deny');
  assert.match(guard(root, `supabase db reset --remote=${DEV} --yes`).reason, new RegExp(`which resets, restores, makes or deletes a hosted project or its data, on the hosted project ${DEV} takes his button`));
  assert.equal(each(['projects create x --yes', 'orgs create x --yes', 'bootstrap --yes']), 'ask');
  // Named after an expression of the shell's, it is named all the same; left out, it is not.
  for (const c of ['secrets set A=$(cat key.txt) ?', 'functions deploy ${fn} ?', 'db push --password ${PW} ?', 'functions deploy `cat name.txt` ?']) {
    assert.equal(v(root, `supabase ${c.replace('?', `--remote=${DEV} --yes`)}`), 'allow', c);
    assert.equal(v(root, `supabase ${c.replace('?', `--remote=${PROD} --yes`)}`), 'ask', c);
    assert.equal(v(root, `supabase ${c.replace('?', '--yes')}`), 'deny', c);
  }
  assert.equal(v(root, `ls supabase/functions | xargs -I{} supabase functions deploy {} --remote=${DEV} --yes`), 'allow');
  for (const c of ['echo $(supabase db push --yes)', 'echo "$(supabase db push --yes)"']) assert.equal(v(root, c), 'deny', 'a command inside another');
  // Nothing inside an expression is the command's own: no option, no target.
  for (const c of ['secrets set A=$(df -h) --yes', 'secrets set A=$(git config --local user.name) --yes', `secrets set A=$(supabase projects api-keys --remote=${DEV} -o env) --yes`, `functions deploy $(supabase functions list --remote=${DEV} -o json | jq -r .name) --yes`, 'functions deploy `ls -h x` --yes']) assert.equal(v(root, `supabase ${c}`), 'deny', c);
  // A line PowerShell continues with a backtick, or bash with a backslash, is one command: its target stands, whichever line it is on.
  for (const nl of ['\n', '\r\n']) for (const mark of ['`', '\\']) {
    const on = (command, ref) => v(root, `supabase ${command} ${mark}${nl}  --remote=${ref} ${mark}${nl}  --yes`);
    assert.deepEqual([on('db push', DEV), on('db push', PROD), on('db reset', PROD), on('migration down', PROD), on('pull', PROD)], ['allow', 'ask', 'ask', 'ask', 'ask'], JSON.stringify(mark + nl));
  }
  assert.equal(v(root, `supabase db reset \`$a --remote=${PROD} \`$b`), 'ask', 'two backticks that are no pair hide no target');
  assert.equal(v(root, `supabase secrets set A=$(psql -h localhost -Atc "select 1") --remote=${PROD} --yes`), 'ask');
  for (const c of [`(supabase db push --remote=${DEV})`, `{ supabase db push --remote=${DEV}; }`, `for f in a b; do supabase functions deploy $f --remote=${DEV}; done`, `foreach ($f in $x) { supabase functions deploy $f --remote=${DEV} }`, `bash -c "supabase db push --remote=${DEV}"`]) assert.equal(v(root, c), 'allow', c);
  assert.equal(v(root, `supabase db push && supabase db push --remote=${DEV}`), 'deny', 'a short command is not the first part of the next');
  assert.equal(v(root, `supabase db push --remote=${DEV} && supabase db push --remote=${PROD}`), 'ask', 'each command of a line for itself');
  // Where `hosted` goes further than one project by its ref, what is not named is held to that one's.
  choose(root, 'him', 'word', 'hosted');
  choose(root, 'him', 'button', `hosted:${PROD}`);
  assert.deepEqual([each(unnamed), each(unread), v(root, 'aws s3 rm s3://b/k')], ['deny', 'ask', 'allow']);
  assert.equal(each(['projects delete $REF', 'projects delete $(cat ref.txt)', `projects delete ${PROD}`]), 'ask', 'the one it deletes, read or not');
  choose(root, 'him', 'refused', `hosted:${PROD}`);
  assert.deepEqual([each(unnamed), each(unread)], ['deny', 'deny']);
  assert.match(guard(root, 'supabase db push --remote=dev-branch').reason, new RegExp(`refused to agents in this project \\(its levels, "hosted:${PROD}"\\)`));
  assert.deepEqual([each(['projects create x --yes', 'orgs create x --yes']), each([`projects delete ${PROD}`])], ['allow', 'deny'], 'one project refused refuses no other');
  // One level for every project: nothing needs naming.
  choose(root, 'him', 'default', `hosted:${PROD}`);
  assert.equal(each([...unnamed, ...unread]), 'allow');
  // A case of one project's, for a branch: it covers it there alone, and nowhere where the branch is not known.
  choose(root, 'him', 'default', `hosted:${DEV},hosted`);
  choose(root, 'him', 'word', `hosted:${DEV}`, '--on', 'task/x');
  const push = `supabase db push --remote=${DEV}`;
  assert.deepEqual([v(root, push), v(root, `git switch -c task/x && ${push}`), v(root, `git switch - && ${push}`)], ['ask', 'allow', 'ask']);
  // A round for every one, a branch held to his button: held where the branch is not known.
  choose(root, 'him', 'default', `hosted:${DEV}`, '--on', 'task/x');
  choose(root, 'him', 'word', 'hosted', '--round');
  choose(root, 'him', 'button', 'hosted', '--on', 'task/x');
  assert.deepEqual([v(root, push), v(root, `git switch - && ${push}`), v(root, 'git switch - && aws s3 rm s3://b/k')], ['allow', 'ask', 'ask']);
});

test('P9: what is strict stays so: no choice names a rule, a check or a gate, and the rule book and the foundation say which is which', () => {
  const root = project();
  for (const act of ['engineering', 'check', 'gate', 'lint', 'tests', 'rules']) assert.match(choose(root, 'him', 'word', act).out, /Nothing changed: "\w+" is none of the acts here/, act);
  const flat = (rel) => readFileSync(path.join(KIT, rel), 'utf8').replaceAll('\r\n', '\n').replace(/\n +/g, ' ');
  const core = flat('rules/core.md');
  assert.match(core, /\*\*Defaults are his to change:\*\* the kit's permissions, buttons, rhythm and settings change at his word in the chat, for the project, a round or one case/);
  assert.match(core, /Never say the kit forbids it, nor send him to change it\./);
  assert.match(core, /\*\*Strict, whatever was permitted:\*\* truth, the engineering rules, best practice, secrets, personal data\. No permission is leave for worse work; an exception is his alone, named, with its reason and end\./);
  assert.match(flat('FOUNDATION.md'), /\*\*Defaults bend, standards do not\.\*\*/);
  // Every refusal of what is never done says his word lifts it here, and names the project's command, never the kit's.
  assert.match(choose(project({ lead: null }), 'him').out, /No guard of the kit's holds this project's lead: each outward act is on his word/);
  const refused = guard(root, 'git reset --hard').reason;
  assert.match(refused, /Only his word allows it, for this round or this case too: `node \.harness\/choices\.mjs`\./);
  assert.doesNotMatch(`${refused}${holdsInWords(root).join(' ')}`, /harness\.mjs|the kit's update/);
});
