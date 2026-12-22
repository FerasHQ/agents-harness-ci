/**
 * The machine as the kit's tests see it: git with a configuration of the tests' own (no global or
 * system setting of the machine, such as a `core.autocrlf` Git for Windows sets, changes what a test
 * measures), and npm with a cache and app folders in a temporary folder (a hook a test runs may call
 * npm, which writes its logs there). Imported first by every test file that runs git or npm, through
 * `composed.mjs` or by itself; the composer's own tests do the same in place. Nothing is read from
 * the machine's own settings, and nothing is written outside the temporary folder.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const base = mkdtempSync(path.join(os.tmpdir(), 'harness-test-machine-'));
const gitconfig = path.join(base, 'gitconfig');
writeFileSync(gitconfig, '[user]\n\tname = kit test\n\temail = test@example.invalid\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n[core]\n\tautocrlf = false\n');
for (const name of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_COMMON_DIR', 'GIT_CEILING_DIRECTORIES']) delete process.env[name];
// A push a test makes is no agent's, whoever runs the tests (the kit's pre-push hook asks the environment).
for (const name of Object.keys(process.env)) if (/^(CLAUDECODE$|CODEX_SANDBOX|CODEX_THREAD_ID)/.test(name)) delete process.env[name];
for (const folder of ['npm-cache', 'local', 'roaming']) mkdirSync(path.join(base, folder));
Object.assign(process.env, {
  GIT_CONFIG_GLOBAL: gitconfig,
  GIT_CONFIG_NOSYSTEM: '1',
  npm_config_cache: path.join(base, 'npm-cache'),
  LOCALAPPDATA: path.join(base, 'local'),
  APPDATA: path.join(base, 'roaming'),
});
process.on('exit', () => rmSync(base, { recursive: true, force: true }));
