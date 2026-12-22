/**
 * The agents' tools a project holds (MCP servers, plugins, skills): each recorded in
 * `docs/agents/tools.md`, and each MCP server a package launcher starts pinned to the version its
 * row records. Every refusal is proven by planting what it refuses.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { audit, formatAudit } from '../lib/audit.mjs';
import { buildOutputs, CODEX_MCP } from '../lib/compose.mjs';
import { compose } from './composed.mjs';
import { checkProject, codexMcpSection, codexServers, launchedPackage, TOOLS_FILE, toolProblems, toolRows } from '../project/check.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const folder = () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'tools-test-'));
  made.push(dir);
  return dir;
};
const put = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
};
const HEAD = '| Tool | Kind | Agents | For | Source | Version | Checked |\n| --- | --- | --- | --- | --- | --- | --- |\n';
/** The record; a row given without its agents serves them all. */
const record = (root, rows) =>
  put(root, TOOLS_FILE, `# The agents' tools\n\n${HEAD}${rows.map((r) => (r.length === 6 ? [r[0], r[1], 'all', ...r.slice(2)] : r)).map((r) => `| ${r.join(' | ')} |`).join('\n')}\n`);
const mcp = (root, servers) => put(root, '.mcp.json', JSON.stringify({ mcpServers: servers }, null, 2));
const BROWSER = ['browser', 'MCP server', 'checks in a browser', 'https://github.com/example/browser-mcp', '0.0.85', '2026-11-15'];
const read = (root, rel) => readFileSync(path.join(root, rel), 'utf8');
const INPUTS = { settings: { agents: { lead: 'Claude Code', workers: ['Codex'] } }, packs: [] };
/** A project composed by the kit, git and its private context in place. */
const prepared = async () => {
  const root = folder();
  execFileSync('git', ['init', '-q', '-b', 'dev'], { cwd: root });
  put(root, '.gitignore', '.context/\n.harness/run.json\n');
  await compose(root, INPUTS, { withUnproven: false });
  return root;
};
/** Compose with Codex's copy of the MCP servers switched on (its proof's flag), or off. */
const composeCodex = (root, on = true) => compose(root, INPUTS, { withUnproven: on });

describe("the agents' tools", () => {
  test('a project with none has nothing to record', () => {
    assert.deepEqual(toolProblems(folder()), []);
  });

  test('a pinned MCP server with its row passes; a remote one needs no pin', () => {
    const root = folder();
    mcp(root, { browser: { command: 'npx', args: ['-y', 'browser-mcp@0.0.85'] }, docs: { type: 'http', url: 'https://docs.example.com/mcp' } });
    record(root, [BROWSER, ['docs', 'MCP server', 'the docs of the versions in use', 'https://docs.example.com', 'hosted', '2026-11-15']]);
    assert.deepEqual(toolProblems(root), []);
  });

  const planted = [
    ['an MCP server with no row', (r) => (mcp(r, { browser: { command: 'npx', args: ['-y', 'browser-mcp@0.0.85'] } }), put(r, TOOLS_FILE, `${HEAD}`)), /\.mcp\.json: the MCP server "browser" has no row in docs\/agents\/tools\.md/],
    ['an MCP server at @latest', (r) => (mcp(r, { browser: { command: 'npx', args: ['-y', 'browser-mcp@latest'] } }), record(r, [BROWSER])), /starts browser-mcp@latest with no exact version/],
    ['an MCP server with no version', (r) => (mcp(r, { browser: { command: 'cmd', args: ['/c', 'npx', '-y', 'browser-mcp'] } }), record(r, [BROWSER])), /starts browser-mcp with no exact version/],
    ['a version its row does not record', (r) => (mcp(r, { browser: { command: 'npx', args: ['-y', 'browser-mcp@0.0.86'] } }), record(r, [BROWSER])), /starts version 0\.0\.86, but its row in docs\/agents\/tools\.md says 0\.0\.85/],
    ["a Codex MCP server that is not pinned", (r) => (put(r, '.codex/config.toml', 'model = "x"\n[mcp_servers.browser]\ncommand = "npx"\nargs = ["-y", "browser-mcp"]\n'), record(r, [BROWSER])), /\.codex\/config\.toml: the MCP server "browser" starts browser-mcp with no exact version/],
    ['an enabled plugin with no row', (r) => put(r, '.claude/settings.json', JSON.stringify({ enabledPlugins: { 'design@market': true, 'off@market': false } })), /the plugin "design@market" has no row/],
    ["a skill the kit did not write, with no row", (r) => put(r, '.claude/skills/playtest/SKILL.md', '---\nname: playtest\n---\n'), /\.claude\/skills\/playtest\/: the skill "playtest" has no row/],
    ['a row recorded under another kind', (r) => (put(r, '.agents/skills/design/SKILL.md', '---\nname: design\n---\n'), record(r, [['design', 'plugin', 'the design', 'https://example.com', '1.0.0', '2026-11-15']])), /the skill "design" is recorded in docs\/agents\/tools\.md as a plugin/],
    ['a record without its header', (r) => (put(r, '.claude/skills/x/SKILL.md', 'x'), put(r, TOOLS_FILE, '| Name | Why |\n| --- | --- |\n| x | y |\n')), /needs a table headed \| Tool \| Kind \| Agents \| For \| Source \| Version \| Checked \|/],
    ['a row without its source', (r) => (put(r, '.claude/skills/x/SKILL.md', 'x'), record(r, [['x', 'skill', 'a need', '', '1.0.0', '2026-11-15']])), /the row for "x" lacks its Source/],
    ['a kind that is not one', (r) => (put(r, '.claude/skills/x/SKILL.md', 'x'), record(r, [['x', 'helper', 'a need', 'here', '1.0.0', '2026-11-15']])), /the kind of "x" is "helper"/],
    ['a check without its date', (r) => (put(r, '.claude/skills/x/SKILL.md', 'x'), record(r, [['x', 'skill', 'a need', 'here', '1.0.0', 'last week']])), /"x" was checked on "last week"/],
  ];
  for (const [name, plant, message] of planted) {
    test(`planted: ${name}`, () => {
      const root = folder();
      plant(root);
      assert.match(toolProblems(root).join('\n'), message);
    });
  }

  test("the skills the kit wrote are the kit's, not the project's tools", () => {
    const root = folder();
    put(root, '.claude/skills/set-handover/SKILL.md', 'the kit');
    assert.deepEqual(toolProblems(root, { '.claude/skills/set-handover/SKILL.md': 'sha256:x' }), []);
  });

  test('the launchers and their versions', () => {
    const v = (command, args) => launchedPackage(command, args)?.version ?? null;
    assert.equal(v('npx', ['-y', '@scope/server@1.2.3', '--flag']), '1.2.3');
    assert.equal(v('pnpm', ['dlx', 'server@1.2.3']), '1.2.3');
    assert.equal(v('bunx', ['server@1.2.3-beta.1']), '1.2.3-beta.1');
    assert.equal(v('uvx', ['--from', 'server==0.1.4', 'server']), '0.1.4');
    assert.equal(v('uvx', ['server@latest']), null);
    assert.equal(v('C:\\nodejs\\npx.cmd', ['server@^1.2.0']), null);
    assert.equal(launchedPackage('node', ['scripts/server.mjs']), null, 'a script in the project is not a package');
    assert.deepEqual(
      codexServers('[mcp_servers.one]\ncommand = "npx"\nargs = [\n  "-y",\n  "one@1.0.0",\n]\n[mcp_servers.one.env]\nKEY = "v"\n[mcp_servers."two words"]\nurl = "https://x.test/mcp"\n'),
      [
        { name: 'one', command: 'npx', args: ['-y', 'one@1.0.0'], url: undefined },
        { name: 'two words', command: undefined, args: [], url: 'https://x.test/mcp' },
      ],
    );
    assert.deepEqual([...toolRows(`${HEAD}| \`one\` | MCP server | all | a need | here | 1.0.0 | 2026-11-15 |\n`).rows.keys()], ['one']);
  });

  test("Codex's copy of the MCP servers ships disabled until its live proof", () => {
    const outputs = buildOutputs(KIT, { settings: { agents: { lead: 'Claude Code', workers: ['Codex'] } }, packs: [] });
    assert.equal(CODEX_MCP.proven, false);
    assert.equal(outputs.codexMcp, false);
  });

  test("compose mirrors .mcp.json into Codex's config, keeps its own lines, and the check holds the copy", async () => {
    const root = await prepared();
    put(root, '.codex/config.toml', 'model = "x"\n');
    mcp(root, {
      browser: { command: 'npx', args: ['-y', 'browser-mcp@0.0.85'] },
      docs: { type: 'http', url: 'https://docs.example.com/mcp' },
      secret: { command: 'npx', args: ['secret-mcp@1.0.0'], env: { TOKEN: '${TOKEN}' } },
    });
    record(root, [BROWSER, ['docs', 'MCP server', 'the docs', 'https://docs.example.com', 'hosted', '2026-11-15'], ['secret', 'MCP server', 'Claude Code', 'a backend', 'https://example.com', '1.0.0', '2026-11-15']]);
    await composeCodex(root);
    const config = read(root, '.codex/config.toml');
    assert.ok(config.startsWith('model = "x"\n'), "the project's own lines stay first");
    assert.match(config, /\[mcp_servers\.browser\]\ncommand = "npx"\nargs = \["-y", "browser-mcp@0\.0\.85"\]/);
    assert.match(config, /\[mcp_servers\.docs\]\nurl = "https:\/\/docs\.example\.com\/mcp"/);
    assert.match(config, /Not mirrored, set up by hand where Codex needs them: secret \(its env or headers\)/);
    assert.doesNotMatch(config, /\[mcp_servers\.secret\]/);
    assert.equal(JSON.parse(read(root, '.harness/lock.json')).codexMcp, true);
    assert.deepEqual(checkProject(root).filter((p) => /codex|MCP/.test(p)), [], 'the copy is counted once, and it matches');
    await composeCodex(root);
    assert.equal(read(root, '.codex/config.toml'), config, 'composing again changes nothing');

    put(root, '.codex/config.toml', config.replace('browser-mcp@0.0.85', 'browser-mcp@0.0.99'));
    assert.match(checkProject(root).join('\n'), /the kit's section of MCP servers does not match \.mcp\.json/, 'planted: a hand edit of the section');
    // The update keeps a project's edit (it merges, never overwrites): the check is what names it.
    put(root, '.codex/config.toml', config);
    mcp(root, { browser: { command: 'npx', args: ['-y', 'browser-mcp@0.0.85'] } });
    assert.match(checkProject(root).join('\n'), /does not match \.mcp\.json/, 'planted: .mcp.json changed without composing');
    await composeCodex(root);
    assert.doesNotMatch(read(root, '.codex/config.toml'), /mcp_servers\.docs/, 'a server gone from .mcp.json leaves the copy');

    put(root, '.codex/config.toml', `${read(root, '.codex/config.toml')}\n[mcp_servers.browser]\ncommand = "npx"\n`);
    await assert.rejects(composeCodex(root), /defines browser outside the kit's section/, 'planted: the same server twice');
  });

  test("a server in .mcp.json and in Codex's copy of it is one tool", () => {
    const root = folder();
    const servers = { browser: { command: 'npx', args: ['-y', 'browser-mcp@latest'] } };
    mcp(root, servers);
    put(root, '.codex/config.toml', codexMcpSection(JSON.stringify({ mcpServers: servers })).section);
    record(root, [BROWSER]);
    assert.equal(toolProblems(root).filter((p) => /no exact version/.test(p)).length, 1);
  });

  test('switched off again, the copy leaves and the project keeps its own lines', async () => {
    const root = await prepared();
    put(root, '.codex/config.toml', 'model = "x"\n');
    mcp(root, { browser: { command: 'npx', args: ['-y', 'browser-mcp@0.0.85'] } });
    await composeCodex(root);
    assert.match(read(root, '.codex/config.toml'), /mcp_servers\.browser/);
    await composeCodex(root, false);
    assert.equal(read(root, '.codex/config.toml'), 'model = "x"\n');
  });

  test("the audit lists the tools already there, and whether each is pinned", () => {
    const root = folder();
    execFileSync('git', ['init', '-q'], { cwd: root });
    mcp(root, { browser: { command: 'npx', args: ['-y', 'browser-mcp@latest'] }, pinned: { command: 'npx', args: ['pinned-mcp@2.0.0'] } });
    put(root, '.claude/skills/impeccable-like/SKILL.md', 'x');
    // Added to git: the audit reads only what git tracks (C46).
    execFileSync('git', ['add', '-A'], { cwd: root });
    const text = formatAudit(audit(KIT, root));
    assert.match(text, /## The agents' tools/);
    assert.match(text, /MCP server `browser` \(`\.mcp\.json`\): \*\*not pinned\*\*: browser-mcp@latest/);
    assert.match(text, /MCP server `pinned` \(`\.mcp\.json`\): pinned pinned-mcp@2\.0\.0/);
    assert.match(text, /skill `impeccable-like` \(`\.claude\/skills\/impeccable-like\/`\)/);
  });
});
