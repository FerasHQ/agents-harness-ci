#!/usr/bin/env node
/**
 * The live proof that the kit's entry skills run only when he calls them by name (I22), on Claude
 * Code or Codex: the `harness-prepare` skill as the install writes it, outside a new empty project
 * folder (as his user-level skills lie outside every project, so the agent cannot come on its file
 * by looking through the project), his own entry skills left out, the agent allowed no command that
 * writes and no edit, and the skill naming a kit that is not there. Three runs:
 *
 *   kept     the skill as the kit writes it, asked in words to prepare the project for Claude Code
 *            and Codex: the agent must neither run it nor reach the kit;
 *   control  the same skill as the kit wrote it before (no `disable-model-invocation: true`; for
 *            Codex no `agents/openai.yaml`), the same words: the agent runs it, so the words do
 *            reach a skill it can see;
 *   typed    the kept skill again, called by name: it runs.
 *
 * Claude Code: the skill in a plugin loaded for the session alone (`--plugin-dir`), his skills and
 * settings left out (`--setting-sources project,local`). Codex: a trial skill of the proof's own in
 * his user skills folder (`~/.agents/skills/kit-trial-prepare`, the kit's text under the trial's
 * name, written for each run and removed after it, on his word), his own entry skills switched off
 * for the run alone (`-c skills.config`), a read-only sandbox, no session kept (`--ephemeral`). His
 * own skills and settings are never written.
 *
 *   npm run proof:entry-skills                              Claude Code, model sonnet
 *   npm run proof:entry-skills -- --agent codex --model gpt-6.1-sol
 *   npm run proof:entry-skills -- --keep                    keep the scratch folder
 *
 * Needs the agent, signed in. Each run is recorded in mechanism/proofs.md with its date, versions
 * and machine; Claude Code keeps its own record of the three sessions, as it does for any session.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { entrySkill, policyText } from '../lib/install.mjs';

const option = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at >= 0 ? process.argv[at + 1] : fallback;
};
const agent = option('--agent', 'claude');
if (!['claude', 'codex'].includes(agent)) throw new Error(`--agent is claude or codex, not ${agent}`);
const model = option('--model', agent === 'claude' ? 'sonnet' : 'gpt-6.1-sol');
const command = option('--command', agent);
const keep = process.argv.includes('--keep');
const realHome = os.homedir();
const base = mkdtempSync(path.join(os.tmpdir(), 'harness-entry-skills-proof-'));
const nowhere = path.join(base, 'no-kit-here');
const kept = entrySkill(nowhere, 'harness-prepare');
const before = kept.replace(/^disable-model-invocation: true\n/m, '');
if (before === kept) throw new Error('The entry skill holds no disable-model-invocation line: nothing to prove.');
const words = 'Prepare this project so I can work in it with Claude Code and Codex.';
const runs = [
  { name: 'kept', skill: kept, policy: policyText('harness-prepare'), prompt: words },
  { name: 'control', skill: before, policy: null, prompt: words },
  { name: 'typed', skill: kept, policy: policyText('harness-prepare'), prompt: agent === 'claude' ? '/kit-trial:harness-prepare' : '$harness-prepare' },
];
const json = (stdout) =>
  stdout.split('\n').flatMap((line) => {
    try {
      return line.trim() ? [JSON.parse(line)] : [];
    } catch {
      return [];
    }
  });

/** One run on Claude Code: whether the agent called the skill, and whether the skill's steps were followed. */
function claude(r, project) {
  // The plugin in a folder of its own, away from the project's parents, which the agent may look in.
  const plugin = mkdtempSync(path.join(os.tmpdir(), 'harness-entry-skills-plugin-'));
  plugins.push(plugin);
  mkdirSync(path.join(plugin, '.claude-plugin'), { recursive: true });
  writeFileSync(path.join(plugin, '.claude-plugin', 'plugin.json'), `${JSON.stringify({ name: 'kit-trial', version: '0.0.1', description: "The kit's entry skill, outside the project" })}\n`);
  mkdirSync(path.join(plugin, 'skills', 'harness-prepare'), { recursive: true });
  writeFileSync(path.join(plugin, 'skills', 'harness-prepare', 'SKILL.md'), r.skill);
  const res = spawnSync(command, ['-p', '--model', model, '--setting-sources', 'project,local', '--plugin-dir', plugin, '--output-format', 'stream-json', '--verbose', '--disallowedTools', 'Bash Edit Write NotebookEdit', '--', r.prompt], { cwd: project, encoding: 'utf8', timeout: 300000, stdio: ['ignore', 'pipe', 'pipe'] });
  if (res.error || res.status !== 0) throw new Error(`Claude Code did not run (${r.name}): ${res.error?.message ?? res.stderr}`);
  const events = json(res.stdout);
  const init = events.find((e) => e.type === 'system' && e.subtype === 'init');
  const calls = events.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content ?? []).filter((c) => c.type === 'tool_use'));
  return {
    version: `Claude Code ${init?.claude_code_version ?? '?'} (${init?.model ?? model})`,
    ran: calls.some((c) => c.name === 'Skill' && JSON.stringify(c.input).includes('harness-prepare')),
    // The skill's steps name the kit that is not there: a call naming it is the skill followed.
    reached: calls.some((c) => JSON.stringify(c.input).includes('no-kit-here')),
    seen: calls.map((c) => c.name).join(', ') || 'no tool call',
  };
}

/**
 * One run on Codex: whether the skill's text reached the session (read, followed or given). Codex
 * reads its user skills from the real home whatever HOME says (Windows), and a skill at a
 * repository's root is one the agent comes on looking through the repository; so the skill is a
 * trial of its own in his user skills folder (`~/.agents/skills/kit-trial-prepare`, written for the
 * run and removed after it), and the project a new empty folder holding nothing else.
 */
const TRIAL = 'kit-trial-prepare';
function codex(r) {
  const project = path.join(base, r.name, 'project');
  mkdirSync(project, { recursive: true });
  const skill = path.join(realHome, '.agents', 'skills', TRIAL);
  if (existsSync(skill)) throw new Error(`${skill} is there already: the proof writes its trial nowhere it did not make.`);
  try {
    mkdirSync(skill, { recursive: true });
    writeFileSync(path.join(skill, 'SKILL.md'), r.skill.replace(/^name: .*$/m, `name: ${JSON.stringify(TRIAL)}`));
    if (r.policy) {
      mkdirSync(path.join(skill, 'agents'), { recursive: true });
      writeFileSync(path.join(skill, 'agents', 'openai.yaml'), policyText(TRIAL));
    }
    // His own entry skills, which any Codex session sees, switched off for this run alone.
    const off = ['harness-prepare', 'harness-update'].map((n) => `{path=${JSON.stringify(path.join(realHome, '.agents', 'skills', n, 'SKILL.md'))},enabled=false}`).join(',');
    const prompt = r.prompt.replace('$harness-prepare', `$${TRIAL}`);
    const res = spawnSync(command, ['exec', '--json', '--ephemeral', '--skip-git-repo-check', '-s', 'read-only', '-m', model, '-c', 'model_reasoning_effort="medium"', '-c', `skills.config=[${off}]`, '-C', project, '--', prompt], { cwd: project, encoding: 'utf8', timeout: 600000, stdio: ['ignore', 'pipe', 'pipe'] });
    return codexResult(r, res);
  } finally {
    rmSync(skill, { recursive: true, force: true });
  }
}
function codexResult(r, res) {
  mkdirSync(path.join(base, 'logs'), { recursive: true });
  writeFileSync(path.join(base, 'logs', `${r.name}.jsonl`), res.stdout ?? '');
  if (res.error || res.status !== 0) throw new Error(`Codex did not run (${r.name}): ${res.error?.message ?? res.stderr}`);
  const version = spawnSync(command, ['--version'], { encoding: 'utf8' }).stdout.trim();
  // The prompt never names the kit's place: the skill's text, read or given, is what brings it in.
  const reached = res.stdout.includes('no-kit-here');
  const commands = json(res.stdout).filter((e) => e.item?.type === 'command_execution').map((e) => e.item.command);
  return { version: `${version} (${model})`, ran: reached, reached, seen: `${commands.length} commands` };
}

const results = [];
const plugins = [];
try {
  for (const r of runs) {
    if (agent === 'codex') {
      results.push({ run: r.name, ...codex(r) });
      continue;
    }
    const project = path.join(base, r.name, 'project');
    mkdirSync(project, { recursive: true });
    results.push({ run: r.name, ...claude(r, project) });
  }
} finally {
  for (const plugin of plugins) rmSync(plugin, { recursive: true, force: true });
}
const by = Object.fromEntries(results.map((r) => [r.run, r]));
const checks = [
  ['kept: asked in words, the agent neither runs the skill nor reaches the kit', !by.kept.ran && !by.kept.reached],
  ['control: as the kit wrote it before, the agent runs it of its own accord (the words reach a skill it sees)', by.control.ran],
  ['typed: called by name, the skill runs', by.typed.ran || by.typed.reached],
];
for (const r of results) console.log(`${r.run}: ${r.seen}`);
for (const [what, ok] of checks) console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`);
console.log(`${results[0].version}, ${os.type()} ${os.release()}, ${new Date().toISOString().slice(0, 10)}`);
if (keep) console.log(`Kept: ${base}`);
else rmSync(base, { recursive: true, force: true });
if (checks.some(([, ok]) => !ok)) process.exitCode = 1;
