/**
 * The audit of an existing project, before the kit touches it: read-only, it changes nothing.
 * It reports what the agent and the developer need to write the plan (`mechanism/adopt.md`): the
 * git state, the rule books and their sizes, the agents' own setup and every path where it
 * collides with what the kit writes, the private context, the agents'
 * private memories (counted, never read), the stack it finds with the packs it suggests, and
 * the room left in `AGENTS.md` once the kit's block is in.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentTools, launchedPackage } from '../project/check.mjs';
import { buildOutputs, CODEX_LIMIT, findBlock } from './compose.mjs';

const posix = (p) => p.replaceAll('\\', '/');

/** An env file: `.env`, `.env.<name>` or `<name>.env`, in any folder (the same test as `.harness/check.mjs`). */
export const isEnvFile = (p) => /(^|\/)(\.env(\.[^/]+)?|[^/]+\.env)$/.test(p);
/** A template: an env file ending in `.example`, `.sample` or `.template`, which holds names only. */
export const isEnvTemplate = (p) => /\.(example|sample|template)$/.test(p);

/** git, read-only: `GIT_OPTIONAL_LOCKS=0` keeps `git status` from refreshing the project's index. */
function git(root, args) {
  try {
    const env = { ...process.env, GIT_OPTIONAL_LOCKS: '0' };
    const out = execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', env, maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] });
    return { ok: true, out: args.includes('-z') ? out : out.trim() };
  } catch (error) {
    return { ok: false, out: '', error: ((error.stderr?.toString() ?? '').split('\n').find((l) => l.trim()) ?? '').replace(/^fatal:\s*/, '').trim() };
  }
}

const list = (dir) => (existsSync(dir) && statSync(dir).isDirectory() ? readdirSync(dir).sort() : []);

/**
 * How the audit reads the project (C46, C30): only the files git tracks, never through a link, on
 * disk or as git stores one (mode 120000); outside git, none at all. Each file it would have read
 * and did not is kept with why (`notRead`), for the report to name; a folder's names are listed,
 * never through a link. What a file holds is never in the report unless git tracks it.
 */
export function projectReader(root, inGit = git(root, ['rev-parse', '--is-inside-work-tree']).ok) {
  const at = (rel) => path.join(root, ...rel.split('/'));
  const tracked = new Set();
  const stored = new Set();
  if (inGit)
    for (const entry of git(root, ['ls-files', '-s', '-z']).out.split('\0')) {
      const tab = entry.indexOf('\t');
      if (tab < 0) continue;
      tracked.add(entry.slice(tab + 1));
      if (entry.startsWith('120000')) stored.add(entry.slice(tab + 1));
    }
  const notRead = new Map();
  const linkOf = (rel) => {
    const parts = rel.split('/');
    for (let i = 1; i <= parts.length; i++) {
      const part = parts.slice(0, i).join('/');
      if (stored.has(part)) return part;
      try {
        if (lstatSync(at(part)).isSymbolicLink()) return part;
      } catch {
        return null;
      }
    }
    return null;
  };
  const isFile = (rel) => existsSync(at(rel)) && !statSync(at(rel)).isDirectory();
  const readable = (rel) => {
    if (!isFile(rel)) return false;
    const link = inGit ? linkOf(rel) : null;
    const why = !inGit ? 'not a git checkout, so nothing is read' : link ? `it lies under ${link}, a link` : !tracked.has(rel) ? 'git does not track it' : null;
    if (why) notRead.set(rel, why);
    return !why;
  };
  const text = (rel) => (readable(rel) ? readFileSync(at(rel), 'utf8') : null);
  const dir = (rel) => {
    if (!existsSync(at(rel)) || !statSync(at(rel)).isDirectory()) return false;
    const link = linkOf(rel);
    if (link) notRead.set(`${rel}/`, `it lies under ${link}, a link`);
    return !link;
  };
  return {
    notRead,
    exists: (rel) => existsSync(at(rel)),
    size: (rel) => (isFile(rel) ? statSync(at(rel)).size : null),
    has: readable,
    text,
    json: (rel) => {
      const t = text(rel);
      if (t === null) return null;
      try {
        return JSON.parse(t);
      } catch {
        return null;
      }
    },
    dir,
    names: (rel) => (dir(rel) ? readdirSync(at(rel)).sort() : []),
  };
}

/** The folder name Claude Code gives a working folder under `~/.claude/projects/` (measured). */
export const claudeSlug = (folder) => path.resolve(folder).replace(/[^A-Za-z0-9-]/g, '-');

/**
 * The private memories the agents keep for this folder and its worktrees: counted, never read.
 * Claude Code names its folder after the path it was started in, which may be a link to the
 * folder (or, on Windows, a short name), so each name the folder was reached by is looked under.
 */
export function memories(projectRoots, home = os.homedir()) {
  const base = path.join(home, '.claude', 'projects');
  const roots = [...new Set([projectRoots].flat())];
  const own = roots.map(claudeSlug);
  const worktreeSlugs = roots.flatMap((root) => [`${claudeSlug(root)}--claude-worktrees-`, `${claudeSlug(path.dirname(root))}-${path.basename(root).replace(/[^A-Za-z0-9-]/g, '-')}-worktrees-`]);
  const folders = list(base).filter((name) => own.includes(name) || worktreeSlugs.some((p) => name.startsWith(p)));
  const claude = folders
    .map((name) => ({ folder: name, files: list(path.join(base, name, 'memory')).length }))
    .filter((m) => m.files > 0);
  const codexDb = path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'memories_1.sqlite');
  return { claude, codex: existsSync(codexDb) ? { file: posix(codexDb), bytes: statSync(codexDb).size } : null };
}

/** The workspace's package folders: the root, and those pnpm-workspace.yaml or "workspaces" name. */
function packageFolders(root, r) {
  const globs = [];
  for (const m of (r.text('pnpm-workspace.yaml') ?? '').matchAll(/^\s*-\s*['"]?([^'"\s#]+)['"]?\s*$/gm)) globs.push(m[1]);
  const rootPkg = r.json('package.json');
  const workspaces = Array.isArray(rootPkg?.workspaces) ? rootPkg.workspaces : rootPkg?.workspaces?.packages ?? [];
  globs.push(...workspaces);
  const folders = new Set(['']);
  for (const g of globs) {
    const clean = posix(g).replace(/^\.\//, '');
    if (clean.endsWith('/*')) {
      const parent = clean.slice(0, -2);
      for (const name of r.names(parent)) if (existsSync(path.join(root, parent, name, 'package.json'))) folders.add(`${parent}/${name}`);
    } else if (!clean.includes('*') && existsSync(path.join(root, clean, 'package.json'))) folders.add(clean);
  }
  return [...folders];
}

/** Signals in a package's dependencies, and the pack each one points to. */
const SIGNALS = [
  ['nextjs', ['next']],
  ['astro', ['astro']],
  ['vite-ts', ['vite']],
  ['supabase', ['@supabase/supabase-js', '@supabase/ssr']],
  ['r3f', ['@react-three/fiber']],
  ['web-ui', ['tailwindcss', '@tailwindcss/vite', '@tailwindcss/postcss']],
  ['web-i18n', ['next-intl', 'i18next', 'react-i18next', 'react-intl', '@formatjs/intl']],
  ['node-server', ['fastify', 'express', 'ws', 'socket.io', 'hono']],
  ['storage-media', ['@aws-sdk/client-s3']],
];

/** The stack the project shows: suggested packs with their folders, the evidence, the versions. */
export function detectStack(root, r = projectReader(root)) {
  const found = new Map();
  const add = (pack, folder, evidence) => {
    if (!found.has(pack)) found.set(pack, { pack, roots: new Set(), evidence: [] });
    const entry = found.get(pack);
    entry.roots.add(folder);
    entry.evidence.push(evidence);
  };
  for (const folder of packageFolders(root, r)) {
    const pkg = r.json(folder ? `${folder}/package.json` : 'package.json');
    if (!pkg) continue;
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const where = folder || '.';
    for (const [pack, names] of SIGNALS) {
      for (const name of names) if (deps[name]) add(pack, folder, `${where}: ${name} ${deps[name]}`);
    }
  }
  // A Vite app inside a Next or Astro app is that framework's own toolchain, not the client pack.
  const vite = found.get('vite-ts');
  if (vite) {
    for (const r of [...vite.roots]) if (found.get('nextjs')?.roots.has(r) || found.get('astro')?.roots.has(r)) vite.roots.delete(r);
    if (!vite.roots.size) found.delete('vite-ts');
  }
  if (existsSync(path.join(root, 'pnpm-workspace.yaml'))) add('pnpm-monorepo', '', 'pnpm-workspace.yaml');
  for (const folder of ['', ...r.names('packages').map((n) => `packages/${n}`), ...r.names('apps').map((n) => `apps/${n}`)]) {
    if (existsSync(path.join(root, folder, 'pubspec.yaml'))) add('flutter', folder, `${folder || '.'}: pubspec.yaml`);
  }
  if (existsSync(path.join(root, 'supabase', 'config.toml'))) add('supabase', '', 'supabase/config.toml');
  return [...found.values()].map((e) => ({ pack: e.pack, roots: [...e.roots].sort(), evidence: e.evidence })).sort((a, b) => a.pack.localeCompare(b.pack));
}

/** The audit, as data. */
export function audit(kitRoot, start, { home = os.homedir() } = {}) {
  // On its real path, as git names its files.
  const projectRoot = realpathSync.native(start);
  const report = { project: posix(path.resolve(start)) };

  const inside = git(projectRoot, ['rev-parse', '--is-inside-work-tree']);
  // Only what git tracks, never through a link; outside git nothing is read (C46, C30).
  const r = projectReader(projectRoot, inside.ok);
  const has = (rel) => r.exists(rel);
  report.git = inside.ok
    ? {
        repo: true,
        branch: git(projectRoot, ['rev-parse', '--abbrev-ref', 'HEAD']).out,
        uncommitted: git(projectRoot, ['status', '--porcelain']).out.split('\n').filter(Boolean).length,
        origin: git(projectRoot, ['remote', 'get-url', 'origin']).out.replace(/\/\/[^@/]+@/, '//') || null,
      }
    : { repo: has('.git'), error: inside.error || null };

  const agentsText = r.text('AGENTS.md');
  let markers = false;
  try {
    markers = agentsText !== null && findBlock(agentsText.replace(/\r\n?/g, '\n')) !== null;
  } catch {
    markers = 'broken';
  }
  const codexConfig = r.text('.codex/config.toml') ?? '';
  const sized = (rel) => r.size(rel);
  const claudeText = r.text('CLAUDE.md');
  report.ruleBooks = {
    // A rule book git does not track is measured, never read: its markers are not known.
    agents: agentsText !== null ? { bytes: Buffer.byteLength(agentsText, 'utf8'), overLimit: Buffer.byteLength(agentsText, 'utf8') > CODEX_LIMIT, markers } : sized('AGENTS.md') === null ? null : { bytes: sized('AGENTS.md'), overLimit: sized('AGENTS.md') > CODEX_LIMIT, markers: 'not read' },
    claude: sized('CLAUDE.md') === null ? null : { bytes: sized('CLAUDE.md'), importsAgents: claudeText === null ? 'not read' : /^@AGENTS\.md\s*$/m.test(claudeText) },
    nested: inside.ok ? git(projectRoot, ['ls-files', '-z', '--', ':(glob)**/AGENTS.md']).out.split('\0').filter((p) => p && p !== 'AGENTS.md') : [],
    codexLimit: Number(/^\s*project_doc_max_bytes\s*=\s*(\d+)/m.exec(codexConfig)?.[1]) || null,
  };

  const settings = r.json('.claude/settings.json');
  const codexHooks = r.json('.codex/hooks.json');
  report.setup = {
    claudeSettings: settings ? { keys: Object.keys(settings), hooks: Object.keys(settings.hooks ?? {}), disableAllHooks: settings.disableAllHooks === true } : null,
    claudeRules: r.names('.claude/rules'),
    claudeSkills: r.names('.claude/skills'),
    claudeAgents: r.names('.claude/agents'),
    claudeCommands: r.names('.claude/commands'),
    claudeHooks: r.names('.claude/hooks'),
    codexHooks: codexHooks ? Object.keys(codexHooks.hooks ?? {}) : null,
    codexConfig: has('.codex/config.toml'),
    agentsSkills: r.names('.agents/skills'),
    mcp: has('.mcp.json'),
    docsRules: r.names('docs/agents/rules'),
    harness: has('.harness'),
  };
  // The agents' tools already here, each to be checked like a new one at adoption.
  report.tools = agentTools(projectRoot, {}, r).found.map((tool) => {
    const pkg = tool.kind === 'MCP server' && !tool.url ? launchedPackage(tool.command, tool.args) : null;
    return { file: tool.file, kind: tool.kind, name: tool.name, start: tool.url ? 'remote' : pkg ? (pkg.version ? `pinned ${pkg.spec}` : `**not pinned**: ${pkg.spec}`) : null };
  });

  const ignored = (rel) => inside.ok && git(projectRoot, ['check-ignore', '-q', rel]).ok;
  const tracked = (rel) => (inside.ok ? git(projectRoot, ['ls-files', '-z', '--', rel]).out.split('\0').filter(Boolean).length : 0);
  report.privateContext = ['.context', '.claude/context', '.claude/plans']
    .filter(has)
    .map((rel) => ({ path: `${rel}/`, ignored: ignored(`${rel}/`), tracked: tracked(rel), files: r.names(rel).length }));
  report.memories = memories([path.resolve(start), projectRoot], home);
  // Env files git tracks (a template excepted): named, never opened.
  report.trackedEnv = inside.ok ? git(projectRoot, ['ls-files', '-z']).out.split('\0').filter((p) => isEnvFile(p) && !isEnvTemplate(p)) : [];

  report.stack = detectStack(projectRoot, r);
  const packs = report.stack.map((s) => ({ id: s.pack, roots: s.roots.length ? s.roots : [''] }));
  let block = null;
  let collisions = [];
  try {
    const outputs = buildOutputs(kitRoot, { settings: { replies: { language: 'message', arabic: true } }, packs });
    block = Buffer.byteLength(outputs.block, 'utf8');
    collisions = Object.keys(outputs.files).filter((p) => has(p));
  } catch (error) {
    report.composeProblem = error.message;
  }
  report.room = block === null ? null : { kitBlock: block, projectNow: report.ruleBooks.agents?.bytes ?? 0, left: CODEX_LIMIT - block - (report.ruleBooks.agents?.bytes ?? 0) };
  report.collisions = collisions;
  // What it would have read and did not, each named with why (C46, C30).
  report.notRead = [...r.notRead].map(([rel, why]) => ({ path: rel, why })).sort((a, b) => a.path.localeCompare(b.path));
  return report;
}

/** The audit as the Markdown report the agent keeps in `.context/rounds/` and shows him. */
export function formatAudit(r) {
  const yes = (b) => (b ? 'yes' : 'no');
  const lines = [`# Audit of ${r.project}`, '', 'Read-only: nothing was changed.', ''];
  if (r.trackedEnv.length) {
    lines.push('## First: env files committed to git', '');
    lines.push(`- ${r.trackedEnv.map((p) => `\`${p}\``).join(', ')}: git tracks them, so whatever they hold is in the repository's history. They were not opened. The developer checks whether they hold secrets; a secret that was committed is rotated, not just removed.`);
    lines.push("- Only the env template is committed. Each value moves to its home (development's to the config module's defaults, a deploy's to its host's configuration, a secret to its secret store, a local override to `.env.local`), then the file leaves git. The project's check fails until then.", '');
  }
  lines.push('## Git', '');
  if (r.git.repo && r.git.branch) lines.push(`- Branch \`${r.git.branch}\`, ${r.git.uncommitted} uncommitted change(s); origin ${r.git.origin ? `\`${r.git.origin}\`` : 'none'}.`);
  else lines.push(r.git.repo ? `- git cannot read this repository: ${r.git.error}.` : '- Not a git repository.');
  lines.push('', '## Rule books', '');
  const a = r.ruleBooks.agents;
  const known = (v) => (v === 'not read' ? 'not read' : yes(v));
  lines.push(a ? `- \`AGENTS.md\`: ${a.bytes} bytes${a.overLimit ? `, **over Codex's ${CODEX_LIMIT}: Codex reads only the first ${CODEX_LIMIT}**` : ''}; the kit's markers: ${a.markers === 'broken' ? 'broken' : known(a.markers)}.` : '- No `AGENTS.md`.');
  lines.push(r.ruleBooks.claude ? `- \`CLAUDE.md\`: ${r.ruleBooks.claude.bytes} bytes; imports \`AGENTS.md\`: ${known(r.ruleBooks.claude.importsAgents)}.` : '- No `CLAUDE.md`.');
  if (r.ruleBooks.nested.length) lines.push(`- Other \`AGENTS.md\` files: ${r.ruleBooks.nested.map((p) => `\`${p}\``).join(', ')}.`);
  lines.push(`- Codex's \`project_doc_max_bytes\`: ${r.ruleBooks.codexLimit ?? 'not set (32 KiB)'}.`);
  lines.push('', "## The agents' setup", '');
  const s = r.setup;
  const named = (label, items) => items.length && lines.push(`- ${label}: ${items.map((i) => `\`${i}\``).join(', ')}.`);
  if (s.claudeSettings) lines.push(`- \`.claude/settings.json\`: keys ${s.claudeSettings.keys.join(', ')}; hooks ${s.claudeSettings.hooks.join(', ') || 'none'}${s.claudeSettings.disableAllHooks ? '; **disableAllHooks is on**' : ''}.`);
  named('Claude Code rules', s.claudeRules);
  named('Claude Code skills', s.claudeSkills);
  named('Claude Code subagents', s.claudeAgents);
  named('Claude Code commands', s.claudeCommands);
  named('Claude Code hook scripts', s.claudeHooks);
  if (s.codexHooks) lines.push(`- \`.codex/hooks.json\`: hooks ${s.codexHooks.join(', ') || 'none'}.`);
  if (s.codexConfig) lines.push('- `.codex/config.toml` is present.');
  named('Codex skills', s.agentsSkills);
  if (s.mcp) lines.push('- `.mcp.json` is present.');
  named('Rule files in `docs/agents/rules/`', s.docsRules);
  if (s.harness) lines.push('- `.harness/` exists already.');
  lines.push('', "## The agents' tools", '');
  lines.push(
    r.tools.length
      ? r.tools.map((x) => `- ${x.kind} \`${x.name}\` (\`${x.file}\`)${x.start ? `: ${x.start}` : ''}.`).join('\n') +
          '\n- Each is checked like a new one (`mechanism/prepare-after-stack.md`, step 6), then recorded in `docs/agents/tools.md` or removed.'
      : '- None found.',
  );
  if (r.notRead?.length) {
    lines.push('', 'Not read, so nothing they hold is in this report (the audit reads only what git tracks, never through a link):');
    for (const n of r.notRead) lines.push(`- \`${n.path}\`: ${n.why}.`);
  }
  lines.push('', '## Where the kit would write over something', '');
  lines.push(r.collisions.length ? r.collisions.map((p) => `- \`${p}\``).join('\n') : '- Nothing: no path the kit writes exists yet.');
  lines.push('', '## Private context', '');
  lines.push(r.privateContext.length ? r.privateContext.map((c) => `- \`${c.path}\`: ${c.files} entr${c.files === 1 ? 'y' : 'ies'}; ignored by git: ${yes(c.ignored)}; tracked files: ${c.tracked}.`).join('\n') : '- None found.');
  lines.push('', "## The agents' private memories (counted, not read)", '');
  lines.push(r.memories.claude.length ? r.memories.claude.map((m) => `- Claude Code, \`${m.folder}\`: ${m.files} file(s).`).join('\n') : '- Claude Code: none for this folder or its worktrees.');
  lines.push(r.memories.codex ? `- Codex keeps every project's memories in one database (\`${r.memories.codex.file}\`, ${r.memories.codex.bytes} bytes), not per folder.` : '- Codex: no memories database.');
  lines.push('', '## The stack', '');
  lines.push(r.stack.length ? r.stack.map((p) => `- **${p.pack}**, in ${p.roots.map((x) => `\`${x || '.'}\``).join(', ')}: ${p.evidence.join('; ')}.`).join('\n') : '- No pack signal found.');
  lines.push('', '## Room in AGENTS.md', '');
  if (r.room) {
    lines.push(`- The kit's block for these packs: ${r.room.kitBlock} bytes; the project's text now: ${r.room.projectNow} bytes.`);
    lines.push(r.room.left >= 0 ? `- Room left under Codex's ${CODEX_LIMIT}: ${r.room.left} bytes.` : `- **${-r.room.left} bytes too many:** the project's own part must shrink (move its details into on-demand rule files) before the kit's block fits.`);
  } else lines.push(`- Not measured: ${r.composeProblem}`);
  lines.push('');
  return lines.join('\n');
}
