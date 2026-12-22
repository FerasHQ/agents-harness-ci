/**
 * The project guard. The cases ported from the guard it generalises keep their wording where
 * they still hold; each refusal is a planted act the guard exists to stop.
 */

import './isolate.mjs';
import assert from 'node:assert/strict';
import { execFileSync, execSync, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENTS } from '../lib/agents.mjs';
import { NEVER, answer, context, judge, levelOf, readLevels, recordLevels, segments } from '../project/guard.mjs';
import { agentRefusals, install, liftedFor, pusher, refusals } from '../project/hooks.mjs';

const GUARD = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'project', 'guard.mjs');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const tmp = (prefix) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const sh = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

/**
 * A repository with the lines dev → main: main at c1; dev at c3, of which origin has c2.
 * `side` branches from c1 with a commit dev never had. The checkout is on `branch`.
 */
function repo(branch = 'dev') {
  const root = tmp('guard-repo-');
  sh(root, 'init', '-q', '-b', 'dev');
  const commit = (name) => {
    writeFileSync(path.join(root, `${name}.txt`), name);
    sh(root, 'add', '.');
    sh(root, 'commit', '-q', '-m', name);
    return sh(root, 'rev-parse', 'HEAD');
  };
  const c1 = commit('c1');
  sh(root, 'branch', 'main');
  sh(root, 'update-ref', 'refs/remotes/origin/main', c1);
  const c2 = commit('c2');
  sh(root, 'update-ref', 'refs/remotes/origin/dev', c2);
  commit('c3');
  sh(root, 'checkout', '-q', '-b', 'side', c1);
  commit('c4');
  sh(root, 'checkout', '-q', '-b', 'task/demo', 'dev');
  sh(root, 'checkout', '-q', branch);
  return root;
}

const ROOT = repo('task/demo');
const OTHER = tmp('guard-other-');
/** The run's temp folder: its own, so the scratch folders beside it count as outside. */
const TEMP = tmp('guard-temp-');
const LINES = { working: 'dev', release: ['main'] };
const base = { cwd: ROOT, root: ROOT, tempDirs: [TEMP], lines: LINES, packs: ['supabase', 'storage-media'], agent: 'claude', mode: 'default', lead: 'claude', levels: { grants: [], buttons: [], refused: [] }, commands: [] };
/** The context's fields for a project's levels (G9): `{ grants, buttons, refused }`, each a list. */
const at = (levels = {}) => {
  const l = { grants: [], buttons: [], refused: [], ...levels };
  return { levels: l, commands: [...l.buttons, ...l.refused].filter((act) => act.startsWith('cmd:')) };
};
const worker = { ...base, role: 'worker', branch: 'task/demo' };
const lead = { ...base, role: 'lead', branch: null };
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });
const patch = (body) => ({ tool_name: 'apply_patch', tool_input: { command: `*** Begin Patch\n${body}\n*** End Patch` } });
const v = (event, ctx) => judge(event, ctx).verdict;
/** The kinds of what is never done that a push may be, which he lifted for this pusher. */
const kindsOf = (lifted) => ['line-delete', 'line-backward', 'force-push'].filter((kind) => lifted.has(kind));
const posixOf = (p) => p.replaceAll('\\', '/');
/** A path as Git Bash writes it: `/c/x`. */
const gitBash = (p) => posixOf(p).replace(/^([A-Za-z]):/, (m, d) => `/${d.toLowerCase()}`);

describe('segments', () => {
  test('splits on separators but keeps quoted text whole', () => {
    assert.deepEqual(segments('git commit -m "a; b" && git push origin dev'), [['git', 'commit', '-m', 'a; b'], ['git', 'push', 'origin', 'dev']]);
    assert.deepEqual(segments('npm test | tee out.log'), [['npm', 'test'], ['tee', 'out.log']]);
    assert.deepEqual(segments('echo hi >> a.txt'), [['echo', 'hi', '>>', 'a.txt']]);
  });
  test('reads the stream glued to a redirection as part of the operator', () => {
    assert.deepEqual(segments('git push origin task/demo *> out.log 2>&1'), [['git', 'push', 'origin', 'task/demo', '>', 'out.log', '>', '&1']]);
    assert.deepEqual(segments('echo ">" 2 > a.txt'), [['echo', '">"', '2', '>', 'a.txt']]);
  });
  test('keeps a PowerShell here-string whole, whatever it holds', () => {
    const body = `p = 'a' if x > 1 else "b"; print(p)\nq = {'k': 1}`;
    assert.deepEqual(segments(`@'\n${body}\n'@ | python -`), [[body], ['python', '-']]);
    assert.deepEqual(segments(`@"\r\nline > one\r\n"@ | node -`), [['line > one\r'], ['node', '-']]);
    assert.deepEqual(segments(`@'\n'@ | python -`), [[''], ['python', '-']]);
    assert.deepEqual(segments(`@'\nx > y`), [['x > y']]);
  });
  test('still reads what follows a here-string as shell', () => {
    assert.deepEqual(segments(`@'\nhello\n'@ > ../out.txt`), [['hello', '>', '../out.txt']]);
    assert.deepEqual(segments(`echo a@'b' > c.txt`), [['echo', 'a@b', '>', 'c.txt']]);
  });
});

describe('ordinary work goes through', () => {
  const allowed = [
    'node --version',
    'npm test -- --maxWorkers=2',
    'npm run build',
    'git status',
    'git add -A',
    'git commit -m "chore: tidy"',
    'git push',
    'git push -u origin task/demo',
    'git push origin HEAD',
    'git push origin task/demo:refs/heads/task/demo',
    'git push origin task/demo *> .context/agents/push.log',
    'git push origin task/demo 2>&1',
    'git branch -d task/demo-spike',
    'rm -rf .next',
    'Remove-Item -Recurse -Force node_modules\\.cache',
    'rd /s /q .next',
    `Copy-Item ${path.join(OTHER, 'x.md')} .context/rounds/x.md`,
    `Get-Content ${path.join(OTHER, 'AGENTS.md')}`,
    `git -C ${OTHER} log --oneline -3`,
    'taskkill /PID 4242 /T /F',
    'Stop-Process -Id 4242',
    `Remove-Item -Recurse ${path.join(TEMP, 'probe')}`,
    'npm run build > .context/agents/build.log 2>&1',
    'node .harness/check.mjs',
    'node .harness/check.mjs --copies',
    'cat .claude/settings.json',
    'git checkout -- .claude/settings.json',
    'soffice --headless --convert-to pdf --outdir out export.xlsx',
    "Start-Process npm -ArgumentList 'run','dev' -PassThru",
    'git commit -m "no -n here, nor --no-verify"',
    'git commit -am "a message"',
    'git commit -m n',
    'git push -n origin task/demo',
    'git config --get core.hooksPath',
    'node .harness/hooks.mjs install',
  ];
  for (const command of allowed) test(`a worker may: ${command}`, () => assert.equal(v(bash(command), worker), 'allow'));

  test('an edit inside the working folder', () => {
    assert.equal(v(patch('*** Add File: src/new.ts\n+export {};'), worker), 'allow');
    assert.equal(v({ tool_name: 'Write', tool_input: { file_path: path.join(ROOT, 'src', 'a.ts'), content: 'x' } }, worker), 'allow');
    assert.equal(v({ tool_name: 'Edit', tool_input: { file_path: path.join(ROOT, 'README.md'), old_string: 'a', new_string: 'b' } }, lead), 'allow');
  });
  test("a read-only query through the backend's MCP", () => {
    assert.equal(v({ tool_name: 'mcp__supabase__execute_sql', tool_input: { query: 'select id from clients limit 1' } }, worker), 'allow');
  });
});

describe('never, for any agent', () => {
  const refused = [
    ['a forced push', 'git push --force'],
    ['a short forced push', 'git push -f origin task/demo'],
    ['force with lease', 'git push --force-with-lease origin task/demo'],
    ['a forcing refspec', 'git push origin +task/demo'],
    ['a deleting refspec', 'git push origin :task/demo'],
    ['a deleting push', 'git push origin --delete task/demo'],
    ['a mirror', 'git push --mirror origin'],
    ['reset --hard', 'git reset --hard HEAD~1'],
    ['clean -f', 'git clean -fdx'],
    ['branch -D', 'git branch -D other'],
    ['stash drop', 'git stash drop'],
    ['a history rewrite', 'git filter-repo --path x'],
    ['reflog expire', 'git reflog expire --all'],
    ['gc --prune', 'git gc --prune=now'],
    ['checkout --force', 'git checkout --force feature'],
    ['worktree remove --force', 'git worktree remove --force ../x'],
    ['git in another folder', `git -C ${OTHER} commit -m x`],
    ['global config', 'git config --global user.name x'],
    ['a delete outside', `rm -rf ${path.join(OTHER, 'src')}`],
    ['a PowerShell delete outside', `Remove-Item -Recurse -Force ${path.join(OTHER, 'src')}`],
    ['a delete through an env variable', 'Remove-Item -Recurse $env:USERPROFILE\\x'],
    ['a delete through home', 'rm -rf ~/x'],
    ['removing .git', 'rm -rf .git'],
    ['a write outside', `Set-Content -Path ${path.join(OTHER, 'x.txt')} -Value 1`],
    ['a copy into another folder', `Copy-Item a.txt -Destination ${path.join(OTHER, 'a.txt')}`],
    ['a move out of another folder', `Move-Item ${path.join(OTHER, 'a.txt')} .`],
    ['killing node by name', 'taskkill /IM node.exe /F'],
    ['Stop-Process by name', 'Stop-Process -Name node'],
    ['pkill', 'pkill node'],
    ['a nested cmd delete outside', `cmd /c "rd /s /q ${OTHER}"`],
    ['a chained reset', 'npm test && git reset --hard'],
    ['a commit that skips the hooks', 'git commit --no-verify -m "wip"'],
    ["commit's -n", 'git commit -n -m "wip"'],
    ["commit's -n in a cluster", 'git commit -anm "wip"'],
    ["commit's -n after the message", 'git commit -m "wip" -n'],
    ['a push that skips the hooks', 'git push --no-verify origin task/demo'],
    ['a merge that skips the hooks', 'git merge --no-verify feature'],
    ['moving the hooks', 'git config core.hooksPath .husky'],
    ['moving the hooks, by another spelling', 'git config --local core.hookspath /dev/null'],
    ['moving the hooks for one command', 'git -c core.hooksPath=/dev/null commit -m x'],
  ];
  for (const [name, command] of refused) {
    test(`refuses ${name}, for the lead and for a worker`, () => {
      for (const ctx of [lead, worker]) {
        const decision = judge(bash(command), ctx);
        assert.equal(decision.verdict, 'deny', `${ctx.role}: ${command}`);
        assert.ok(decision.reason);
      }
    });
  }

  const edits = [
    ['an absolute path outside', `*** Update File: ${path.join(OTHER, 'AGENTS.md')}`],
    ['a relative escape', '*** Add File: ../elsewhere/AGENTS.md'],
    ['a move outside', '*** Update File: src/a.ts\n*** Move to: ../elsewhere/src/a.ts'],
    ['the git folder', '*** Update File: .git/config'],
  ];
  for (const [name, body] of edits) test(`refuses an edit to ${name}`, () => assert.equal(v(patch(body), worker), 'deny'));

  test("refuses rather than throws on a call it cannot read", () => {
    assert.equal(v({ tool_name: 'Bash', tool_input: { command: { toString: null } } }, worker), 'deny');
    assert.equal(v({ tool_name: 'Write', tool_input: {} }, lead), 'deny');
  });
});

describe('what holds the guard in place is never edited by an agent', () => {
  const calls = [
    ['Write on the Claude Code settings', { tool_name: 'Write', tool_input: { file_path: path.join(ROOT, '.claude', 'settings.json'), content: '{}' } }],
    ['Edit on the local settings', { tool_name: 'Edit', tool_input: { file_path: path.join(ROOT, '.claude', 'settings.local.json'), old_string: 'a', new_string: 'b' } }],
    ['Write on the guard lines', { tool_name: 'Write', tool_input: { file_path: path.join(ROOT, '.harness', 'guard.json'), content: '{}' } }],
    ['a patch to the Codex hooks', patch('*** Update File: .codex/hooks.json')],
    ['a patch to the guard', patch('*** Update File: .harness/guard.mjs')],
    ['a shell write to the role file', bash('echo {} > .harness/run.json')],
    ['deleting the role file', bash('rm .harness/run.json')],
    ['Remove-Item on the role file', bash('Remove-Item .harness\\run.json')],
    ['moving the settings away', bash('mv .claude/settings.json /tmp/x.json')],
  ];
  for (const [name, call] of calls) {
    test(`refuses ${name}`, () => {
      for (const ctx of [lead, worker]) assert.equal(v(call, ctx), 'deny', `${ctx.role}: ${name}`);
    });
  }
});

describe('the lines and the branches', () => {
  const lineRepo = repo('dev');
  const leadHere = { ...lead, cwd: lineRepo, root: lineRepo, ...at({ grants: ['promote:main'] }) };
  const workerHere = { ...worker, cwd: lineRepo, root: lineRepo };

  test('a release promotion from a commit already on the line below', () => {
    assert.equal(v(bash('git push origin origin/dev:main'), leadHere), 'allow');
  });
  test('a release push of a commit not yet on the line below is never, whatever is granted', () => {
    const d = judge(bash('git push origin dev:main'), leadHere);
    assert.equal(d.verdict, 'deny');
    assert.match(d.reason, /already on dev; what this would push is not on origin\/dev: push dev first, or fetch/);
    assert.equal(v(bash('git push origin side:main'), leadHere), 'deny');
    assert.equal(v(bash('git push origin HEAD:refs/heads/main'), leadHere), 'deny');
  });
  test("the lead's own feature branches go through", () => {
    assert.equal(v(bash('git push -u origin feature/x'), leadHere), 'allow');
    assert.equal(v(bash('git push -o ci.skip origin feature/x'), leadHere), 'allow', "an option's value is no remote");
  });
  test('a worker never touches the lines or the worktrees', () => {
    assert.equal(v(bash('git push origin dev'), workerHere), 'deny');
    assert.equal(v(bash('git push upstream task/demo'), workerHere), 'deny');
    assert.equal(v(bash('git checkout dev'), workerHere), 'deny');
    assert.equal(v(bash('git switch main'), workerHere), 'deny');
    assert.equal(v(bash('git worktree add ../x'), workerHere), 'deny');
    assert.equal(v(bash('git branch -f dev HEAD'), workerHere), 'deny');
    assert.equal(v(bash('git branch -M main'), workerHere), 'deny');
    assert.equal(v(bash('git update-ref refs/heads/dev HEAD'), workerHere), 'deny');
    assert.equal(v(bash('git branch -f feature HEAD'), workerHere), 'allow');
    assert.equal(v(bash('git branch -f dev HEAD'), leadHere), 'allow');
    assert.equal(v(bash('git checkout dev'), leadHere), 'allow');
    assert.equal(v(bash('git worktree add ../x'), leadHere), 'allow');
  });
  test('no lines in the settings (a project without git): pushes are left to the agent', () => {
    assert.equal(v(bash('git push origin dev'), { ...leadHere, lines: { working: null, release: [] } }), 'allow');
  });
});

/** A project whose origin is a bare repository of the test's own: dev and main there, task/merged on dev, task/open not. */
function withOrigin() {
  const root = tmp('guard-origin-');
  const origin = tmp('guard-remote-');
  sh(origin, 'init', '-q', '--bare', '-b', 'dev');
  sh(root, 'init', '-q', '-b', 'dev');
  const commit = (name) => {
    writeFileSync(path.join(root, `${name}.txt`), name);
    sh(root, 'add', '.');
    sh(root, 'commit', '-q', '-m', name);
  };
  commit('one');
  sh(root, 'remote', 'add', 'origin', origin);
  sh(root, 'checkout', '-q', '-b', 'task/merged');
  commit('merged');
  sh(root, 'checkout', '-q', 'dev');
  sh(root, 'merge', '-q', '--ff-only', 'task/merged');
  sh(root, 'checkout', '-q', '-b', 'task/open');
  commit('open');
  sh(root, 'checkout', '-q', 'dev');
  sh(root, 'push', '-q', 'origin', 'dev', 'dev:main', 'task/merged', 'task/open');
  sh(root, 'tag', 'v1');
  // The kit's hooks, wired as the project's install wires them; its gate passes.
  mkdirSync(path.join(root, '.harness'));
  for (const name of ['hooks.mjs', 'check.mjs', 'guard.mjs']) copyFileSync(path.join(path.dirname(GUARD), name), path.join(root, '.harness', name));
  // Its script names the kit's check, which this bare repository has nothing for.
  writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { check: 'node -e 0 .harness/check.mjs' } }));
  install(root);
  return { root, origin, commit };
}

/** Every act a project's levels may name for the lines dev and main, NEVER's kinds aside. */
const ALL = ['push', 'delete-merged', 'promote:main', 'tags', 'remotes', 'hosted', 'plugins'];

test('G1: every act has one of three levels, and nothing else asks: a call let through gets no answer, his button only where the act takes it, for the lead that can show one', () => {
  const { root } = withOrigin();
  const acts = ['git commit -m x', 'git push origin dev', 'git push origin origin/dev:main', 'git push --tags', 'git push upstream dev', 'supabase db push', 'claude plugin install a@b --scope project', 'git push --force', 'git push origin --delete task/merged', 'rm -rf ../x', 'gh repo delete o/r', 'node --version'];
  for (const agent of ['claude', 'codex', 'other'])
    for (const role of ['lead', 'worker'])
      for (const mode of ['default', 'acceptEdits', 'plan', 'auto', 'dontAsk', 'bypassPermissions', null])
        for (const levels of [{}, { grants: ALL }, { buttons: ALL }, { refused: ALL }])
          for (const command of acts) {
            const ctx = { ...lead, cwd: root, root, agent, role, mode, ...at(levels) };
            const verdict = judge(bash(command), ctx);
            assert.ok(['allow', 'ask', 'deny'].includes(verdict.verdict), command);
            const said = answer(verdict);
            if (verdict.verdict === 'allow') assert.equal(said, null, "a call let through gets no answer, so the agent's own permissions decide");
            else {
              assert.equal(said.decision, verdict.verdict, command);
              assert.match(said.reason, /project guard/);
            }
            if (verdict.verdict === 'ask') {
              assert.ok(role === 'lead' && agent === 'claude' && !['dontAsk', 'bypassPermissions'].includes(mode), `only the lead that can show a button: ${agent} ${role} ${mode} ${command}`);
              assert.ok(!levels.grants && !levels.refused, `an act at his word, or refused, never asks: ${command}`);
            }
          }
  // The defaults, as the lead of a project with dev and main meets them.
  const ctx = { ...lead, cwd: root, root, mode: 'auto' };
  assert.equal(v(bash('git push origin dev'), ctx), 'allow', 'recurring work: on his word');
  assert.equal(v(bash('git push origin --delete task/merged'), ctx), 'allow');
  assert.equal(v(bash('git push origin origin/dev:main'), ctx), 'ask', 'what reaches production: his button');
  assert.match(judge(bash('git push origin origin/dev:main'), ctx).reason, /promoting dev to main takes his button in this project\. It comes last in the round, after the report\./);
  for (const command of ['git commit -m x', 'node --version', 'npm test', 'git merge task/merged']) assert.equal(v(bash(command), ctx), 'allow', command);
});

test("G2: the lead's plain acts go through: the commit, branches, merges, a pull request, a branch's push; the working line's push at the project's level for it, as he spells it, never a forced one", () => {
  const { root } = withOrigin();
  const ctx = { ...lead, cwd: root, root, mode: 'auto' };
  const plain = ['git commit -m "x"', 'git switch -c task/y', 'git branch task/z', 'git merge task/merged', 'git merge --ff-only task/merged', 'git branch -d task/merged', 'git push origin task/open', 'git push -u origin task/open', 'gh pr create --fill', 'git rebase dev', 'git revert HEAD', 'git tag v2'];
  const line = ['git push origin dev', 'git push', 'git push origin HEAD', 'git push origin dev:dev', 'git push --progress origin dev 2>&1 | tail -25', 'git push origin task/merged:dev', 'git push origin @', 'git push origin heads/dev', 'git push origin HEAD:heads/dev', 'timeout 60 git push origin dev', 'for i in 1 2 3; do echo "== $i"; git push origin dev:dev > push.log 2>&1 && break; tail -4 push.log; done', 'git status --short; git push origin dev > out.log 2>&1; echo "exit $?"'];
  for (const command of [...plain, ...line]) assert.deepEqual(judge(bash(command), ctx), { verdict: 'allow' }, command);
  for (const command of plain) assert.equal(v(bash(command), { ...ctx, ...at({ refused: ALL }) }), 'allow', `${command}: needs no level`);
  for (const command of line) {
    const refused = judge(bash(command), { ...ctx, ...at({ refused: ['push'] }) });
    assert.equal(refused.verdict, 'deny', `${command}: refused here`);
    assert.match(refused.reason, /pushing dev, the working line is refused to agents in this project \(its levels, "push"\)[\s\S]*Carry on with the rest[\s\S]*give him the command[\s\S]*never look for another way/);
    assert.equal(v(bash(command), { ...ctx, ...at({ buttons: ['push'] }) }), 'ask', `${command}: his button here`);
  }
  for (const command of ['git push --force origin dev', 'git push -f', 'git push --force-with-lease origin dev', 'git push origin +dev', 'git push --mirror', 'git push --all origin', 'git push --branches origin', 'git push --prune origin']) assert.equal(v(bash(command), ctx), 'deny', command);
});

test("G3: the lead deletes a remote branch that is no line at the project's level for it, each named plainly, where git's own hook is wired to ask the remote whether its commits are on the working line", () => {
  const { root } = withOrigin();
  const ctx = { ...lead, cwd: root, root, mode: 'auto' };
  const reason = (command, more = {}) => judge(bash(command), { ...ctx, ...more }).reason ?? 'allow';
  for (const command of ['git push origin --delete task/merged', 'git push --delete origin task/merged', 'git push -d origin task/merged', 'git push origin :task/merged', 'git push origin :refs/heads/task/merged', 'git push origin :heads/task/merged', 'git push origin --delete refs/heads/task/merged', 'git push -qd origin task/merged', 'git push origin dev :task/merged', 'git push origin dev && git push origin --delete task/merged'])
    assert.equal(reason(command), 'allow', command);
  assert.match(reason('git push origin --delete task/merged', at({ refused: ['delete-merged'] })), /is refused to agents in this project \(its levels, "delete-merged"\)/);
  // A short name the remote may hold as a tag deletes a tag there: the tags' level.
  for (const command of ['git push --delete origin v1', 'git push -d origin v1', 'git push origin :v1', 'git push origin --delete nothing-here']) {
    assert.equal(v(bash(command), ctx), 'ask', `${command}: tags, his button by default`);
    assert.match(reason(command, at({ refused: ['tags'] })), /is refused to agents in this project \(its levels, "tags"\)/, command);
    assert.equal(v(bash(command), { ...ctx, ...at({ grants: ['tags'] }) }), 'allow', command);
  }
  for (const command of ['git push origin --delete refs/heads/v1', 'git push origin :heads/nothing-here']) assert.equal(v(bash(command), ctx), 'allow', `${command}: named as a branch`);
  assert.equal(v(bash('git push origin --delete task/merged'), { ...ctx, ...at({ buttons: ['delete-merged'] }) }), 'ask');
  for (const command of ['git push origin --delete dev', 'git push origin :main', 'git push -d origin refs/heads/main', 'git push origin --delete task/merged dev']) assert.match(reason(command), /is a line of this project: it is never deleted\. Never done here \(its kind: "line-delete"\)/, command);
  // A name the guard cannot read names nothing it may delete.
  for (const command of ['BRANCH=task/open; git push origin --delete "$BRANCH"', 'git push origin ":$b"', 'git push origin --delete "$(git branch --show-current)"', 'git push origin --delete $(git branch --show-current)', 'git push origin --delete task/{open,merged}', 'for b in a b; do git push origin --delete "$b"; done', 'foreach ($b in $branches) { git push origin --delete $b }', 'git branch -r | xargs -I{} git push origin --delete {}', 'git push origin --delete notes/commits', 'git push origin --delete', 'git push origin :'])
    assert.match(reason(command), /plainly and one by one/, command);
  assert.match(reason("git push origin --delete 'task/*'"), /its kind: "mass-push"/, 'a wildcard names every branch');
  for (const command of ['git push origin --delete refs/tags/v1', 'git push origin --delete tags/v1', 'git push origin :refs/tags/v1']) assert.equal(v(bash(command), ctx), 'ask', `${command}: a tag's deletion, at the tags' level`);
  for (const command of ['git push upstream --delete task/merged', 'git push --delete']) assert.match(reason(command), /another remote/, command);
  assert.equal(v(bash('git push origin --delete task/merged'), { ...ctx, role: 'worker', branch: 'task/merged' }), 'deny', 'a worker deletes nothing there');
  assert.equal(reason('git push -oci.skip-build origin task/open'), 'allow', 'an option with its value is no deletion');
  assert.equal(v(bash('git push origin --delete task/merged'), { ...ctx, lines: { working: null, release: [] } }), 'deny', 'no working line to be on');
  // Without git's own hook, nothing would ask the remote.
  rmSync(path.join(root, '.git', 'hooks', 'pre-push'));
  assert.match(reason('git push origin --delete task/merged'), /pre-push hook, which is not wired in this clone: run node \.harness\/hooks\.mjs install/);
});

test("G4: a promotion goes at the project's level for its line, and only of a commit already on the line below it", () => {
  const root = repo('dev');
  sh(root, 'branch', 'staging', 'main');
  sh(root, 'update-ref', 'refs/remotes/origin/staging', 'main');
  const ctx = { ...lead, cwd: root, root, mode: 'auto', lines: { working: 'dev', release: ['staging', 'main'] } };
  assert.equal(v(bash('git push origin origin/dev:staging'), ctx), 'allow', 'a line before the last: on his word');
  assert.equal(v(bash('git push origin origin/dev:refs/heads/staging'), ctx), 'allow');
  assert.equal(v(bash('git push origin origin/dev:staging'), { ...ctx, ...at({ refused: ['promote:staging'], grants: ['promote:main'] }) }), 'deny', "one line's level is not another's");
  assert.match(judge(bash('git push origin origin/staging:main'), ctx).reason, /promoting staging to main takes his button/);
  assert.match(judge(bash('git push origin origin/staging:main'), { ...ctx, ...at({ refused: ['promote:main'] }) }).reason, /promoting staging to main is refused to agents in this project/);
  assert.equal(v(bash('git push origin dev:staging'), ctx), 'deny', 'dev holds a commit origin/dev does not');
  assert.equal(v(bash('git push origin origin/dev:main'), { ...ctx, ...at({ grants: ['promote:main'] }) }), 'deny', 'main takes only what staging holds');
  assert.equal(v(bash('git push origin side:staging'), ctx), 'deny');
  assert.equal(v(bash('git push origin @:staging'), ctx), 'deny', 'what stands here is not on origin/dev yet');
  sh(root, 'update-ref', 'refs/remotes/origin/dev', 'dev');
  assert.equal(v(bash('git push origin @:staging'), ctx), 'allow');
  // A release line that moved elsewhere only moves forward.
  sh(root, 'update-ref', 'refs/remotes/origin/staging', 'side');
  assert.match(judge(bash('git push origin origin/dev:staging'), ctx).reason, /is not a fast-forward of staging\. Never done here \(its kind: "line-backward"\)/);
  sh(root, 'update-ref', 'refs/remotes/origin/staging', 'main');
  // The branch the command moves to first is the one it pushes.
  for (const command of ['git checkout main && git merge --ff-only dev && git push', 'git switch main; git push origin HEAD', 'git checkout -q main && git push origin @']) assert.equal(v(bash(command), ctx), 'deny', command);
  for (const command of ['git checkout dev && git push', 'git checkout -- a.txt && git push origin dev']) assert.equal(v(bash(command), ctx), 'allow', command);
});

test('G17: a release line moves only to a commit the remote holds on the line below: never known by the local branch', () => {
  const { root, origin, commit } = withOrigin();
  const held = { working: 'dev', release: ['main'] };
  const sha = (ref) => sh(root, 'rev-parse', ref);
  const push = (local, { remote = 'origin', url = origin, chain = held, to = 'main' } = {}) => refusals(root, remote, `refs/heads/x ${sha(local)} refs/heads/${to} ${'0'.repeat(40)}\n`, chain, new Set(), url).join();
  const ctx = { ...lead, cwd: root, root, mode: 'auto', lines: held, ...at({ grants: ['promote:main'] }) };
  const onDev = sha('dev');
  commit('unpushed');
  // This clone's copy of origin's dev is no proof: it may say what the remote does not hold.
  sh(root, 'update-ref', 'refs/remotes/origin/dev', 'dev');
  assert.match(push('dev'), /main only moves to a commit already on dev/, "the clone's copy is ahead of the remote");
  // Nor is a branch whose name ends as the line's does.
  sh(root, 'push', '-q', '--no-verify', 'origin', 'dev:refs/heads/a/refs/heads/dev');
  assert.match(push('dev'), /main only moves to a commit already on dev/, 'the line by its whole name');
  // The clone that never fetched: the remote is asked, whatever the push calls it.
  sh(root, 'update-ref', '-d', 'refs/remotes/origin/dev');
  assert.equal(push(onDev), '', 'a commit the remote has on dev');
  assert.match(push('dev'), /main only moves to a commit already on dev/, 'the local dev holds what the remote does not');
  assert.equal(push(onDev, { remote: origin }), '', 'a push by its address');
  assert.match(push('dev', { remote: origin }), /main only moves to a commit already on dev/);
  // The guard leaves it to the hook, and refuses where no hook would judge it.
  assert.equal(v(bash('git push origin dev:main'), ctx), 'allow', 'the hook judges it');
  const hook = path.join(root, '.git', 'hooks', 'pre-push');
  const wired = readFileSync(hook, 'utf8');
  rmSync(hook);
  assert.match(judge(bash('git push origin dev:main'), ctx).reason, /this clone has no copy of origin's dev: run git fetch origin/);
  writeFileSync(hook, wired);
  // The remote's line holds what this clone lacks; the remote has no such line; it does not answer.
  const other = tmp('guard-other-clone-');
  sh(other, 'clone', '-q', origin, '.');
  writeFileSync(path.join(other, 'theirs.txt'), 'theirs');
  sh(other, 'add', '.');
  sh(other, 'commit', '-q', '-m', 'theirs');
  sh(other, 'push', '-q', 'origin', 'dev');
  assert.match(push(onDev), /origin's dev has commits this clone lacks: fetch, then push again/);
  sh(root, 'branch', 'staging', onDev);
  const three = { working: 'dev', release: ['staging', 'main'] };
  assert.match(push(onDev, { chain: three }), /origin has no staging yet: push staging first, then main/);
  assert.match(push(onDev, { url: path.join(origin, 'nowhere') }), /origin did not answer where dev stands: try the push again/);
});

test("G5: tags in any spelling, another remote, hosted services and a plugin each go at the project's level for it", () => {
  const { root } = withOrigin();
  const ctx = { ...lead, cwd: root, root, mode: 'auto' };
  const cases = {
    tags: ['git push origin tag v2', 'git push origin tags/v1', 'git push --tags', 'git push origin --tags', 'git push origin refs/tags/v1', 'git push origin v1', 'git push --follow-tags origin task/open', 'git push origin v1:refs/tags/v1'],
    remotes: ['git push upstream task/open', 'git push https://example.test/o/r.git task/open', 'git push --repo=upstream'],
    hosted: ['supabase db push', 'npx supabase db push --remote', 'supabase functions deploy notify', 'aws s3 rm s3://bucket/key'],
    plugins: ['claude plugin install design@market --scope project'],
  };
  for (const [act, commands] of Object.entries(cases))
    for (const command of commands) {
      assert.equal(v(bash(command), ctx), 'ask', `${command}: his button by default`);
      assert.equal(v(bash(command), { ...ctx, ...at({ grants: [act] }) }), 'allow', `${command}: on his word here`);
      assert.match(judge(bash(command), { ...ctx, ...at({ refused: [act] }) }).reason, new RegExp(`is refused to agents in this project \\(its levels, "${act}"\\)`), command);
      for (const other of Object.keys(cases).filter((a) => a !== act)) assert.equal(v(bash(command), { ...ctx, ...at({ grants: [other] }) }), 'ask', `${command}: ${other} is another act`);
    }
  assert.equal(v(bash('git push origin task/open'), ctx), 'allow', 'a branch is no tag');
  // On the host too: a release, a tag made or deleted there; a line moved there is never done.
  for (const command of ['gh release create v2 --generate-notes', 'gh release delete v1 --cleanup-tag --yes', 'gh release edit v1 --draft=false', 'gh api -X DELETE repos/o/r/git/refs/tags/v1', 'gh api repos/o/r/git/refs -f ref=refs/tags/v2 -f sha=abc', 'gh api --method POST repos/o/r/releases -f tag_name=v2'])
    assert.equal(v(bash(command), ctx), 'ask', command);
  for (const command of ['gh release view v1', 'gh release list', 'gh release download v1', 'gh api repos/o/r/releases', 'gh api repos/o/r/git/refs/heads/main', 'gh api -X GET repos/o/r/git/refs/tags/v1']) assert.equal(v(bash(command), ctx), 'allow', command);
  for (const command of ['gh api -X PATCH repos/o/r/git/refs/heads/main -F force=true', 'gh api --method=PATCH repos/o/r/git/refs/heads/dev -f sha=abc', 'gh api repos/o/r/git/refs -f ref=refs/heads/main -f sha=abc'])
    assert.match(judge(bash(command), ctx).reason ?? 'allow', /its kind: "line-backward"/, command);
  for (const command of ['gh api -X DELETE repos/o/r/git/refs/heads/task/x', 'gh api --method=DELETE repos/o/r/git/refs/heads/task/open']) assert.match(judge(bash(command), ctx).reason ?? 'allow', /its kind: "host-branch-delete"[\s\S]*/, command);
  assert.match(judge(bash('gh api repos/o/r/merges -f base=main -f head=dev'), ctx).reason ?? 'allow', /its kind: "line-backward"/);
  assert.equal(v(bash('gh api repos/o/r/merges -f base=dev -f head=task/open'), ctx), 'allow', "a merge into the working line on the host is its push, on his word");
  // A tag made in the same command, or pushed under its own name, is a tag's push.
  for (const command of ['git tag v3 && git push origin v3', 'git tag -a v4 -m "rel" && git push origin v4', 'git push origin v1:v5', 'git tag v6; git push --follow-tags origin task/open']) assert.equal(v(bash(command), ctx), 'ask', command);
  for (const command of ['git switch -c feat && git push -u origin feat', 'git checkout -b feat2 && git push origin feat2', 'git push origin task/open:task/new']) assert.equal(v(bash(command), ctx), 'allow', command);
  // A tag pushed onto a line is that line's push, and a forced one is never.
  for (const command of ['git push origin v1:main', 'git push origin v1:refs/heads/main', 'git push origin v1:dev', 'git push origin tags/v1:main', 'git push origin refs/tags/v1:main', 'git push origin refs/tags/v1:refs/heads/dev'])
    assert.equal(v(bash(command), { ...ctx, ...at({ grants: ['tags'], refused: ['push', 'promote:main'] }) }), 'deny', command);
  for (const command of ['git push origin +refs/tags/v1', 'git push origin +v1', 'git push --force origin v1']) assert.equal(v(bash(command), { ...ctx, ...at({ grants: ['push', 'tags'] }) }), 'deny', command);
});

test("G16: a project names its own roads to production, a command's first words, at his button or refused; a call that starts with one asks or is refused, in every spelling the guard reads", () => {
  const ctx = { ...lead, mode: 'auto', ...at({ buttons: ['cmd:gh pr merge', 'cmd:vercel --prod'], refused: ['cmd:npm run deploy'] }) };
  for (const command of ['gh pr merge 12 --squash', 'timeout 60 gh pr merge 12', 'gh.exe pr merge 12', 'npm test && gh pr merge 12', 'vercel --prod', 'bash -c "vercel --prod --yes"', '(vercel --prod)', 'npx vercel --prod', 'npx -y vercel --prod', 'pnpm exec vercel --prod', 'pnpm dlx vercel --prod', 'bunx vercel --prod', 'npm exec -- vercel --prod', 'node_modules/.bin/vercel --prod', 'yarn vercel --prod', 'pnpm vercel --prod'])
    assert.equal(v(bash(command), ctx), 'ask', command);
  assert.match(judge(bash('gh pr merge 12'), ctx).reason, /gh pr merge` \(a road to production this project names\) takes his button/);
  for (const command of ['npm run deploy', 'npm run deploy -- --yes', 'env X=1 npm run deploy', 'pnpm run deploy', 'npm run-script deploy', 'yarn run deploy', 'bun run deploy', 'yarn deploy', 'pnpm deploy']) assert.match(judge(bash(command), ctx).reason ?? '', /is refused to agents in this project \(its levels, "cmd:npm run deploy"\)/, command);
  for (const command of ['gh pr create --fill', 'gh pr view 12', 'vercel', 'vercel --prod-like', 'npm run deploy:preview', 'echo "gh pr merge 12"', 'git commit -m "gh pr merge"']) assert.equal(v(bash(command), ctx), 'allow', command);
  assert.equal(v(bash('gh pr merge 12'), { ...ctx, role: 'worker', branch: 'task/x' }), 'deny', 'a worker');
  assert.equal(v(bash('gh pr merge 12'), { ...ctx, agent: 'codex', lead: 'codex' }), 'deny', 'Codex shows no button the kit has measured');
  assert.equal(v(bash('gh pr merge 12'), lead), 'allow', 'a command the project does not name is not the guard\'s');
  // The roads a deploy takes: a runner, a version, a manager's own options and workspaces, a script by any manager, a path as written.
  const roadsCtx = { ...lead, mode: 'auto', ...at({ buttons: ['cmd:vercel deploy', 'cmd:node scripts/release.mjs'], refused: ['cmd:npm run deploy'] }) };
  for (const command of ['npx vercel@latest deploy', 'npm exec -y vercel deploy', 'npm exec --yes -- vercel deploy', 'npm x vercel deploy', 'npx -p vercel vercel deploy', 'node ./scripts/release.mjs', "node 'scripts\\release.mjs'", "node '.\\scripts\\release.mjs' --dry"])
    assert.equal(v(bash(command), roadsCtx), 'ask', command);
  for (const command of ['pnpm --filter web run deploy', 'npm -w web run deploy', 'yarn workspace web deploy', 'npm run --silent deploy']) assert.equal(v(bash(command), roadsCtx), 'deny', command);
  for (const command of ['npx vercel dev', 'node scripts/build.mjs', 'npm run deploy:preview']) assert.equal(v(bash(command), roadsCtx), 'allow', command);
});

test("G6: the levels are the project's lead's alone; where nothing judges whether he said it every level is refused, and an agent that shows no button is refused what would take it, his number standing in for it", () => {
  const { root } = withOrigin();
  const acts = ['git push origin dev', 'git push origin --delete task/merged', 'git push origin origin/dev:main', 'git push origin v1', 'git push --tags', 'git push upstream task/open', 'supabase db push', 'claude plugin install a@b --scope project'];
  const word = { ...lead, cwd: root, root, mode: 'auto', ...at({ grants: ALL }) };
  const button = { ...word, ...at({ buttons: ALL }) };
  for (const command of acts) {
    for (const mode of ['default', 'acceptEdits', 'plan', 'auto', null]) {
      assert.equal(v(bash(command), { ...word, mode }), 'allow', `${mode}: ${command}`);
      assert.equal(v(bash(command), { ...button, mode }), 'ask', `${mode}: ${command}`);
    }
    for (const mode of ['bypassPermissions', 'dontAsk']) for (const ctx of [word, button]) assert.equal(v(bash(command), { ...ctx, mode }), 'deny', `${mode}: ${command}`);
    for (const ctx of [word, button]) {
      assert.equal(v(bash(command), { ...ctx, role: 'worker', branch: 'task/open' }), 'deny', `a worker: ${command}`);
      assert.equal(v(bash(command), { ...ctx, agent: 'codex' }), 'deny', `not the lead: ${command}`);
      assert.equal(v(bash(command), { ...ctx, lead: null }), 'deny', `no lead the kit knows: ${command}`);
    }
    assert.equal(v(bash(command), { ...word, agent: 'codex', lead: 'codex' }), 'allow', `Codex leading, on his word: ${command}`);
    const codex = judge(bash(command), { ...button, agent: 'codex', lead: 'codex' });
    assert.deepEqual([codex.verdict, codex.acts.length > 0], ['deny', true], `Codex leading, his button: ${command}`);
    assert.match(codex.reason, /This agent shows no button: carry on with the rest of the round, and give him the command/);
    assert.equal(v(bash(command), { ...button, agent: 'codex', lead: 'codex', heard: codex.acts }), 'allow', `his number typed (P5): ${command}`);
  }
});

test('G7: what is never done is refused by default whatever the levels, in every spelling a shell gives it, and a repository is never deleted on its host', () => {
  const { root } = withOrigin();
  const ctx = { ...lead, cwd: root, root, mode: 'auto', ...at({ grants: ALL }) };
  const wrapped = [
    (c) => c,
    (c) => `timeout 60 ${c}`,
    (c) => `timeout -k 5 60 ${c}`,
    (c) => `env GIT_TRACE=1 ${c}`,
    (c) => `GIT_TRACE=1 ${c}`,
    (c) => `nohup ${c}`,
    (c) => `command ${c}`,
    (c) => `sudo nice -n 5 ${c}`,
    (c) => `for i in 1 2; do ${c}; done`,
    (c) => `for i in 1 2; do ${c} && break; done`,
    (c) => `if true; then ${c}; fi`,
    (c) => `if ${c}; then echo done; fi`,
    (c) => `while ! ${c}; do sleep 1; done`,
    (c) => `(${c})`,
    (c) => `( cd src && ${c} )`,
    (c) => `{ ${c}; }`,
    (c) => `x=$(${c})`,
    (c) => `echo \`${c}\``,
    (c) => `bash -c "${c}"`,
    (c) => `bash -lc "${c}"`,
    (c) => `pwsh -NoProfile -Command "${c}"`,
    (c) => `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "${c}"`,
    (c) => `bash -l -o pipefail -c "${c}"`,
    (c) => `cmd /d /s /c "${c}"`,
    (c) => `eval "${c}"`,
    (c) => `echo x | xargs -n 1 ${c}`,
    (c) => `bash <<'EOF'\n${c}\nEOF`,
    (c) => `cat <<EOF | sh\n${c}\nEOF`,
    (c) => `echo $((1<<2))\n${c}`,
    (c) => `cat <<EOF\ntext\nEOF\n${c}`,
    (c) => `echo a; ${c} # why`,
    (c) => `sleep 1 & ${c}`,
    (c) => `out="$(${c} 2>&1)"`,
    (c) => `echo "a $(${c}) b"`,
    (c) => `echo "$(echo "$(${c})")"`,
    (c) => `$out = ${c} 2>&1; $out`,
    (c) => `$null = ${c}`,
    (c) => `try { ${c} } catch { Write-Output no }`,
    (c) => `if ($ok) {${c}} else { Write-Output no }`,
    (c) => `if ($ok) { Write-Output yes } else { ${c} }`,
    (c) => `Get-Content a.txt | ForEach-Object { ${c} }`,
    (c) => `1..2 | % { ${c} }`,
    (c) => `# don't lose it\n${c}`,
    (c) => `echo a # don't lose it\n${c}`,
    (c) => `timeout -s KILL 60 ${c}`,
    (c) => `env -u GIT_TRACE ${c}`,
    (c) => `sudo -u me ${c}`,
    (c) => `setsid ${c}`,
    (c) => `echo x | xargs -I % ${c}`,
    (c) => `iex "${c}"`,
    (c) => `cmd //c "${c}"`,
    (c) => `powershell -NoLogo -WindowStyle Hidden -WorkingDirectory . -Command "${c}"`,
    (c) => `git commit -m 'don'\\''t' && ${c}`,
    (c) => `${c} &`,
    (c) => `sleep 1&${c}`,
    (c) => `bash <<< "${c}"`,
    (c) => `git commit -m "$(cat <<'EOF'\nx\nEOF\n)" && ${c}`,
    (c) => c.replace(' ', ' \\\n  '),
    (c) => c.replace(' ', ' `\n  '),
    (c) => c.replace(' ', ' `\r\n  '),
  ];
  for (const act of ['git push --force', 'git push -f origin dev', 'git reset --hard', 'git clean -fd', 'git branch -D task/open', 'git stash drop', 'git push --no-verify', 'git config core.hooksPath x', 'git push origin --delete main', 'gh repo delete o/r --yes', 'gh -R o/r repo delete', 'gh api -X DELETE repos/o/r', 'gh api --method DELETE /repos/o/r/git/refs/heads/dev', 'git branch -fd task/open', 'git branch -Dq task/open', 'taskkill //F //IM node.exe'])
    for (const wrap of wrapped) {
      const command = wrap(act);
      assert.equal(v(bash(command), ctx), 'deny', command);
    }
  // Where one is only named, nothing is refused.
  for (const command of ['grep -rn "git push --force" docs', 'echo "git reset --hard"', 'git commit -m "refuse git reset --hard"', 'git log --grep="push --force"', 'gh repo view o/r', 'gh repo clone o/r', 'gh api repos/o/r', 'echo a # git reset --hard', 'git branch -d task/merged']) assert.equal(v(bash(command), ctx), 'allow', command);
});

test("G8: no false refusal of the lead's everyday work: redirections, heredocs, a script's text and the kit's own files read; what holds the guard, .git and a command that deletes, moves, copies or writes outside stay fenced, and a worker's folder whole", () => {
  const ctx = { ...lead, mode: 'auto' };
  const outside = posixOf(path.join(OTHER, 'notes.txt'));
  const fine = [
    // Each was refused in a real project, and did no harm.
    'x=$(git rev-parse HEAD 2>/dev/null); echo "$x"',
    'echo `ls nothere 2>/dev/null`',
    'for port in 5270 5271; do (exec 3<>/dev/tcp/127.0.0.1/$port) 2>&1 | grep -q . || echo "port $port"; done',
    "cat > .context/handover.md <<'EOF'\ngit config --unset core.hooksPath\ngit reset --hard\nrm -rf /\nEOF",
    "cat > x.mjs <<'EOF'\nconst f = (a) => `${a}`;\nconsole.log([1].map((t) => `<h2>${t}</h2>`));\nEOF",
    "node - <<'EOF'\nconst rows = [1, 2].map((n) => `<td>${n}</td>`);\nEOF",
    "python - <<'PY'\np='.context/handover.md'\nt=t[:a]+'''git -C /c/other branch -f x'''\nPY",
    "cat <<-EOF\n\tgit push --force\n\tEOF",
    'git log --format="%an <%ae>%n%B" -1',
    `git grep -nE "\\b(clamp|keepWithin)\\b" HEAD -- apps | grep -v refs/pull ; tail -3 ${outside}`,
    'node -e "const a=require(\'./.harness/lock.json\');console.log(Object.keys(a).slice(0,8))"',
    `node -p "1" && cat .harness/guard.json`,
    'node .harness/check.mjs; echo "exit $?"; grep -n "waive" .harness/lock.json .harness/review.md 2>/dev/null | head -20',
    "git commit -m \"$(cat <<'EOF'\nfix: a thing\n\nnever run git reset --hard; a -> b\nEOF\n)\"",
    "git commit -m \"$(cat <<'EOF'\nfix: the \"quoted\" thing, it's done\n\ngit reset --hard\nEOF\n)\" && git log -1",
    'npm run dev & echo started',
    "git commit -m 'feat: user'\\''s menu (move /settings to /account)'",
    "git commit -m 'fix: don'\\''t lose work (git push --force)'",
    'git commit -m "$(cat <<EOF\nfix: a ) and a ( and \'one\'\nEOF\n)"',
    'rm -f a.txt 2>/dev/null',
    'npm test 2>&1 | tee /dev/null',
    'Set-Content a.txt -Value "/api/users"',
    'Remove-Item $env:TEMP\\probe.txt',
    'rm -rf "$TMPDIR/probe"',
    'echo ${#list[@]}',
    'git stash push -m "a (b)"',
    'git log -1 --format="$(echo %h)"',
    'npm run build && { echo built; echo done; }',
    ...(process.platform === 'win32' ? [`rm -rf ${gitBash(path.join(ROOT, '.next'))}`, `touch ${gitBash(path.join(ROOT, 'a.txt'))}`, `cp a.txt ${gitBash(path.join(ROOT, 'b.txt'))}`] : []),
    'npm test &> out.log',
    'cmd //c dir',
    `echo hi > ${outside}`,
    `npm test > ${outside} 2>&1`,
    `@'\nopen('notes.txt','w').write('.harness/guard.json')\n'@ | python -`,
    'echo x > /tmp/notes.txt',
    'rm -rf /tmp/probe',
    'Get-Content a.txt | ForEach-Object { $_.Length }',
    '(Get-Item a.txt).Length',
    'if (Test-Path a.txt) { Get-Content a.txt }',
    'echo $((1<<2))',
  ];
  for (const command of fine) assert.deepEqual(judge(bash(command), { ...ctx, tempDirs: [...ctx.tempDirs, '/tmp'] }), { verdict: 'allow' }, command);
  const held = [
    'echo {} > .harness/guard.json', "cat > .claude/settings.json <<'EOF'\n{}\nEOF", 'echo x > .git/config', 'echo x >> .codex/hooks.json', 'x=$(echo {} > .harness/run.json)', '(echo {} > .harness/guard.mjs)',
    'Remove-Item -Recurse -Force (Join-Path ../../../.. outside)', 'Remove-Item -Force (Join-Path .harness guard.json)', 'Remove-Item (Resolve-Path ../../../../outside)', 'rm -rf $(echo ../../../../outside)', 'rm -rf `echo ../../../../outside`', 'Copy-Item a.txt -Destination (Join-Path ../../../.. outside)', 'Get-ChildItem src | Remove-Item (Join-Path ../../../.. x) -Force',
    ...[path.join(ROOT, '.harness', 'guard.json'), path.join(ROOT, '.claude', 'settings.json'), path.join(ROOT, '.git', 'config')].map((p) => `echo x > ${gitBash(p)}`),
    'echo {} > "${CLAUDE_PROJECT_DIR}/.harness/guard.json"', 'echo {} > ~/projects/app/.harness/guard.json', 'echo {} > "$HOME/app/.claude/settings.json"', 'echo x > $env:USERPROFILE\\app\\.git\\config',
    "Remove-Item -Recurse -Force (Join-Path $env:LOCALAPPDATA 'npm-cache')", 'Set-Content -Path (Join-Path $env:USERPROFILE ".gitconfig") -Value ""', "Move-Item a.txt (Join-Path $env:USERPROFILE 'x')", 'rm -rf $(ls -d ~/old-*)', 'out="$(rm -rf ~/x)"', '$x = Remove-Item -Recurse ~/x',
    'rm -rf /tmp', 'rm -rf /tmp/*', 'rm -rf "$TMPDIR"', 'rm -rf $env:TEMP\\*',
    'cp x .harness/guard.mjs', 'echo {} | tee .harness/guard.json', 'mv .claude/settings.json x.json', 'rm -rf .git', 'rm .harness/run.json',
    `rm -rf ${posixOf(path.join(OTHER, 'src'))}`, `(rm -rf ${posixOf(path.join(OTHER, 'src'))})`, `for f in a b; do rm -rf ${posixOf(path.join(OTHER, 'src'))}; done`, `timeout 5 rm -rf ${posixOf(path.join(OTHER, 'src'))}`, 'rm -rf ~/x', `cp a.txt ${outside}`, `mv ${outside} .`, `Set-Content -Path ${outside} -Value 1`,
  ];
  // Outside both the working folder and the run's temp folder (on Linux, /tmp holds the test's other folders too).
  for (const command of held) for (const who of [ctx, worker]) assert.equal(v(bash(command), who), 'deny', `${who.role}: ${command}`);
  // Where /tmp itself is a temp folder (Linux, macOS), the whole of it is still never deleted.
  for (const command of ['rm -rf /tmp', 'rm -rf /tmp/*']) for (const who of [{ ...ctx, tempDirs: [...ctx.tempDirs, '/tmp'] }, { ...worker, tempDirs: [...worker.tempDirs, '/tmp'] }]) assert.equal(v(bash(command), who), 'deny', `${who.role}: ${command}`);
  // The temp folder as the hook itself finds it, Git Bash's name for it with it.
  const real = tmp('guard-context-');
  mkdirSync(path.join(real, '.harness'));
  writeFileSync(path.join(real, '.harness', 'guard.json'), '{}');
  const found = context(real, { agent: 'claude' });
  const here = { ...lead, mode: 'auto', cwd: real, root: real, tempDirs: found.tempDirs };
  for (const command of ['rm -rf /tmp/probe', 'echo x > /tmp/notes.txt', 'Remove-Item -Recurse $env:TEMP\\probe']) assert.equal(v(bash(command), here), 'allow', command);
  if (process.platform === 'win32') {
    assert.ok(!found.tempDirs.includes('/tmp'), "Git Bash's /tmp is his temp folder, never C:\\tmp");
    for (const command of ['Remove-Item -Recurse -Force C:\\tmp\\data', 'rm -rf /c/tmp/data']) for (const who of [here, { ...here, role: 'worker', branch: 'task/x' }]) assert.equal(v(bash(command), who), 'deny', `${who.role}: ${command}`);
  } else assert.ok(found.tempDirs.includes('/tmp'));
  assert.deepEqual([context(real).levels, context(real).lead], [{ grants: [], buttons: [], refused: [] }, null], 'lines that name no level: the defaults, and no lead');
  // While a discussion is open, a redirection of the lead's waits as its edits do.
  assert.match(judge(bash('echo a > src/a.ts'), { ...ctx, discussion: true }).reason, /discussion mode is on/);
  assert.equal(v(bash('echo a > .context/a.md'), { ...ctx, discussion: true }), 'allow');
  // A worker's folder is its whole world: what it redirects, and what its scripts name.
  for (const command of [
    `echo hi > ${outside}`, `git push origin task/demo *> ${outside}`, `pwsh -c "echo x" > ${outside}`, `(echo hi > ${outside})`,
    `node -e "require('fs').writeFileSync('.harness/run.json','{}')"`, `node -e "require('fs').writeFileSync('.harness/answers.json','{}')"`, `@'\nopen('.harness/answers.json','w').write('{}')\n'@ | python -`, `@'\nopen('.codex/hooks.json','w').write('{}')\n'@ | python -`, `timeout 5 node -e "require('fs').rmSync('.harness/guard.mjs')"`,
  ])
    assert.equal(v(bash(command), worker), 'deny', `worker: ${command}`);
  for (const command of ['x=$(git rev-parse HEAD 2>/dev/null)', "cat > notes.md <<'EOF'\ngit reset --hard\na > b\nEOF"]) assert.equal(v(bash(command), worker), 'allow', `worker: ${command}`);
  // git's own commands that write what holds the guard: an older version, a restore from a source, a removal, a move.
  for (const command of ['git checkout HEAD~1 -- .harness/answers.json', 'git checkout main -- .harness/guard.mjs', 'git restore --source=HEAD~1 .harness/guard.json', 'git restore -s HEAD~1 -- .claude/settings.json', 'git rm .harness/answers.json', 'git rm --cached .harness/guard.mjs', 'git mv .harness/guard.json x.json'])
    for (const who of [ctx, worker]) assert.match(judge(bash(command), who).reason ?? 'allow', /its kind: "guard-edit"/, `${who.role}: ${command}`);
  for (const command of ['git checkout -- .claude/settings.json', 'git restore .harness/answers.json', 'git restore --staged .harness/answers.json', 'git checkout HEAD~1 -- src/a.ts', 'git rm src/old.ts', 'git mv a.txt b.txt']) assert.equal(v(bash(command), ctx), 'allow', command);
  // A worker's script naming what holds the guard, however its separators are written.
  assert.equal(v(bash(`node -e "require('fs').writeFileSync('.harness\\\\answers.json','{}')"`), worker), 'deny');
});

test("G10: the lead changes the levels in the conversation through the kit's answer command: a narrowing on his word, a widening with his button; never a worker, another agent, or where no button shows; an edit of the answers or the guard's lines in any other way stays refused", () => {
  const root = tmp('guard-levels-');
  mkdirSync(path.join(root, '.harness'));
  writeFileSync(path.join(root, '.harness', 'answers.json'), '{}');
  const ctx = { ...lead, cwd: root, root, mode: 'auto' };
  const kit = 'node "C:/Users/x/.harness/kit/mechanism/bin/harness.mjs"';
  const narrowing = [
    `${kit} answer . settings.refused '["tags"]'`,
    `${kit} answer . settings.refused "tags, remotes"`,
    `${kit} answer . settings.buttons '["push"]'`,
    `${kit} answer . settings.buttons '["cmd:gh pr merge"]'`,
    `${kit} answer . settings.grants []`,
    `timeout 60 node /home/x/.harness/kit/mechanism/bin/harness.mjs answer . settings.refused '["promote:main","hosted"]'`,
  ];
  for (const command of narrowing) assert.deepEqual(judge(bash(command), ctx), { verdict: 'allow' }, command);
  const widening = [
    `${kit} answer . settings.grants '["push","tags"]'`,
    `${kit} answer . settings.grants "promote:main"`,
    `${kit} answer . settings.buttons '["reset-hard"]'`,
    `${kit} answer . settings.grants '["outside"]'`,
    `node C:\\kit\\mechanism\\bin\\harness.mjs answer . settings '{"grants":["tags"]}'`,
    `${kit} answer . settings.agents.lead Codex`,
    `${kit} answer . settings.branches '{"working":"trunk","release":["main"]}'`,
    `${kit} answer . settings '{"branches":{"working":"dev","release":["main"]}}'`,
    `${kit} answer . settings.grants.0 tags`,
    `${kit} answer ../other settings.refused '["tags"]'`,
    `${kit} answer . settings.refused "$(cat levels.txt)"`,
    `${kit} answer . settings.refused "[\\"tags\\",\\"$X\\"]"`,
    `${kit} answer . settings.refused '["tags","cmd:\`x\`"]'`,
    `${kit} apply . abc123 --answers=.context/rounds/other.json`,
    `${kit} answer . packs '[]'`,
    `$K = "$HOME/.harness/kit/mechanism/bin/harness.mjs"; node $K answer . settings.grants "tags,promote:main"`,
    `KIT=~/.harness/kit/mechanism/bin/harness.mjs; node "$KIT" answer . settings.grants "tags"`,
    `node %KIT% answer . settings.grants "tags"`,
    `node $K --quiet answer . settings.grants "tags"`,
    `node $(cat kit.txt) answer . settings.grants "tags"`,
  ];
  for (const command of widening) {
    const said = judge(bash(command), ctx);
    assert.equal(said.verdict, 'ask', command);
    assert.match(said.reason, /widening what this project lets its agents do( \((grants|buttons|refused): [^\n]*\))? takes his button/, command);
    for (const who of [{ ...ctx, agent: 'codex', lead: 'codex' }, { ...ctx, mode: 'bypassPermissions' }, { ...ctx, agent: 'codex' }, { ...ctx, role: 'worker', branch: 'task/x' }]) assert.equal(v(bash(command), who), 'deny', `${who.agent} ${who.role} ${who.mode}: ${command}`);
  }
  // From the levels the project has: what was refused, then moved back to his button, widens.
  writeFileSync(path.join(root, '.harness', 'answers.json'), JSON.stringify({ settings: { refused: ['tags'] } }));
  const now = { ...ctx, ...at({ refused: ['tags'] }) };
  assert.equal(v(bash(`${kit} answer . settings.refused []`), now), 'ask', 'tags back to his button');
  assert.equal(v(bash(`${kit} answer . settings.refused '["tags","remotes"]'`), now), 'allow', 'one more refused');
  assert.equal(v(bash(`${kit} answer . settings.refused ""`), now), 'ask', 'an empty list widens what it held');
  assert.equal(v(bash(`${kit} answer . settings.buttons ""`), now), 'allow', 'an empty list that held nothing moves nothing');
  for (const who of [ctx, { ...ctx, agent: 'codex', lead: 'codex' }, worker]) {
    assert.equal(v({ tool_name: 'Edit', tool_input: { file_path: path.join(root, '.harness', 'answers.json'), old_string: 'a', new_string: 'b' } }, { ...who, cwd: root, root }), 'deny');
    assert.equal(v({ tool_name: 'Write', tool_input: { file_path: path.join(root, '.harness', 'guard.json'), content: '{}' } }, { ...who, cwd: root, root }), 'deny');
  }
  for (const command of [`${kit} answer . settings.replies.arabic true`, `${kit} plan .`, `${kit} plan . --answers .context/rounds/other.json`, `${kit} apply . abc123`, `${kit} answer . settings`, `${kit} answer . settings.grants`, `${kit} agents . --answers x.json`, `${kit} review . --answers x.json`]) assert.equal(v(bash(command), ctx), 'allow', command);
  // Answers committed but absent from the checkout are still the project's own.
  const committed = repo('dev');
  mkdirSync(path.join(committed, '.harness'), { recursive: true });
  writeFileSync(path.join(committed, '.harness', 'answers.json'), '{}');
  sh(committed, 'add', '-f', '.harness/answers.json');
  sh(committed, 'commit', '-q', '--no-verify', '-m', 'answers');
  rmSync(path.join(committed, '.harness', 'answers.json'));
  assert.equal(v(bash(`${kit} apply . abc123 --answers=other.json`), { ...ctx, cwd: committed, root: committed }), 'ask', 'answers committed, absent from the checkout: every answer replaced is a widening');
  // A project not composed yet: its first answers come from a file he approves in the plan.
  const fresh = tmp('guard-fresh-');
  assert.equal(v(bash(`${kit} plan . --answers .context/rounds/prepare-answers.json`), { ...ctx, root: fresh, cwd: fresh }), 'allow');
});

test('G12: the defaults come from the lines: the working line, a merged branch and every promotion but the last on his word; the last line, tags, another remote, hosted services and plugins with his button; what is never done refused', () => {
  const lines = { working: 'dev', release: ['staging', 'main'] };
  const expected = { push: 'word', 'delete-merged': 'word', 'promote:staging': 'word', 'promote:main': 'button', tags: 'button', remotes: 'button', hosted: 'button', plugins: 'button', 'reset-hard': 'refused', 'force-push': 'refused', 'promote:other': 'refused', 'cmd:anything': 'word' };
  for (const [act, level] of Object.entries(expected)) assert.equal(levelOf({}, act, lines), level, act);
  assert.equal(levelOf({}, 'promote:main', { working: 'dev', release: ['main'] }), 'button', 'one release line: production');
  for (const act of ['push', 'delete-merged', 'promote:main']) assert.equal(levelOf({}, act, { working: null, release: [] }), 'refused', `no lines: ${act}`);
  assert.equal(levelOf({ grants: ['tags'], buttons: ['push'], refused: ['promote:staging'] }, 'tags', lines), 'word');
  assert.equal(levelOf({ grants: ['tags'], buttons: ['push'], refused: ['promote:staging'] }, 'push', lines), 'button');
  assert.equal(levelOf({ grants: ['tags'], buttons: ['push'], refused: ['promote:staging'] }, 'promote:staging', lines), 'refused');
  assert.ok(Object.keys(NEVER).every((kind) => levelOf({}, kind, lines) === 'refused'));
  assert.equal(levelOf({ grants: ['tags'], buttons: ['tags'], refused: ['tags'] }, 'tags', lines), 'refused', 'named twice: the narrowest');
  assert.equal(levelOf({ grants: ['tags'], buttons: ['tags'] }, 'tags', lines), 'button');
});

test("G13: a kind of what is never done, named in the levels, passes or asks at the level the project gives it, for the lead alone; each refusal names its kind; one lifted kind lifts no other", () => {
  const root = repo('dev');
  const ctx = { ...lead, cwd: root, root, mode: 'auto' };
  assert.match(judge(bash('git reset --hard'), ctx).reason, /git reset --hard discards work irreversibly\. Never done here \(its kind: "reset-hard"\): find a way that keeps the work, or leave it to him\. Only his word allows it, for this round or this case too: `node \.harness\/choices\.mjs`\./);
  assert.equal(v(bash('git reset --hard'), { ...ctx, ...at({ grants: ['reset-hard'] }) }), 'allow');
  assert.equal(v(bash('git reset --hard'), { ...ctx, ...at({ buttons: ['reset-hard'] }) }), 'ask');
  assert.equal(v(bash('git reset --hard'), { ...ctx, ...at({ grants: ['reset-hard'] }), role: 'worker', branch: 'task/demo' }), 'deny', 'never a worker');
  assert.equal(v(bash('git reset --hard'), { ...ctx, ...at({ grants: ['reset-hard'] }), agent: 'codex' }), 'deny', 'never an agent that is not the lead');
  assert.equal(v(bash('git reset --hard'), { ...ctx, ...at({ buttons: ['reset-hard'] }), agent: 'codex', lead: 'codex' }), 'deny', 'no button Codex can show');
  const outside = posixOf(path.join(OTHER, 'probe'));
  for (const [command, kind] of [[`rm -rf ${outside}`, 'outside'], ['git push --force origin task/demo', 'force-push'], ['git clean -fd', 'clean-force'], ['git branch -D task/demo', 'branch-force-delete'], ['taskkill /F /IM node.exe', 'kill-by-name'], ['git commit --no-verify -m x', 'hooks-off'], ['gh repo delete o/r --yes', 'repo-delete']]) {
    assert.match(judge(bash(command), ctx).reason, new RegExp(`its kind: "${kind}"`), command);
    assert.equal(v(bash(command), { ...ctx, ...at({ grants: [kind] }) }), 'allow', `${kind}: ${command}`);
  }
  // One lifted kind lifts no other, in the same command or the same call.
  for (const command of ['git -c core.hooksPath=x reset --hard', 'git commit --no-verify -m x && git reset --hard', `git reset --hard; rm -rf ${outside}`]) assert.equal(v(bash(command), { ...ctx, ...at({ grants: ['hooks-off'] }) }), 'deny', command);
  assert.equal(v(bash(`git reset --hard && rm -rf ${outside}`), { ...ctx, ...at({ grants: ['reset-hard'], buttons: ['outside'] }) }), 'ask', 'both lifted, one by his button');
  // A force lifted is still the push it is: its line, its level, forward only; every branch at once is another kind.
  const forced = { ...ctx, ...at({ grants: ['force-push'] }) };
  for (const command of ['git push origin +main', 'git push --force origin main', 'git push -f origin origin/dev:main']) assert.equal(v(bash(command), forced), 'ask', `${command}: main's promotion, his button`);
  assert.equal(v(bash('git push origin +dev'), { ...forced, ...at({ grants: ['force-push'], refused: ['push'] }) }), 'deny', 'the working line refused here');
  assert.equal(v(bash('git push origin +main'), { ...forced, ...at({ grants: ['force-push'], refused: ['promote:main'] }) }), 'deny', 'main refused here');
  assert.match(judge(bash('git push --force origin side:main'), forced).reason, /its kind: "line-backward"/);
  for (const command of ['git push --all origin', 'git push --mirror origin', 'git push --prune origin', 'git push --branches origin']) {
    assert.match(judge(bash(command), forced).reason, /its kind: "mass-push"/, command);
    assert.match(judge(bash(command), { ...ctx, ...at({ grants: ['mass-push'] }) }).reason, /pre-push hook[^.]*not wired/, `${command}: lifted, but nothing sees each branch`);
  }
  const { root: wired } = withOrigin();
  const all = { ...ctx, cwd: wired, root: wired };
  assert.equal(v(bash('git push --all origin'), { ...all, ...at({ grants: ['mass-push'] }) }), 'ask', 'read as moving every line: main takes his button');
  assert.equal(v(bash('git push --all origin'), { ...all, ...at({ grants: ['mass-push', 'promote:main'] }) }), 'allow');
  assert.equal(v(bash('git push --all origin'), { ...all, ...at({ grants: ['mass-push'], refused: ['push'] }) }), 'deny');
  assert.match(judge(bash("git push origin 'refs/heads/*:refs/heads/*'"), forced).reason, /its kind: "mass-push"/, 'a wildcard is every branch');
  assert.equal(v(bash('git push --mirror origin'), { ...all, ...at({ grants: ['mass-push', 'promote:main'] }) }), 'ask', 'a mirror pushes tags and deletes branches too');
  assert.equal(v(bash('git push origin +:v1'), { ...all, ...at({ grants: ['force-push'] }) }), 'ask', "a forced deletion is a deletion: of a tag here, at the tags' level");
  assert.match(judge(bash('git push origin +:main'), { ...all, ...at({ grants: ['force-push'] }) }).reason, /its kind: "line-delete"/);
  assert.match(judge(bash('git push --force origin side:dev'), forced).reason, /its kind: "line-backward"/, 'forced, the working line still only moves forward');
  const edit = (target) => ({ tool_name: 'apply_patch', tool_input: { command: `*** Begin Patch\n*** Add File: ${target}\n+x\n*** Add File: .git/config\n+x\n*** End Patch` } });
  assert.equal(v(edit(outside), { ...ctx, ...at({ grants: ['outside'] }) }), 'deny', '.git is another kind');
  assert.equal(v(edit(outside), { ...ctx, ...at({ grants: ['outside', 'git-folder'] }) }), 'allow');
});

test("G14: the levels need no update of the kit: the guard reads the project's answers (the composed copy where they name none), keeps its own record set by a change it judged and saw run, and gives each act the narrower of the two", () => {
  const root = tmp('guard-answers-');
  mkdirSync(path.join(root, '.harness'));
  writeFileSync(path.join(root, '.harness', 'guard.json'), JSON.stringify({ working: 'dev', release: ['main'], lead: 'claude', grants: [], buttons: ['push'], refused: [] }));
  assert.deepEqual(context(root, { agent: 'claude' }).levels, { grants: [], buttons: ['push'], refused: [] }, 'the composed copy');
  writeFileSync(path.join(root, '.harness', 'answers.json'), `\uFEFF${JSON.stringify({ settings: { refused: 'tags, cmd:npm run deploy', grants: ['promote:main'] } })}`);
  const ctx = context(root, { agent: 'claude', mode: 'auto' });
  assert.deepEqual(ctx.levels, { grants: ['promote:main'], buttons: ['push'], refused: ['tags', 'cmd:npm run deploy'] }, "the answers', key by key, a byte-order mark and all");
  assert.deepEqual(ctx.commands, ['cmd:npm run deploy']);
  assert.deepEqual(readLevels(root, { buttons: ['push'] }), ctx.levels, "what git's hook reads too");
  writeFileSync(path.join(root, '.harness', 'answers.json'), 'not json');
  assert.deepEqual(context(root).levels.buttons, ['push'], 'answers that cannot be read: the composed copy');
  // The guard's own record: set by a change of the levels it judged and saw run; each act at the narrower of it and the checkout's.
  const { root: line } = withOrigin();
  writeFileSync(path.join(line, '.harness', 'guard.json'), JSON.stringify({ working: 'dev', release: ['main'], lead: 'claude', grants: [], buttons: [], refused: [] }));
  const kit = 'node "/kit/mechanism/bin/harness.mjs"';
  const say = (command) => {
    const said = execFileSync(process.execPath, [GUARD, '--agent', 'claude'], { input: JSON.stringify({ cwd: line, permission_mode: 'auto', ...bash(command) }), encoding: 'utf8', cwd: line });
    return said ? JSON.parse(said).hookSpecificOutput.permissionDecision : 'allow';
  };
  // What the kit's answer writes, once it runs.
  let written = Date.now();
  const answers = (settings, root = line) => {
    const file = path.join(root, '.harness', 'answers.json');
    writeFileSync(file, JSON.stringify({ settings }));
    written += 2000;
    utimesSync(file, new Date(written), new Date(written));
  };
  // What the kit's answer does as it runs: the answers written, the levels it changed into the record.
  const run = (settings, keys, root = line) => {
    answers(settings, root);
    recordLevels(root, settings, keys);
  };
  // A narrowing: let through, and recorded as it runs.
  assert.equal(say(`${kit} answer . settings.refused push`), 'allow');
  run({ refused: ['push'] }, ['refused']);
  assert.equal(say('git push origin dev'), 'deny', 'recorded');
  assert.deepEqual(JSON.parse(readFileSync(path.join(line, '.git', 'harness-levels.json'), 'utf8')).levels.refused, ['push']);
  // Any other change can narrow them, never widen them: the answers restored, a branch cut before them checked out, a commit merged.
  answers({ refused: [] });
  assert.equal(say('git push origin dev'), 'deny', 'the answers widened by hand: the record holds');
  rmSync(path.join(line, '.harness', 'answers.json'));
  assert.equal(say('git push origin dev'), 'deny', 'no answers in the checkout: the record holds');
  sh(line, 'commit', '-q', '--allow-empty', '--no-verify', '-m', 'work');
  const pushed = spawnSync('git', ['push', '-q', 'origin', 'dev'], { cwd: line, encoding: 'utf8', env: { ...process.env, CLAUDECODE: '1' } });
  assert.notEqual(pushed.status, 0, "git's hook reads the record too");
  assert.match(pushed.stderr, /pushing dev, the working line is not this agent's to do in this project \(its level, "push"\)/);
  // A widening: his button; it holds only where the kit's answer ran, whatever the checkout already held.
  answers({ refused: [] });
  assert.equal(say(`${kit} answer . settings.refused "[]"`), 'ask', 'a widening takes his button, though the checkout already holds it');
  assert.equal(say('git push origin dev'), 'deny', 'declined: the answer never ran, nothing recorded');
  run({ refused: [] }, ['refused']);
  assert.equal(say('git push origin dev'), 'allow', 'clicked: the answer ran and recorded it');
  // A road refused in the record holds where the checkout does not name it.
  assert.equal(say(`${kit} answer . settings.refused "cmd:vercel deploy"`), 'allow');
  run({ refused: ['cmd:vercel deploy'] }, ['refused']);
  assert.equal(say('vercel deploy --prod'), 'deny');
  answers({});
  assert.equal(say('vercel deploy --prod'), 'deny', 'the record names the road');
  // An apply is judged by what it composes against what holds.
  answers({ grants: ['tags'], refused: ['cmd:vercel deploy'] });
  assert.equal(say(`${kit} apply . 0123456789abcdef`), 'ask', "the checkout's answers go further than the record: his button");
  assert.equal(say('git push origin v1'), 'ask', 'tags at his button, as the record holds');
  answers({ refused: ['cmd:vercel deploy'] });
  assert.equal(say(`${kit} apply . 0123456789abcdef`), 'allow', 'composing no more than holds');
  // The record is the clone's, set key by key: every worktree holds it at once, and two changes keep each other.
  const other = path.join(tmp('guard-wt-'), 'b');
  sh(line, 'worktree', 'add', '-q', '-b', 'task/b', other);
  mkdirSync(path.join(other, '.harness'), { recursive: true });
  copyFileSync(path.join(line, '.harness', 'guard.json'), path.join(other, '.harness', 'guard.json'));
  const sayIn = (dir, command) => {
    const said = execFileSync(process.execPath, [GUARD, '--agent', 'claude'], { input: JSON.stringify({ cwd: dir, permission_mode: 'auto', ...bash(command) }), encoding: 'utf8', cwd: dir });
    return said ? JSON.parse(said).hookSpecificOutput.permissionDecision : 'allow';
  };
  run({ refused: ['tags', 'cmd:vercel deploy'] }, ['refused']);
  run({ buttons: ['push'] }, ['buttons'], other);
  const record = JSON.parse(readFileSync(path.join(line, '.git', 'harness-levels.json'), 'utf8')).levels;
  assert.deepEqual([record.refused, record.buttons], [['tags', 'cmd:vercel deploy'], ['push']], 'each change keeps the other');
  assert.equal(sayIn(other, 'git push origin v1'), 'deny', "a narrowing made in one worktree holds in the other at once");
  answers({ grants: ['tags'], refused: [] }, other);
  assert.equal(sayIn(other, `${kit} apply . 0123456789abcdef`), 'ask', "another worktree's answers go further than the record");
  // Each act has one level in the record: a key set from one worktree takes its acts out of the lists another set.
  recordLevels(line, { grants: ['tags'] }, ['grants']);
  recordLevels(other, { refused: ['tags', 'cmd:vercel deploy'] }, ['refused']);
  const merged = JSON.parse(readFileSync(path.join(line, '.git', 'harness-levels.json'), 'utf8')).levels;
  assert.deepEqual([merged.grants, merged.refused], [[], ['tags', 'cmd:vercel deploy']], 'refused there, so no longer granted');
  assert.equal(say('git push origin v1'), 'deny');
  // Another checkout's answer or apply, by its path or after a cd: read as a widening, where this one's would not be.
  const rel = path.relative(line, other).replaceAll('\\', '/');
  answers({ grants: [], buttons: ['push'], refused: ['tags', 'cmd:vercel deploy'] });
  assert.equal(say(`${kit} apply . 0123456789abcdef`), 'allow', "this checkout's apply composes no more than holds");
  assert.equal(say(`${kit} answer . settings.refused "tags, cmd:vercel deploy, remotes"`), 'allow', "this checkout's narrowing");
  for (const command of [`${kit} apply ${rel} 0123456789abcdef`, `cd ${rel} && ${kit} apply . 0123456789abcdef`, `cd ${rel} && ${kit} answer . settings.refused tags`, `Set-Location ${rel}; ${kit} answer . settings.buttons push`])
    assert.equal(say(command), 'ask', command);
  // An agent's change that widens what the record holds now, judged against an older one or chained
  // after another, is recorded only where his button was shown for it in this command; else only its narrowing.
  assert.equal(recordLevels(line, { grants: ['tags', 'hosted'] }, ['grants']), true, 'his own run, in his terminal');
  const levelsNow = () => JSON.parse(readFileSync(path.join(line, '.git', 'harness-levels.json'), 'utf8')).levels;
  process.env.CLAUDECODE = '1';
  try {
    assert.equal(recordLevels(line, { grants: ['hosted'] }, ['grants'], 'levels@grants=["hosted"]'), true, 'a narrowing, recorded');
    assert.equal(recordLevels(other, { grants: ['tags'] }, ['grants'], 'levels@grants=["tags"]'), 'narrowed', 'judged against the record before it: tags back, with no button');
    assert.deepEqual(levelsNow().grants, [], 'only its narrowing: hosted out, tags not back');
    writeFileSync(path.join(line, '.git', 'harness-button.json'), JSON.stringify({ acts: ['levels@grants=["hosted"]', 'tags@v1'] }));
    assert.equal(recordLevels(line, { grants: ['tags'] }, ['grants'], 'levels@grants=["tags"]'), 'narrowed', 'a button shown for another change is none for this one');
    writeFileSync(path.join(line, '.git', 'harness-button.json'), JSON.stringify({ acts: ['levels@grants=["tags"]'] }));
    assert.equal(recordLevels(line, { grants: ['tags'] }, ['grants'], 'levels@grants=["tags"]'), true, 'his button shown for that change: recorded');
    assert.deepEqual(levelsNow().grants, ['tags']);
    rmSync(path.join(line, '.git', 'harness-button.json'));
    // Chained in one command: each judged against what held before the command, the second widening after the first.
    assert.equal(say(`${kit} answer . settings.grants "[]" && ${kit} answer . settings.grants tags`), 'allow');
    assert.equal(recordLevels(line, { grants: [] }, ['grants'], 'levels@grants=[]'), true);
    assert.equal(recordLevels(line, { grants: ['tags'] }, ['grants'], 'levels@grants=["tags"]'), 'narrowed');
    assert.deepEqual(levelsNow().grants, []);
  } finally {
    delete process.env.CLAUDECODE;
  }
  assert.equal(say(`env -C ${rel} ${kit} apply . 0123456789abcdef`), 'ask', 'env -C moves it as cd does');
  // A lock left by a command that died gives way; the record is written.
  const lock = path.join(line, '.git', 'harness-levels.json.lock');
  writeFileSync(lock, '');
  utimesSync(lock, new Date(Date.now() - 60000), new Date(Date.now() - 60000));
  assert.equal(recordLevels(line, { buttons: [] }, ['buttons']), true);
  assert.equal(existsSync(lock), false);
});

test("P12: what changes a hosted project is known whole, as Supabase's CLI lists it, in every spelling of its options and its consent; its help, its reads, a dry run and the local stack pass", () => {
  const changes = [
    // A hosted project, always; or where its words pick one.
    'backups restore', 'branches create x', 'branches delete x', 'branches disable', 'branches pause x', 'branches unpause x', 'branches update x', 'config push', 'domains activate', 'domains create', 'domains delete',
    'encryption update-root-key', 'experimental compute push', 'compute delete x', 'functions delete x', 'functions deploy', 'network-bans remove', 'network-restrictions update', 'notebooks push', 'postgres-config delete', 'postgres-config update',
    'secrets set A=1', 'secrets unset A', 'ssl-enforcement update', 'sso add', 'sso remove x', 'sso update x', 'vanity-subdomains activate', 'vanity-subdomains delete', 'orgs create x', 'projects create x', 'projects delete x', 'bootstrap x',
    'db push', 'migration repair 1 --status applied', 'storage rm ss:///a', 'storage mv a b', 'storage cp a b',
    'db query "delete from a" --remote', 'db query "select 1" --remote --yes', 'db query --file x.sql --linked', 'db reset --remote', 'db reset --project-ref x', 'migration up --remote', 'migration down --db-url x', 'migration squash --linked', 'seed buckets --remote',
    // What it asks consent for, its consent given.
    'pull --yes', 'db pull --remote --yes', 'test db --remote --yes', 'some new-command --yes', 'notebooks pull --yes', 'pull --yes=true', '--yes pull', '--yes=1 pull',
    // Its options before the command, with their values.
    '--workdir apps/web db push', '--experimental storage rm ss:///a', '-o json secrets set A=1', '--profile x --debug functions deploy', 'secrets --debug set A=1', '--agent no projects delete x', '--yes false db push', 'seed --project-ref x buckets', 'secrets --project-ref x set A=1', 'db -p pw push --linked',
    'db query --linked -f select-cleanup.sql', 'db query "select * into b from a" --linked', 'db query "insert into a values (1)" --db-url postgresql://u:p@db.example.com:54322/postgres',
  ];
  for (const c of changes) assert.equal(v(bash(`supabase ${c}`), lead), 'ask', c);
  for (const c of ['SUPABASE_YES=1 supabase pull', 'env SUPABASE_YES=true supabase pull', 'pnpm supabase db push', 'yarn supabase db push', 'npx supabase@3.6.0 db push', 'npm exec -- supabase db push', './node_modules/.bin/supabase db push', 'bunx --bun supabase db push', 'timeout 60 supabase db push',
    'npm exec supabase -- db push --linked', 'npm exec supabase@latest -- db push', 'npm exec --yes supabase -- functions deploy x', 'npm x supabase -- db push', 'npm --prefix apps/web exec supabase -- db push', 'npm run supabase -- db push', 'yarn run supabase db push', 'bun run supabase db push',
    'dotenv -e .env.local -- npx supabase db push', 'doppler run -- supabase db push', 'cross-env A=1 supabase db push', 'corepack pnpm supabase db push',
    // Its consent, set earlier in the command.
    'export SUPABASE_YES=true; supabase db pull --remote', '$env:SUPABASE_YES = 1; supabase pull', "$env:SUPABASE_YES='1'; supabase pull", 'SUPABASE_YES=1 && supabase pull', 'SUPABASE_YES=1 bash -c "supabase pull"', 'cross-env SUPABASE_YES=1 supabase pull', 'npx cross-env SUPABASE_YES=1 supabase pull', "[Environment]::SetEnvironmentVariable('SUPABASE_YES','1'); supabase pull"]) assert.equal(v(bash(c), lead), 'ask', c);
  const passes = [
    'projects delete --help', 'db push -h', 'projects list', 'branches list', 'functions list', 'secrets list', 'config diff', 'db query "select 1" --remote', 'db query "delete from a" --remote --read-only --yes', 'db query "delete from a"', 'db diff --remote', 'db dump --remote', 'migration list --remote',
    'db reset --yes', 'migration up --yes', 'db push --local', 'storage rm ss:///a --local', 'db push --dry-run --remote', 'db push --dry-run=true', 'db push --dry-run --remote --yes', 'pull', 'pull --yes=false', 'pull --yes no', 'gen types --remote', 'link --project-ref x', 'functions serve', 'start',
    'stop --yes', 'init --yes', 'experimental stack destroy --yes', 'db schema declarative sync --yes', 'config pull --yes --remote', 'migration fetch --yes', 'db dump --remote --yes', 'db query "insert into a values (1)" --db-url postgresql://postgres:postgres@127.0.0.1:54322/postgres', 'db push --db-url=postgresql://postgres:postgres@localhost:54322/postgres --yes',
  ];
  for (const c of passes) assert.equal(v(bash(`supabase ${c}`), lead), 'allow', c);
  for (const c of ['SUPABASE_YES=0 supabase pull', 'npx --yes supabase projects list', 'rg "supabase projects delete" docs']) assert.equal(v(bash(c), lead), 'allow', c);
});

describe("the packs' writers", () => {
  const writers = [
    'supabase db push',
    'npx supabase db push --remote',
    'npx -y --quiet supabase db push --linked',
    'pnpm dlx supabase db push',
    'supabase db reset --linked',
    'supabase migration repair 20260101 --status applied',
    'supabase functions deploy notify --use-api',
    'supabase secrets set --env-file .env.prod',
    'aws s3 rm s3://bucket/key',
    'rclone sync media r2:bucket',
    'wrangler r2 object delete bucket/key',
  ];
  for (const command of writers) {
    test(`at the project's level, never a worker: ${command}`, () => {
      assert.equal(v(bash(command), lead), 'ask', 'his button by default');
      assert.equal(v(bash(command), { ...lead, ...at({ grants: ['hosted'] }) }), 'allow');
      assert.equal(v(bash(command), { ...lead, ...at({ refused: ['hosted'] }) }), 'deny');
      assert.equal(v(bash(command), { ...worker, ...at({ grants: ['hosted'] }) }), 'deny');
    });
  }
  const free = ['supabase db push --dry-run --remote', 'supabase migration new add_x', 'supabase db reset', 'supabase start', 'aws s3 ls s3://bucket', 'rg "supabase db push" docs'];
  for (const command of free) test(`lets through: ${command}`, () => assert.equal(v(bash(command), worker), 'allow'));

  test('a project without the backend pack has no backend writers', () => {
    assert.equal(v(bash('supabase db push'), { ...lead, packs: [] }), 'allow');
  });
  test('backend writes through an MCP are never', () => {
    for (const call of [
      { tool_name: 'mcp__supabase__apply_migration', tool_input: { name: 'x', query: 'create table x()' } },
      { tool_name: 'mcp__supabase__execute_sql', tool_input: { query: 'delete from leads' } },
      { tool_name: 'mcp__supabase__execute_sql', tool_input: { query: 'with x as (select 1) update clients set name = 1' } },
    ])
      assert.equal(v(call, lead), 'deny');
  });
});

describe("the developer's desktop", () => {
  const windows = ['code .', 'explorer .', 'start "" code .', 'Start-Process code -ArgumentList .', 'Invoke-Item shot.png', 'start https://example.test', 'soffice export.xlsx', 'open report.pdf'];
  for (const command of windows) {
    test(`a worker never opens a window: ${command}`, () => {
      assert.equal(v(bash(command), worker), 'deny');
      assert.equal(v(bash(command), lead), 'allow');
    });
  }
  test('a worker never drives the desktop; the app browser stays open to it', () => {
    const repl = (tool, code) => ({ tool_name: tool, tool_input: { code } });
    assert.equal(v(repl('mcp__cua_repl__js', 'await cua.computer.click({ x: 1, y: 2 });'), worker), 'deny');
    assert.equal(v(repl('mcp__computer-use__screenshot', ''), worker), 'deny');
    assert.equal(v(repl('mcp__node_repl__js', "const { sky } = await import('@oai/sky');"), worker), 'deny');
    assert.equal(v(repl('mcp__cua_repl__js', "await cua.browser.open('http://localhost:3001');"), worker), 'allow');
  });
});

describe("the agents' tools: the project's scope only, a plugin at the project's level", () => {
  test("a plugin for the project goes at the project's level; at any other scope, never", () => {
    for (const command of ['claude plugin install design@market --scope project', 'claude plugin marketplace add org/market --scope=project']) {
      assert.equal(v(bash(command), lead), 'ask', `${command}: his button by default`);
      assert.equal(v(bash(command), { ...lead, ...at({ grants: ['plugins'] }) }), 'allow', command);
      assert.equal(v(bash(command), { ...lead, ...at({ refused: ['plugins'] }) }), 'deny', command);
      assert.equal(v(bash(command), { ...worker, ...at({ grants: ['plugins'] }) }), 'deny', `${command}: a worker`);
    }
    for (const command of ['claude plugin install design@market', 'claude plugin install design@market --scope user', 'claude plugin enable design@market -s local', 'npx @anthropic-ai/claude-code plugin install design@market'])
      assert.equal(v(bash(command), { ...lead, ...at({ grants: ['plugins'] }) }), 'deny', command);
    for (const command of ['claude plugin list', 'claude plugin marketplace list', 'claude plugin details design@market']) assert.equal(v(bash(command), lead), 'allow', command);
  });

  test("an MCP server goes into the project's .mcp.json; his own configs are never written", () => {
    for (const command of ['claude mcp add browser --scope project -- npx -y browser-mcp@1.0.0', 'claude mcp add -s project browser -- npx -y browser-mcp@1.0.0', 'claude mcp list', 'codex mcp list'])
      assert.equal(v(bash(command), lead), 'allow', command);
    for (const command of [
      'claude mcp add browser -- npx -y browser-mcp@1.0.0',
      'claude mcp add browser -- npx -y browser-mcp@1.0.0 --scope project',
      'claude mcp add browser --scope user -- npx -y browser-mcp@1.0.0',
      'claude mcp reset-project-choices',
      'codex mcp add browser -- npx -y browser-mcp@1.0.0',
      'codex mcp login browser',
    ])
      assert.equal(v(bash(command), lead), 'deny', command);
  });

  test("Codex's plugins install on his machine only, so an agent never installs one", () => {
    for (const command of ['codex plugin add sample@market', 'codex plugin remove sample', 'codex plugin marketplace add org/market', 'codex plugin marketplace upgrade'])
      assert.equal(v(bash(command), lead), 'deny', command);
    for (const command of ['codex plugin list', 'codex plugin marketplace list']) assert.equal(v(bash(command), lead), 'allow', command);
  });
});

describe('the hook as the agents run it', () => {
  const project = (role) => {
    const root = tmp('guard-hook-');
    sh(root, 'init', '-q', '-b', 'dev');
    mkdirSync(path.join(root, '.harness'));
    writeFileSync(path.join(root, '.harness', 'guard.json'), JSON.stringify({ working: 'dev', release: ['main'], packs: [], lead: 'claude', grants: [], buttons: [], refused: [] }));
    if (role === 'worker') writeFileSync(path.join(root, '.harness', 'run.json'), JSON.stringify({ branch: 'task/x' }));
    return root;
  };
  const run = (event, agent, cwd) =>
    execFileSync(process.execPath, [GUARD, '--agent', agent], { input: typeof event === 'string' ? event : JSON.stringify(event), encoding: 'utf8', cwd });
  const out = (text) => JSON.parse(text).hookSpecificOutput;

  test('a refusal is the JSON decision; an allowed call is silence', () => {
    const root = project('lead');
    const denied = out(run({ cwd: root, ...bash('git reset --hard') }, 'codex', root));
    assert.equal(denied.hookEventName, 'PreToolUse');
    assert.equal(denied.permissionDecision, 'deny');
    assert.match(denied.permissionDecisionReason, /project guard/);
    assert.equal(run({ cwd: root, ...bash('node --version') }, 'codex', root), '');
  });
  test("the lead of the project pushes its working line unasked, and meets his button where the act takes it; another agent, and a mode where nothing judges, are refused", () => {
    const root = project('lead');
    assert.equal(run({ cwd: root, permission_mode: 'auto', ...bash('git push origin dev') }, 'claude', root), '', 'silence: no prompt');
    const tags = out(run({ cwd: root, permission_mode: 'auto', ...bash('git push --tags') }, 'claude', root));
    assert.equal(tags.permissionDecision, 'ask', 'his button, in auto mode too');
    assert.match(tags.permissionDecisionReason, /The project guard \(\.harness\/guard\.mjs\): pushing tags takes his button in this project\. It comes last in the round, after the report\./);
    assert.equal(out(run({ cwd: root, ...bash('git push origin dev') }, 'codex', root)).permissionDecision, 'deny');
    assert.equal(out(run({ cwd: root, permission_mode: 'bypassPermissions', ...bash('git push origin dev') }, 'claude', root)).permissionDecision, 'deny');
    writeFileSync(path.join(root, '.harness', 'guard.json'), JSON.stringify({ working: 'dev', release: ['main'], packs: [], lead: 'claude', grants: [], buttons: [], refused: ['push'] }));
    assert.equal(out(run({ cwd: root, permission_mode: 'auto', ...bash('git push origin dev') }, 'claude', root)).permissionDecision, 'deny', 'refused here');
    writeFileSync(path.join(root, '.harness', 'answers.json'), JSON.stringify({ settings: { refused: [] } }));
    assert.equal(out(run({ cwd: root, permission_mode: 'auto', ...bash('git push origin dev') }, 'claude', root)).permissionDecision, 'deny', 'the answers widened by hand: the composed copy holds');
    writeFileSync(path.join(root, '.harness', 'guard.json'), JSON.stringify({ working: 'dev', release: ['main'], packs: [] }));
    assert.equal(out(run({ cwd: root, permission_mode: 'auto', ...bash('git push origin dev') }, 'claude', root)).permissionDecision, 'deny', 'lines that name no lead: no agent is it');
  });
  test("his button leaves its acts in the checkout's git folder for git's hook; the next command clears them, an edit does not, a refusal leaves none", () => {
    const root = project('lead');
    const mark = path.join(root, '.git', 'harness-button.json');
    assert.equal(out(run({ cwd: root, permission_mode: 'auto', ...bash('git push --tags') }, 'claude', root)).permissionDecision, 'ask');
    assert.deepEqual(JSON.parse(readFileSync(mark, 'utf8')).acts, ['tags@*']);
    run({ cwd: root, permission_mode: 'auto', ...bash('git push --tags && git push upstream dev') }, 'claude', root);
    assert.deepEqual(JSON.parse(readFileSync(mark, 'utf8')).acts.sort(), ['remotes@upstream', 'tags@*'], 'one button, for every act it was shown for, each with its ref');
    run({ cwd: root, permission_mode: 'auto', tool_name: 'Edit', tool_input: { file_path: path.join(root, 'a.txt'), old_string: 'a', new_string: 'b' } }, 'claude', root);
    assert.ok(existsSync(mark), 'an edit leaves it');
    assert.equal(run({ cwd: root, permission_mode: 'auto', ...bash('node --version') }, 'claude', root), '');
    assert.equal(existsSync(mark), false, 'the next command clears it');
    run({ cwd: root, permission_mode: 'auto', ...bash('git push --tags') }, 'claude', root);
    assert.equal(out(run({ cwd: root, permission_mode: 'auto', ...bash('git reset --hard') }, 'claude', root)).permissionDecision, 'deny');
    assert.equal(existsSync(mark), false, 'a refusal leaves none');
  });
  test("each agent's hook command, run through the shell: the guard decides; a guard that cannot run refuses", () => {
    const root = project('lead');
    writeFileSync(path.join(root, '.harness', 'guard.mjs'), readFileSync(GUARD, 'utf8'));
    const hook = (id, event) => {
      try {
        const stdout = execSync(AGENTS[id].guard.entry.hooks[0].command, { cwd: root, input: JSON.stringify(event), encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root }, stdio: ['pipe', 'pipe', 'pipe'] });
        return { status: 0, stdout };
      } catch (error) {
        return { status: error.status, stdout: String(error.stdout ?? ''), stderr: String(error.stderr ?? '') };
      }
    };
    for (const id of ['claude', 'codex']) {
      assert.deepEqual(hook(id, { cwd: root, ...bash('node --version') }), { status: 0, stdout: '' }, `${id}: an allowed call is silence`);
      assert.equal(out(hook(id, { cwd: root, ...bash('git reset --hard') }).stdout).permissionDecision, 'deny', `${id}: the guard refuses`);
    }
    rmSync(path.join(root, '.harness', 'guard.mjs'));
    const claude = hook('claude', { cwd: root, ...bash('node --version') });
    assert.equal(claude.status, 2, 'Claude Code blocks on exit code 2');
    assert.match(claude.stderr, /The project guard did not run \(ERR_MODULE_NOT_FOUND\), so the call is refused/);
    const codex = hook('codex', { cwd: root, ...bash('node --version') });
    assert.equal(codex.status, 0, 'Codex reads the JSON answer');
    assert.equal(out(codex.stdout).permissionDecision, 'deny');
    writeFileSync(path.join(root, '.harness', 'guard.mjs'), 'export function main() { throw new Error("broken"); }\n');
    assert.equal(out(hook('codex', { cwd: root, ...bash('node --version') }).stdout).permissionDecision, 'deny', 'a guard that throws refuses too');
  });

  test('run as a command through a linked folder, it decides as from its own (macOS keeps /var under /private)', () => {
    const root = project('lead');
    const linked = path.join(tmp('guard-linked-'), 'code');
    symlinkSync(path.dirname(GUARD), linked, process.platform === 'win32' ? 'junction' : 'dir');
    const decided = execFileSync(process.execPath, [path.join(linked, 'guard.mjs'), '--agent', 'codex'], { input: JSON.stringify({ cwd: root, ...bash('git reset --hard') }), encoding: 'utf8', cwd: root });
    assert.equal(out(decided).permissionDecision, 'deny', 'never silence through the link');
  });
  test('the role file makes the run a worker', () => {
    const root = project('worker');
    assert.equal(out(run({ cwd: root, permission_mode: 'default', ...bash('git push origin dev') }, 'claude', root)).permissionDecision, 'deny');
  });
  test('it refuses when it cannot read its input or its lines', () => {
    const root = project('lead');
    assert.equal(out(run('not json', 'claude', root)).permissionDecision, 'deny');
    const bare = tmp('guard-bare-');
    assert.equal(out(run({ cwd: bare, ...bash('node --version') }, 'claude', bare)).permissionDecision, 'deny');
  });
});

describe('paths through links and other spellings', () => {
  const kind = process.platform === 'win32' ? 'junction' : 'dir';
  test('a write that reaches the working folder through a link is inside it', () => {
    const outside = tmp('guard-link-');
    const link = path.join(outside, 'to-root');
    symlinkSync(ROOT, link, kind);
    assert.equal(v({ tool_name: 'Write', tool_input: { file_path: path.join(link, 'src', 'a.ts'), content: 'x' } }, lead), 'allow');
    assert.equal(v(bash(`echo hi > ${path.join(link, 'notes.txt')}`), lead), 'allow');
  });
  test('a link inside the working folder that points outside is no way out', () => {
    const root = repo('dev');
    const link = path.join(root, 'escape');
    symlinkSync(OTHER, link, kind);
    const ctx = { ...lead, cwd: root, root };
    assert.equal(v({ tool_name: 'Write', tool_input: { file_path: path.join(link, 'x.txt'), content: 'x' } }, ctx), 'deny');
    assert.equal(v(bash('rm -rf escape/src'), ctx), 'deny');
  });
});

describe("git's own pre-push hook: what a push really moves", () => {
  const ZEROS = '0'.repeat(40);
  const full = { working: 'dev', release: ['main'], lead: 'claude', levels: { grants: [], buttons: [], refused: [] } };
  const leveled = (levels) => ({ ...full, levels: { grants: [], buttons: [], refused: [], ...levels } });
  const claude = { agent: 'claude' };

  test("G11: an agent's push is held by git's own pre-push hook too, to the project's levels and to what is never done and not lifted, by the refs, the commits and the address git gives it, whatever words asked for it; his own push is held as before", () => {
    const { root, origin } = withOrigin();
    sh(root, 'branch', 'main', 'dev');
    const at = (ref) => sh(root, 'rev-parse', ref);
    const refused = (update, who = claude, held = full, remote = 'origin') => agentRefusals(root, remote, origin, update, who, held).join('\n');
    const push = (to, sha, was = ZEROS) => `refs/heads/x ${sha} ${to} ${was}\n`;
    const one = at('dev~1');
    const codex = { agent: 'codex' };
    // The lines, the tags, another remote, another branch: on his word, or with the button the lead's guard asked for.
    assert.equal(refused(push('refs/heads/dev', at('dev'), one)), '');
    assert.match(refused(push('refs/heads/dev', at('dev'), one), claude, leveled({ refused: ['push'] })), /pushing dev, the working line is not this agent's to do in this project \(its level, "push"\): carry on with the rest of the round, and give him the command/);
    assert.equal(refused(push('refs/heads/main', at('dev'), at('main')), claude, { ...full, asked: new Set(['promote:main']) }), '', 'main takes his button by default: through where the guard showed it');
    assert.match(refused(push('refs/heads/main', at('dev'), at('main'))), /promoting to main takes his yes in this project, and the guard was given none for it in this command: push it in a command of its own, plainly spelled, so he is asked \("promote:main"\)/);
    assert.match(refused(push('refs/heads/main', at('dev'), at('main')), claude, { ...full, asked: new Set(['tags']) }), /was given none/, 'a button for another act is none for this one');
    assert.match(refused(push('refs/heads/main', at('dev'), at('main')), claude, leveled({ refused: ['promote:main'] })), /promoting to main is not this agent's to do in this project \(its level, "promote:main"\)/);
    assert.match(refused(push('refs/heads/main', at('dev'), at('main')), codex, { ...full, lead: 'codex' }), /promoting to main takes his yes in this project, and the guard was given none/, 'Codex shows no button: his number, and none was typed');
    assert.equal(refused(push('refs/heads/main', at('dev'), at('main')), codex, { ...full, lead: 'codex', asked: new Set(['promote:main']) }), '', 'typed (P5)');
    assert.equal(refused(push('refs/heads/main', at('dev'), at('main')), codex, { ...leveled({ grants: ['promote:main'] }), lead: 'codex' }), '', 'on his word, Codex leading');
    assert.equal(refused(push('refs/tags/v1', at('v1')), claude, { ...full, asked: new Set(['tags@v1']) }), '');
    assert.equal(refused(push('refs/tags/v1', at('v1')), claude, { ...full, asked: new Set(['tags@*']) }), '', 'every tag');
    assert.match(refused(push('refs/tags/v1', at('v1')), claude, { ...full, asked: new Set(['tags@v2']) }), /was given none/, "another tag's button is none for this one");
    assert.match(refused(push('refs/tags/v1', at('v1')), claude, { ...full, asked: new Set(['tags']) }), /was given none/, 'a button that names no tag is none for a tag');
    assert.match(refused(push('refs/tags/v1', at('v1'))), /pushing the tag v1 takes his yes in this project, and the guard was given none/);
    assert.match(refused(push('refs/tags/v1', at('v1')), claude, leveled({ refused: ['tags'] })), /pushing the tag v1 is not this agent's/);
    assert.match(refused(`(delete) ${ZEROS} refs/tags/v1 ${at('v1')}\n`, claude, leveled({ refused: ['tags'] })), /pushing the tag v1 is not this agent's/, "a tag's deletion is the tags'");
    assert.match(refused(push('refs/heads/task/x', at('dev')), claude, leveled({ refused: ['remotes'] }), 'upstream'), /pushing to the remote upstream is not this agent's/);
    assert.match(refused(push('refs/heads/task/x', at('dev')), claude, leveled({ refused: ['remotes'] }), 'https://example.test/o/r.git'), /pushing to the remote https/);
    assert.equal(refused(push('refs/heads/task/x', at('dev')), claude, { ...full, asked: new Set(['remotes@upstream']) }, 'upstream'), '', 'another remote: his button by default, shown');
    assert.match(refused(push('refs/heads/task/x', at('dev')), claude, { ...full, asked: new Set(['remotes@backup']) }, 'upstream'), /was given none/, "another remote's button is none for this one");
    assert.equal(refused(push('refs/heads/task/x', at('dev'))), '', 'a branch that is no line needs no level');
    assert.match(refused(`(delete) ${ZEROS} refs/notes/commits ${at('dev')}\n`), /deleted by him alone/);
    // A forced push, on any branch, unless the project lifts it; a commit of the remote's this clone lacks counts as one.
    assert.match(refused(push('refs/heads/task/open', at('dev~1'), at('task/open'))), /would drop commits origin holds \(a forced push\): never done here \("force-push"\)/);
    assert.match(refused(push('refs/heads/task/open', at('dev'), 'a'.repeat(40))), /would drop commits origin holds/);
    assert.equal(refused(push('refs/heads/task/open', at('dev~1'), at('task/open')), claude, leveled({ grants: ['force-push'] })), '', 'lifted here');
    assert.equal(refused(push('refs/heads/task/open', at('task/open'), at('dev'))), '', 'forward');
    // A deletion asks the remote as it is pushed: its tip, and where its working line stands.
    const gone = (name, sha) => refused(`(delete) ${ZEROS} refs/heads/${name} ${sha}\n`);
    assert.equal(gone('task/merged', at('task/merged')), '');
    assert.match(gone('task/open', at('task/open')), /task\/open at origin holds commits that are not on its dev: deleting it would lose them\. If they are on dev here, push it first/);
    assert.match(gone('task/merged', 'b'.repeat(40)), /has commits this clone lacks: run git fetch origin/);
    assert.match(refused(`(delete) ${ZEROS} refs/heads/task/merged ${at('task/merged')}\n`, claude, leveled({ refused: ['delete-merged'] })), /deleting task\/merged on the remote is not this agent's/);
    assert.equal(gone('dev', at('dev')), '', "a line's deletion is refused for every push, by the other rule");
    sh(root, 'checkout', '-q', 'dev');
    sh(root, 'merge', '-q', '--ff-only', 'task/open');
    assert.match(gone('task/open', at('task/open')), /push it first, then delete task\/open in a push of its own/, "the remote's line decides, not the local one");
    assert.match(agentRefusals(root, 'origin', path.join(origin, 'not-here'), `(delete) ${ZEROS} refs/heads/task/merged ${at('task/merged')}\n`, claude, full).join(), /could not say where dev stands/);
    assert.match(refused(`(delete) ${ZEROS} refs/heads/task/merged ${at('task/merged')}\n`, claude, { ...full, working: null }), /could not say where/);
    // The lines' own rule, for every push: lifted for the lead's agent alone.
    const backward = `refs/heads/main ${one} refs/heads/main ${at('main')}\n`;
    assert.match(refusals(root, 'origin', backward, full).join(), /main only moves forward/);
    assert.equal(refusals(root, 'origin', backward, full, liftedFor(leveled({ grants: ['line-backward'] }), claude)).join(), '');
    assert.deepEqual(kindsOf(liftedFor(leveled({ grants: ['line-backward'] }), { agent: 'codex' })), [], 'not the lead');
    assert.deepEqual(kindsOf(liftedFor({ ...leveled({ buttons: ['line-delete', 'force-push'] }), asked: new Set(['line-delete', 'force-push']) }, claude)).sort(), ['force-push', 'line-delete']);
    assert.deepEqual(kindsOf(liftedFor(leveled({ buttons: ['line-delete', 'force-push'] }), claude)), [], 'at his button, but none shown');
    // Whose push it is.
    for (const held of [{ ...full, lead: 'codex' }, { ...full, lead: null }]) assert.match(refused(push('refs/heads/dev', at('dev'), one), claude, held), /is not this agent's/, 'not the lead');
    assert.equal(refused(push('refs/heads/dev', at('dev'), one), codex, { ...full, lead: 'codex' }), '');
    assert.equal(agentRefusals(root, 'origin', origin, push('refs/heads/main', at('dev'), at('main')), null, full).length, 0, 'his own push');
    const work = { worker: true, branch: 'task/x' };
    assert.equal(refused(push('refs/heads/task/x', at('dev')), work), '');
    for (const [update, remote] of [[push('refs/heads/dev', at('dev'), one)], [push('refs/heads/task/y', at('dev'))], [push('refs/tags/v1', at('v1'))], [`(delete) ${ZEROS} refs/heads/task/x ${at('dev')}\n`], [push('refs/heads/task/x', at('dev~1'), at('dev'))], [push('refs/heads/task/x', at('dev')), 'upstream']]) assert.notEqual(refused(update, work, leveled({ grants: ['push', 'tags', 'delete-merged', 'force-push'] }), remote ?? 'origin'), '', update);
    assert.notEqual(refused(push('refs/heads/task/x', at('dev')), { worker: true, branch: null }), '', 'a role file that cannot be read: nothing');
    assert.deepEqual(pusher(root, {}), null);
    assert.deepEqual(pusher(root, { CLAUDECODE: '1' }), claude);
    assert.deepEqual(pusher(root, { CODEX_SANDBOX: 'x' }), { agent: 'codex' });
    assert.deepEqual(pusher(root, { CODEX_HOME: 'x', CODEX_COMPANION_SESSION_ID: 'x' }), null, 'a setting of his is no agent');
    assert.deepEqual(pusher(root, { CLAUDECODE: '1', CODEX_SANDBOX: 'x' }), claude);
    writeFileSync(path.join(root, '.harness', 'run.json'), JSON.stringify({ branch: 'task/x' }));
    assert.deepEqual(pusher(root, { CLAUDECODE: '1' }), work);
    writeFileSync(path.join(root, '.harness', 'run.json'), 'not json');
    assert.deepEqual(pusher(root, {}), { worker: true, branch: null });
    rmSync(path.join(root, '.harness', 'run.json'));

    // As git runs it: a push through the wired hook, from an agent's shell and from his.
    writeFileSync(path.join(root, '.harness', 'guard.json'), JSON.stringify({ working: 'dev', release: ['main'], lead: 'claude', grants: [], buttons: [], refused: ['tags', 'promote:main'], packs: [] }));
    const real = (args, env) => spawnSync('git', ['push', '-q', ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDECODE: '', ...env } });
    const theirs = (ref) => sh(root, 'ls-remote', origin, ref).split(/\s/)[0];
    const agent = { CLAUDECODE: '1' };
    sh(root, 'tag', 'v9');
    for (const args of [['origin', 'v9'], ['origin', 'dev:main'], ['--force', 'origin', 'main:task/open'], ['origin', '--delete', 'task/open'], ['origin', '+main:task/open']]) {
      const r = real(args, agent);
      assert.notEqual(r.status, 0, args.join(' '));
      assert.match(r.stderr, /Push refused by the project's pre-push hook/, `${args.join(' ')}\n${r.stderr}`);
    }
    assert.equal(theirs('refs/tags/v9'), '');
    assert.equal(theirs('refs/heads/task/open'), at('task/open'));
    assert.equal(real(['origin', '--delete', 'task/merged'], agent).status, 0);
    assert.equal(theirs('refs/heads/task/merged'), '', 'deleted: its commits are on dev there');
    const dev = real(['origin', 'dev'], agent);
    assert.equal(dev.status, 0, dev.stdout + dev.stderr);
    assert.equal(theirs('refs/heads/dev'), at('dev'));
    assert.equal(real(['origin', '--delete', 'task/open'], agent).status, 0, 'now that dev holds it there');
    // The lead changes the levels through the guard (G14): tags at his button, which Claude's guard asks for.
    const say = (command) => execFileSync(process.execPath, [GUARD, '--agent', 'claude'], { input: JSON.stringify({ cwd: root, permission_mode: 'auto', ...bash(command) }), encoding: 'utf8', cwd: root });
    writeFileSync(path.join(root, '.harness', 'answers.json'), JSON.stringify({ settings: { refused: ['promote:main'] } }));
    assert.notEqual(real(['origin', 'v9'], agent).status, 0, 'the answers widened by hand: tags still refused');
    assert.match(say('node "/kit/mechanism/bin/harness.mjs" answer . settings.refused promote:main'), /"permissionDecision":"ask"/, 'a widening, his button');
    // He clicked: the kit's answer ran, and recorded it.
    recordLevels(root, { refused: ['promote:main'] }, ['refused']);
    say('node --version');
    assert.match(real(['origin', 'v9'], agent).stderr, /pushing the tag v9 takes his yes in this project, and the guard was given none for it in this command/, 'no button shown, none taken');
    assert.match(say('git push origin v9'), /"permissionDecision":"ask"/);
    assert.equal(real(['origin', 'v9'], agent).status, 0, 'the tag, now at his button, which the guard showed');
    say('node --version');
    sh(root, 'tag', 'v8');
    assert.notEqual(real(['origin', 'v8'], agent).status, 0, 'the next command cleared it');
    assert.equal(theirs('refs/tags/v9'), at('v9'));
    assert.notEqual(real(['origin', 'dev:main'], agent).status, 0, 'main still refused');
    // His own: a promotion, a tag, a branch of his nobody merged.
    assert.equal(real(['origin', 'dev:main'], {}).status, 0);
    sh(root, 'tag', 'v10');
    assert.equal(real(['origin', 'v10'], {}).status, 0);
    sh(root, 'branch', 'his', 'dev~1');
    sh(root, 'checkout', '-q', 'his');
    sh(root, 'commit', '-q', '--allow-empty', '-m', 'his');
    assert.equal(real(['origin', 'his'], {}).status, 0);
    assert.equal(real(['origin', '--delete', 'his'], {}).status, 0, 'his to delete');
  });
});
