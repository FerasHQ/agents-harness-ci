/**
 * The kit's update notice at session start: it speaks when the kit has moved past the project's
 * version on its channel, once a day at most, and is silent when it cannot tell.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildOutputs } from '../lib/compose.mjs';
import { cacheLatest, check, noticeText, remoteLatest } from '../project/notice.mjs';
import { compose } from './composed.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const NOTICE = path.join(KIT, 'mechanism', 'project', 'notice.mjs');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const folder = (prefix = 'notice-test-') => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const gitIn = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);
/** A project whose lock holds the kit at `kit`. */
const project = (kit) => {
  const root = folder();
  mkdirSync(path.join(root, '.harness'));
  mkdirSync(path.join(root, '.context'));
  writeFileSync(path.join(root, '.harness', 'lock.json'), JSON.stringify({ harness: 1, kit }));
  return root;
};

describe('the notice', () => {
  test('speaks only when the kit moved past the project, on its channel', () => {
    assert.equal(noticeText({ commit: A }, { commit: A }, 'claude'), null);
    assert.match(noticeText({ commit: A }, { commit: B }, 'claude'), /moved past this project's version \(aaaaaaa -> bbbbbbb\)\. Run \/harness-update when it suits you/);
    assert.match(noticeText({ commit: A }, { commit: B }, 'codex'), /Run \$harness-update/);
    assert.equal(noticeText({ commit: A, channel: 'release', version: 'v0.2.0' }, { commit: B, version: 'v0.2.0' }), null, 'a new commit on main is no news to the release channel');
    assert.match(noticeText({ commit: A, channel: 'release', version: 'v0.2.0' }, { commit: B, version: 'v0.3.0' }), /\(v0\.2\.0 -> v0\.3\.0\)/);
    assert.equal(noticeText({ commit: A }, null), null, 'nothing known, nothing said');
  });

  test("reads the remote: main's head, or the latest release by version (a tag's own commit)", () => {
    const run = (args) =>
      args.includes('--tags')
        ? [`${A}\trefs/tags/v0.9.0`, `${B}\trefs/tags/v0.10.0`, `${'c'.repeat(40)}\trefs/tags/v0.10.0^{}`, `${A}\trefs/tags/v1.0.0-rc.1`].join('\n')
        : `${B}\trefs/heads/main`;
    assert.deepEqual(remoteLatest('origin', 'main', run), { commit: B, version: null });
    assert.deepEqual(remoteLatest('origin', 'release', run), { commit: 'c'.repeat(40), version: 'v0.10.0' });
    assert.equal(remoteLatest('origin', 'main', () => { throw new Error('offline'); }), null);
  });

  test('asks the remote once a day; without the network, reads the machine cache of the same kit', () => {
    const root = project({ origin: 'https://example.test/kit.git', commit: A });
    let asked = 0;
    const online = (args) => {
      asked += 1;
      return `${B}\trefs/heads/main`;
    };
    const home = folder('notice-home-');
    assert.match(check(root, { run: online, home, now: 1000 }), /aaaaaaa -> bbbbbbb/);
    assert.equal(check(root, { run: online, home, now: 1000 + 60 * 60 * 1000 }) !== null, true);
    assert.equal(asked, 1, 'the second session the same day used the answer kept');
    assert.ok(existsSync(path.join(root, '.context', 'agents', 'notice.json')));

    const offlineRoot = project({ origin: 'https://example.test/kit.git', commit: A });
    const cache = path.join(home, '.harness', 'kit');
    mkdirSync(path.join(cache, '.git'), { recursive: true });
    const offline = (args, cwd) => {
      if (!cwd) throw new Error('offline');
      if (args[0] === 'remote') return 'https://token@example.test/kit';
      if (args[0] === 'for-each-ref') return '';
      return B;
    };
    assert.match(check(offlineRoot, { run: offline, home, now: 5000 }), /aaaaaaa -> bbbbbbb/);
    assert.equal(cacheLatest('https://other.test/kit.git', home, offline), null, 'a cache of another kit is not read');
    assert.equal(check(project({ origin: 'https://example.test/kit.git', commit: A }), { run: () => { throw new Error('offline'); }, home: folder('notice-home-') }), null, 'no network and no cache: silence');
    assert.equal(check(folder()), null, 'no lock: silence');
  });

  test('the hook as the agents run it: the answer both agents read, and silence when current', () => {
    const base = folder('notice-kit-');
    const origin = path.join(base, 'origin.git');
    gitIn(base, 'init', '-q', '--bare', '-b', 'main', origin);
    const seed = path.join(base, 'seed');
    gitIn(base, 'clone', '-q', origin, seed);
    writeFileSync(path.join(seed, 'a.md'), 'one\n');
    gitIn(seed, 'add', '.');
    gitIn(seed, 'commit', '-q', '-m', 'one');
    const first = gitIn(seed, 'rev-parse', 'HEAD');
    gitIn(seed, 'push', '-q', 'origin', 'HEAD:main');
    const root = project({ origin, commit: first });
    mkdirSync(path.join(root, '.harness'), { recursive: true });
    writeFileSync(path.join(root, '.harness', 'notice.mjs'), readFileSync(NOTICE, 'utf8'));
    const hook = (agent) => execFileSync(process.execPath, ['.harness/notice.mjs', '--agent', agent], { cwd: root, encoding: 'utf8', env: { ...process.env, CLAUDE_PROJECT_DIR: root, HOME: base, USERPROFILE: base } });
    assert.equal(hook('claude'), '', 'current: no answer at all');
    rmSync(path.join(root, '.context', 'agents', 'notice.json'));
    writeFileSync(path.join(seed, 'b.md'), 'two\n');
    gitIn(seed, 'add', '.');
    gitIn(seed, 'commit', '-q', '-m', 'two');
    gitIn(seed, 'push', '-q', 'origin', 'HEAD:main');
    const answer = JSON.parse(hook('codex'));
    assert.match(answer.systemMessage, /The kit has moved past this project's version .* Run \$harness-update/);
    assert.equal(answer.hookSpecificOutput.hookEventName, 'SessionStart');
    assert.match(answer.hookSpecificOutput.additionalContext, /Tell him this in one line/);
  });

  test("compose wires it at each agent's session start once proven, and only then", async () => {
    const root = folder();
    execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: root });
    writeFileSync(path.join(root, '.gitignore'), '.context/\n.harness/run.json\n');
    const inputs = { settings: { agents: { lead: 'Claude Code', workers: ['Codex'] } }, packs: [] };
    await compose(root, inputs, { withUnproven: false });
    assert.ok(existsSync(path.join(root, '.harness', 'notice.mjs')));
    const starts = (file) => (JSON.parse(readFileSync(path.join(root, file), 'utf8')).hooks?.SessionStart ?? []).filter((entry) => /notice\.mjs/.test(JSON.stringify(entry)));
    const wired = buildOutputs(KIT, inputs).notices;
    for (const [id, file] of [['claude', '.claude/settings.json'], ['codex', '.codex/hooks.json']])
      assert.equal(starts(file).length, wired.includes(id) ? 1 : 0, `${id}: wired only when proven`);
    await compose(root, inputs, { withUnproven: true });
    assert.match(JSON.stringify(starts('.claude/settings.json')), /notice\.mjs --agent claude/);
    assert.match(JSON.stringify(starts('.codex/hooks.json')), /notice\.mjs --agent codex/);
    await compose(root, inputs, { withUnproven: true });
    assert.equal(starts('.claude/settings.json').length, 1, 'a recompose adds no second entry');
  });
});
