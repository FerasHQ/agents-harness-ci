/**
 * A project's own pack, from its first compose to its promotion into a clone of the kit. Each
 * check before the copy is proven by planting the fault it refuses.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkAnswers } from '../lib/answers.mjs';
import { plan } from '../lib/plan.mjs';
import { checkPack, promote } from '../lib/promote.mjs';
import { checkProject } from '../project/check.mjs';
import { compose as composeIn } from './composed.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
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
const sh = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

const PACK = 'docs/agents/packs/electron';
/** A project named "skyline" with its own Electron pack, in the kit's pack shape. */
function project() {
  const root = path.join(tmp('promote-test-'), 'skyline');
  mkdirSync(root);
  sh(root, 'init', '-q', '-b', 'dev');
  put(root, '.gitignore', '.context/\n.harness/run.json\n');
  put(root, `${PACK}/pack.md`, '# Electron pack\n\n> The short block for a desktop shell.\n\n- **The main process holds no UI logic;** read `shell.md` before touching it.\n- **Context isolation stays on;** the preload exposes a typed bridge only.\n');
  put(root, `${PACK}/shell.md`, '---\npaths:\n  - "src/main/**"\n  - "src/preload/**"\n---\n\n# Electron: the shell\n\n- **One window factory;** see `versions.md` for the version.\n');
  put(root, `${PACK}/versions.md`, '# Electron pack: versions and traps\n\n> Checked on 2026-11-12 against the official docs.\n\n- Electron 40.\n');
  put(root, '.context/rounds/stack-decision.md', '# The stack\n\n## Needs\n\n- A desktop app.\n\n## Options\n\n### Electron\n\nIts strengths, costs and sources.\n\n### Tauri\n\nIts strengths, costs and sources.\n\n## Choice\n\nElectron, approved on 2026-11-15.\n');
  return committed(root);
}
/** The project with what it holds committed: the kit reads a project's pack as git tracks it (C46). */
function committed(root) {
  sh(root, 'add', '-A');
  if (sh(root, 'status', '--porcelain')) sh(root, 'commit', '-q', '--no-verify', '-m', 'the project');
  return root;
}
const ANSWERS = { settings: { replies: { language: 'message', arabic: true } }, software: true, packs: [{ id: 'electron', local: true }], stack: '.context/rounds/stack-decision.md' };
const compose = (root, answers = ANSWERS) => composeIn(root, answers);

/**
 * A clone of the kit standing in for the development clone, with this checkout's rules, renderer
 * and project files over it (what the tests prove is the code under test, committed or not): the
 * plan renders with the kit version's own renderer, `mechanism/lib/render.mjs`.
 */
function kitClone() {
  const dir = path.join(tmp('promote-kit-'), 'kit');
  execFileSync('git', ['clone', '-q', '--no-hardlinks', KIT, dir], { stdio: 'ignore' });
  for (const part of [['rules'], ['mechanism', 'lib'], ['mechanism', 'renames.json'], ['mechanism', 'project'], ['mechanism', 'coverage.json'], ['.claude', 'skills'], ['.claude', 'agents'], ['.agents', 'skills']])
    cpSync(path.join(KIT, ...part), path.join(dir, ...part), { recursive: true });
  return dir;
}

describe("a project's own pack", () => {
  test('composes like a kit pack, and the project checks pass', async () => {
    const root = project();
    await compose(root);
    assert.deepEqual(checkProject(root), []);
    const agents = readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
    assert.match(agents, /## Electron pack/);
    assert.match(agents, /`docs\/agents\/rules\/electron\.shell\.md`/, 'its references point at the generated files');
    assert.match(readFileSync(path.join(root, '.claude', 'rules', 'electron.shell.md'), 'utf8'), /- "src\/main\/\*\*"/);
  });

  test('is refused when the answers name one the project does not hold', () => {
    const root = project();
    assert.throws(() => checkAnswers(KIT, root, { packs: [{ id: 'tauri', local: true }] }), /The answers: packs\[0\]\.id, with "local": true, names none of the project's own packs \(in docs\/agents\/packs\/<id>\/, as git tracks them: electron\)/);
    assert.throws(() => checkAnswers(KIT, root, { packs: [{ id: 'electron', local: 'yes' }] }), /The answers: packs\[0\]\.local must be true or false/);
  });
});

describe('the checks before a promotion', () => {
  test('a clean pack passes', () => {
    assert.deepEqual(checkPack(KIT, project(), 'electron').problems, []);
  });

  const faults = [
    ['naming the project it comes from', (r) => put(r, `${PACK}/shell.md`, '---\npaths:\n  - "src/main/**"\n---\n\n# Electron: the shell\n\n- Built first for Skyline.\n'), /names "skyline"/],
    ['a machine path', (r) => put(r, `${PACK}/pack.md`, '# Electron pack\n\n- Keep builds in C:\\Users\\me\\out.\n'), /machine path/],
    ['no versions file', (r) => rmSync(path.join(r, PACK, 'versions.md')), /versions\.md is missing/],
    ['an undated check', (r) => put(r, `${PACK}/versions.md`, '# Electron pack: versions\n\n- Electron 40.\n'), /names no date/],
    ['a reference outside the pack', (r) => put(r, `${PACK}/pack.md`, '# Electron pack\n\n- Read `packaging.md` first.\n'), /cites `packaging\.md`, which is not in the pack/],
    ['a block over its budget', (r) => put(r, `${PACK}/pack.md`, `# Electron pack\n\n${'- **A long rule** that belongs in an area file instead of the block.\n'.repeat(60)}`), /over the 2560 a pack may take/],
    ['a stray file', (r) => put(r, `${PACK}/notes.txt`, 'x'), /not a Markdown rule file/],
    ['a setup that is not valid', (r) => put(r, `${PACK}/setup.json`, '{ "checked": "2026-11-13", "devDependencies": { "electron": "^40" } }'), /exact version/],
    ['a citation of its local folder', (r) => put(r, `${PACK}/pack.md`, '# Electron pack\n\n- The files live in docs/agents/packs/electron.\n'), /a place only in this project/],
  ];
  for (const [name, plant, message] of faults) {
    test(`planted: ${name}`, () => {
      const root = project();
      plant(root);
      assert.match(checkPack(KIT, committed(root), 'electron').problems.join('\n'), message);
    });
  }

  test('planted: a link on the way of a file of the pack, on disk or as git stores one (C30, C46)', () => {
    // pack.md stored by git as a link (mode 120000), checked out as its target's path.
    const root = project();
    const target = path.join(tmp('promote-target-'), 'private.md');
    writeFileSync(target, '# Electron pack\n\n- planted-fake-value-32\n');
    const blob = execFileSync('git', ['hash-object', '-w', '--stdin'], { cwd: root, input: target, encoding: 'utf8' }).trim();
    sh(root, 'update-index', '--cacheinfo', `120000,${blob},${PACK}/pack.md`);
    sh(root, 'commit', '-q', '--no-verify', '-m', 'pack.md as a link');
    const stored = checkPack(KIT, root, 'electron');
    assert.match(stored.problems.join('\n'), /docs\/agents\/packs\/electron\/pack\.md is stored by git as a link \(mode 120000\)/);
    // The pack's folder a link on disk, to a folder outside the project holding a fake secret.
    const linked = project();
    const away = tmp('promote-away-');
    cpSync(path.join(linked, PACK), away, { recursive: true });
    writeFileSync(path.join(away, 'versions.md'), '# Electron pack: versions and traps\n\n> Checked on 2026-11-12 against the official docs.\n\n- planted-fake-value-32\n');
    rmSync(path.join(linked, PACK), { recursive: true, force: true });
    symlinkSync(away, path.join(linked, PACK), 'junction');
    const kit = kitClone();
    assert.throws(() => promote(KIT, linked, 'electron', { into: kit }), /docs\/agents\/packs\/electron lies under docs\/agents\/packs\/electron, a link/);
    assert.ok(!existsSync(path.join(kit, 'rules', 'stacks', 'electron')), 'nothing copied');
  });

  test('planted: a link on the way of the destination, before anything is read or written there (C46, C30, C41)', () => {
    const root = project();
    const kit = kitClone();
    const away = tmp('promote-dest-away-');
    cpSync(path.join(kit, 'rules', 'stacks'), away, { recursive: true });
    rmSync(path.join(kit, 'rules', 'stacks'), { recursive: true, force: true });
    symlinkSync(away, path.join(kit, 'rules', 'stacks'), 'junction');
    assert.throws(() => promote(KIT, root, 'electron', { into: kit }), /Nothing was read or written in the kit:\n- rules\/stacks lies under rules\/stacks, a link/);
    assert.ok(!existsSync(path.join(away, 'electron')), 'nothing written through the link');
  });

  test("planted: the project's lock read only as git tracks it, never through a link, and checked before anything is copied (C46, C30)", () => {
    const root = project();
    put(root, '.harness/lock.json', '{ "generated": planted-fake-value-94 }');
    committed(root);
    const kit = kitClone();
    assert.throws(
      () => promote(KIT, root, 'electron', { into: kit }),
      (error) => /\.harness\/lock\.json is not valid JSON/.test(error.message) && !error.message.includes('planted-fake-value-94'),
    );
    assert.ok(!existsSync(path.join(kit, 'rules', 'stacks', 'electron')), 'nothing copied');
    const linked = project();
    const away = tmp('promote-lock-away-');
    writeFileSync(path.join(away, 'lock.json'), '{ "generated": {} }\n');
    symlinkSync(away, path.join(linked, '.harness'), 'junction');
    const kit2 = kitClone();
    assert.throws(() => promote(KIT, linked, 'electron', { into: kit2 }), /\.harness\/lock\.json lies under \.harness, a link/);
    assert.ok(!existsSync(path.join(kit2, 'rules', 'stacks', 'electron')), 'nothing copied');
  });

  test('planted: a pack the kit holds already', () => {
    const root = project();
    put(root, 'docs/agents/packs/nextjs/pack.md', '# Next.js pack\n\n- A rule.\n');
    put(root, 'docs/agents/packs/nextjs/versions.md', '# v\n\nChecked 2026-11-12.\n');
    assert.match(checkPack(KIT, committed(root), 'nextjs').problems.join('\n'), /already holds a pack "nextjs"/);
  });
});

describe('the promotion', () => {
  test('copies the pack into the kit clone, lists the lessons, and refuses a second time', async () => {
    const root = project();
    await compose(root);
    put(root, 'docs/agents/rules/ipc.md', '# IPC\n\nA lesson the project learned.\n');
    // A draft lesson, not added yet, is never read (C46).
    put(root, 'docs/agents/rules/draft.md', '# Draft\n\nNot added yet.\n');
    sh(root, 'add', 'docs/agents/rules/ipc.md');
    sh(root, 'commit', '-q', '--no-verify', '-m', 'a lesson');
    const kit = kitClone();
    const before = sh(root, 'status', '--porcelain', '--untracked-files=all');
    const result = promote(KIT, root, 'electron', { into: kit });
    assert.equal(sh(root, 'status', '--porcelain', '--untracked-files=all'), before, 'the project is only read');
    assert.deepEqual(result.copied, ['rules/stacks/electron/pack.md', 'rules/stacks/electron/shell.md', 'rules/stacks/electron/versions.md']);
    assert.deepEqual(result.lessons, ['docs/agents/rules/ipc.md']);
    assert.equal(readFileSync(path.join(kit, 'rules', 'stacks', 'electron', 'shell.md'), 'utf8'), readFileSync(path.join(root, PACK, 'shell.md'), 'utf8'));
    assert.throws(() => promote(KIT, root, 'electron', { into: kit }), /already holds a pack "electron"/);
  });

  test('refuses the machine cache, which is read-only', () => {
    const kit = kitClone();
    sh(kit, 'config', '--local', 'harness.cache', 'true');
    assert.throws(() => promote(KIT, project(), 'electron', { into: kit }), /read-only/);
    assert.ok(!existsSync(path.join(kit, 'rules', 'stacks', 'electron')));
  });

  test("the project's update plan then names the kit's copy, and whether it changed", async () => {
    const root = project();
    await compose(root);
    const kit = kitClone();
    promote(KIT, root, 'electron', { into: kit });
    // The clone holds this checkout's files over its commit: the kit's own proofs.
    assert.deepEqual((await plan(kit, root, { allowDirty: true })).promoted, [{ id: 'electron', same: true }]);
    writeFileSync(path.join(kit, 'rules', 'stacks', 'electron', 'shell.md'), readFileSync(path.join(kit, 'rules', 'stacks', 'electron', 'shell.md'), 'utf8') + '- A rule the check against the docs added.\n');
    assert.deepEqual((await plan(kit, root, { allowDirty: true })).promoted, [{ id: 'electron', same: false }]);
  });
});
