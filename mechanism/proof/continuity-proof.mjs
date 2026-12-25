#!/usr/bin/env node
/**
 * The live proof of continuity on Claude Code (`mechanism/situations.md`, R1, R2 and R4), in a scratch project the kit
 * composed, read from what Claude Code reports as a session starts, before any model turn:
 *
 *   memory off     with the composed settings, no memory folder is reported (auto memory off)
 *   control        the same project without `autoMemoryEnabled`: a memory folder is reported (the key is what does it)
 *   start note     the project's SessionStart hook answers with the handover's line
 *   subfolder      a session started in a subfolder runs none of the project's hooks (F5): a written limit, measured
 *
 *   npm run proof:continuity                 model haiku (a turn is made only when Claude Code is signed in)
 *   npm run proof:continuity -- --keep       keep the scratch project
 *
 * Each run is recorded in mechanism/proofs.md with its date, versions and machine.
 */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const keep = process.argv.includes('--keep');
const root = mkdtempSync(path.join(os.tmpdir(), 'harness-continuity-proof-'));
const results = [];
const step = (name, passed, seen = '') => {
  results.push({ name, passed });
  console.log(`${passed ? 'ok    ' : 'FAILED'} ${name}${passed || !seen ? '' : `\n       ${String(seen).slice(0, 900)}`}`);
};
/** His own terminal: an environment no agent's shell marks. */
const own = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'CLAUDECODE' && !/^(CODEX_(SANDBOX|THREAD_ID)|CLAUDE_CODE_)/.test(key)));
const SETTINGS = path.join(root, '.claude', 'settings.json');

/** What Claude Code reports as a session starts in `cwd`: its start event, and the hook events. */
function start(cwd) {
  const r = spawnSync('claude', ['-p', '--model', 'haiku', '--setting-sources', 'project,local', '--output-format', 'stream-json', '--verbose', '--include-hook-events'], {
    cwd,
    encoding: 'utf8',
    input: 'Say only: ok',
    timeout: 180000,
    env: own,
    shell: process.platform === 'win32',
  });
  const events = (r.stdout ?? '').split('\n').filter((line) => line.startsWith('{')).map((line) => {
    try {
      return JSON.parse(line);
    } catch {
      return {};
    }
  });
  return { init: events.find((e) => e.subtype === 'init'), hooks: events.filter((e) => e.hook_name), stderr: r.stderr ?? '' };
}

try {
  const { compose } = await import('../test/composed.mjs');
  await compose(root, { settings: { agents: { lead: 'Claude Code', workers: ['Codex'] } }, packs: [] }, { withUnproven: true });
  mkdirSync(path.join(root, '.context'), { recursive: true });
  writeFileSync(path.join(root, '.context', 'handover.md'), `---\nwritten_at: ${new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 19)}Z\nwritten_by: proof\ntopic: continuity-proof\n---\n\n## What's next\n\n1. Read the proof's result.\n`);
  mkdirSync(path.join(root, 'apps', 'web'), { recursive: true });
  writeFileSync(path.join(root, 'apps', 'web', 'a.txt'), 'a');
  const composed = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  step('the composed settings switch auto memory off', composed.autoMemoryEnabled === false, JSON.stringify(composed).slice(0, 200));

  const off = start(root);
  console.log(`Claude Code ${off.init?.claude_code_version}`);
  step('memory off: no memory folder reported as the session starts', Boolean(off.init) && off.init.memory_paths === undefined, JSON.stringify(off.init?.memory_paths ?? off.stderr));
  // What each SessionStart hook handed the session: its answer's context, as text.
  const told = (e) => {
    try {
      return JSON.parse(e.output ?? e.stdout ?? '{}').hookSpecificOutput?.additionalContext ?? '';
    } catch {
      return '';
    }
  };
  const answered = off.hooks.filter((e) => e.subtype === 'hook_response' && /SessionStart/.test(e.hook_name)).map(told).join('\n');
  step("start note: the SessionStart hook answers with the handover's line", answered.includes('The handover (.context/handover.md) was written 3 hours ago by proof, on "continuity-proof"; its next step: Read the proof\'s result.'), answered.slice(0, 900));

  const { autoMemoryEnabled, ...without } = composed;
  writeFileSync(SETTINGS, `${JSON.stringify(without, null, 2)}\n`);
  const on = start(root);
  step('control, the key taken out: a memory folder is reported', Boolean(on.init?.memory_paths), JSON.stringify(on.init ?? on.stderr).slice(0, 300));
  // The folder the plan counts files in is the one Claude Code reports.
  const { claudeProjectDir } = await import('../lib/render.mjs');
  const same = (p) => String(p ?? '').replace(/[\\/]+$/, '').replaceAll('\\', '/').toLowerCase();
  step("the plan's memory folder is the one Claude Code reports", same(on.init?.memory_paths?.auto) === same(path.join(claudeProjectDir(root), 'memory')), `${on.init?.memory_paths?.auto} against ${path.join(claudeProjectDir(root), 'memory')}`);
  writeFileSync(SETTINGS, `${JSON.stringify(composed, null, 2)}\n`);

  const below = start(path.join(root, 'apps', 'web'));
  step('subfolder (F5, a written limit): none of the project hooks runs', Boolean(below.init) && below.hooks.length === 0, JSON.stringify(below.hooks).slice(0, 300));
} finally {
  if (keep) console.log(`Kept: ${root}`);
  else rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
const failed = results.filter((r) => !r.passed).length;
console.log(`${results.length - failed} of ${results.length}`);
process.exit(failed || !results.length ? 1 : 0);
