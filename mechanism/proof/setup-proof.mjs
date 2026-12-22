#!/usr/bin/env node
/**
 * The end-to-end proof of the packs' setup, on a scratch pnpm monorepo with a Vite client and a
 * Node server: prepared through the kit's own commands, its tools installed for real from the
 * registry, its gate passing clean and failing on each planted fault, its hooks refusing a bad
 * commit and the pushes the Branches setting forbids, its Git LFS objects uploaded through the
 * kit's pre-push, and the same beside the hooks of Husky and of lefthook. Needs the network, pnpm, git and git-lfs.
 *
 *   npm run proof:setup             run it; exit 1 when any step is not what it should be
 *   npm run proof:setup -- --keep   keep the scratch folder and print where it is
 *
 * Each run is recorded in mechanism/proofs.md with its date, versions and machine.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = path.join(KIT, 'mechanism', 'bin', 'harness.mjs');
const keep = process.argv.includes('--keep');
const base = mkdtempSync(path.join(os.tmpdir(), 'harness-setup-proof-'));
const root = path.join(base, 'arena');
const origin = path.join(base, 'origin.git');
// The proof's pushes are a person's, as on CI, whoever runs it: an agent's shell names itself, and the hook holds an
// agent's pushes to the project's levels too (its own tests prove that part, `test/guard.test.mjs`).
const person = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(CLAUDECODE$|CODEX_)/.test(k)));
const env = { ...person, CI: '', GIT_AUTHOR_NAME: 'proof', GIT_AUTHOR_EMAIL: 'proof@example.test', GIT_COMMITTER_NAME: 'proof', GIT_COMMITTER_EMAIL: 'proof@example.test' };
const results = [];
let failed = 0;

const put = (rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
};
const sh = (command, cwd = root) => {
  const r = spawnSync(command, { cwd, env, shell: true, encoding: 'utf8' });
  return { status: r.status ?? 1, out: `${r.stdout ?? ''}${r.stderr ?? ''}` };
};
const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const expect = (name, ok, detail = '') => {
  results.push({ name, ok, detail });
  if (!ok) failed++;
  console.log(`${ok ? 'ok    ' : 'FAILED'} ${name}${!ok && detail ? `\n${detail.split('\n').slice(-25).join('\n')}` : ''}`);
};
/** Runs the gate with one file changed, expects it to fail naming `pattern`, then puts it back. */
const planted = (name, rel, text, pattern) => {
  const file = path.join(root, rel);
  const before = readFileSync(file, 'utf8');
  writeFileSync(file, text);
  const r = sh('pnpm run check');
  writeFileSync(file, before);
  expect(`planted: ${name}`, r.status !== 0 && pattern.test(r.out), r.out);
};

try {
  mkdirSync(root);
  git('init', '-q', '-b', 'dev');
  // As Git for Windows installs, on every system: a checkout takes CRLF unless the project says otherwise, as the setup has it say.
  git('config', 'core.autocrlf', 'true');
  execFileSync('git', ['init', '-q', '--bare', origin]);
  git('remote', 'add', 'origin', origin);
  // Git LFS first, as a repository that keeps art in it: its own pre-push is then the kit's to replace.
  git('lfs', 'install', '--local');
  git('lfs', 'track', '*.blend');
  writeFileSync(path.join(root, 'model.blend'), Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256)));

  // A small workspace, written the way the packs ask.
  put('package.json', JSON.stringify({ name: 'arena', private: true, type: 'module' }, null, 2) + '\n');
  put('pnpm-workspace.yaml', 'packages:\n  - apps/*\n');
  const tsconfig = (types) =>
    JSON.stringify(
      {
        compilerOptions: {
          strict: true,
          noUncheckedIndexedAccess: true,
          exactOptionalPropertyTypes: true,
          verbatimModuleSyntax: true,
          isolatedModules: true,
          erasableSyntaxOnly: true,
          noEmit: true,
          allowImportingTsExtensions: true,
          module: 'preserve',
          moduleResolution: 'bundler',
          target: 'es2023',
          lib: ['es2023', ...(types.length ? [] : ['dom'])],
          types,
          skipLibCheck: true,
        },
        include: ['src'],
      },
      null,
      2,
    ) + '\n';
  put('apps/client/package.json', JSON.stringify({ name: '@arena/client', private: true, type: 'module' }, null, 2) + '\n');
  put('apps/client/tsconfig.json', tsconfig([]));
  put('apps/client/src/config/env.ts', 'export const env = Object.freeze({ mode: String(import.meta.env.MODE) });\n');
  put('apps/client/src/vite-env.d.ts', 'interface ImportMeta {\n  readonly env: Record<string, string | undefined>;\n}\n');
  put('apps/client/src/main.ts', 'import { env } from "./config/env.ts";\n\nexport const mode: string = env.mode;\n');
  // A test of the project's own that makes a repository, as a test of git hooks does.
  put('apps/server/package.json', JSON.stringify({ name: '@arena/server', private: true, type: 'module', scripts: { test: 'node --test' } }, null, 2) + '\n');
  put(
    'apps/server/test/repository.test.mjs',
    [
      'import { execFileSync } from "node:child_process";',
      'import { mkdtempSync, rmSync, writeFileSync } from "node:fs";',
      'import os from "node:os";',
      'import path from "node:path";',
      'import { test } from "node:test";',
      '',
      'test("a repository of its own", () => {',
      '  const dir = mkdtempSync(path.join(os.tmpdir(), "arena-test-"));',
      '  const git = (...args) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });',
      '  git("init", "-q");',
      '  git("config", "user.name", "a test of theirs");',
      '  writeFileSync(path.join(dir, "theirs.txt"), "theirs");',
      '  git("add", "-A");',
      '  git("commit", "-q", "-m", "theirs");',
      '  rmSync(dir, { recursive: true, force: true });',
      '});',
      '',
    ].join('\n'),
  );
  put('apps/server/tsconfig.json', tsconfig(['node']));
  put('apps/server/src/config/env.ts', 'export const env = Object.freeze({ port: Number(process.env.PORT ?? 8787) });\n');
  put('apps/server/src/app.ts', 'import { env } from "./config/env.ts";\n\nexport const port: number = env.port;\n');

  const answers = {
    settings: { replies: { language: 'message', arabic: true }, ports: { client: 5173, server: 8787 } },
    packs: [
      { id: 'pnpm-monorepo' },
      { id: 'vite-ts', roots: ['apps/client/'] },
      { id: 'node-server', roots: ['apps/server/'] },
      { id: 'realtime-game', roots: ['apps/client/', 'apps/server/'] },
    ],
    stack: '.context/rounds/stack-decision.md',
  };
  // The packs come after the record of how the stack was chosen (mechanism/prepare.md, step 4).
  put(answers.stack, '# The stack\n\n## Needs\n\n- A real-time game in the browser.\n\n## Options\n\n### A Vite client with a Node server\n\nIts strengths, costs and sources.\n\n### A hosted real-time service\n\nIts strengths, costs and sources.\n\n## Choice\n\nThe Vite client with a Node server.\n');
  put('.harness-answers.json', JSON.stringify(answers));
  const cli = (args) => sh(`node "${CLI}" ${args}`);
  // The plan, then exactly that plan applied, from the kit's working tree (its own proofs).
  const from = '--answers .harness-answers.json --allow-dirty';
  let r = cli(`plan . ${from}`);
  const id = /^plan ([0-9a-f]{16}):/m.exec(r.out)?.[1];
  expect('plan', r.status === 0 && Boolean(id), r.out);
  r = cli(`apply . ${id ?? 'none'} ${from}`);
  rmSync(path.join(root, '.harness-answers.json'));
  expect('apply', r.status === 0, r.out);
  // The project committed after the apply, as prepare has it: the setup reads only what git tracks.
  git('add', '-A');
  git('commit', '-q', '--no-verify', '-m', 'chore: the kit');
  // Shown first, then written with the id of what was shown.
  r = cli('setup .');
  const shown = /^setup ([0-9a-f]{16}): nothing was written/m.exec(r.out)?.[1];
  expect('setup shows what it would write, and writes nothing', r.status === 0 && Boolean(shown), r.out);
  r = cli(`setup . ${shown ?? 'none'}`);
  expect('setup', r.status === 0, r.out);
  console.log(r.out);

  r = sh('pnpm install');
  expect('pnpm install (the prepare script wires the hooks)', r.status === 0 && /hooks wired/.test(r.out), r.out);
  expect('node_modules is ignored (GitHub\x27s Node template)', sh('git check-ignore -q node_modules/').status === 0);
  r = sh('pnpm run format');
  expect('the files formatted once, as the agent does after writing them', r.status === 0, r.out);
  r = sh('pnpm run check');
  expect('the gate passes on the clean workspace', r.status === 0, r.out);

  planted('import.meta.env outside the client env module', 'apps/client/src/main.ts', 'export const mode = String(import.meta.env.MODE);\n', /import\.meta\.env is read only in apps\/client\/src\/config\/env\.ts/);
  planted('process.env outside the server env module', 'apps/server/src/app.ts', 'export const port = Number(process.env.PORT);\n', /process\.env is read only in apps\/server\/src\/config\/env\.ts/);
  planted('a console call', 'apps/server/src/app.ts', 'import { env } from "./config/env.ts";\n\nconsole.log(env.port);\n', /no-console/);
  planted('a type error', 'apps/client/src/main.ts', 'import { env } from "./config/env.ts";\n\nexport const mode: number = env.mode;\n', /TS2322|not assignable/);
  planted('a file Prettier would change', 'apps/server/src/app.ts', "import { env } from './config/env.ts'\nexport const port : number = env.port\n", /prettier|Code style issues/i);
  planted("a hand edit of the kit's enforcer", '.harness/enforce/eslint.mjs', readFileSync(path.join(root, '.harness/enforce/eslint.mjs'), 'utf8') + '\n// edited\n', /edited by hand/);

  // The hooks: the first commit, a refused commit, then the pushes.
  git('add', '-A');
  r = sh('git commit -q -m "chore: the workspace"');
  expect('the first commit passes the pre-commit hook', r.status === 0, r.out);
  put('apps/client/src/bad.ts', 'export const x: string = String(import.meta.env.MODE);\n');
  git('add', 'apps/client/src/bad.ts');
  r = sh('git commit -q -m "feat: bad"');
  expect('the pre-commit hook refuses a staged file the lint refuses', r.status !== 0 && /import\.meta\.env is read only/.test(r.out), r.out);
  git('reset', '-q', 'HEAD', 'apps/client/src/bad.ts');
  rmSync(path.join(root, 'apps/client/src/bad.ts'));

  r = sh('git push -q origin dev');
  expect('a push of the working line runs the gate and passes', r.status === 0, r.out);
  const oid = createHash('sha256').update(readFileSync(path.join(root, 'model.blend'))).digest('hex');
  expect("the push uploaded the LFS object through the kit's pre-push", existsSync(path.join(origin, 'lfs', 'objects', oid.slice(0, 2), oid.slice(2, 4), oid)));
  expect("Git LFS's own pre-push was replaced by the kit's", /agents-harness: runs the kit/.test(readFileSync(path.join(root, '.git', 'hooks', 'pre-push'), 'utf8')));
  // The same from a linked worktree, and by the commits that name no index of their own: lint-staged
  // still judges what is committed, the gate runs whole, and the main repository stays as it was.
  const tree = path.join(base, 'tree');
  git('worktree', 'add', '-q', '-b', 'task/tree', tree);
  r = sh('pnpm install --prefer-offline', tree);
  expect('pnpm install in a linked worktree', r.status === 0, r.out);
  const settings = () => readFileSync(path.join(root, '.git', 'config'), 'utf8');
  const asItWas = settings();
  const main = 'apps/client/src/main.ts';
  const good = readFileSync(path.join(root, main), 'utf8');
  for (const [where, at] of [['the main tree', root], ['a worktree', tree]])
    for (const [how, command] of [['-a', 'git commit -q -a -m "feat: bad"'], ['a path', `git commit -q -m "feat: bad" ${main}`]]) {
      writeFileSync(path.join(at, main), 'export const mode: string = String(import.meta.env.MODE);\n');
      r = sh(command, at);
      expect(`the pre-commit hook refuses it committed by ${how}, in ${where}`, r.status !== 0 && /import\.meta\.env is read only/.test(r.out), r.out);
      execFileSync('git', ['checkout', '-q', 'HEAD', '--', main], { cwd: at, env });
    }
  writeFileSync(path.join(tree, main), `${good}\nexport const tree = true;\n`);
  r = sh('git commit -q -a -m "feat: from a worktree"', tree);
  expect('a sound commit from a worktree passes', r.status === 0, r.out);
  r = sh('git push -q origin task/tree', tree);
  expect('a push from a worktree runs the gate, a test that makes a repository in it, and passes', r.status === 0, r.out);
  expect("the main repository's settings are as they were, and git works there", settings() === asItWas && sh('git status --porcelain').status === 0, settings());

  // Work not committed beside a sound commit: the commit is judged apart, its packages installed there.
  writeFileSync(path.join(root, main), `${good}\nexport const second = true;\n`);
  r = sh('git commit -q -a -m "feat: second"');
  expect('a second commit passes', r.status === 0, r.out);
  writeFileSync(path.join(root, main), 'half done, and no TypeScript\n');
  const began = Date.now();
  r = sh('git push origin dev');
  expect(`a push beside work not committed is judged apart and passes (${Math.round((Date.now() - began) / 1000)} s)`, r.status === 0 && /is judged apart, in a worktree of its own: files in this folder hold changes that are not committed/.test(r.out), r.out);
  expect('the work is as it lay, and nothing of the worktree stays', readFileSync(path.join(root, main), 'utf8') === 'half done, and no TypeScript\n' && !existsSync(`${root}.worktrees`) && sh('git worktree list').out.trim().split('\n').length === 2);
  git('checkout', '-q', '--', main);
  r = sh('git push origin dev:main');
  expect('the promotion dev -> main passes (a fast-forward of a commit on dev), and is not judged again', r.status === 0 && /passed before, so it is not judged again/.test(r.out), r.out);
  git('commit', '-q', '--allow-empty', '--no-verify', '-m', 'chore: only on a side line');
  git('branch', '-q', 'side');
  git('reset', '-q', '--hard', 'HEAD~1');
  r = sh('git push -q origin side:main');
  expect('a push to main of a commit not on dev is refused', r.status !== 0 && /only moves to a commit already on dev/.test(r.out), r.out);
  git('commit', '-q', '--amend', '--allow-empty', '--no-verify', '-m', 'chore: the workspace, rewritten');
  r = sh('git push -q --force origin dev');
  expect('a forced push that drops commits from dev is refused', r.status !== 0 && /only moves forward/.test(r.out), r.out);
  r = sh('git push -q origin :main');
  expect('deleting main is refused', r.status !== 0 && /never deleted/.test(r.out), r.out);

  // Beside another's hooks, with the real managers: each installed as its own pages say, its hooks run with the kit's.
  git('reset', '-q', '--hard', 'origin/dev');
  const log = path.join(base, 'theirs.log');
  const mark = (word) => `node -e "require('fs').appendFileSync('${log.replaceAll('\\', '/')}', '${word} ')"`;
  const theirs = () => {
    const said = existsSync(log) ? readFileSync(log, 'utf8').trim() : '';
    rmSync(log, { force: true });
    return said;
  };
  const lintedOnce = (out) => out.split('Running tasks for staged files').length === 2;
  const pkg = () => JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  let turn = 0;
  const beside = (manager) => {
    r = sh('pnpm run format');
    r = sh('git add -A && git commit -m "chore: their hooks"');
    expect(`${manager}: a commit runs their hook, and lint-staged once`, r.status === 0 && theirs() === 'commit' && lintedOnce(r.out), r.out);
    put('apps/client/src/bad.ts', 'export const x: string = String(import.meta.env.MODE);\n');
    git('add', 'apps/client/src/bad.ts');
    r = sh('git commit -m "feat: bad"');
    expect(`${manager}: a staged file the lint refuses is refused`, r.status !== 0 && /import\.meta\.env is read only/.test(r.out), r.out);
    git('rm', '-q', '-f', 'apps/client/src/bad.ts');
    theirs();
    r = sh('git push origin dev');
    expect(`${manager}: a push runs their hook and the kit's gate, and passes`, r.status === 0 && theirs() === 'push' && /agents-harness check passed|pnpm run typecheck|run typecheck/.test(r.out), r.out);
    writeFileSync(path.join(root, 'apps/server/src/app.ts'), `export const port: number = "no number ${++turn}";\n`);
    git('commit', '-q', '-a', '--no-verify', '-m', 'feat: broken');
    r = sh('git push origin dev');
    expect(`${manager}: a push the gate refuses does not go out`, r.status !== 0 && /TS2322|not assignable/.test(r.out), r.out);
    git('reset', '-q', '--hard', 'HEAD~1');
    theirs();
  };

  // Husky 9: `husky` sets core.hooksPath, the project's lines in .husky/.
  r = sh('pnpm add -w -D husky@9');
  put('.husky/pre-commit', `pnpm exec lint-staged\n${mark('commit')}\n`);
  put('.husky/pre-push', `${mark('push')}\n`);
  writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ ...pkg(), scripts: { ...pkg().scripts, prepare: 'husky && node .harness/hooks.mjs install || exit 0' } }, null, 2)}\n`);
  // Run by its name, as after any change of it: pnpm runs none where nothing is left to install.
  r = sh('pnpm run prepare');
  expect('Husky: its "prepare" wires both, its own left as it is', r.status === 0 && sh('git config --get core.hooksPath').out.trim() === '.husky/_' && /agents-harness-pre-push/.test(sh('git hook list pre-push').out), r.out);
  beside(`Husky ${JSON.parse(readFileSync(path.join(root, 'node_modules/husky/package.json'), 'utf8')).version}`);

  // lefthook: its own files in git's hooks folder, the kit's set aside by it, then beside.
  git('config', '--unset', 'core.hooksPath');
  sh('pnpm remove -w husky');
  rmSync(path.join(root, '.husky'), { recursive: true, force: true });
  r = sh('pnpm add -w -D lefthook@2');
  const run = (command) => command.replaceAll("'", "''");
  put('lefthook.yml', `pre-commit:\n  piped: true\n  commands:\n    1_staged:\n      run: pnpm exec lint-staged\n    2_mark:\n      run: '${run(mark('commit'))}'\npre-push:\n  commands:\n    mark:\n      run: '${run(mark('push'))}'\n`);
  writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ ...pkg(), scripts: { ...pkg().scripts, prepare: 'lefthook install && node .harness/hooks.mjs install || exit 0' } }, null, 2)}\n`);
  r = sh('pnpm run prepare');
  expect('lefthook: its "prepare" wires both, its own left as it is', r.status === 0 && /lefthook/.test(readFileSync(path.join(root, '.git', 'hooks', 'pre-push'), 'utf8')) && /agents-harness-pre-push/.test(sh('git hook list pre-push').out), r.out);
  beside(`lefthook ${JSON.parse(readFileSync(path.join(root, 'node_modules/lefthook/package.json'), 'utf8')).version}`);
} catch (error) {
  expect('the proof ran to its end', false, error.stack ?? String(error));
} finally {
  const versions = sh('pnpm --version && git --version && node --version', root).out.replace(/\s+/g, ' ').trim();
  console.log(`\n${results.filter((x) => x.ok).length} of ${results.length} as they should be; ${versions}; ${os.type()} ${os.release()}.`);
  if (keep) console.log(`Kept: ${base}`);
  else rmSync(base, { recursive: true, force: true });
  process.exit(failed ? 1 : 0);
}
