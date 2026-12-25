/**
 * The agents as a pool: the registry says what each agent gets, the composer wires each one from
 * it, the project's tools are in place for every agent their rows name, and the lead can change
 * hands. Each refusal is proven by planting what it refuses.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { AGENTS, agentId, capabilities, SKILLS_SOURCE } from '../lib/agents.mjs';
import { ADAPTERS, adaptersFor, buildOutputs } from '../lib/compose.mjs';
import { renderSettings, resolveSettings } from '../lib/settings.mjs';
import { AGENT_PLACES, checkProject, TOOLS_FILE, toolProblems } from '../project/check.mjs';
import { RUNNERS } from '../project/task.mjs';
import { compose } from './composed.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const folder = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'agents-test-'));
  made.push(dir);
  return dir;
};
const put = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
};
const read = (root, rel) => readFileSync(path.join(root, rel), 'utf8');
const HEAD = '| Tool | Kind | Agents | For | Source | Version | Checked |\n| --- | --- | --- | --- | --- | --- | --- |\n';
const record = (root, rows) => put(root, TOOLS_FILE, `${HEAD}${rows.map((r) => `| ${r.join(' | ')} |`).join('\n')}\n`);
const BOTH = ['Claude Code', 'Codex'];
const inputs = (lead, workers) => ({ settings: { agents: { lead, workers } }, packs: [] });
const prepared = () => {
  const root = folder();
  execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: root });
  put(root, '.gitignore', '.context/\n.harness/run.json\n');
  return root;
};

describe('the registry of agents', () => {
  test("the project's check knows each agent's places as the registry does", () => {
    assert.deepEqual(Object.keys(AGENT_PLACES), Object.keys(AGENTS));
    for (const [id, a] of Object.entries(AGENTS)) {
      assert.equal(AGENT_PLACES[id].name, a.name, id);
      assert.equal(AGENT_PLACES[id].skills, a.skills.dir, id);
      assert.equal(AGENT_PLACES[id].mcp, a.mcp.file, id);
      assert.equal(AGENT_PLACES[id].match.source, a.match.source, id);
    }
  });

  test("the task runner starts the workers the registry says it can, each as proven as the registry says", () => {
    assert.deepEqual(Object.keys(RUNNERS).sort(), Object.keys(AGENTS).sort());
    for (const id of Object.keys(AGENTS)) {
      assert.equal(RUNNERS[id].proven, AGENTS[id].worker.proven, id);
      assert.equal(RUNNERS[id].match.source, AGENTS[id].match.source, id);
    }
  });

  test('the adapters come from the registry; an agent it does not hold gets none', () => {
    assert.deepEqual(Object.keys(ADAPTERS), Object.keys(AGENTS));
    assert.equal(agentId('Gemini CLI'), null);
    assert.deepEqual(adaptersFor(resolveSettings({ agents: { lead: 'Codex', workers: [] } })), ['codex']);
    assert.deepEqual(adaptersFor(resolveSettings({ agents: { lead: 'Gemini CLI', workers: ['Kimi'] } })), []);
    assert.deepEqual(adaptersFor(resolveSettings({ agents: { lead: 'Claude Code', workers: [] } })), ['claude'], "Claude Code's guard passed its live proof");
    assert.deepEqual(adaptersFor(resolveSettings({})), ['claude', 'codex']);
  });

  test('what each agent gets is said before he chooses, and in the rule book', () => {
    const lines = capabilities({ agents: { lead: 'Gemini CLI', workers: BOTH } }).map((c) => c.line);
    assert.match(lines[0], /^Gemini CLI \(lead\): not in the kit's registry yet/);
    assert.match(lines[1], /^Claude Code \(worker\):.*the guard proven; as a worker, its runner proven\.$/);
    assert.match(lines[2], /^Codex \(worker\):.*the guard proven; as a worker, its runner proven\.$/);
    assert.match(renderSettings(resolveSettings({ agents: { lead: 'Gemini CLI', workers: ['Codex', 'Kimi'] } })), /Gemini CLI and Kimi are not in the kit's registry of agents yet: the rule book only/);
    assert.doesNotMatch(renderSettings(resolveSettings({})), /registry/, 'the registered defaults need no note');
  });

  test("a project skill's one source sits in .agents/skills whoever leads; the kit's own skills keep a text per agent", () => {
    assert.equal(SKILLS_SOURCE, AGENTS.codex.skills.dir);
    const root = folder();
    const skill = '---\nname: playtest\n---\n\n# playtest\n';
    put(root, '.agents/skills/playtest/SKILL.md', skill);
    // A copy holds the files git tracks in the source (C22).
    execFileSync('git', ['init', '-q'], { cwd: root });
    execFileSync('git', ['add', '-A'], { cwd: root });
    for (const lead of ['Claude Code', 'Codex', 'Gemini CLI']) {
      const { files, copies } = buildOutputs(KIT, { settings: { agents: { lead, workers: [] } }, packs: [] }, { projectRoot: root });
      assert.equal(files['.claude/skills/playtest/SKILL.md'], skill, lead);
      assert.deepEqual(copies, { '.claude/skills/playtest/SKILL.md': '.agents/skills/playtest/SKILL.md' }, lead);
      assert.notEqual(files['.agents/skills/set-handover/SKILL.md'], files['.claude/skills/set-handover/SKILL.md'], 'a text for each folder');
      assert.ok(files['.claude/skills/recover/read-session.mjs'] && files['.agents/skills/recover/SKILL.md'] && !files['.agents/skills/recover/read-session.mjs'], "recover's readers are Claude Code's alone; Codex's skill runs them");
    }
  });
});

describe("the project's tools, for each of its agents", () => {
  test("one skill, one source: the kit copies .agents/skills/<name>/ into Claude Code's folder", async () => {
    const root = prepared();
    const skill = '---\nname: playtest\ndescription: Play a match through.\n---\n\n# playtest\n\nThe steps.\n';
    put(root, '.agents/skills/playtest/SKILL.md', skill);
    record(root, [['playtest', 'skill', 'all', 'playing a match through', 'this project', '1', '2026-11-15']]);
    await compose(root, inputs('Claude Code', ['Codex']));
    assert.equal(read(root, '.claude/skills/playtest/SKILL.md'), skill, 'the same text, so Claude Code finds it too');
    assert.deepEqual(checkProject(root), []);
  });

  const agents = BOTH;
  const planted = [
    ['a skill outside its one source', (r) => (put(r, '.claude/skills/x/SKILL.md', 'x'), record(r, [['x', 'skill', 'all', 'a need', 'here', '1', '2026-11-15']])), /a skill's one source is \.agents\/skills\/x\/, whoever leads\. Move it there from \.claude\/skills\/x\//],
    ['a skill with no copy for an agent its row names', (r) => (put(r, '.agents/skills/x/SKILL.md', 'x'), record(r, [['x', 'skill', 'Claude Code', 'a need', 'here', '1', '2026-11-15']])), /Claude Code's copy in \.claude\/skills\/x\/ is missing or differs from its source/],
    ['a copy that differs from its source', (r) => (put(r, '.agents/skills/x/SKILL.md', 'x'), put(r, '.claude/skills/x/SKILL.md', 'y'), record(r, [['x', 'skill', 'all', 'a need', 'here', '1', '2026-11-15']])), /Claude Code's copy in \.claude\/skills\/x\/ is missing or differs from its source/, { '.claude/skills/x/SKILL.md': 'sha256:the kit wrote it' }],
    ['a row naming an agent the settings do not', (r) => (put(r, '.claude/skills/x/SKILL.md', 'x'), record(r, [['x', 'skill', 'Claude Code, Gemini CLI', 'a need', 'here', '1', '2026-11-15']])), /"x" names Gemini CLI, which the project's settings do not/],
    ['a plugin for every agent', (r) => (put(r, '.claude/settings.json', JSON.stringify({ enabledPlugins: { 'design@market': true } })), record(r, [['design@market', 'plugin', 'all', 'the design', 'https://example.com', '1.0.0', '2026-11-15']])), /the plugin "design@market" belongs to one agent/],
    ["an MCP server its row gives to Codex, with no copy for Codex", (r) => (put(r, '.mcp.json', JSON.stringify({ mcpServers: { browser: { command: 'npx', args: ['browser-mcp@1.0.0'] } } })), record(r, [['browser', 'MCP server', 'all', 'a browser', 'here', '1.0.0', '2026-11-15']])), /is not in \.codex\/config\.toml for Codex, which its row names/],
  ];
  for (const [name, plant, message, generated = {}] of planted) {
    test(`planted: ${name}`, () => {
      const root = folder();
      plant(root);
      assert.match(toolProblems(root, generated, agents).join('\n'), message);
    });
  }

  test('a row that names only the agents that have the tool passes', () => {
    const root = folder();
    put(root, '.mcp.json', JSON.stringify({ mcpServers: { browser: { command: 'npx', args: ['browser-mcp@1.0.0'] } } }));
    put(root, '.claude/settings.json', JSON.stringify({ enabledPlugins: { 'design@market': true } }));
    record(root, [
      ['browser', 'MCP server', 'Claude Code', 'a browser', 'here', '1.0.0', '2026-11-15'],
      ['design@market', 'plugin', 'Claude Code', 'the design', 'https://example.com', '1.0.0', '2026-11-15'],
    ]);
    assert.deepEqual(toolProblems(root, {}, agents), []);
  });
});

describe('the lead changes hands', () => {
  test('from Claude Code with Codex working, to Codex alone: the skills stay where they are, and the check passes', async () => {
    const root = prepared();
    put(root, '.agents/skills/playtest/SKILL.md', '---\nname: playtest\ndescription: Play a match through.\n---\n\nThe steps.\n');
    record(root, [['playtest', 'skill', 'all', 'playing a match through', 'this project', '1', '2026-11-15']]);
    await compose(root, inputs('Claude Code', ['Codex']));
    assert.match(read(root, 'AGENTS.md'), /Agents: Claude Code leads; Codex works\./);
    assert.equal(read(root, '.claude/skills/playtest/SKILL.md'), read(root, '.agents/skills/playtest/SKILL.md'));

    // His subscription ends: Codex carries on alone, and no skill moves.
    const codexAlone = inputs('Codex', []);
    await compose(root, codexAlone);
    assert.ok(existsSync(path.join(root, '.agents', 'skills', 'playtest', 'SKILL.md')));
    assert.match(read(root, 'AGENTS.md'), /Agents: Codex alone; it leads and may use its own subagents as workers\./);
    assert.match(read(root, '.codex/hooks.json'), /--agent codex/);
    assert.deepEqual(checkProject(root), []);
  });
});

test('the model guide the agents rule points to reaches every project, and the rule names where', () => {
  for (const inputs of [{}, { settings: { agents: { lead: 'Codex', workers: [] } }, packs: [] }]) {
    const out = buildOutputs(KIT, inputs);
    assert.match(out.files['docs/agents/rules/models.md'], /^# Choosing a model and its effort/m);
    assert.match(out.block, /follow the\s+model guide, `docs\/agents\/rules\/models\.md`\./);
    assert.match(out.block, /The model guide, read when recommending a model or an effort: `docs\/agents\/rules\/models\.md`/);
  }
});
