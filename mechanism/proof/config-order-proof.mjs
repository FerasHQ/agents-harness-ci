#!/usr/bin/env node
/**
 * The proof of the list the setup, the project's check and the pre-commit hook share (`CONFIGS` in
 * `project/check.mjs`): which config ESLint, Prettier and lint-staged really take where a folder holds
 * every form, at the versions the packs pin. Each tool is installed in a scratch project beside all of
 * its forms, asked which one it takes, and asked again with that one gone, to the last. And what the
 * check accepts of a form that is no code: Prettier loading the module its config names. Needs the
 * network, pnpm and git.
 *
 *   npm run proof:config-order   run it; exit 1 when the tools and the list differ
 *
 * Each run is recorded in mechanism/proofs.md with its date, versions and machine.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CONFIGS } from '../project/check.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const STACKS = path.join(KIT, 'rules', 'stacks');
const pins = {};
let packageManager = null;
for (const id of readdirSync(STACKS)) {
  const file = path.join(STACKS, id, 'setup.json');
  if (!existsSync(file)) continue;
  const setup = JSON.parse(readFileSync(file, 'utf8'));
  packageManager ??= setup.packageManager ?? null;
  for (const name of ['eslint', 'prettier', 'lint-staged']) if (setup.devDependencies?.[name]) pins[name] = setup.devDependencies[name];
}

const root = mkdtempSync(path.join(os.tmpdir(), 'harness-config-order-'));
const at = (rel) => path.join(root, ...rel.split('/'));
const put = (rel, text) => {
  mkdirSync(path.dirname(at(rel)), { recursive: true });
  writeFileSync(at(rel), text);
};
const sh = (command) => {
  const r = spawnSync(command, { cwd: root, shell: true, encoding: 'utf8' });
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};
const git = (...args) => execFileSync('git', ['-c', 'user.name=proof', '-c', 'user.email=proof@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: root, stdio: 'ignore' });
let failed = 0;
const expect = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}${!ok && detail ? `\n${detail}` : ''}`);
};

const base = { name: 'order', private: true, type: 'module', ...(packageManager ? { packageManager } : {}) };
/** One of a tool's files holding this config, in the file's own form; a package file holds it under the tool's key. */
const write = (file, key, config) => {
  const json = JSON.stringify(config);
  if (file === 'package.json') put(file, JSON.stringify({ ...declared, [key]: config }));
  else if (/^package\.ya?ml$/.test(file)) put(file, `${key}: ${json}\n`);
  else if (/\.(cjs|cts)$/.test(file)) put(file, `module.exports = ${json};\n`);
  else if (/\.(js|mjs|ts|mts)$/.test(file)) put(file, `export default ${json};\n`);
  else if (file.endsWith('.toml')) put(file, 'semi = true\n');
  else put(file, `${json}\n`);
};
const remove = (file) => (file === 'package.json' ? put(file, JSON.stringify(declared)) : rmSync(at(file)));
/** What the tool takes with every form there, then with that one gone, and so on. */
async function taken(files, key, config, ask) {
  for (const file of files) write(file, key, config(file));
  const left = new Set(files);
  const order = [];
  while (left.size) {
    const file = await ask();
    if (!left.has(file)) {
      order.push(`(${file})`);
      break;
    }
    order.push(file);
    left.delete(file);
    remove(file);
  }
  for (const file of left) remove(file);
  return order;
}
const same = (tool, wire, order) => expect(`${tool} takes its configs in the kit's order`, JSON.stringify(order) === JSON.stringify(CONFIGS[wire].files), `the tool: ${order.join(' ')}\nthe kit:  ${CONFIGS[wire].files.join(' ')}`);

let declared = base;
try {
  put('package.json', JSON.stringify(base));
  put('.gitignore', 'node_modules/\n');
  git('init', '-q', '-b', 'dev');
  const installed = sh(`pnpm add -D ${Object.entries(pins).map(([name, version]) => `${name}@${version}`).join(' ')} yaml`);
  if (installed.status !== 0) throw new Error(installed.out);
  declared = JSON.parse(readFileSync(at('package.json'), 'utf8'));
  git('add', '-A');
  git('commit', '-q', '-m', 'base');

  const { ESLint } = createRequire(at('x.js'))('eslint');
  const named = (file) => (file ? path.basename(file) : 'none');
  same('ESLint', 'eslint-config', await taken(CONFIGS['eslint-config'].files, null, () => [], async () => named(await new ESLint({ cwd: root }).findConfigFile(at('a.js')))));

  const prettier = await import(pathToFileURL(at('node_modules/prettier/index.mjs')).href);
  const reads = async () => {
    await prettier.clearConfigCache();
    return named(await prettier.resolveConfigFile(at('a.js')));
  };
  same('Prettier', 'prettier-config', await taken(CONFIGS['prettier-config'].files, 'prettier', () => ({ semi: true }), reads));

  // lint-staged names no file: each config runs a command that writes the config's own name.
  put('node_modules/.ran/ran.mjs', "import { writeFileSync } from 'node:fs';\nwriteFileSync('node_modules/.ran/out', process.argv[2]);\n");
  let turn = 0;
  same(
    'lint-staged',
    'lint-staged-config',
    await taken(CONFIGS['lint-staged-config'].files, 'lint-staged', (file) => ({ '*.txt': `node node_modules/.ran/ran.mjs ${file}` }), () => {
      put('node_modules/.ran/out', 'none');
      put('a.txt', String(++turn));
      git('add', '-A');
      sh('pnpm exec lint-staged --allow-empty');
      return readFileSync(at('node_modules/.ran/out'), 'utf8');
    }),
  );

  // The one form that is no code and still loads the kit's part: Prettier's config as the module's name alone.
  const { kit } = CONFIGS['prettier-config'];
  put(kit, 'export default { semi: false };\n');
  const name = `./${kit}`;
  for (const [file, text] of [
    ['.prettierrc.json', `${JSON.stringify(name)}\n`],
    ['.prettierrc.yaml', `# the kit's\n'${name}' # shared\n`],
    ['package.yaml', `name: order\nprettier:\n# the kit's\n  ${name}\n`],
    ['package.json', JSON.stringify({ ...declared, prettier: name })],
  ]) {
    put(file, text);
    await prettier.clearConfigCache();
    const options = await prettier.resolveConfig(at('a.js'));
    expect(`Prettier loads the module that ${file} names`, options?.semi === false, JSON.stringify(options));
    remove(file);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
console.log(`${failed ? `${failed} not as they should be` : 'all as they should be'}; ${Object.entries(pins).map(([name, version]) => `${name} ${version}`).join(', ')}; ${process.version}; ${os.type()} ${os.release()}.`);
process.exit(failed ? 1 : 0);
