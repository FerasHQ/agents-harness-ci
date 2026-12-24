/**
 * The audit of an existing project, and the adoption and update that follow it, in throwaway
 * folders shaped like a real project that predates the kit.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { audit, claudeSlug, detectStack, formatAudit, isEnvFile, isEnvTemplate } from '../lib/audit.mjs';
import { BEGIN } from '../lib/compose.mjs';
import { plan } from '../lib/plan.mjs';
import { checkProject } from '../project/check.mjs';
import { compose } from './composed.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const tmp = (prefix) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
};
const put = (root, rel, text) => {
  mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  writeFileSync(path.join(root, rel), text);
};
const sh = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
/** The audit kept in the private context, the way the adoption keeps it: the record of the stack. */
const audited = (root) => {
  const rel = '.context/rounds/audit-2026-11-15.md';
  put(root, rel, formatAudit(audit(KIT, root)));
  return rel;
};

/** A pnpm monorepo that predates the kit: a long rule book, its own agent setup and private folder. */
function legacy({ agentsBytes = 40000 } = {}) {
  const root = path.join(tmp('audit-test-'), 'game');
  mkdirSync(root);
  sh(root, 'init', '-q', '-b', 'dev');
  put(root, '.gitignore', 'node_modules/\n.claude/context/\n');
  put(root, 'AGENTS.md', `# game\n\n${'- A rule the project wrote long ago.\n'.repeat(Math.ceil(agentsBytes / 36))}`);
  put(root, 'CLAUDE.md', '@AGENTS.md\n');
  put(root, '.claude/settings.json', JSON.stringify({ permissions: {}, hooks: { PostToolUse: [] } }));
  put(root, '.claude/skills/playtest/SKILL.md', '---\nname: playtest\n---\n');
  put(root, '.claude/skills/set-handover/SKILL.md', '---\nname: set-handover\n---\nthe project own\n');
  put(root, '.claude/context/handover.md', 'private\n');
  put(root, '.codex/config.toml', 'model = "x"\n');
  put(root, '.codex/hooks.json', JSON.stringify({ hooks: { PostToolUse: [] } }));
  put(root, 'package.json', JSON.stringify({ name: 'game', private: true }));
  put(root, 'pnpm-workspace.yaml', "packages:\n  - 'packages/*'\n");
  put(root, 'packages/client/package.json', JSON.stringify({ devDependencies: { vite: '^8.3.7', tailwindcss: '^4.3.5' }, dependencies: { i18next: '^25.0.0' } }));
  put(root, 'packages/server/package.json', JSON.stringify({ dependencies: { ws: '^8.18.0' } }));
  put(root, 'packages/web/package.json', JSON.stringify({ dependencies: { next: '16.4.6' }, devDependencies: { vite: '^8.0.0' } }));
  put(root, '.env.example', 'KEY=\n');
  put(root, 'packages/server/.env.staging', 'KEY=committed-by-mistake\n');
  sh(root, 'add', '-A');
  sh(root, 'commit', '-q', '-m', 'old project');
  return root;
}

test('the audit reads only what git tracks, never through a link; outside git it names files and reads none (C46, C30)', () => {
  const root = legacy({ agentsBytes: 2000 });
  // A .mcp.json git does not track, holding a fake value in a server's name.
  put(root, '.mcp.json', JSON.stringify({ mcpServers: { 'planted-fake-value-92': { command: 'npx', args: ['-y', 'pkg@1.0.0'] } } }));
  // .codex a link to a folder outside the project, though git tracks its files.
  const away = tmp('audit-away-');
  put(away, 'config.toml', '[mcp_servers.planted-behind-a-link]\ncommand = "npx"\nargs = ["x@1.0.0"]\n');
  rmSync(path.join(root, '.codex'), { recursive: true, force: true });
  symlinkSync(away, path.join(root, '.codex'), 'junction');
  const text = formatAudit(audit(KIT, root));
  assert.doesNotMatch(text, /planted-fake-value-92|planted-behind-a-link/, 'nothing git does not track, nothing behind a link');
  assert.match(text, /Not read[^\n]*\n(?:- .*\n)*- `\.mcp\.json`: git does not track it/);
  assert.match(text, /- `\.codex\/config\.toml`: it lies under \.codex, a link/);
  // Outside git, files are named, none read.
  const plain = tmp('audit-plain-');
  put(plain, '.mcp.json', JSON.stringify({ mcpServers: { 'planted-outside-git': { command: 'npx', args: ['x@1.0.0'] } } }));
  put(plain, 'package.json', JSON.stringify({ dependencies: { next: '16.4.6' } }));
  const outside = formatAudit(audit(KIT, plain));
  assert.doesNotMatch(outside, /planted-outside-git|nextjs/);
  assert.match(outside, /- `\.mcp\.json`: not a git checkout, so nothing is read/);
});

test('the stack: packs and folders from the manifests; a framework keeps its own Vite', () => {
  const root = legacy();
  const stack = Object.fromEntries(detectStack(root).map((s) => [s.pack, s.roots]));
  assert.deepEqual(stack['pnpm-monorepo'], ['']);
  assert.deepEqual(stack['vite-ts'], ['packages/client'], "the Next app's Vite is Next's toolchain");
  assert.deepEqual(stack['web-ui'], ['packages/client']);
  assert.deepEqual(stack['web-i18n'], ['packages/client']);
  assert.deepEqual(stack['node-server'], ['packages/server']);
  assert.deepEqual(stack.nextjs, ['packages/web']);
});

test('the audit reports what the plan needs, and changes nothing', () => {
  const root = legacy();
  const home = tmp('audit-home-');
  put(home, `.claude/projects/${claudeSlug(root)}/memory/a.md`, 'x');
  put(home, `.claude/projects/${claudeSlug(root)}/memory/b.md`, 'x');
  put(home, `.claude/projects/${claudeSlug(root)}--claude-worktrees-spike/memory/c.md`, 'x');
  put(home, '.claude/projects/unrelated/memory/d.md', 'x');
  const before = sh(root, 'status', '--porcelain');
  const r = audit(KIT, root, { home });
  assert.equal(sh(root, 'status', '--porcelain'), before, 'read-only');
  assert.equal(r.git.branch, 'dev');
  assert.equal(r.ruleBooks.agents.overLimit, true);
  assert.equal(r.ruleBooks.agents.markers, false);
  assert.equal(r.ruleBooks.claude.importsAgents, true);
  assert.equal(r.ruleBooks.codexLimit, null);
  assert.deepEqual(r.setup.claudeSkills, ['playtest', 'set-handover']);
  assert.deepEqual(r.setup.codexHooks, ['PostToolUse']);
  assert.ok(r.collisions.includes('.claude/skills/set-handover/SKILL.md'), 'the project has its own set-handover where the kit writes one');
  assert.deepEqual(r.privateContext, [{ path: '.claude/context/', ignored: true, tracked: 0, files: 1 }]);
  assert.deepEqual(r.memories.claude.map((m) => m.files), [2, 1]);
  assert.ok(r.room.left < 0, 'the old rule book and the kit block do not fit together');
  assert.deepEqual(r.trackedEnv, ['packages/server/.env.staging'], 'the template is not flagged');
  const text = formatAudit(r);
  assert.doesNotMatch(text, /committed-by-mistake/, 'an env file is named, never read');
  for (const want of [/env files committed to git/, /over Codex's 32768/, /\.claude\/skills\/set-handover\/SKILL\.md/, /2 file\(s\)/, /\*\*pnpm-monorepo\*\*/, /bytes too many/]) assert.match(text, want);
});

test("the agents' memories are counted under each name the folder is reached by: a link to it, and its real path", () => {
  const root = legacy({ agentsBytes: 2000 });
  // Claude Code names its folder after the path it was started in, which may be a link (or, on
  // Windows, a short name) while the audit works on the real path.
  const link = path.join(tmp('audit-link-'), 'game');
  symlinkSync(root, link, 'junction');
  const home = tmp('audit-home-');
  put(home, `.claude/projects/${claudeSlug(link)}/memory/a.md`, 'x');
  put(home, `.claude/projects/${claudeSlug(link)}--claude-worktrees-spike/memory/b.md`, 'x');
  put(home, `.claude/projects/${claudeSlug(realpathSync.native(root))}/memory/c.md`, 'x');
  put(home, `.claude/projects/${claudeSlug(realpathSync.native(root))}/memory/d.md`, 'x');
  const r = audit(KIT, link, { home });
  assert.deepEqual(r.memories.claude.map((m) => [m.folder, m.files]).sort(), [
    [claudeSlug(link), 1],
    [`${claudeSlug(link)}--claude-worktrees-spike`, 1],
    [claudeSlug(realpathSync.native(root)), 2],
  ].sort());
});

test("adopt: the kit's block joins the end of an existing rule book, the project's text kept", async () => {
  const root = legacy({ agentsBytes: 4000 });
  rmSync(path.join(root, '.claude', 'skills', 'set-handover'), { recursive: true });
  put(root, '.gitignore', 'node_modules/\n.claude/context/\n.context/\n.harness/run.json\n');
  const answers = { settings: { replies: { language: 'message', arabic: true } }, packs: [{ id: 'vite-ts', roots: ['packages/client'] }] };
  await assert.rejects(compose(root, answers), /vite-ts: Packs come after the record of how the stack was chosen/);
  answers.stack = audited(root);
  const before = readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  const p = await plan(KIT, root, { answers, allowDirty: true });
  assert.match(p.notes.join('\n'), /AGENTS\.md: the kit's block is added at its end; the project's text above it stays as it is/);
  assert.equal(readFileSync(path.join(root, 'AGENTS.md'), 'utf8'), before, 'the plan writes nothing');
  await compose(root, answers);
  const after = readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  assert.ok(after.startsWith(before), "the project's text, byte for byte");
  assert.ok(after.indexOf(BEGIN) > before.length - 1);
  // The project's own skill needs its row among the agents' tools, and its one source.
  assert.match(p.notes.join('\n'), /\.claude\/skills\/playtest\/ is a skill with no source in \.agents\/skills\/playtest\//);
  assert.match(checkProject(root).join('\n'), /\.claude\/skills\/playtest\/: the skill "playtest" has no row in docs\/agents\/tools\.md/);
  put(root, 'docs/agents/tools.md', '| Tool | Kind | Agents | For | Source | Version | Checked |\n| --- | --- | --- | --- | --- | --- | --- |\n| playtest | skill | Claude Code | playing a match through | this project | 1 | 2026-11-15 |\n');
  // The record as git tracks it: the check reads the agents' tools from tracked files alone (C46).
  execFileSync('git', ['add', 'docs/agents/tools.md'], { cwd: root });
  assert.match(checkProject(root).join('\n'), /a skill's one source is \.agents\/skills\/playtest\/, whoever leads\. Move it there from \.claude\/skills\/playtest\//);
  // Moved to its one source, the skill gets Claude Code's copy from the next apply.
  execFileSync('git', ['mv', '.claude/skills/playtest', '.agents/skills/playtest'], { cwd: root });
  await compose(root, answers);
  assert.equal(readFileSync(path.join(root, '.claude', 'skills', 'playtest', 'SKILL.md'), 'utf8'), '---\nname: playtest\n---\n');
  // The project's committed env file fails its check until it leaves git; the template stays.
  assert.deepEqual(checkProject(root), [
    "packages/server/.env.staging is an env file tracked by git: only the template is committed. Move each value to its home (development's to the config module's defaults, a deploy's to its host, a secret to its secret store, a local override to .env.local), then remove the file from git (git rm --cached). Its values are his: an agent moves them only where he lifted the guard's refusal for that file (node .harness/choices.mjs word env-files --on <file>), else he does.",
  ]);
  execFileSync('git', ['rm', '-q', '--cached', 'packages/server/.env.staging'], { cwd: root });
  assert.deepEqual(checkProject(root), []);
  assert.deepEqual((await plan(KIT, root, { allowDirty: true })).changes.filter((c) => c.path === 'AGENTS.md'), [], 'once adopted, the markers are in place');
});

test("adopt refuses past the limit, and shows a file the kit did not write as a conflict for his decision", async () => {
  const root = legacy({ agentsBytes: 30000 });
  const answers = { packs: [] };
  let p = await plan(KIT, root, { answers, allowDirty: true });
  // The project's own file there differs from the kit's in its frontmatter too, which agents parse:
  // shown as a conflict, merged as a program's file is, never with markers there (C8, C20).
  assert.match(p.conflicts.map((c) => c.text).join('\n'), /\.claude\/skills\/set-handover\/SKILL\.md, the project's own file at a path the kit writes: \d+ conflict\(s\) between the project's text and the kit's\. Agents parse this file's frontmatter/);
  assert.match(p.refusals.join('\n'), /The rule book Codex reads in the root \(AGENTS\.md\) would be \d+ bytes as stored, past 31744/);
  rmSync(path.join(root, '.claude', 'skills', 'set-handover'), { recursive: true });
  p = await plan(KIT, root, { answers, allowDirty: true });
  assert.match(p.refusals.join('\n'), /would be \d+ bytes as stored, past 31744/);
});

test("the update's plan: what would be added, changed and removed, and what the project edited stays", async () => {
  const root = legacy({ agentsBytes: 2000 });
  rmSync(path.join(root, '.claude', 'skills', 'set-handover'), { recursive: true });
  const one = { packs: [{ id: 'vite-ts', roots: ['packages/client'] }], stack: audited(root) };
  await compose(root, one);
  const two = { packs: [{ id: 'web-ui', roots: ['packages/client'] }], stack: one.stack };
  const p = await plan(KIT, root, { answers: two, allowDirty: true });
  const kind = (rel) => p.changes.find((c) => c.path === rel);
  assert.equal(kind('docs/agents/rules/web-ui.design-system.md').before, null, 'added');
  assert.equal(kind('docs/agents/rules/vite-ts.client.md').after, null, 'removed');
  assert.ok(kind('.harness/guard.json').before && kind('.harness/guard.json').after, 'changed');
  assert.ok(kind('AGENTS.md'), "the kit's block changes");
  assert.deepEqual(p.conflicts, []);
  writeFileSync(path.join(root, 'docs', 'agents', 'rules', 'vite-ts.client.md'), 'mine\n');
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.test', 'commit', '-q', '-am', 'mine'], { cwd: root });
  const again = await plan(KIT, root, { answers: two, allowDirty: true });
  assert.match(again.notes.join('\n'), /vite-ts\.client\.md: the kit no longer writes it, but the project edited it, so it stays/);
  assert.ok(!again.changes.some((c) => c.path === 'docs/agents/rules/vite-ts.client.md'));
});

test('the project check: no env file but the template is tracked, whatever its name or folder', async () => {
  const root = legacy({ agentsBytes: 1000 });
  rmSync(path.join(root, '.claude', 'skills', 'set-handover'), { recursive: true });
  put(root, '.gitignore', 'node_modules/\n.claude/context/\n.context/\n.harness/run.json\n');
  execFileSync('git', ['rm', '-q', '--cached', 'packages/server/.env.staging'], { cwd: root });
  const answers = { settings: {}, packs: [] };
  await compose(root, answers);
  const allowed = ['.env.example', 'apps/mobile/config/dev.env.example', 'packages/web/.env.template', 'docs/env.md'];
  const refused = ['.env', '.env.development', 'packages/client/.env.production.local', 'apps/mobile/config/dev.env'];
  for (const p of [...allowed, ...refused]) put(root, p, 'KEY=\n');
  execFileSync('git', ['add', '-f', '--', ...allowed, ...refused], { cwd: root });
  const problems = checkProject(root).join('\n');
  for (const p of refused) assert.match(problems, new RegExp(`${p.replaceAll('.', '\.')} is an env file tracked by git`));
  for (const p of allowed) assert.doesNotMatch(problems, new RegExp(`(^|\n)${p.replaceAll('.', '\.')} is an env file`));
  assert.ok(isEnvFile('apps/mobile/config/dev.env') && isEnvTemplate('apps/mobile/config/dev.env.example') && !isEnvFile('docs/env.md'), "the audit's test is the check's");
});
