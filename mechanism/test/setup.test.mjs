/**
 * The packs' setup: `setup.json` read and merged, the kit's enforcer files composed, the starter
 * files written once and never over the project's own, the wires the project's checks then hold
 * (each proven by planting the fault it catches), and the hooks: wired per clone, refusing the
 * pushes the Branches setting forbids. The real tools run in `npm run proof:setup`.
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildOutputs, listPacks } from '../lib/compose.mjs';
import { plan } from '../lib/plan.mjs';
import { projectReader } from '../lib/audit.mjs';
import { mergeSetups, readSetup } from '../lib/enforce.mjs';
import { compose } from './composed.mjs';
import { checkScript, ciWorkflow, setup, WIRES, withCatalog } from '../lib/setup.mjs';
import { checkProject, CONFIGS } from '../project/check.mjs';
import { hookState, install, isLfsPrePush, preCommit, prePush, refusals, shim, usesLfs, usesLintStaged } from '../project/hooks.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// The project's check skips the hooks in CI (no clone commits there); these tests run as a
// developer's clone, and one of them sets CI itself to prove the skip.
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
const read = (root, rel) => readFileSync(path.join(root, rel), 'utf8');
const ENV = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t.test', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t.test' };
const git = (cwd, ...args) => execFileSync('git', ['-c', 'commit.gpgsign=false', ...args], { cwd, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
/** A waiver as the check takes one for a check that holds a rule: its reason and its end (F4). */
const until = (why) => ({ why, until: '2099-12-31' });
/** What the project holds, committed: the setup reads only what git tracks (C46), as a project commits each run. */
const commitAll = (root) => {
  git(root, 'add', '-A');
  if (git(root, 'status', '--porcelain')) git(root, 'commit', '-q', '--no-verify', '-m', 'work');
};

const ANSWERS = {
  settings: { replies: { language: 'message', arabic: true }, ports: { client: 5173, server: 8787 } },
  packs: [{ id: 'pnpm-monorepo' }, { id: 'vite-ts', roots: ['apps/client/'] }, { id: 'node-server', roots: ['apps/server/'] }],
  stack: '.context/rounds/stack-decision.md',
};

/** A pnpm workspace composed by the kit, before its setup; its stack record in its private context. */
async function workspace(answers = ANSWERS) {
  const root = path.join(tmp('setup-test-'), 'arena');
  mkdirSync(root);
  git(root, 'init', '-q', '-b', 'dev');
  put(root, '.gitignore', '.context/\n');
  put(root, '.context/rounds/stack-decision.md', '# The stack\n\n## Needs\n\n- A game.\n\n## Options\n\n### Vite with a Node server\n\nIts strengths, costs and sources.\n\n### A hosted service\n\nIts strengths, costs and sources.\n\n## Choice\n\nVite with a Node server.\n');
  put(root, 'package.json', JSON.stringify({ name: 'arena', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n');
  put(root, 'pnpm-workspace.yaml', 'packages:\n  - apps/*\n');
  put(root, 'apps/client/package.json', '{ "name": "@arena/client", "private": true }\n');
  put(root, 'apps/server/package.json', '{ "name": "@arena/server", "private": true }\n');
  await compose(root, answers);
  return root;
}

describe("a pack's setup.json", () => {
  const pack = (text) => {
    const dir = tmp('setup-pack-');
    writeFileSync(path.join(dir, 'setup.json'), text);
    return { files: { 'setup.json': 'setup' }, dir, label: 'rules/stacks/x' };
  };
  test('is read and checked, and refused with what is wrong named', async () => {
    assert.equal(readSetup({ files: {}, dir: '.', label: 'x' }), null);
    assert.equal(readSetup(pack('{ "checked": "2026-11-13" }')).checked, '2026-11-13');
    const faults = [
      ['{ "checked": "2026-11-13", "colour": 1 }', /unknown key colour/],
      ['{ "devDependencies": {} }', /"checked" must be the date/],
      ['{ "checked": "2026-11-13", "devDependencies": { "eslint": "^10.0.0" } }', /exact version/],
      ['{ "checked": "2026-11-13", "lint": { "files": [] } }', /lint\.files/],
      ['{ "checked": "2026-11-13", "lint": { "files": ["src/**"], "envAccess": { "names": ["process.env"] } } }', /envAccess/],
      ['{ "checked": "2026-11-13", "gitignore": ["../x"] }', /GitHub gitignore templates/],
      ['not json', /not valid JSON/],
    ];
    for (const [text, message] of faults) assert.throws(() => readSetup(pack(text)), message);
  });

  test("every kit pack's setup names gitignore templates the kit holds", async () => {
    for (const p of Object.values(listPacks(KIT))) {
      for (const name of readSetup(p)?.gitignore ?? []) assert.ok(existsSync(path.join(KIT, 'mechanism', 'templates', 'gitignore', `${name}.gitignore`)), `${p.label}: ${name}`);
    }
  });

  test('two packs that disagree on a version stop the merge', async () => {
    const a = { checked: '2026-11-13', devDependencies: { eslint: '10.13.0' } };
    const b = { checked: '2026-11-13', devDependencies: { eslint: '10.12.0' } };
    assert.throws(() => mergeSetups([{ id: 'a', roots: [''], setup: a }, { id: 'b', roots: [''], setup: b }]), /disagree on the version of "eslint"/);
    assert.equal(mergeSetups([{ id: 'a', roots: [''], setup: a }, { id: 'b', roots: [''], setup: a }]).devDependencies.eslint, '10.13.0');
  });
});

describe('the composed enforcer files', () => {
  test("hold each pack's lint at its own folders, and the env module free of the env rule", async () => {
    const { files } = buildOutputs(KIT, ANSWERS);
    const eslint = files['.harness/enforce/eslint.mjs'];
    assert.match(eslint, /^\/\/ Generated by agents-harness/);
    assert.match(eslint, /import tseslint from 'typescript-eslint';/);
    assert.match(eslint, /"apps\/client\/src\/\*\*\/\*\.ts"/);
    assert.match(eslint, /"apps\/server\/src\/\*\*\/\*\.ts"/);
    assert.match(eslint, /ignores: \[\s*"apps\/client\/src\/config\/env\.ts"\s*\], rules: \{ 'agents-harness\/env-access': \["error",\{"names":\["import\.meta\.env"\],"module":"apps\/client\/src\/config\/env\.ts"\}\]/);
    assert.match(eslint, /"\.harness\/\*\*"/, "the kit's own files are never linted");
    assert.equal(files['.harness/enforce/plugin.mjs'], read(KIT, 'mechanism/project/eslint-plugin.mjs').replace(/\r\n/g, '\n'));
    assert.ok(files['.harness/enforce/prettier.mjs'] && files['.harness/enforce/lint-staged.mjs'] && files['.harness/hooks.mjs']);
  });

  test('a project without setup gets only the hooks', async () => {
    const { files } = buildOutputs(KIT, { packs: [{ id: 'realtime-game' }] });
    assert.ok(files['.harness/hooks.mjs']);
    assert.ok(!Object.keys(files).some((p) => p.startsWith('.harness/enforce/')));
  });
});

describe('the kit fits the project (mechanism/situations.md, F1 to F8)', () => {
  const UPDATE = read(KIT, 'mechanism/update.md');
  test("F3: a difference that breaks no rule is the project's own: kept, said once, and never asked again where his decisions record it", async () => {
    const root = await workspace();
    const own = JSON.parse(read(root, 'package.json'));
    own.scripts.lint = 'eslint src';
    put(root, 'package.json', JSON.stringify(own, null, 2) + '\n');
    put(root, 'eslint.config.js', "import harness from './.harness/enforce/eslint.mjs';\n\nexport default [...harness];\n");
    commitAll(root);
    const first = setup(KIT, root);
    assert.ok(first.kept.includes('eslint.config.js'));
    assert.equal(JSON.parse(read(root, 'package.json')).scripts.lint, 'eslint src', "the project's script kept");
    assert.ok(!existsSync(path.join(root, 'eslint.config.mjs')), 'no starter beside it');
    commitAll(root);
    const again = setup(KIT, root, { id: null });
    assert.equal(again.diff.trim(), '', 'a second run writes nothing over what it kept');
    assert.match(UPDATE, /\*\*kept\*\*, a\s+difference that breaks no sentence of the rule book \(the project's own, said once, never asked again\s+where his decisions record it: `lockedDecisions`, `## Decisions`\)/);
  });

  test('F6: a text of the kit\'s with no rule behind it is fixed in the kit: every pack whose setup holds typed lint says so in its rules', () => {
    for (const p of Object.values(listPacks(KIT))) {
      if (!readSetup(p)?.lint?.typed) continue;
      const said = Object.keys(p.files).filter((name) => name.endsWith('.md')).some((name) => /^- \*\*Typed lint:\*\* typescript-eslint's strict type-checked set/m.test(read(p.dir, name)));
      assert.ok(said, `${p.label}: its setup holds typed lint, and no rule of it says so`);
    }
    assert.match(UPDATE, /\*\*the kit is wrong\*\*, a text of the kit's that fails here with no rule behind it, or a rule the\s+official sources do not bear out \(fixed in the kit, never waived here\)/);
  });

  test('F7: the agent gives him one list of every difference, each classed with its evidence, and the update ends with the project\'s formatter and whole gate', () => {
    for (const said of [/one list of every difference between the project and what the kit would write or ask/, /\*\*proposed\*\*, one that breaks a\s+sentence, quoted, with its fix, or an exception for a measured necessity, his word, with its reason and\s+its end/, /\*\*undecided\*\*, with what is\s+known/, /Quote the project's reason where one is written\. He decides once\./, /the project's formatter, `check \.`, and the\s+project's own whole gate \(its `check` script\)/])
      assert.match(UPDATE, said);
  });

  test('F8: a decision kept until a condition in words is raised again at the update where it holds', () => {
    assert.match(UPDATE, /A decision kept until a\s+condition in words \("until the typed lint supports TypeScript 7"\) is read again at each update, and\s+raised where the condition now holds\./);
  });

  test("F5: the update names each rule the kit added or changed since the project's version, with its file: those no tool holds for the review, those a tool holds for the check", async () => {
    const root = await workspace();
    setup(KIT, root);
    commitAll(root);
    // The project as an older kit left it: a rule file in that kit's text, recorded as the kit's own.
    const rel = 'docs/agents/rules/node-server.server.md';
    const text = read(root, rel);
    const bullets = [...text.matchAll(/^- \*\*(.+?)\*\*.*$/gm)];
    const typed = bullets.find((m) => m[1] === 'Typed lint:');
    const [first, second] = bullets.filter((m) => m !== typed);
    const older = text.replace(first[0], `${first[0]} (an older wording)`).replace(`${second[0]}\n`, '').replace(new RegExp(`${typed[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n[^-]*?(?=\\n- )`), '');
    assert.ok(older !== text && !older.includes('Typed lint'), 'the older text lacks three things');
    const asKit = (body) => {
      const base = JSON.parse(read(root, '.harness/base.json'));
      const lines = JSON.stringify(base.parts[rel]) === JSON.stringify(text.split('\n')) ? body.split('\n') : body.replace(/\n$/, '').split('\n');
      base.parts[rel] = lines;
      put(root, '.harness/base.json', JSON.stringify(base, null, 2) + '\n');
      const lock = JSON.parse(read(root, '.harness/lock.json'));
      lock.generated[rel] = `sha256:${createHash('sha256').update(body).digest('hex')}`;
      put(root, '.harness/lock.json', JSON.stringify(lock, null, 2) + '\n');
      put(root, rel, body);
      commitAll(root);
    };
    asKit(older);
    const p = await plan(KIT, root, { answers: null, allowDirty: true });
    assert.ok(p.changes.some((c) => c.path === rel), 'the plan brings the kit\'s text');
    const notes = p.notes.join('\n');
    const lead = (m) => m[1].replace(/[:;,.]$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(notes, new RegExp(`The kit added or changed 3 rule\\(s\\) since the project's version: [^\\n]*${lead(first)} \\(${rel}, changed\\)`));
    assert.match(notes, new RegExp(`${lead(second)} \\(${rel}, added\\)`));
    assert.match(notes, new RegExp(`Typed lint \\(${rel}, added\\)[^\\n]*Those no tool holds are for the review \\(the harness-review skill\\)[^\\n]*; those a tool holds \\(Typed lint\\), the kit's check says after the apply`));
    // The kit's text as it is: nothing said; and a project's own edit is no rule of the kit's.
    asKit(text);
    assert.doesNotMatch((await plan(KIT, root, { answers: null, allowDirty: true })).notes.join('\n'), /added or changed/);
    put(root, rel, older);
    commitAll(root);
    assert.doesNotMatch((await plan(KIT, root, { answers: null, allowDirty: true })).notes.join('\n'), /added or changed/);
  });

  test("F1: the setup writes over no choice the project made: a version its root holds, a preview on a port it serves, a file's own form", async () => {
    const root = await workspace();
    const pkg = JSON.parse(read(root, 'package.json'));
    put(root, 'package.json', JSON.stringify({ ...pkg, devDependencies: { typescript: '^5.9.0', '@types/node': '^24.0.0', prettier: '^3.0.0' } }, null, 2) + '\n');
    put(root, 'pnpm-workspace.yaml', "packages:\n  - apps/*\ncatalog:\n  '@arena/kit': 1.0.0\n");
    const launch = '{\n  "version": "0.0.1",\n  "configurations": [\n    {\n      "name": "mine",\n      "runtimeExecutable": "pnpm",\n      "runtimeArgs": ["run", "dev"],\n      "port": 5173\n    }\n  ]\n}\n';
    put(root, '.claude/launch.json', launch);
    commitAll(root);
    const { notes } = setup(KIT, root);
    const client = JSON.parse(read(root, 'apps/client/package.json'));
    const server = JSON.parse(read(root, 'apps/server/package.json'));
    // The root's TypeScript and Node types serve every package: none is added beside them, at another version.
    for (const p of [client, server]) for (const name of ['typescript', '@types/node']) assert.equal(p.devDependencies?.[name], undefined, `${p.name}: ${name}`);
    assert.deepEqual(JSON.parse(read(root, 'package.json')).devDependencies.typescript, '^5.9.0');
    assert.doesNotMatch(read(root, 'pnpm-workspace.yaml'), /^\s+(typescript|'@types\/node'):/m);
    const said = notes.join('\n');
    assert.match(said, /package\.json: typescript stays at \^5\.9\.0 \(rules\/stacks\/[\w-]+\/setup\.json( and rules\/stacks\/[\w-]+\/setup\.json)* names? 6\.0\.3\)/);
    assert.equal(said.match(/typescript stays at/g).length, 1, 'said once');
    assert.match(said, /package\.json: prettier stays at \^3\.0\.0 \(rules\/stacks\/[\w-]+\/setup\.json( and rules\/stacks\/[\w-]+\/setup\.json)* names? \d/, "a root tool's pack named too");
    // In the quote the file already uses.
    assert.match(read(root, 'pnpm-workspace.yaml'), /^ {2}'@eslint\/js': 10\.\d+\.\d+$/m);
    // The project's preview on the client's port is kept, its text as it was; the server's is added beside it, in the same form.
    const after = read(root, '.claude/launch.json');
    assert.ok(after.startsWith(launch.slice(0, launch.lastIndexOf('}') - 6)), after);
    assert.match(after, /"name": "mine",\n {6}"runtimeExecutable": "pnpm",\n {6}"runtimeArgs": \["run", "dev"\],\n {6}"port": 5173\n {4}\},\n {4}\{\n {6}"name": "server",\n {6}"runtimeExecutable": "pnpm",\n {6}"runtimeArgs": \["--dir", "apps\/server", "run", "dev"\],\n {6}"port": 8787\n {4}\}\n {2}\]\n\}\n$/);
    assert.deepEqual(JSON.parse(after).configurations.map((c) => c.port), [5173, 8787]);
    assert.match(said, /\.claude\/launch\.json: the project's preview "mine" serves client on port 5173, so none is added\./);
    assert.doesNotMatch(checkProject(root).join('\n'), /dev server named/, 'the check looks for the preview by the name the project gave it');
    // A package that pins its own version, with none at the root: no other is added anywhere.
    const pinned = await workspace();
    put(pinned, 'apps/server/package.json', '{ "name": "@arena/server", "private": true, "devDependencies": { "typescript": "~5.9.3" } }\n');
    commitAll(pinned);
    const pin = setup(KIT, pinned).notes.join('\n');
    assert.match(pin, /apps\/server\/package\.json: typescript stays at ~5\.9\.3/);
    assert.equal(JSON.parse(read(pinned, 'apps/client/package.json')).devDependencies?.typescript, undefined);
    assert.equal(JSON.parse(read(pinned, 'package.json')).devDependencies?.typescript, undefined);
    assert.doesNotMatch(read(pinned, 'pnpm-workspace.yaml'), /^\s+typescript:/m);
    // The project's catalog holding another version: said, and kept.
    const catalog = await workspace();
    put(catalog, 'pnpm-workspace.yaml', 'packages:\n  - apps/*\ncatalog:\n  typescript: 5.9.3\n');
    put(catalog, 'package.json', JSON.stringify({ ...JSON.parse(read(catalog, 'package.json')), devDependencies: { typescript: 'catalog:' } }, null, 2) + '\n');
    commitAll(catalog);
    assert.match(setup(KIT, catalog).notes.join('\n'), /pnpm-workspace\.yaml: typescript stays at 5\.9\.3/);
    assert.match(read(catalog, 'pnpm-workspace.yaml'), /^ {2}typescript: 5\.9\.3$/m);
    // A previews file with no list, or a nested one first: the top-level list.
    for (const [given, want] of [['{\n  "version": "0.0.1"\n}\n', [5173, 8787]], ['{\n  "notes": { "configurations": [] },\n  "configurations": []\n}\n', [5173, 8787]]]) {
      const other = await workspace();
      put(other, '.claude/launch.json', given);
      commitAll(other);
      setup(KIT, other);
      const data = JSON.parse(read(other, '.claude/launch.json'));
      assert.deepEqual(data.configurations.map((c) => c.port), want, given);
      if (data.notes) assert.deepEqual(data.notes.configurations, []);
    }
    // Where the root holds the kit's own version, a package takes its tool as before.
    const same = await workspace();
    commitAll(same);
    setup(KIT, same);
    assert.equal(JSON.parse(read(same, 'apps/server/package.json')).devDependencies.typescript, 'catalog:');
  });

  test('F2: what the setup would write is shown first, with an id, and written only with that id, refused once the project changed', async () => {
    const root = await workspace();
    commitAll(root);
    for (const hook of ['pre-commit', 'pre-push']) rmSync(path.join(root, '.git', 'hooks', hook), { force: true });
    const before = git(root, 'status', '--porcelain');
    const shown = setup(KIT, root, { id: null });
    for (const hook of ['pre-commit', 'pre-push']) assert.ok(!existsSync(path.join(root, '.git', 'hooks', hook)), `${hook}: no hook wired by what is only shown`);
    assert.match(shown.id, /^[0-9a-f]{16}$/);
    assert.match(shown.diff, /^diff --git a\/package\.json b\/package\.json$/m);
    assert.match(shown.diff, /^\+\s+"check": /m);
    assert.deepEqual([shown.written, shown.hooks, git(root, 'status', '--porcelain'), JSON.parse(read(root, '.harness/lock.json')).setup], [[], [], before, undefined], 'nothing written, no hook wired, no record');
    assert.match(shown.notes.join('\n'), /Then it wires this clone's git hooks/);
    assert.equal(setup(KIT, root, { id: null }).id, shown.id, 'the same project, the same id');
    assert.throws(() => setup(KIT, root, { id: '0123456789abcdef' }), /changed since setup 0123456789abcdef was shown/);
    // Changed since it was shown: refused, nothing written.
    put(root, 'apps/client/package.json', '{ "name": "@arena/client", "private": true, "version": "1.0.0" }\n');
    commitAll(root);
    assert.throws(() => setup(KIT, root, { id: shown.id }), /changed since/);
    assert.equal(JSON.parse(read(root, 'package.json')).scripts.check, undefined);
    const again = setup(KIT, root, { id: null });
    assert.notEqual(again.id, shown.id);
    const done = setup(KIT, root, { id: again.id });
    assert.ok(done.written.includes('package.json') && done.hooks.length > 0);
    assert.ok(JSON.parse(read(root, '.harness/lock.json')).setup);
    // A change of a file's bytes alone, which would leave what is written as it was, is a change since too.
    const spaced = await workspace();
    put(spaced, 'apps/server/package.json', '{ "name": "@arena/server", "private": true }\n');
    commitAll(spaced);
    const shownSpaced = setup(KIT, spaced, { id: null });
    put(spaced, 'apps/server/package.json', '{"name":"@arena/server","private":true}\n');
    commitAll(spaced);
    assert.throws(() => setup(KIT, spaced, { id: shownSpaced.id }), /changed since/);
    // A file's line endings and byte-order mark are its own; a change of its bytes alone is a change since.
    const crlf = await workspace();
    put(crlf, 'apps/server/package.json', '\uFEFF{\r\n  "name": "@arena/server",\r\n  "private": true\r\n}\r\n');
    commitAll(crlf);
    const shownCrlf = setup(KIT, crlf, { id: null });
    put(crlf, 'apps/server/package.json', '\uFEFF{\r\n\t"name": "@arena/server",\r\n\t"private": true\r\n}\r\n');
    commitAll(crlf);
    assert.throws(() => setup(KIT, crlf, { id: shownCrlf.id }), /changed since/);
    setup(KIT, crlf, { id: setup(KIT, crlf, { id: null }).id });
    const server = readFileSync(path.join(crlf, 'apps', 'server', 'package.json'), 'utf8');
    assert.ok(server.startsWith('\uFEFF{\r\n\t"name"') && !/[^\r]\n/.test(server), JSON.stringify(server.slice(0, 80)));
    // The command line: shown, then written.
    const other = await workspace();
    commitAll(other);
    const bin = path.join(KIT, 'mechanism', 'bin', 'harness.mjs');
    const run = (...args) => spawnSync(process.execPath, [bin, 'setup', '.', ...args], { cwd: other, encoding: 'utf8' });
    const first = run();
    assert.equal(first.status, 0, first.stderr);
    const id = /^setup ([0-9a-f]{16}): nothing was written\. Write exactly this, on his word, by: harness\.mjs setup \. \1$/m.exec(first.stdout)?.[1];
    assert.ok(id, first.stdout);
    assert.equal(git(other, 'status', '--porcelain'), '');
    const second = run(id);
    assert.equal(second.status, 0, second.stderr);
    assert.match(second.stdout, /^Wrote: .*package\.json/m);
  });
});

describe('the setup', () => {
  test('writes the starter files, scripts, versions and dev servers, and the checks then pass', async () => {
    const root = await workspace();
    const result = setup(KIT, root);
    assert.deepEqual(result.notes, []);
    const pkg = JSON.parse(read(root, 'package.json'));
    assert.equal(pkg.packageManager, 'pnpm@12.16.1');
    assert.equal(pkg.devDependencies.eslint, 'catalog:');
    assert.equal(pkg.scripts.test, 'node --test', "the project's own script stays");
    assert.equal(pkg.scripts.check, 'pnpm -r --if-present run typecheck && pnpm run lint && pnpm run format:check && pnpm -r --if-present run test && node .harness/check.mjs');
    assert.equal(pkg.scripts.prepare, 'node .harness/hooks.mjs install || exit 0');
    assert.match(read(root, 'pnpm-workspace.yaml'), /catalog:\n(?: {2}.+\n)*? {2}"@eslint\/js": 10\.0\.1\n/);
    assert.deepEqual(JSON.parse(read(root, 'apps/server/package.json')).devDependencies, { typescript: 'catalog:', '@types/node': 'catalog:' });
    assert.equal(JSON.parse(read(root, 'apps/client/package.json')).scripts.typecheck, 'tsc --noEmit');
    assert.match(read(root, 'eslint.config.mjs'), /import harness from "\.\/\.harness\/enforce\/eslint\.mjs";/);
    const launch = JSON.parse(read(root, '.claude/launch.json'));
    assert.deepEqual(launch.configurations.map((c) => [c.name, c.port, c.runtimeArgs.join(' ')]), [
      ['client', 5173, '--dir apps/client run dev'],
      ['server', 8787, '--dir apps/server run dev'],
    ]);
    const ignore = read(root, '.gitignore');
    assert.ok(ignore.indexOf('node_modules/') < ignore.indexOf('# >>> agents-harness: private'), "GitHub's Node template comes before the kit's private section");
    assert.ok(read(root, '.prettierignore').includes('.harness/'));
    assert.deepEqual(JSON.parse(read(root, '.harness/lock.json')).setup.wires.sort(), ['check-script', 'dev-dependencies', 'eslint-config', 'hooks', 'launch', 'lint-staged-config', 'prettier-config', 'prettierignore', 'prepare-script'].sort());
    assert.deepEqual(checkProject(root), []);
  });

  test("never writes over the project's own files, and says so", async () => {
    const root = await workspace();
    put(root, 'eslint.config.mjs', 'export default [];\n');
    const pkg = JSON.parse(read(root, 'package.json'));
    pkg.devDependencies = { eslint: '9.39.5' };
    pkg.scripts.check = 'pnpm test';
    put(root, 'package.json', JSON.stringify(pkg, null, 2) + '\n');
    commitAll(root);
    const result = setup(KIT, root);
    assert.equal(read(root, 'eslint.config.mjs'), 'export default [];\n');
    assert.equal(JSON.parse(read(root, 'package.json')).devDependencies.eslint, '9.39.5');
    assert.equal(JSON.parse(read(root, 'package.json')).scripts.check, 'pnpm test');
    assert.match(result.notes.join('\n'), /eslint\.config\.mjs, the config ESLint reads here, does not load \.harness\/enforce\/eslint\.mjs/);
    assert.match(result.notes.join('\n'), /eslint stays at 9\.39\.5/);
    assert.match(result.notes.join('\n'), /"check" script must end with `node \.harness\/check\.mjs`/);
  });

  test("S1: a config the project has, in any form its tool reads, is kept alone: no starter beside it, and what to do named", async () => {
    const root = await workspace();
    const pkg = JSON.parse(read(root, 'package.json'));
    pkg['lint-staged'] = { '*.md': 'prettier --write' };
    put(root, 'package.json', JSON.stringify(pkg, null, 2) + '\n');
    put(root, 'eslint.config.js', 'export default [];\n');
    put(root, '.prettierrc.json', '{ "semi": false }\n');
    commitAll(root);
    const { notes, kept } = setup(KIT, root);
    for (const { starter } of Object.values(CONFIGS)) assert.ok(!existsSync(path.join(root, starter)), starter);
    assert.equal(read(root, 'eslint.config.js'), 'export default [];\n');
    assert.equal(read(root, '.prettierrc.json'), '{ "semi": false }\n');
    assert.deepEqual(JSON.parse(read(root, 'package.json'))['lint-staged'], pkg['lint-staged']);
    assert.ok(kept.includes('eslint.config.js') && kept.includes('.prettierrc.json'));
    const said = notes.join('\n');
    assert.match(said, /eslint\.config\.js, the config ESLint reads here, does not load \.harness\/enforce\/eslint\.mjs: import it there, or waive "eslint-config" for a time, with the reason and its end/);
    assert.match(said, /\.prettierrc\.json, the config Prettier reads here, cannot load \.harness\/enforce\/prettier\.mjs: move its options into prettier\.config\.mjs, after the kit's, and remove it, or waive "prettier-config"/);
    assert.match(said, /the "lint-staged" key of package\.json, the config lint-staged reads here, cannot load \.harness\/enforce\/lint-staged\.mjs: move its options into lint-staged\.config\.mjs/);
    // The same sentences are the check's, until it is done.
    const problems = checkProject(root).join('\n');
    for (const tool of ['ESLint', 'Prettier', 'lint-staged']) assert.match(problems, new RegExp(`the config ${tool} reads here`));
    // Loaded where the tool reads it, the kit's part holds, whatever the file's name.
    put(root, 'eslint.config.js', "import harness from './.harness/enforce/eslint.mjs';\nexport default [...harness];\n");
    assert.doesNotMatch(checkProject(root).join('\n'), /ESLint reads here/);
  });

  test('S3: a check the answers waive is left to the project, and asked for again once the waiver is gone', async () => {
    const all = Object.fromEntries(WIRES.map((w) => [w, until('Measured: this project keeps its own on purpose.')]));
    const root = await workspace({ ...ANSWERS, waive: all });
    const before = read(root, 'package.json');
    const { notes } = setup(KIT, root);
    for (const { starter } of Object.values(CONFIGS)) assert.ok(!existsSync(path.join(root, starter)), starter);
    const pkg = JSON.parse(read(root, 'package.json'));
    for (const name of ['lint', 'format', 'format:check', 'check', 'prepare']) assert.equal(pkg.scripts[name], undefined, name);
    assert.equal(pkg.devDependencies, undefined);
    assert.equal(JSON.parse(read(root, 'apps/client/package.json')).devDependencies, undefined);
    for (const rel of ['.prettierignore', '.claude/launch.json', '.git/hooks/pre-push', '.git/hooks/pre-commit']) assert.ok(!existsSync(path.join(root, rel)), rel);
    assert.match(notes.join('\n'), new RegExp(`Waived in the answers, so left to the project: ${WIRES.join(', ')}\\.`));
    assert.deepEqual(JSON.parse(before).scripts, { test: pkg.scripts.test });
    assert.deepEqual(checkProject(root), []);
    const lock = JSON.parse(read(root, '.harness/lock.json'));
    lock.inputs.waive = {};
    put(root, '.harness/lock.json', JSON.stringify(lock, null, 2));
    const problems = checkProject(root).join('\n');
    for (const asked of [/eslint\.config\.mjs is missing/, /prettier\.config\.mjs is missing/, /lint-staged\.config\.mjs is missing/, /"check" script must run/, /"prepare" script must run/, /does not declare/, /\.prettierignore lacks/, /launch\.json has no dev server/, /pre-push hook is not wired/]) assert.match(problems, asked);

    // One waived alone: the rest is written, and the gate names no script the project lacks.
    const one = await workspace({ ...ANSWERS, waive: { 'prettier-config': until('Another formatter, measured.'), 'eslint-config': until('Its own lint, measured.') } });
    const own = JSON.parse(read(one, 'package.json'));
    own.scripts.lint = 'node lint.mjs';
    put(one, 'package.json', JSON.stringify(own, null, 2) + '\n');
    commitAll(one);
    setup(KIT, one);
    assert.ok(existsSync(path.join(one, 'lint-staged.config.mjs')) && !existsSync(path.join(one, 'prettier.config.mjs')) && !existsSync(path.join(one, 'eslint.config.mjs')));
    const scripts = JSON.parse(read(one, 'package.json')).scripts;
    assert.equal(scripts['format:check'], undefined);
    assert.equal(scripts.lint, 'node lint.mjs');
    assert.equal(scripts.check, 'pnpm -r --if-present run typecheck && pnpm run lint && pnpm -r --if-present run test && node .harness/check.mjs');
    assert.deepEqual(checkProject(one), []);
    // The waiver gone, the gate kept as it is: what it leaves out is said, and so is a script it names that is gone.
    const lifted = JSON.parse(read(one, '.harness/lock.json'));
    lifted.inputs.waive = {};
    put(one, '.harness/lock.json', JSON.stringify(lifted, null, 2) + '\n');
    commitAll(one);
    assert.match(setup(KIT, one).notes.join('\n'), /the "check" script stays as it is, and does not name "format:check": add it there/);
    assert.equal(JSON.parse(read(one, 'package.json')).scripts.check, scripts.check);
    lifted.inputs.waive = { 'eslint-config': until('Its own lint, gone.') };
    put(one, '.harness/lock.json', JSON.stringify(lifted, null, 2) + '\n');
    const gone = JSON.parse(read(one, 'package.json'));
    delete gone.scripts.lint;
    put(one, 'package.json', JSON.stringify(gone, null, 2) + '\n');
    commitAll(one);
    assert.match(setup(KIT, one).notes.join('\n'), /the "check" script runs "lint", a script this project does not have/);
    lifted.inputs.waive = {};
    put(one, '.harness/lock.json', JSON.stringify(lifted, null, 2) + '\n');
    const short = JSON.parse(read(one, 'package.json'));
    short.scripts.check = 'pnpm lint && pnpm run --if-present format:check && node .harness/check.mjs';
    put(one, 'package.json', JSON.stringify(short, null, 2) + '\n');
    commitAll(one);
    assert.doesNotMatch(setup(KIT, one).notes.join('\n'), /the "check" script/, 'a gate that names both, its own way');

    // The hooks alone waived: the install of the project's packages runs "prepare", which wires none.
    const hookless = await workspace({ ...ANSWERS, waive: { hooks: until('Its own hook manager, measured.') } });
    setup(KIT, hookless);
    assert.equal(JSON.parse(read(hookless, 'package.json')).scripts.prepare, 'node .harness/hooks.mjs install || exit 0');
    assert.match(execFileSync(process.execPath, ['.harness/hooks.mjs', 'install'], { cwd: hookless, encoding: 'utf8' }), /none wired, as the project's answers waive them/);
    put(hookless, '.harness/lock.json', `\uFEFF${read(hookless, '.harness/lock.json')}`);
    assert.ok(install(hookless).waived, 'a byte-order mark hides no waiver');
    for (const hook of ['pre-commit', 'pre-push']) assert.ok(!existsSync(path.join(hookless, '.git', 'hooks', hook)), hook);
  });

  test('a second run changes nothing', async () => {
    const root = await workspace();
    setup(KIT, root);
    commitAll(root);
    const before = ['package.json', 'pnpm-workspace.yaml', '.gitignore', '.prettierignore', '.claude/launch.json'].map((p) => read(root, p));
    const again = setup(KIT, root);
    assert.deepEqual(again.written, []);
    assert.deepEqual(['package.json', 'pnpm-workspace.yaml', '.gitignore', '.prettierignore', '.claude/launch.json'].map((p) => read(root, p)), before);
  });

  test('never reads or writes through a link, nor a file git does not track (C30, C46)', async () => {
    const root = await workspace();
    // A pack's root that is a link to a folder outside the project.
    const outside = tmp('setup-outside-');
    writeFileSync(path.join(outside, 'package.json'), '{ "name": "elsewhere", "private": true }\n');
    rmSync(path.join(root, 'apps', 'server'), { recursive: true, force: true });
    symlinkSync(outside, path.join(root, 'apps', 'server'), 'junction');
    const lock = read(root, '.harness/lock.json');
    assert.throws(() => setup(KIT, root), /^Error: Nothing was read or written:\n- apps\/server\/package\.json lies under apps\/server, a link/);
    assert.equal(readFileSync(path.join(outside, 'package.json'), 'utf8'), '{ "name": "elsewhere", "private": true }\n', 'nothing written through the link');
    assert.equal(read(root, '.harness/lock.json'), lock, 'nothing written in the project');
    assert.ok(!existsSync(path.join(root, 'eslint.config.mjs')));
    // A file it reads that git does not track (ignored here, holding a fake secret).
    const other = await workspace();
    writeFileSync(path.join(other, '.git', 'info', 'exclude'), '.claude/launch.json\n');
    put(other, '.claude/launch.json', JSON.stringify({ version: '0.0.1', configurations: [{ name: 'planted-fake-value-31' }] }));
    assert.throws(() => setup(KIT, other), /^Error: Nothing was read or written:\n- \.claude\/launch\.json is there and ignored by git, so git holds no copy of it/);
    assert.match(read(other, '.claude/launch.json'), /planted-fake-value-31/, 'left as it was');
  });

  test('a dev server without a port is named, not guessed', async () => {
    const root = await workspace({ ...ANSWERS, settings: { replies: { language: 'message', arabic: true }, ports: { client: 5173 } } });
    const result = setup(KIT, root);
    assert.match(result.notes.join('\n'), /No port is set for server/);
    assert.deepEqual(JSON.parse(read(root, '.claude/launch.json')).configurations.map((c) => c.name), ['client']);
  });

  test('refuses before the composer has run with these packs', async () => {
    const root = await workspace({ settings: {}, packs: [] });
    const lock = JSON.parse(read(root, '.harness/lock.json'));
    lock.inputs = ANSWERS;
    put(root, '.harness/lock.json', JSON.stringify(lock));
    assert.throws(() => setup(KIT, root), /plan and apply first/);
  });

  test('the CI starter is written only when asked for, pinned and read-only', async () => {
    const root = await workspace();
    setup(KIT, root);
    commitAll(root);
    assert.ok(!existsSync(path.join(root, '.github/workflows/check.yml')));
    setup(KIT, root, { withUnproven: true });
    const ci = read(root, '.github/workflows/check.yml');
    assert.match(ci, /permissions:\n {2}contents: read/);
    assert.match(ci, /uses: pnpm\/setup@[0-9a-f]{40} # v3\.1\.2/);
    assert.match(ci, /branches: \[dev, main\]/);
    assert.match(ci, /run: node \.harness\/hooks\.mjs gate/, 'the same command as the hook');
    assert.match(ciWorkflow('npm', { working: 'dev', release: [] }), /uses: actions\/setup-node@[0-9a-f]{40}[\s\S]*run: npm ci/);
  });
});

describe('the parts of the setup', () => {
  test('the gate, by what the packs bring', async () => {
    assert.equal(checkScript('npm', { workspace: false, typecheck: true, lint: true, format: false }), 'npm run typecheck && npm run lint && npm run --if-present test && node .harness/check.mjs');
    assert.equal(checkScript('pnpm', { workspace: false, typecheck: false, lint: false, format: false }), 'pnpm run --if-present test && node .harness/check.mjs');
  });

  test('the catalog: added under its key, kept when there, refused in flow style', async () => {
    const one = withCatalog('packages:\n  - apps/*\n', { eslint: '10.13.0', '@eslint/js': '10.0.1' });
    assert.equal(one.text, 'packages:\n  - apps/*\n\ncatalog:\n  eslint: 10.13.0\n  "@eslint/js": 10.0.1\n');
    const two = withCatalog('catalog:\n  eslint: 10.12.0\nallowBuilds:\n  esbuild: true\n', { eslint: '10.13.0', prettier: '3.9.10' });
    assert.equal(two.text, 'catalog:\n  eslint: 10.12.0\n  prettier: 3.9.10\nallowBuilds:\n  esbuild: true\n');
    assert.deepEqual(two.added, ['prettier']);
    assert.throws(() => withCatalog('catalog: { eslint: 10.13.0 }\n', { prettier: '3.9.10' }), /flow style/);
  });
});

describe("the project's checks hold the setup's wires", () => {
  const faults = [
    ['the ESLint config dropping the kit', 'eslint-config', (r) => put(r, 'eslint.config.mjs', 'export default [];\n'), /eslint\.config\.mjs, the config ESLint reads here, does not load \.harness\/enforce\/eslint\.mjs/],
    ['no Prettier config', 'prettier-config', (r) => rmSync(path.join(r, 'prettier.config.mjs')), /prettier\.config\.mjs is missing/],
    ['the staged-file config dropping the kit', 'lint-staged-config', (r) => put(r, 'lint-staged.config.mjs', 'export default {};\n'), /lint-staged\.config\.mjs, the config lint-staged reads here, does not load/],
    ['a gate without the kit checks', 'check-script', (r) => edit(r, (p) => (p.scripts.check = 'pnpm test')), /"check" script must run `node \.harness\/check\.mjs`/],
    ['no hook wiring on install', 'prepare-script', (r) => edit(r, (p) => delete p.scripts.prepare), /"prepare" script must run/],
    ['a tool the enforcers import, undeclared', 'dev-dependencies', (r) => edit(r, (p) => delete p.devDependencies['typescript-eslint']), /does not declare .*typescript-eslint/],
    ["the kit's files open to formatting", 'prettierignore', (r) => put(r, '.prettierignore', 'dist/\n'), /\.prettierignore lacks the kit's section/],
    ['a dev server gone from the preview', 'launch', (r) => put(r, '.claude/launch.json', '{ "version": "0.0.1", "configurations": [] }\n'), /launch\.json has no dev server named "client"/],
    ['a clone whose hooks are not wired', 'hooks', (r) => rmSync(path.join(r, '.git', 'hooks', 'pre-push')), /pre-push hook is not wired in this clone/],
    ['the hooks moved away', 'hooks', (r) => git(r, 'config', 'core.hooksPath', '.husky'), /The pre-push hook is not wired in this clone: run `node \.harness\/hooks\.mjs install`/],
  ];
  function edit(root, change) {
    const pkg = JSON.parse(read(root, 'package.json'));
    change(pkg);
    put(root, 'package.json', JSON.stringify(pkg, null, 2) + '\n');
  }
  for (const [name, wire, plant, message] of faults) {
    test(`planted: ${name}, and waived with a reason`, async () => {
      const root = await workspace();
      setup(KIT, root);
      plant(root);
      assert.match(checkProject(root).join('\n'), message);
      const lock = JSON.parse(read(root, '.harness/lock.json'));
      lock.inputs.waive = { [wire]: until('Measured: this project keeps its own on purpose.') };
      put(root, '.harness/lock.json', JSON.stringify(lock, null, 2));
      assert.doesNotMatch(checkProject(root).join('\n'), message);
    });
  }
  test("S2: the check holds the config the tool takes: the kit's starter beside one it takes first does not pass", async () => {
    const root = await workspace();
    setup(KIT, root);
    const said = () => checkProject(root).join('\n');
    assert.equal(said(), '');
    const pkg = read(root, 'package.json');
    // What each tool takes before the starter, as measured with the pinned versions (the kit's list is what is held to it).
    const before = {
      'eslint-config': ['eslint.config.js'],
      'prettier-config': ['package.json', 'package.yaml', '.prettierrc', '.prettierrc.json', '.prettierrc.yml', '.prettierrc.yaml', '.prettierrc.json5', '.prettierrc.js', 'prettier.config.js', '.prettierrc.ts', 'prettier.config.ts', '.prettierrc.mjs'],
      'lint-staged-config': ['.lintstagedrc', '.lintstagedrc.cjs', '.lintstagedrc.cts', '.lintstagedrc.js', '.lintstagedrc.json', '.lintstagedrc.mjs', '.lintstagedrc.mts', '.lintstagedrc.ts', '.lintstagedrc.yaml', '.lintstagedrc.yml', 'lint-staged.config.cjs', 'lint-staged.config.cts', 'lint-staged.config.js'],
    };
    for (const [wire, { files, starter }] of Object.entries(CONFIGS)) assert.deepEqual(files.slice(0, files.indexOf(starter)), before[wire], wire);
    // Each of its names: a config it takes before the starter is the one held, one it takes after changes nothing.
    for (const [wire, { tool, files, key, starter }] of Object.entries(CONFIGS))
      for (const file of files.filter((f) => f !== starter)) {
        const first = files.indexOf(file) < files.indexOf(starter);
        if (file === 'package.json') put(root, file, JSON.stringify({ ...JSON.parse(pkg), [key]: { x: 'y' } }, null, 2));
        else put(root, file, /^package\.ya?ml$/.test(file) ? `name: arena\n${key}:\n  x: y\n` : 'x\n');
        if (first) assert.match(said(), new RegExp(`${file.replaceAll('.', '\\.')}, the config ${tool} reads here, (does not|cannot) load`), `${wire}: ${file}`);
        else assert.equal(said(), '', `${wire}: ${file}`);
        if (file === 'package.json') put(root, file, pkg);
        else rmSync(path.join(root, file));
      }
    // The key alone is the config: the kit's part named elsewhere in the file loads nothing.
    put(root, 'package.json', JSON.stringify({ ...JSON.parse(pkg), prettier: { semi: false }, files: ['.harness/enforce/prettier.mjs'] }, null, 2));
    assert.match(said(), /the "prettier" key of package\.json, the config Prettier reads here, cannot load/);
    put(root, 'package.json', pkg);
    // Nor does a mention in a comment, or in a value that loads nothing.
    put(root, 'package.yaml', '{"prettier":{"semi":false}}\n');
    assert.match(said(), /the "prettier" key of package\.yaml, the config Prettier reads here, cannot load/, 'YAML written as JSON');
    rmSync(path.join(root, 'package.yaml'));
    put(root, '.prettierrc.yaml', '# Replaces ./.harness/enforce/prettier.mjs\nsemi: false\n');
    assert.match(said(), /\.prettierrc\.yaml, the config Prettier reads here, cannot load/);
    put(root, '.prettierrc.yaml', '# The kit\'s, whole.\n"./.harness/enforce/prettier.mjs"\n');
    assert.equal(said(), '', 'the config that names it alone loads it');
    rmSync(path.join(root, '.prettierrc.yaml'));
    const lint = read(root, 'eslint.config.mjs');
    assert.match(lint, /^\/\/ .*\.harness\/enforce\/eslint\.mjs/m, "the starter's own comment names the kit's file");
    const kit = "'./.harness/enforce/eslint.mjs'";
    for (const dropped of [lint.replace(/^import harness/m, '// import harness').replace('...harness', ''), `export default []; // import kit from ${kit};\n`, `/*\nimport kit from ${kit};\n*/\nexport default [{ files: ['**/*.ts'] }];\n`]) {
      put(root, 'eslint.config.mjs', dropped);
      assert.match(said(), /eslint\.config\.mjs, the config ESLint reads here, does not load/, dropped);
    }
    for (const loads of [`import\n  * as kit from ${kit};\nexport default [...kit.default];\n`, `export default [{ ignores: ['dist/**'] }, ...(await import(${kit})).default]; // the kit's, then ours\n`, `const url = 'https://x.test/a'; import kit from "${kit.slice(1, -1)}";\nexport default [...kit];\n`]) {
      put(root, 'eslint.config.mjs', loads);
      assert.equal(said(), '', loads);
    }
    put(root, 'eslint.config.mjs', lint);
    put(root, '.prettierrc.yaml', "'./.harness/enforce/prettier.mjs' # shared\n");
    assert.equal(said(), '');
    rmSync(path.join(root, '.prettierrc.yaml'));
    put(root, 'package.yaml', 'name: arena\nprettier:\n# the kit\'s\n  ./.harness/enforce/prettier.mjs\n');
    assert.equal(said(), '');
    rmSync(path.join(root, 'package.yaml'));
    // A package file without the key is no config; a key that names the kit's part loads it.
    put(root, 'package.yaml', 'name: arena\n');
    assert.equal(said(), '');
    rmSync(path.join(root, 'package.yaml'));
    put(root, 'package.json', JSON.stringify({ ...JSON.parse(pkg), prettier: './.harness/enforce/prettier.mjs' }, null, 2));
    assert.equal(said(), '');
  });

  test("S5: the checks hold in a repository whose list of files is longer than a child's default output", async () => {
    const root = await workspace();
    setup(KIT, root);
    // A fault only git's list shows: a rule of the project's own, tracked, with no copy for Claude Code.
    put(root, 'docs/agents/rules/ours.md', "---\npaths:\n  - 'apps/**'\n---\n\n# Ours\n\n- A rule of the project's own.\n");
    commitAll(root);
    const said = checkProject(root);
    assert.match(said.join('\n'), /ours\.md/);
    const blob = git(root, 'rev-parse', 'HEAD:package.json');
    const many = Array.from({ length: 8000 }, (_, i) => `100644 ${blob}\tassets/${'a'.repeat(80)}/${i}.bin\n`).join('');
    execFileSync('git', ['update-index', '--index-info'], { cwd: root, input: many, stdio: ['pipe', 'ignore', 'ignore'] });
    assert.deepEqual(checkProject(root), said);
    assert.notEqual(projectReader(root).text('package.json'), null, 'the audit reads what git tracks');
  });

  test('F4: a waiver of a check that holds a rule has a reason and an end, and the check fails from that end, naming it', async () => {
    const root = await workspace({ ...ANSWERS, waive: { 'eslint-config': until('Its own lint, measured.'), launch: 'Its own previews.' } });
    setup(KIT, root);
    assert.deepEqual(checkProject(root), [], 'an end to come, and the previews with a reason alone');
    const lock = JSON.parse(read(root, '.harness/lock.json'));
    const set = (waive) => {
      lock.inputs.waive = waive;
      put(root, '.harness/lock.json', JSON.stringify(lock, null, 2));
      return checkProject(root).join('\n');
    };
    assert.match(set({ 'eslint-config': 'Its own lint, measured.' }), /The answers waive "eslint-config" with no end: it holds a rule, so it is waived for a time, his word, with its reason and its end: "eslint-config": \{ "why": "Its own lint, measured\.", "until": "YYYY-MM-DD" \}\./);
    const today = new Date().toISOString().slice(0, 10);
    assert.match(set({ 'eslint-config': { why: 'Its own lint, measured.', until: today } }), new RegExp(`The waiver of "eslint-config" ended on ${today} \\(UTC\\) \\(Its own lint, measured\\.\\): meet the check now`));
    assert.match(set({ 'eslint-config': { why: 'Its own lint.', until: '2026-01-01' } }), /ended on 2026-01-01/);
    assert.doesNotMatch(set({ launch: 'Its own previews, for good.' }), /launch/);
    assert.match(set({ launch: { why: 'Its own previews, until the move.', until: '2026-01-01' } }), /The waiver of "launch" ended on 2026-01-01/);
    assert.match(set({ hooks: { why: 'x', until: 'soon' } }), /The waiver of "hooks" ends on "soon", which is no day/);
    // Read in every project, its packs with a setup or not.
    delete lock.setup;
    assert.match(set({ hooks: 'Its own hook manager.' }), /The answers waive "hooks" with no end/);
    // What the answers may hold: a reason, or a reason and a real day.
    for (const bad of [{ 'eslint-config': { why: 'x', until: '2026-02-30' } }, { 'eslint-config': { why: '', until: '2099-01-01' } }, { 'eslint-config': { why: 'x', until: '1 March' } }, { 'eslint-config': { why: 'x', until: '2099-01-01', by: 'him' } }])
      assert.throws(() => buildOutputs(KIT, { ...ANSWERS, waive: bad }), /Input "waive" must map each check it switches off to its reason, in a sentence, and its end where the check holds a rule/, JSON.stringify(bad));
  });

  test('a waiver of something that is not a check is refused', async () => {
    const root = await workspace();
    setup(KIT, root);
    const lock = JSON.parse(read(root, '.harness/lock.json'));
    lock.inputs.waive = { lint: 'no reason' };
    put(root, '.harness/lock.json', JSON.stringify(lock));
    assert.match(checkProject(root).join('\n'), /waive "lint", which is not one of the setup's checks/);
  });
  test('the hooks are not checked in CI, where no clone commits', async () => {
    const root = await workspace();
    setup(KIT, root);
    rmSync(path.join(root, '.git', 'hooks', 'pre-push'));
    const was = process.env.CI;
    process.env.CI = 'true';
    try {
      assert.deepEqual(checkProject(root), []);
    } finally {
      if (was === undefined) delete process.env.CI;
      else process.env.CI = was;
    }
  });
});

describe('the hooks', () => {
  test('are wired as executable shims, and a hook that is not the kit\'s is left in place, the kit\'s beside it', async () => {
    const root = await workspace();
    put(root, '.git/hooks/pre-commit', '#!/bin/sh\nexit 0\n');
    const { written, notes } = install(root);
    assert.deepEqual(written, ['pre-commit', 'pre-push']);
    assert.match(notes.join('\n'), /pre-commit: wired beside another's \(\.git\/hooks\/pre-commit\)/);
    assert.equal(read(root, '.git/hooks/pre-commit'), '#!/bin/sh\nexit 0\n');
    assert.equal(read(root, '.git/hooks/pre-push'), shim('pre-push'));
    if (process.platform !== 'win32') assert.ok(statSync(path.join(root, '.git/hooks/pre-push')).mode & 0o111, 'executable');
    assert.deepEqual(hookState(root).problems, []);
    assert.deepEqual(install(tmp('not-git-')).notes, ['Not a git checkout: no hooks wired.']);
  });

  test("are written only into the repository's own hooks folder: a core.hooksPath that leads outside it, or a link there, is named and left alone, the kit's beside it (C41)", async () => {
    const root = await workspace();
    const outside = tmp('hooks-outside-');
    git(root, 'config', 'core.hooksPath', outside);
    const result = setup(KIT, root);
    assert.deepEqual(readdirSync(outside), [], 'no hook written outside the repository');
    assert.match(result.notes.join('\n'), /pre-push: wired beside another's \(core\.hooksPath is ".+"\), as a hook git configures/);
    // The hooks folder itself a link out of the git folder.
    const linked = await workspace();
    const away = tmp('hooks-away-');
    rmSync(path.join(linked, '.git', 'hooks'), { recursive: true, force: true });
    symlinkSync(away, path.join(linked, '.git', 'hooks'), 'junction');
    assert.match(install(linked).notes.join('\n'), /pre-push: wired beside another's \(the hooks folder \(.+\) lies on a link, or outside this repository's git folder\)/);
    assert.deepEqual(readdirSync(away), [], 'nothing written through the link');
    assert.ok(hookState(linked).wired);
  });

  test('run as git runs them, and stand aside where the kit is absent', async () => {
    const root = await workspace();
    install(root);
    git(root, 'add', '-A');
    // The composed files are committed already, as he commits each apply: the hook runs all the same.
    const hook = spawnSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'one'], { cwd: root, env: ENV, encoding: 'utf8' });
    assert.equal(hook.status, 0, hook.stderr);
    rmSync(path.join(root, '.harness', 'hooks.mjs'));
    const without = spawnSync('git', ['-c', 'commit.gpgsign=false', 'commit', '-q', '--allow-empty', '-m', 'two'], { cwd: root, env: ENV, encoding: 'utf8' });
    assert.equal(without.status, 0, without.stderr);
  });

  const LFS_HOOK = '#!/bin/sh\ncommand -v git-lfs >/dev/null 2>&1 || { printf >&2 "\\n%s\\n\\n" "This repository is configured for Git LFS but \'git-lfs\' was not found on your path."; exit 2; }\ngit lfs pre-push "$@"\n';

  test('S4: the pre-commit hook runs lint-staged wherever the project keeps its config, and stands aside where there is none', async () => {
    const root = path.join(tmp('setup-staged-'), 'arena');
    mkdirSync(root);
    git(root, 'init', '-q', '-b', 'dev');
    // A stand-in lint-staged, found as the project's own would be: it leaves a mark and fails, as a staged file refused.
    const bin = '#!/usr/bin/env node\nrequire("node:fs").writeFileSync("ran", "");\nprocess.exit(1);\n';
    put(root, 'node_modules/lint-staged/package.json', '{ "name": "lint-staged", "version": "0.0.0", "bin": "bin.js" }\n');
    put(root, 'node_modules/lint-staged/bin.js', bin);
    put(root, 'node_modules/.bin/lint-staged', bin);
    chmodSync(path.join(root, 'node_modules/.bin/lint-staged'), 0o755);
    // As npm writes it: called by a bare name in quotes (npm 11.21.3 does), a batch file reads its own folder only from a label it calls.
    put(root, 'node_modules/.bin/lint-staged.cmd', '@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\nnode "%dp0%\\..\\lint-staged\\bin.js" %*\r\n');
    put(root, '.gitignore', 'node_modules/\nran\n');
    const plain = '{ "name": "arena", "private": true, "packageManager": "npm@11.0.0", "devDependencies": { "lint-staged": "17.6.0" } }\n';
    put(root, 'package.json', plain);
    put(root, 'apps/client/package.json', '{ "name": "client", "scripts": { "lint-staged": "lint-staged" } }\n');
    const { files, key } = CONFIGS['lint-staged-config'];
    const withKey = (text) => JSON.stringify({ ...JSON.parse(text), [key]: { '*.ts': 'eslint' } });
    /** With the config in this file, as `then` finds the project; the file as it was afterwards. */
    const having = (rel, then) => {
      const was = existsSync(path.join(root, rel)) ? read(root, rel) : null;
      put(root, rel, rel.endsWith('package.json') ? withKey(was) : /package\.ya?ml$/.test(rel) ? `${key}:\n  '*.ts': eslint\n` : '{}\n');
      then();
      if (was === null) rmSync(path.join(root, rel));
      else put(root, rel, was);
    };
    assert.equal(usesLintStaged(root), false, 'no config, though the tool is declared');
    for (const file of files) for (const folder of ['', 'apps/client/']) having(`${folder}${file}`, () => assert.equal(usesLintStaged(root), true, `${folder}${file}`));
    assert.equal(usesLintStaged(root), false);
    // One git ignores at the root is read by lint-staged all the same.
    put(root, '.gitignore', 'node_modules/\nran\n.lintstagedrc.json\n');
    having('.lintstagedrc.json', () => assert.equal(usesLintStaged(root), true));
    // And the hook answers as lint-staged does, or lets the commit through.
    assert.equal(preCommit(root), 0);
    assert.ok(!existsSync(path.join(root, 'ran')));
    for (const rel of ['package.json', 'apps/client/package.json', 'apps/client/.lintstagedrc.yml'])
      having(rel, () => {
        assert.notEqual(preCommit(root), 0, rel);
        assert.ok(existsSync(path.join(root, 'ran')), rel);
        rmSync(path.join(root, 'ran'));
      });
  });

  test("take the place of Git LFS's own pre-push, and of nothing else", async () => {
    assert.ok(isLfsPrePush(LFS_HOOK));
    assert.ok(!isLfsPrePush('#!/bin/sh\npnpm test\ngit lfs pre-push "$@"\n'));
    const root = await workspace();
    put(root, '.git/hooks/pre-push', LFS_HOOK);
    const { written, notes } = install(root);
    assert.deepEqual(written, ['pre-commit', 'pre-push']);
    assert.match(notes.join('\n'), /Git LFS's own hook was replaced/);
    assert.equal(read(root, '.git/hooks/pre-push'), shim('pre-push'));
  });

  test('upload the LFS objects after the gate, with the same refs, and only when it passed', async () => {
    const root = await workspace();
    git(root, 'commit', '-q', '--allow-empty', '-m', 'one');
    const sha = git(root, 'rev-parse', 'HEAD');
    const refs = `refs/heads/task/x ${sha} refs/heads/task/x ${'0'.repeat(40)}\n`;
    const calls = [];
    const lfs = (args, input) => (calls.push({ args, input }), 0);
    assert.equal(prePush(root, 'origin', 'file:///o.git', refs, { lfs }), 0);
    assert.deepEqual(calls, [], 'no LFS in the repository: no upload');
    put(root, '.gitattributes', '*.blend filter=lfs diff=lfs merge=lfs -text\n');
    assert.ok(usesLfs(root));
    assert.equal(prePush(root, 'origin', 'file:///o.git', refs, { lfs }), 0);
    assert.deepEqual(calls, [{ args: ['origin', 'file:///o.git'], input: refs }], 'a commit the gate passed before is uploaded all the same');
    assert.equal(prePush(root, 'origin', 'file:///o.git', `refs/heads/dev ${'0'.repeat(40)} refs/heads/dev ${sha}\n`, { lfs }), 1, 'a refused push uploads nothing');
    const pkg = JSON.parse(read(root, 'package.json'));
    pkg.scripts.check = 'node -e "process.exit(3)"';
    put(root, 'package.json', JSON.stringify(pkg));
    commitAll(root);
    assert.notEqual(prePush(root, 'origin', 'file:///o.git', refs.replace(sha, git(root, 'rev-parse', 'HEAD')), { lfs }), 0, 'a failed gate stops the push');
    assert.equal(calls.length, 1, 'and uploads nothing');
  });

  test('refuse what the Branches setting forbids, and let the rest through', async () => {
    const root = await workspace();
    git(root, 'commit', '-q', '--allow-empty', '-m', 'one');
    const one = git(root, 'rev-parse', 'HEAD');
    git(root, 'commit', '-q', '--allow-empty', '-m', 'two');
    const two = git(root, 'rev-parse', 'HEAD');
    git(root, 'checkout', '-q', '-b', 'side', one);
    git(root, 'commit', '-q', '--allow-empty', '-m', 'side');
    const side = git(root, 'rev-parse', 'HEAD');
    git(root, 'checkout', '-q', 'dev');
    const zero = '0'.repeat(40);
    const chain = { working: 'dev', release: ['main'] };
    const origin = path.join(tmp('setup-origin-'), 'o.git');
    git(root, 'init', '-q', '--bare', origin);
    git(root, 'remote', 'add', 'origin', origin);
    git(root, 'push', '-q', '--no-verify', 'origin', 'dev');
    const push = (local, remoteRef, remote) => refusals(root, 'origin', `refs/heads/x ${local} ${remoteRef} ${remote}\n`, chain);
    assert.deepEqual(push(two, 'refs/heads/dev', one), [], 'a fast-forward of dev');
    assert.deepEqual(push(two, 'refs/heads/main', zero), [], 'main created at a commit on dev');
    assert.deepEqual(push(side, 'refs/heads/task/x', zero), [], 'any other branch');
    assert.match(push(one, 'refs/heads/dev', two).join(), /only moves forward/);
    assert.match(push(side, 'refs/heads/main', zero).join(), /only moves to a commit already on dev/);
    assert.match(push(zero, 'refs/heads/main', two).join(), /never deleted/);
    assert.match(push(two, 'refs/heads/dev', 'f'.repeat(40)).join(), /has commits this clone lacks/);
  });
});
