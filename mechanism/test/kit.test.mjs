/**
 * The kit's own integrity: every rule file has a shape the composer accepts, every reference
 * resolves, and every kind of project the kit prepares keeps its AGENTS.md under Codex's limit
 * with room left for the project's own part.
 */

import assert from 'node:assert/strict';
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ANSWERS_FILE } from '../lib/answers.mjs';
import { buildOutputs, CODEX_LIMIT, listPacks, LOCK_FILE } from '../lib/compose.mjs';
import { readSetup } from '../lib/enforce.mjs';
import { markdownRefs, normalize, splitFrontmatter, splitTitle } from '../lib/markdown.mjs';
import { BASE_FILE } from '../lib/plan.mjs';
import { render } from '../lib/render.mjs';
import { ignoredBy } from '../lib/scaffold.mjs';
import { copyLeftOut } from '../lib/paths.mjs';
import { DEFAULT_SETTINGS } from '../lib/settings.mjs';
import { replaceFile } from '../lib/files.mjs';
import { copyLeftOut as checkLeftOut, DEFAULT_AGENTS, replaceWhole } from '../project/check.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** What the project's own part of AGENTS.md may take: what it is, its layout, its commands. */
export const PROJECT_RESERVE = 6 * 1024;

/** Every kind of project the kit prepares today, by its packs. */
export const PROJECT_TYPES = {
  'web app with a backend, UI, i18n, storage and 3D': { packs: ['nextjs', 'supabase', 'web-ui', 'web-i18n', 'storage-media', 'r3f'] },
  'the same web app with its landing pages': { packs: ['nextjs', 'supabase', 'web-ui', 'web-i18n', 'storage-media', 'r3f', 'landing'] },
  'mobile app with a backend': { packs: ['flutter', 'supabase'] },
  'real-time game in a monorepo': { packs: ['pnpm-monorepo', 'vite-ts', 'node-server', 'realtime-game', 'web-ui', 'web-i18n'] },
  'landing site': { packs: ['astro', 'landing', 'web-ui', 'web-i18n'] },
  'printed documents': { packs: ['html-pdf'] },
  'teaching material with scripts': { software: true, code: ['scripts/**'], nonCode: [{ id: 'teaching', roots: ['lessons/'] }] },
  'work on the machine': { settings: { replies: { language: 'message', arabic: true }, act: 'repository-and-machine' }, software: false, nonCode: [{ id: 'machine-ops' }] },
};

const inputsFor = (type) => ({
  settings: { replies: { language: 'message', arabic: true } },
  ...type,
  packs: (type.packs ?? []).map((id) => ({ id })),
});

function ruleFiles(dir = path.join(KIT, 'rules'), prefix = '') {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? ruleFiles(path.join(dir, e.name), `${prefix}${e.name}/`) : [`${prefix}${e.name}`],
  );
}

test('every rule file is Markdown with a readable frontmatter and a title', () => {
  for (const rel of ruleFiles()) {
    if (/^stacks\/[^/]+\/setup\.json$/.test(rel)) continue;
    assert.ok(rel.endsWith('.md'), `rules/${rel} is not Markdown`);
    const text = normalize(readFileSync(path.join(KIT, 'rules', rel), 'utf8'));
    const { body } = splitFrontmatter(text, `rules/${rel}`);
    splitTitle(body, `rules/${rel}`);
  }
});

test('every stack pack has a pack.md, and only files the composer knows', () => {
  const packs = listPacks(KIT);
  assert.ok(Object.keys(packs).length > 0);
  for (const [id, pack] of Object.entries(packs)) {
    assert.equal(pack.files['pack.md'], 'block', `${id} has no pack.md`);
    assert.ok(pack.title && !pack.title.endsWith(' pack'), `${id}: its title reads "${pack.title}"`);
  }
});

test("a pack's references name its own files, so the composer can point them at the project", () => {
  const packs = listPacks(KIT);
  const general = ['AGENTS.md', 'CLAUDE.md', 'README.md'];
  for (const [id, pack] of Object.entries(packs)) {
    for (const name of Object.keys(pack.files)) {
      const text = readFileSync(path.join(KIT, 'rules', 'stacks', id, name), 'utf8');
      for (const ref of markdownRefs(text)) {
        if (ref.startsWith('.') || ref.includes('/') || general.includes(ref)) continue;
        assert.ok(Object.hasOwn(pack.files, ref), `rules/stacks/${id}/${name} cites \`${ref}\`, which is not in its pack`);
      }
    }
  }
});

for (const [name, type] of Object.entries(PROJECT_TYPES)) {
  test(`size: ${name} leaves ${PROJECT_RESERVE} bytes for the project's own part`, () => {
    const { block } = buildOutputs(KIT, inputsFor(type));
    const size = Buffer.byteLength(block, 'utf8');
    assert.ok(size + PROJECT_RESERVE <= CODEX_LIMIT, `the kit's block is ${size} bytes; with the reserve it passes ${CODEX_LIMIT}`);
  });
}

test('every pack composes on its own, and every rule file reaches some project', () => {
  const packs = listPacks(KIT);
  const reached = new Set();
  for (const id of Object.keys(packs)) {
    const { files } = buildOutputs(KIT, { packs: [{ id }] });
    for (const p of Object.keys(files)) reached.add(p);
  }
  for (const [id, pack] of Object.entries(packs)) {
    for (const name of Object.keys(pack.files)) {
      if (name !== 'pack.md' && name !== 'setup.json') assert.ok(reached.has(`docs/agents/rules/${id}.${name}`), `rules/stacks/${id}/${name} reaches no project`);
    }
  }
});

test('no two paths the kit writes differ only in letter case, with the defaults and with each pack', () => {
  // A case-insensitive file system (Windows, macOS) holds two such paths as one file: the plan
  // refuses them (C34), so the kit itself must never render them.
  const own = [LOCK_FILE, BASE_FILE, ANSWERS_FILE, 'AGENTS.md'];
  for (const answers of [{}, ...Object.keys(listPacks(KIT)).map((id) => ({ packs: [{ id }] }))]) {
    const r = render({ kitRoot: KIT, answers, withUnproven: true });
    const paths = [...own, ...Object.keys(r.files), ...Object.keys(r.json), ...Object.keys(r.sections), ...Object.keys(r.seeds), ...r.folders.map((f) => f.replace(/\/$/, ''))];
    const seen = new Map();
    for (const rel of new Set(paths)) {
      const key = rel.toLowerCase();
      assert.ok(!seen.has(key), `${JSON.stringify(answers)}: ${seen.get(key)} and ${rel} differ only in letter case`);
      seen.set(key, rel);
    }
  }
});

test("no path the kit writes, outside the private context, is one its own .gitignore section ignores", () => {
  // The plan refuses a kit file git would ignore (C40): the kit's own section must never be the cause.
  for (const answers of [{}, { envTemplate: '.env.sample' }, ...Object.keys(listPacks(KIT)).map((id) => ({ packs: [{ id }] }))]) {
    const r = render({ kitRoot: KIT, answers, withUnproven: true });
    const paths = [LOCK_FILE, BASE_FILE, ANSWERS_FILE, 'AGENTS.md', ...Object.keys(r.files), ...Object.keys(r.json), ...Object.keys(r.sections), ...Object.keys(r.seeds)];
    const kept = paths.filter((p) => !p.startsWith('.context/'));
    assert.deepEqual([...ignoredBy(r.sections['.gitignore'].text, kept)], [], JSON.stringify(answers));
  }
});

test("the project's check writes a copy whole, as the kit's own writer writes a file (C42)", () => {
  // The check needs nothing of the kit, so it keeps a writer of its own: the two must behave alike.
  for (const [who, write] of [
    ['the kit', replaceFile],
    ['the check', replaceWhole],
  ]) {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'kit-writer-'));
    try {
      const temp = path.join(dir, 'temp');
      mkdirSync(temp);
      const shared = path.join(dir, 'shared.md');
      writeFileSync(shared, 'shared\n');
      const target = path.join(dir, 'copy.md');
      linkSync(shared, target);
      write(target, Buffer.from('new\n'), temp);
      assert.equal(readFileSync(target, 'utf8'), 'new\n', who);
      assert.equal(readFileSync(shared, 'utf8'), 'shared\n', `${who}: a hard link is broken, never written through`);
      assert.deepEqual(readdirSync(temp), [], `${who}: nothing left in the temp folder`);
      // Fewer bytes than asked are written on; a write that takes none stops it, the old file whole.
      write(target, Buffer.from('written a few bytes at a time\n'), temp, { write: (fd, bytes, at, length) => writeSync(fd, bytes, at, Math.min(3, length)) });
      assert.equal(readFileSync(target, 'utf8'), 'written a few bytes at a time\n', who);
      assert.throws(() => write(target, Buffer.from('never whole\n'), temp, { write: (fd, bytes, at) => (at ? 0 : writeSync(fd, bytes, at, 4)) }), { code: 'ESHORTWRITE' }, who);
      assert.equal(readFileSync(target, 'utf8'), 'written a few bytes at a time\n', `${who}: the old file, whole`);
      assert.deepEqual(readdirSync(temp), [], who);
      if (process.platform !== 'win32') {
        chmodSync(target, 0o640);
        write(target, Buffer.from('again\n'), temp);
        assert.equal(statSync(target).mode & 0o777, 0o640, `${who}: the mode kept`);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test("the project's check leaves out of a skill's copy what the kit leaves out, by the one rule (C22)", () => {
  // The check needs nothing of the kit, so it keeps its own copy of the rule: the two must agree.
  const names = ['SKILL.md', 'notes#1.md', 'a:b.md', 'notes ', 'notes.', 'a\nb.md', 'tab\there.md', 'sub/file.md', 'sub. /x.md', '.git/config', 'sub/.GIT/x', '../up.md', '/abs.md', 'C:/x.md', 'ok.name.md', 'end-.md', 'x\u0000y', 'back\\slash.md', 'sub\\file.md'];
  for (const rel of names) assert.equal(checkLeftOut(`deploy/${rel}`) === null, copyLeftOut(`deploy/${rel}`) === null, JSON.stringify(rel));
  for (const bytes of [Buffer.from('text\n'), Buffer.from([0xff, 0xfe, 0x41, 0x00]), Buffer.from('a\0b'), Buffer.from('\u00e9\n')])
    assert.equal(checkLeftOut('deploy/x.md', bytes) === null, copyLeftOut('deploy/x.md', bytes) === null, bytes.toString('hex'));
});

test("the project's check knows the kit's default agents", () => {
  assert.deepEqual({ ...DEFAULT_AGENTS, workers: [...DEFAULT_AGENTS.workers] }, DEFAULT_SETTINGS.agents);
});

/** The rows of a pack's "The setup's versions" table in its versions.md: package → version. */
function setupTable(id) {
  const text = normalize(readFileSync(path.join(KIT, 'rules', 'stacks', id, 'versions.md'), 'utf8'));
  const at = text.indexOf("## The setup's versions");
  if (at < 0) return null;
  const section = text.slice(at, text.indexOf('\n## ', at + 4) >= 0 ? text.indexOf('\n## ', at + 4) : text.length);
  return Object.fromEntries([...section.matchAll(/^\| (\S+) \| (\d+\.\d+\.\d+) \|$/gm)].map((m) => [m[1], m[2]]));
}

test('the order of config files the kit holds was measured with the versions the packs pin', () => {
  // A pin that moves expires the proof: run `npm run proof:config-order`, record it in proofs.md, then move these.
  const measured = { eslint: '10.13.0', prettier: '3.9.10', 'lint-staged': '17.6.0' };
  for (const [id, pack] of Object.entries(listPacks(KIT)))
    for (const [name, version] of Object.entries(readSetup(pack)?.devDependencies ?? {})) if (measured[name]) assert.equal(version, measured[name], `rules/stacks/${id}: ${name}`);
});

test("every pack's setup is valid, and its versions are the ones its versions.md records", () => {
  const packs = listPacks(KIT);
  let seen = 0;
  for (const [id, pack] of Object.entries(packs)) {
    const setup = readSetup(pack);
    if (!setup) continue;
    seen++;
    const table = setupTable(id);
    assert.ok(table, `rules/stacks/${id}/versions.md has no "The setup's versions" table`);
    const installed = { ...setup.devDependencies, ...setup.packageDevDependencies };
    if (setup.packageManager) installed[setup.packageManager.split('@')[0]] = setup.packageManager.split('@')[1];
    assert.deepEqual(table, installed, `rules/stacks/${id}: the setup installs what its versions.md records, no more and no less`);
    const picked = new Date(setup.checked);
    assert.ok(!Number.isNaN(picked.getTime()), `rules/stacks/${id}/setup.json: "checked" is a date`);
  }
  assert.ok(seen >= 3, 'the first project\'s packs carry their setup');
});

test('each situation of mechanism/situations.md has one test named by its id, and each test so named has its situation', () => {
  const ids = [...readFileSync(path.join(KIT, 'mechanism', 'situations.md'), 'utf8').matchAll(/^- \*\*([A-Z]+\d+)\.\*\*/gm)].map((m) => m[1]);
  assert.ok(ids.length > 0, 'situations.md names its situations as "- **<id>.**"');
  assert.equal(new Set(ids).size, ids.length, 'each id stands once in situations.md');
  const named = [];
  const tests = path.join(KIT, 'mechanism', 'test');
  for (const name of readdirSync(tests).filter((n) => n.endsWith('.test.mjs')))
    for (const m of readFileSync(path.join(tests, name), 'utf8').matchAll(/\btest\(\s*['"`]([A-Z]+\d+): /g)) named.push(m[1]);
  const order = (a, b) => a.localeCompare(b, 'en', { numeric: true });
  assert.deepEqual([...named].sort(order), [...ids].sort(order), 'the same ids on both sides, each test once');
});

test("the files the kit writes into a project cite the private context only by its top-level names", () => {
  const names = ['README.md', 'handover.md', 'about', 'agents', 'rounds', 'assets', 'archive', 'lane.md'];
  const { files } = buildOutputs(KIT, { settings: {}, packs: Object.keys(listPacks(KIT)).map((id) => ({ id })) });
  for (const [p, text] of Object.entries(files)) {
    if (p === '.harness/check.mjs') continue;
    for (const m of text.matchAll(/\.context\/([A-Za-z0-9_.-]+)/g)) assert.ok(names.includes(m[1]), `${p} cites .context/${m[1]}`);
  }
});
