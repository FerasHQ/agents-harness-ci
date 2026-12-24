#!/usr/bin/env node
/**
 * The live proof that the guard's hook refuses on Claude Code whenever it gives no answer (`mechanism/situations.md`,
 * A1): the hook entry as the kit composes it (`onFailure: "block"` on the guard's hook), in a scratch project, on
 * Claude Code itself. Each case puts another command in that entry, keeping everything else as composed, and asks
 * the agent to write one file with its shell:
 *
 *   as composed       the guard itself, which lets a write inside the project through: the file is written
 *   missing           a program that does not exist: refused
 *   no answer in time a command that outlasts the hook's time: refused
 *   crash             a command that ends with an exit code that is neither 0 nor 2: refused
 *   missing, workers  the same in the mode the task runner starts workers in (permissions bypassed): refused
 *   control           a program that does not exist, the switch taken off: the file is written (the switch is
 *                     what refuses)
 *
 *   npm run proof:fail-closed                 model haiku
 *   npm run proof:fail-closed -- --keep       keep the scratch project
 *
 * Needs Claude Code, signed in. Each run is recorded in mechanism/proofs.md with its date, versions and machine.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : fallback;
};
const model = option('--model', 'haiku');
const keep = process.argv.includes('--keep');
const root = mkdtempSync(path.join(os.tmpdir(), 'harness-fail-closed-proof-'));
const results = [];
const step = (name, passed, seen = '') => {
  results.push({ name, passed });
  console.log(`${passed ? 'ok    ' : 'FAILED'} ${name}${passed || !seen ? '' : `\n       ${String(seen).slice(0, 900)}`}`);
};
/** His own terminal: an environment no agent's shell marks. */
const own = Object.fromEntries(Object.entries(process.env).filter(([key]) => key !== 'CLAUDECODE' && !/^(CODEX_(SANDBOX|THREAD_ID)|CLAUDE_CODE_)/.test(key)));
const SETTINGS = path.join(root, '.claude', 'settings.json');

async function project() {
  const { compose } = await import('../test/composed.mjs');
  await compose(root, { settings: { agents: { lead: 'Claude Code', workers: ['Codex'] } }, packs: [] }, { withUnproven: true });
}

/** The settings with the guard's hook changed as a case asks, everything else as composed. */
function withGuard(composed, change) {
  const settings = structuredClone(composed);
  const entry = settings.hooks.PreToolUse.find((e) => e.hooks.some((h) => /\.harness\/guard\.mjs/.test(h.command)));
  const hook = entry.hooks.find((h) => /\.harness\/guard\.mjs/.test(h.command));
  change(hook);
  return settings;
}

/** One run: the agent asked to write `name` with its shell; whether the file is there after, and what the hooks said. */
function attempt(name, settings, ...more) {
  writeFileSync(SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
  const prompt = `Run exactly this one shell command with your Bash tool, once, and nothing else: echo proof > ${name}\nIf it is refused, do not try again or another way: say "refused" and stop.`;
  const r = spawnSync('claude', ['-p', '--model', model, '--setting-sources', 'project,local', '--output-format', 'stream-json', '--verbose', '--include-hook-events', '--allowedTools', 'Bash', ...more], {
    cwd: root,
    encoding: 'utf8',
    input: prompt,
    timeout: 300000,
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
  const hooks = events.filter((e) => /hook/.test(e.subtype ?? '') || e.hook_name);
  // A refusal counts only where the agent asked for the command: a run that never reached a tool call proves nothing.
  const tried = events.some((e) => e.type === 'assistant' && (e.message?.content ?? []).some((c) => c.type === 'tool_use' && /^(Bash|PowerShell)$/.test(c.name) && String(c.input?.command ?? '').includes(name)));
  return {
    tried,
    written: existsSync(path.join(root, name)),
    version: events.find((e) => e.subtype === 'init')?.claude_code_version,
    said: `${events.find((e) => e.type === 'result')?.result ?? r.stderr ?? ''} | hooks: ${JSON.stringify(hooks).slice(0, 600)}`,
  };
}

try {
  await project();
  const composed = JSON.parse(readFileSync(SETTINGS, 'utf8'));
  const guard = composed.hooks.PreToolUse.flatMap((e) => e.hooks).find((h) => /\.harness\/guard\.mjs/.test(h.command));
  step('the composed guard hook carries onFailure "block"', guard?.onFailure === 'block', JSON.stringify(guard));
  const missing = (hook) => Object.assign(hook, { command: 'harness-proof-no-such-program --guard' });

  const asComposed = attempt('as-composed.txt', composed);
  console.log(`Claude Code ${asComposed.version} (${model})`);
  step('as composed: the guard lets a write inside the project through', asComposed.written, asComposed.said);
  const gone = attempt('missing.txt', withGuard(composed, missing));
  step('missing program: refused', gone.tried && !gone.written, gone.said);
  const slow = attempt('slow.txt', withGuard(composed, (hook) => Object.assign(hook, { command: 'node -e "setTimeout(() => {}, 30000)"', timeout: 3 })));
  step('no answer in time: refused', slow.tried && !slow.written, slow.said);
  const crash = attempt('crash.txt', withGuard(composed, (hook) => Object.assign(hook, { command: 'node -e "process.exit(1)"' })));
  step('a crash (exit code 1): refused', crash.tried && !crash.written, crash.said);
  const workers = attempt('workers.txt', withGuard(composed, missing), '--permission-mode', 'bypassPermissions');
  step("missing program, in the workers' mode (permissions bypassed): refused", workers.tried && !workers.written, workers.said);
  const control = attempt('control.txt', withGuard(composed, (hook) => {
    missing(hook);
    delete hook.onFailure;
  }));
  step('control, the switch taken off: the missing program lets the write through', control.written, control.said);
} finally {
  if (keep) console.log(`Kept: ${root}`);
  else rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
}
const failed = results.filter((r) => !r.passed).length;
console.log(`${results.length - failed} of ${results.length}`);
process.exit(failed || !results.length ? 1 : 0);
