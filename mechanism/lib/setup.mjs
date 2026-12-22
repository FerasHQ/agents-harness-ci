/**
 * The setup: the packs' tools, written into a project once, after the composer (prepare's step 6).
 *
 * The kit's enforcer code lives in `.harness/enforce/` (composed and hashed, kept by the update).
 * The setup writes the project's own starter files, which load that code and then hold the
 * project's own additions: `eslint.config.mjs`, `prettier.config.mjs`, `lint-staged.config.mjs`,
 * the scripts and dev dependencies in `package.json`, a section of `.prettierignore`, the dev
 * servers in `.claude/launch.json`. Nothing already there is written over: what exists is kept and
 * named (F1). It wires the clone's git hooks, and records in `.harness/lock.json` the wires that
 * `.harness/check.mjs` then holds. The command shows what it would write first, as a diff with an id,
 * and writes only when run again with that id (F2).
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { configIn, configProblem, CONFIGS } from '../project/check.mjs';
import { install as installHooks } from '../project/hooks.mjs';
import { writeLock } from './answers.mjs';
import { replaceFile, tempFolder } from './files.mjs';
import { boundaries, boundsRefusals, entriesUnder, icaseOf, linkRefusals, openRefusals, statusOf, storedLinks } from './bounds.mjs';
import { listPacks, LOCAL_PACKS_DIR, localPacks, LOCK_FILE, resolveInputs, stackSetups } from './compose.mjs';
import { ENFORCE_DIR, enforceImports, KIT_PATHS, mergeSetups } from './enforce.mjs';
import { normalize } from './markdown.mjs';
import { unifiedDiff } from './plan.mjs';
import { findSection, git } from './merge.mjs';
import { withMarked } from './scaffold.mjs';

/** Where the stack templates in `mechanism/templates/gitignore/` come from. */
export const GITIGNORE_SOURCE = 'github/gitignore@8ba69a4220df';
const STACK_IGNORE_END = '# <<< end of the stack files (agents-harness)';
export const PRETTIERIGNORE_BEGIN = "# >>> agents-harness: the kit's own files, which its update rewrites";
export const PRETTIERIGNORE_END = '# <<< agents-harness';
export const CI_FILE = '.github/workflows/check.yml';

/** The wires the project's checks hold once the setup wrote them, by name (`waive` takes these). */
export const WIRES = ['eslint-config', 'prettier-config', 'lint-staged-config', 'check-script', 'prepare-script', 'dev-dependencies', 'prettierignore', 'hooks', 'launch'];

/** The actions the CI starter pins, each by its commit (checked 2026-11-13). */
const ACTIONS = {
  checkout: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
  pnpm: 'pnpm/setup@fa36a5ef7dcdefc3a7cb25655c122e00cf6e636e # v3.1.2',
  node: 'actions/setup-node@949feb2413d6458794dcd2491c4babbbce0c15c1 # v7.1.0',
};

/** A JSON file of the project's, read whole; one that is not valid JSON is named, never taken for a fault of the kit's. */
const readJson = (file) => {
  const text = normalize(readFileSync(file, 'utf8'));
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${file.replaceAll('\\', '/')} is not valid JSON (${error.message}): put it right, then run this again.`);
  }
};

/** The package manager: the packs' pin first, then the project's own files. */
function managerOf(projectRoot, merged, pkg) {
  if (merged.packageManager) return merged.packageManager.split('@')[0];
  const named = String(pkg?.packageManager ?? '').split('@')[0];
  if (named) return named;
  return existsSync(path.join(projectRoot, 'pnpm-lock.yaml')) || existsSync(path.join(projectRoot, 'pnpm-workspace.yaml')) ? 'pnpm' : 'npm';
}

/** The project's gate, in the order the packs name: types, lint, formatting, tests, the kit's checks. */
export function checkScript(pm, { workspace, typecheck, lint, format }) {
  const steps = [];
  if (typecheck) steps.push(workspace ? `${pm} -r --if-present run typecheck` : `${pm} run typecheck`);
  if (lint) steps.push(`${pm} run lint`);
  if (format) steps.push(`${pm} run format:check`);
  steps.push(workspace ? `${pm} -r --if-present run test` : `${pm} run --if-present test`);
  steps.push('node .harness/check.mjs');
  return steps.join(' && ');
}

/** The lines ahead of a project's own in `.gitattributes`, so that its own win: LF in every checkout, but for Windows' own scripts. */
const EOL_LINES = ['# Every checkout takes the line endings the repository holds, whatever the machine asks for (agents-harness).', '* text=auto eol=lf', '*.bat text eol=crlf', '*.cmd text eol=crlf'];

/** The `prepare` script: each clone's hooks wired on install, and an install without the kit's folder (an image's build) going on. */
export const PREPARE = 'node .harness/hooks.mjs install || exit 0';
/** What the setup wrote there before 2026-12-12: an image's install stopped at it. */
const PREPARE_BEFORE = 'node .harness/hooks.mjs install';

/** A YAML key as pnpm-workspace.yaml needs it: quoted when it starts with a YAML indicator. */
/** A YAML key, quoted where it must be, in the quote the file already uses for its keys. */
const yamlKey = (name, quote = '"') => (/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(name) ? name : quote === "'" ? `'${name.replaceAll("'", "''")}'` : JSON.stringify(name));

/** The versions a `pnpm-workspace.yaml` holds in its top-level `catalog:`: `{ name: version }`. */
export function catalogOf(text) {
  const lines = normalize(text ?? '').split('\n');
  const at = lines.findIndex((l) => /^catalog:\s*(#.*)?$/.test(l));
  const out = {};
  for (let i = at + 1; at >= 0 && i < lines.length && (/^\s+\S/.test(lines[i]) || lines[i].trim() === ''); i++) {
    const m = /^\s+(?:"([^"]+)"|'([^']+)'|([^:\s]+)):\s*['"]?([^'"#\s]+)/.exec(lines[i]);
    if (m) out[m[1] ?? m[2] ?? m[3]] = m[4];
  }
  return out;
}

/**
 * `pnpm-workspace.yaml` with these versions in its top-level `catalog:` (a block mapping), each
 * added only when missing. Returns the new text and what it added; throws on a flow-style catalog.
 */
export function withCatalog(text, versions) {
  const lines = normalize(text).replace(/\n*$/, '').split('\n');
  const at = lines.findIndex((l) => /^catalog:\s*(#.*)?$/.test(l));
  if (lines.some((l) => /^catalog:\s*\S/.test(l) && !/^catalog:\s*#/.test(l))) throw new Error('pnpm-workspace.yaml holds its catalog in flow style: add the versions by hand.');
  let end = at;
  const present = new Set();
  if (at >= 0) {
    for (let i = at + 1; i < lines.length && (/^\s+\S/.test(lines[i]) || lines[i].trim() === ''); i++) {
      const m = /^\s+(?:"([^"]+)"|'([^']+)'|([^:\s]+)):/.exec(lines[i]);
      if (m) present.add(m[1] ?? m[2] ?? m[3]);
      if (lines[i].trim()) end = i;
    }
  }
  const added = Object.keys(versions).filter((n) => !present.has(n));
  const quote = lines.some((l) => /^\s+'[^']+'\s*:/.test(l)) && !lines.some((l) => /^\s+"[^"]+"\s*:/.test(l)) ? "'" : '"';
  const entries = added.map((n) => `  ${yamlKey(n, quote)}: ${versions[n]}`);
  if (!added.length) return { text: lines.join('\n') + '\n', added };
  if (at < 0) lines.push('', 'catalog:', ...entries);
  else lines.splice(end + 1, 0, ...entries);
  return { text: lines.join('\n') + '\n', added };
}

/** The CI starter: the project's own `check` on every push to its lines and every pull request. */
export function ciWorkflow(pm, lines) {
  const branches = [lines.working, ...lines.release].filter(Boolean);
  const out = [
    'name: check',
    '',
    'on:',
    '  push:',
    `    branches: [${branches.join(', ')}]`,
    '  pull_request:',
    '',
    'permissions:',
    '  contents: read',
    '',
    'concurrency:',
    '  group: check-${{ github.ref }}',
    '  cancel-in-progress: true',
    '',
    'jobs:',
    '  check:',
    '    runs-on: ubuntu-24.04',
    '    steps:',
    `      - uses: ${ACTIONS.checkout}`,
    '        with:',
    '          persist-credentials: false',
  ];
  if (pm === 'pnpm') out.push(`      - uses: ${ACTIONS.pnpm}`, '        with:', '          runtime: node@24', '          cache: true', '      - run: pnpm install --frozen-lockfile', '      - run: node .harness/hooks.mjs gate');
  else out.push(`      - uses: ${ACTIONS.node}`, '        with:', '          node-version: 24', '          package-manager-cache: false', '      - run: npm ci', '      - run: node .harness/hooks.mjs gate');
  return out.join('\n') + '\n';
}

/**
 * The setup of a prepared project. Returns `{ written, kept, notes, wires, hooks, id, diff }`. With `id: null`
 * it writes nothing and shows what it would write (`diff`, `id`); with that `id` it writes exactly that,
 * and refuses where the project changed since; with no `id` given, it writes at once (the kit's own tests).
 * Refuses before reading when the composer has not run with these packs.
 */
export function setup(kitRoot, start, { withUnproven = false, now = new Date(), id } = {}) {
  // The project's root on its real path, as git names its files.
  const projectRoot = realpathSync.native(start);
  const at = (rel) => path.join(projectRoot, ...rel.split('/'));
  // Nothing read or written through a link or out of the project's own repository, and nothing
  // read that git does not track (C30, C41, C46): each path is checked before it is read, and again
  // right before it is written.
  const icase = icaseOf(projectRoot);
  const bounds = boundaries(projectRoot, icase);
  const refuse = (refusals) => {
    if (refusals.length) throw new Error(`Nothing was read or written:\n${[...new Set(refusals)].map((r) => `- ${r}`).join('\n')}`);
  };
  const untracked = (paths) => openRefusals(statusOf(projectRoot, paths, icase), { who: 'the setup', again: 'run setup again' });
  refuse(boundsRefusals(projectRoot, [LOCK_FILE], bounds).refusals);
  refuse(untracked([LOCK_FILE]));
  const lockFile = at(LOCK_FILE);
  if (!existsSync(lockFile)) throw new Error(`${LOCK_FILE} is missing: plan and apply the kit first.`);
  const lock = readJson(lockFile);
  // The project's own packs, as the plan reads them: no link anywhere in them, on disk or as git
  // stores one.
  refuse(linkRefusals(projectRoot, [LOCAL_PACKS_DIR]));
  refuse([...linkRefusals(projectRoot, entriesUnder(projectRoot, LOCAL_PACKS_DIR)), ...storedLinks(projectRoot, bounds, LOCAL_PACKS_DIR)]);
  const locals = localPacks(projectRoot);
  const inputs = resolveInputs(lock.inputs ?? {}, listPacks(kitRoot), locals);
  const merged = mergeSetups(stackSetups(inputs, listPacks(kitRoot), locals));
  const needs = enforceImports(merged);
  const generated = lock.generated ?? {};
  const kitFile = (name) => `${ENFORCE_DIR}/${name}`;
  const lint = Object.hasOwn(generated, kitFile('eslint.mjs'));
  const format = Object.hasOwn(generated, kitFile('prettier.mjs'));
  const staged = Object.hasOwn(generated, kitFile('lint-staged.mjs'));
  if ((merged.lint.length > 0) !== lint || needs.includes('prettier') !== format || (Object.keys(merged.staged).length > 0) !== staged)
    throw new Error("The kit's files do not match these packs: plan and apply first.");
  // A check the answers waive is the project's own: nothing is read or written for it.
  const waived = (wire) => Object.hasOwn(inputs.waive, wire);
  const starters = [lint && 'eslint-config', format && 'prettier-config', staged && 'lint-staged-config'].filter((wire) => wire && !waived(wire));
  // Every path it reads or writes, each checked before any is read; the ones it reads, only as git
  // tracks them (a file there that git does not track is refused by name, as the plan refuses one).
  const roots = [...new Set([...Object.keys(merged.packageDevDependencies), ...Object.keys(merged.packageScripts)])].filter(Boolean);
  const reads = merged.any
    ? [
        'package.json',
        'pnpm-workspace.yaml',
        ...roots.map((root) => `${root}package.json`),
        ...starters.flatMap((wire) => CONFIGS[wire].files.filter((file) => file !== 'package.json')),
        ...(format && !waived('prettierignore') ? ['.prettierignore'] : []),
        ...(merged.gitignore.length ? ['.gitignore'] : []),
        '.gitattributes',
        ...(merged.dev.length && !waived('launch') ? ['.claude/launch.json'] : []),
      ]
    : [];
  refuse(boundsRefusals(projectRoot, [...reads, ...(merged.any ? ['pnpm-lock.yaml'] : []), ...(merged.any && withUnproven ? [CI_FILE] : [])], bounds).refusals);
  refuse(untracked(reads));

  const written = [];
  const kept = [];
  /** The previews that serve the apps, by their names in `.claude/launch.json`: the check looks for these. */
  const previews = [];
  const notes = [];
  const wires = [];
  // Every file it writes is replaced whole, a new file renamed into its place through a temp folder
  // in git's, as the plan's apply writes (C42): a hard link at the path is never written through.
  // What it would write, by path: written only once it was shown (F2).
  const pending = new Map();
  const replace = (file, text) => {
    const old = existsSync(file) ? readFileSync(file, 'utf8') : null;
    let out = text;
    if (old?.includes('\r\n')) out = out.replace(/\r?\n/g, '\r\n');
    if (old?.startsWith('\uFEFF') && !out.startsWith('\uFEFF')) out = `\uFEFF${out}`;
    pending.set(path.relative(projectRoot, file).replaceAll('\\', '/'), out);
  };
  const writeAll = () => {
    let temp = null;
    try {
      temp = tempFolder(projectRoot);
      mkdirSync(temp, { recursive: true });
    } catch {
      temp = null;
    }
    for (const [rel, text] of pending) {
      // Checked again right before it is written: what was refused never comes to pass.
      const again = boundsRefusals(projectRoot, [rel], bounds).refusals;
      if (again.length) throw new Error(`The setup stopped before ${rel}: ${again[0]} What it wrote before stands, in git's diff.`);
      mkdirSync(path.dirname(at(rel)), { recursive: true });
      replaceFile(at(rel), Buffer.from(text, 'utf8'), temp ?? path.dirname(at(rel)));
    }
  };
  const writeJson = (file, data) => {
    const old = existsSync(file) ? readFileSync(file, 'utf8') : '';
    replace(file, JSON.stringify(data, null, /\n([ \t]+)"/.exec(old)?.[1] ?? 2) + '\n');
  };
  const put = (rel, text) => {
    replace(at(rel), text);
    if (!written.includes(rel)) written.push(rel);
  };
  const keep = (rel) => {
    if (!kept.includes(rel)) kept.push(rel);
  };

  if (merged.any) {
    const pkgFile = at('package.json');
    const created = !existsSync(pkgFile);
    const pkg = created ? { name: path.basename(path.resolve(projectRoot)).toLowerCase().replace(/[^a-z0-9-]+/g, '-'), private: true, type: 'module' } : readJson(pkgFile);
    const pm = managerOf(projectRoot, merged, pkg);
    const workspace = existsSync(at('pnpm-workspace.yaml'));
    const before = JSON.stringify(pkg);
    const catalog = {};

    // The tools at the root, and each pack's own in its folder's package.json; one the root declares at a
    // version of its own is the project's for every package, so none at another is added beside it (F1).
    const said = new Set();
    const local = new Set(inputs.packs.filter((p) => p.local).map((p) => p.id));
    const named = (name, version) => {
      const files = (merged.origins[name] ?? []).map((pack) => (local.has(pack) ? `${LOCAL_PACKS_DIR}/${pack}/setup.json` : `rules/stacks/${pack}/setup.json`));
      return files.length ? `${files.join(' and ')} name${files.length > 1 ? '' : 's'} ${version}` : `the packs' setup names ${version}`;
    };
    const declare = (target, versions, where) => {
      if (waived('dev-dependencies')) return;
      for (const [name, version] of Object.entries(versions)) {
        const has = target.devDependencies?.[name] ?? target.dependencies?.[name];
        // A version the project chose, in this package.json or in any other, or in its catalog, is the
        // project's for every package: none other is added beside it.
        const theirs = (has && has !== 'catalog:' ? [where, has] : null) ?? chosen(name, version);
        const kept = has ?? theirs?.[1];
        if (kept) {
          const whose = has && has !== 'catalog:' ? where : (theirs?.[0] ?? where);
          const at = kept === 'catalog:' ? (theirs?.[1] ?? 'catalog:') : kept;
          if (at !== version && at !== 'catalog:' && !said.has(name)) {
            said.add(name);
            notes.push(`${whose}: ${name} stays at ${at} (${named(name, version)}).`);
          }
          if (has || at !== version) continue;
        }
        target.devDependencies ??= {};
        if (workspace) {
          target.devDependencies[name] = 'catalog:';
          catalog[name] = version;
        } else target.devDependencies[name] = version;
      }
    };
    // Every version the project declares itself: its root's, each package's, its catalog's.
    const catalogHeld = workspace ? catalogOf(readFileSync(at('pnpm-workspace.yaml'), 'utf8')) : {};
    const manifests = [['package.json', pkg]];
    for (const root of new Set([...Object.keys(merged.packageDevDependencies), ...Object.keys(merged.packageScripts)]))
      if (root && existsSync(at(`${root}package.json`))) manifests.push([`${root}package.json`, readJson(at(`${root}package.json`))]);
    const chosen = (name, version) => {
      for (const [file, p] of manifests) {
        const v = p.devDependencies?.[name] ?? p.dependencies?.[name];
        if (!v) continue;
        if (v === 'catalog:') {
          if (catalogHeld[name] && catalogHeld[name] !== version) return ['pnpm-workspace.yaml', catalogHeld[name]];
          continue;
        }
        if (v !== version) return [file, v];
      }
      return null;
    };
    declare(pkg, merged.devDependencies, 'package.json');
    if (merged.packageManager && !pkg.packageManager) pkg.packageManager = merged.packageManager;

    const scripts = (target, wanted, where) => {
      for (const [name, command] of Object.entries(wanted)) {
        target.scripts ??= {};
        if (target.scripts[name] === undefined) target.scripts[name] = command;
        else if (target.scripts[name] !== command && !['check', 'prepare'].includes(name)) notes.push(`${where}: the "${name}" script stays as it is.`);
      }
    };
    let typecheck = false;
    for (const root of new Set([...Object.keys(merged.packageDevDependencies), ...Object.keys(merged.packageScripts)])) {
      if (Object.hasOwn(merged.packageScripts[root] ?? {}, 'typecheck')) typecheck = true;
      if (!root) {
        declare(pkg, merged.packageDevDependencies[root] ?? {}, 'package.json');
        scripts(pkg, merged.packageScripts[root] ?? {}, 'package.json');
        continue;
      }
      const rel = `${root}package.json`;
      if (!existsSync(at(rel))) {
        notes.push(`${rel} does not exist: create the package, then run setup again for its tools and scripts.`);
        continue;
      }
      const sub = readJson(at(rel));
      const was = JSON.stringify(sub);
      declare(sub, merged.packageDevDependencies[root] ?? {}, rel);
      scripts(sub, merged.packageScripts[root] ?? {}, rel);
      if (JSON.stringify(sub) !== was) {
        writeJson(at(rel), sub);
        written.push(rel);
      } else keep(rel);
    }
    const own = {};
    if (starters.includes('eslint-config')) own.lint = 'eslint . --max-warnings 0';
    if (starters.includes('prettier-config')) Object.assign(own, { format: 'prettier --write .', 'format:check': 'prettier --check .' });
    // The gate runs what the project has: a script the setup writes, or one of its own by that name.
    const runs = (name) => Object.hasOwn({ ...pkg.scripts, ...own }, name);
    if (!waived('check-script')) own.check = checkScript(pm, { workspace, typecheck, lint: lint && runs('lint'), format: format && runs('format:check') });
    if (!waived('prepare-script')) {
      own.prepare = PREPARE;
      if (pkg.scripts?.prepare === PREPARE_BEFORE) pkg.scripts.prepare = PREPARE;
    }
    scripts(pkg, own, 'package.json');
    // A gate already there is the project's own: what it does not name, and what it runs that is not there, is said.
    const gate = String(pkg.scripts?.check ?? '');
    for (const name of ['lint', 'format:check']) {
      const named = (script) => new RegExp(`(?<![\\w:./-])${name}(?![\\w:./-])`).test(script);
      if (named(own.check ?? '') && !named(gate)) notes.push(`package.json: the "check" script stays as it is, and does not name "${name}": add it there, unless the gate does its work another way.`);
      if (new RegExp(`\\b(?:pnpm|npm|yarn|bun) (?:run )?${name}(?![\\w:./-])`).test(gate) && !Object.hasOwn(pkg.scripts, name)) notes.push(`package.json: the "check" script runs "${name}", a script this project does not have: take it out, or the gate fails.`);
    }
    if (own.check && !String(pkg.scripts.check).includes('node .harness/check.mjs')) notes.push('package.json: the "check" script must end with `node .harness/check.mjs`, the kit\'s own checks.');
    if (own.prepare && !String(pkg.scripts.prepare).includes('.harness/hooks.mjs install')) notes.push('package.json: the "prepare" script must run `node .harness/hooks.mjs install`, so each clone wires its hooks.');
    else if (own.prepare && pkg.scripts.prepare !== PREPARE) notes.push(`package.json: the "prepare" script stays as it is: where an image installs the packages without the kit's folder, its part of it must go on, as \`${PREPARE}\` does.`);
    wires.push('check-script', 'prepare-script', 'dev-dependencies');
    if (created || JSON.stringify(pkg) !== before) {
      writeJson(pkgFile, pkg);
      written.push('package.json');
    } else keep('package.json');

    if (Object.keys(catalog).length) {
      const file = at('pnpm-workspace.yaml');
      const { text, added } = withCatalog(readFileSync(file, 'utf8'), catalog);
      if (added.length) put('pnpm-workspace.yaml', text);
    }

    // The starter files: each loads the kit's part, then holds the project's own.
    const q = merged.format.singleQuote ? "'" : '"';
    const semi = merged.format.semi === false ? '' : ';';
    const read = (rel) => (rel === 'package.json' ? JSON.stringify(pkg) : existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : null);
    const starter = (wire, lines) => {
      wires.push(wire);
      if (waived(wire)) return;
      // The config the tool reads already, whatever its name: a starter beside it is read by nothing, or silences it.
      const his = configIn(wire, read);
      if (!his) return put(CONFIGS[wire].starter, lines.join('\n') + '\n');
      keep(his.file);
      const problem = configProblem(wire, his);
      if (problem) notes.push(`${problem} Its check fails until then.`);
    };
    if (lint)
      starter('eslint-config', [
        "// The project's ESLint config. The kit's part comes first (.harness/enforce/eslint.mjs, kept",
        "// by the kit's update); the project's own config goes after it.",
        `import { defineConfig } from ${q}eslint/config${q}${semi}`,
        `import harness from ${q}./${ENFORCE_DIR}/eslint.mjs${q}${semi}`,
        '',
        `export default defineConfig([...harness])${semi}`,
      ]);
    if (format)
      starter('prettier-config', [
        "// The project's Prettier config: the kit's options (.harness/enforce/prettier.mjs), then its own.",
        `import harness from ${q}./${ENFORCE_DIR}/prettier.mjs${q}${semi}`,
        '',
        `export default { ...harness }${semi}`,
      ]);
    if (staged)
      starter('lint-staged-config', [
        "// The staged files' commands, run by the pre-commit hook: the kit's, then the project's own.",
        `import harness from ${q}./${ENFORCE_DIR}/lint-staged.mjs${q}${semi}`,
        '',
        `export default { ...harness }${semi}`,
      ]);
    if (format) wires.push('prettierignore');
    if (format && !waived('prettierignore')) {
      const section = [PRETTIERIGNORE_BEGIN, ...KIT_PATHS, 'pnpm-lock.yaml', 'package-lock.json', PRETTIERIGNORE_END, ''].join('\n');
      const old = existsSync(at('.prettierignore')) ? readFileSync(at('.prettierignore'), 'utf8') : '';
      const next = withMarked(old, section, PRETTIERIGNORE_BEGIN, PRETTIERIGNORE_END);
      if (next !== normalize(old)) put('.prettierignore', next);
      else keep('.prettierignore');
    }

    // The stack's tool and language noise, from GitHub's own templates, ahead of the kit's
    // private section so that section's last word stands (`!<env template>`).
    if (merged.gitignore.length) {
      const begin = `# >>> agents-harness: the stack's tool files (${merged.gitignore.join(', ')}, from ${GITIGNORE_SOURCE})`;
      const body = merged.gitignore.map((name) => normalize(readFileSync(path.join(kitRoot, 'mechanism', 'templates', 'gitignore', `${name}.gitignore`), 'utf8')).trim());
      const section = [begin, ...body, STACK_IGNORE_END, ''].join('\n');
      const old = existsSync(at('.gitignore')) ? normalize(readFileSync(at('.gitignore'), 'utf8')) : '';
      const b = old.indexOf('# >>> agents-harness: the stack');
      const e = b >= 0 ? old.indexOf(STACK_IGNORE_END, b) : -1;
      let next;
      if (b >= 0 && e > b) next = old.slice(0, b) + section + old.slice(e + STACK_IGNORE_END.length).replace(/^\n/, '');
      else {
        // The kit's section, found as the plan finds it: by its marker lines, whatever their wording (C44).
        const kitAt = findSection(old, '.gitignore')?.start ?? -1;
        next = kitAt >= 0 ? old.slice(0, kitAt) + section + '\n' + old.slice(kitAt) : withMarked(old, section, begin, STACK_IGNORE_END);
      }
      if (next !== old) put('.gitignore', next);
      else keep('.gitignore');
    }

    // The line endings a checkout takes: Git for Windows as it installs writes CRLF, which a formatter refuses.
    {
      const old = existsSync(at('.gitattributes')) ? readFileSync(at('.gitattributes'), 'utf8') : '';
      const says = normalize(old).split('\n').some((line) => /^\*\s+(.*\s)?[-!]?(text|eol)(=|\s|$)/.test(line.trim()));
      const { status, stdout } = git(['-C', projectRoot, 'ls-files', '--eol', '-z']);
      const crlf = stdout.toString('utf8').split('\0').filter((entry) => /^i\/(crlf|mixed)\s/.test(entry)).map((entry) => entry.slice(entry.indexOf('\t') + 1)).sort();
      if (says || status !== 0) keep('.gitattributes');
      else if (crlf.length) notes.push(`${crlf.length} file(s) are committed with CRLF line endings (${crlf.slice(0, 5).join(', ')}${crlf.length > 5 ? ', …' : ''}), so .gitattributes was left without the line that asks for LF (\`* text=auto eol=lf\`): with it they would change (git add --renormalize . shows how), which is his word.`);
      else {
        // A byte-order mark stays the file's first character: anywhere else it is part of a pattern.
        const [mark, rest] = old.startsWith('\uFEFF') ? ['\uFEFF', old.slice(1)] : ['', old];
        put('.gitattributes', `${mark}${EOL_LINES.join('\n')}\n${rest ? `\n${rest}` : ''}`);
      }
    }

    // The dev servers, for the Claude desktop app's preview, on the ports the settings fix.
    if (merged.dev.length) wires.push('launch');
    if (merged.dev.length && !waived('launch')) {
      const file = '.claude/launch.json';
      const old = existsSync(at(file)) ? readFileSync(at(file), 'utf8') : null;
      const data = old === null ? { version: '0.0.1', configurations: [] } : readJson(at(file));
      data.configurations ??= [];
      const added = [];
      for (const { app, root, script } of merged.dev) {
        const port = inputs.settings.ports[app];
        if (!port) {
          notes.push(`No port is set for ${app}: add it to the settings (ports), run init, then setup again.`);
          continue;
        }
        // A preview of the project's own on that port serves it already, whatever its name.
        const theirs = data.configurations.find((c) => c?.name === app) ?? data.configurations.find((c) => c?.port === port);
        if (theirs) {
          previews.push(theirs.name);
          if (theirs.name !== app) notes.push(`.claude/launch.json: the project's preview "${theirs.name}" serves ${app} on port ${port}, so none is added.`);
          continue;
        }
        previews.push(app);
        const args = root ? (pm === 'npm' ? ['--prefix', root.replace(/\/$/, ''), 'run', script] : ['--dir', root.replace(/\/$/, ''), 'run', script]) : ['run', script];
        added.push({ name: app, runtimeExecutable: pm, runtimeArgs: args, port });
      }
      if (added.length) {
        if (old !== null && topKey(old, 'configurations') >= 0) put(file, withConfigurations(old, added));
        else {
          writeJson(at(file), { ...data, configurations: [...data.configurations, ...added] });
          written.push(file);
        }
      }
      else keep(file);
    }

    // Previews waived: the check asks for them by the kit's names once the waiver is gone.
    if (waived('launch')) previews.push(...merged.dev.filter(({ app }) => inputs.settings.ports[app]).map(({ app }) => app));

    // The CI starter ships disabled until it was proven on GitHub (mechanism/proofs.md).
    if (withUnproven) {
      if (existsSync(at(CI_FILE))) keep(CI_FILE);
      else put(CI_FILE, ciWorkflow(pm, inputs.settings.branches ?? { working: null, release: [] }));
    }
  }

  // Shown first, and written only with the id of what was shown (F2).
  const replaced = (rel) => (existsSync(at(rel)) ? createHash('sha256').update(readFileSync(at(rel))).digest('hex') : null);
  const writes = [...pending].sort(([a], [b]) => (a < b ? -1 : 1)).map(([rel, text]) => [rel, text, replaced(rel)]);
  const shownId = createHash('sha256').update(JSON.stringify({ project: projectRoot, writes, withUnproven })).digest('hex').slice(0, 16);
  const waivedNote = (held) => {
    const left = WIRES.filter((wire) => held.includes(wire) && waived(wire));
    if (left.length) notes.push(`Waived in the answers, so left to the project: ${left.join(', ')}.`);
  };
  if (id !== undefined && id !== shownId) {
    if (id !== null) throw new Error(`The project or the kit changed since setup ${id} was shown: run setup again, show what it would write now, and apply that.`);
    waivedNote([...wires, 'hooks']);
    notes.push("Then it wires this clone's git hooks, and records what the checks hold in .harness/lock.json.");
    const changes = [...pending].map(([rel, text]) => ({ path: rel, before: existsSync(at(rel)) ? readFileSync(at(rel)) : null, after: Buffer.from(text, 'utf8') }));
    return { written: [], kept, notes, wires: [...new Set([...wires, 'hooks'])], hooks: [], id: shownId, diff: unifiedDiff(changes) };
  }
  writeAll();

  // The hooks, for every project in git: the promotion guard, and the gate before a push.
  const hooks = installHooks(projectRoot);
  notes.push(...hooks.notes);
  if (hooks.written.length || !hooks.notes.some((n) => n.startsWith('Not a git checkout'))) wires.push('hooks');
  waivedNote(wires);

  lock.setup = {
    at: now.toISOString().slice(0, 10),
    wires: [...new Set(wires)],
    needs,
    apps: previews,
  };
  // Through the plan's own writer, so the next plan reads the lock unchanged (C26); checked again
  // right before it is written.
  const again = boundsRefusals(projectRoot, [LOCK_FILE], bounds).refusals;
  if (again.length) throw new Error(`The setup stopped before ${LOCK_FILE}: ${again[0]} What it wrote before stands, in git's diff.`);
  writeLock(projectRoot, lock);
  return { written, kept, notes, wires: lock.setup.wires, hooks: hooks.written, id: shownId };
}

/**
 * `.claude/launch.json` with these configurations added to its list, the rest of its text as it was: each
 * added in the form Prettier gives JSON (a key a line, a short list on one), at the indent of the list's own.
 */
/** Where a key of a JSON object's top level begins (its opening quote), or -1: none inside a nested one. */
export function topKey(text, name) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let end = i + 1;
      while (end < text.length && text[end] !== '"') end += text[end] === '\\' ? 2 : 1;
      if (depth === 1 && text.slice(i + 1, end) === name && /^\s*:/.test(text.slice(end + 1))) return i;
      i = end;
    } else if (c === '{' || c === '[') depth++;
    else if (c === '}' || c === ']') depth--;
  }
  return -1;
}

export function withConfigurations(text, added) {
  const key = topKey(text, 'configurations');
  const open = key < 0 ? -1 : text.indexOf('[', key);
  if (open < 0 || text.slice(key, open).replace(/^"configurations"\s*:\s*/, '') !== '') throw new Error('.claude/launch.json holds its "configurations" in a form the setup does not read: add the previews by hand.');
  // The list's end, past the strings and the brackets inside it.
  let depth = 0;
  let close = -1;
  for (let i = open, quoted = false; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '\\') i++;
      else if (c === '"') quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && --depth === 0) {
      close = i;
      break;
    }
  }
  if (close < 0) throw new Error('.claude/launch.json could not be read: add the previews by hand.');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const listIndent = /\n([ \t]*)[^\n]*"configurations"/.exec(text)?.[1] ?? '  ';
  const unit = /\n([ \t]+)\S/.exec(text)?.[1] ?? '  ';
  const item = listIndent + unit;
  const value = (v) => (Array.isArray(v) ? `[${v.map((x) => JSON.stringify(x)).join(', ')}]` : JSON.stringify(v));
  const entry = (c) => [`${item}{`, Object.entries(c).map(([k, v]) => `${item}${unit}${JSON.stringify(k)}: ${value(v)}`).join(`,${eol}`), `${item}}`].join(eol);
  const inside = text.slice(open + 1, close);
  const before = inside.replace(/\s+$/, '');
  const body = added.map(entry).join(`,${eol}`);
  return `${text.slice(0, open + 1)}${before}${before.trim() ? ',' : ''}${eol}${body}${eol}${listIndent}${text.slice(close)}`;
}
