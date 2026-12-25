/**
 * The kit's render entry point, and the contract every later kit version keeps. From this
 * version's own files (`kitRoot`), a project's answers, what the project holds that the kit reads,
 * as git tracks it (its own packs and skills, `.mcp.json`, its own lines of `.gitignore`), and the
 * owner's own profile, it returns everything this version writes into the project; it writes
 * nothing. The plan calls it on the kit's commit, read from its git objects (`lib/versions.mjs`),
 * and keeps the kit's own text it rendered in the project (`.harness/base.json`), the base of the
 * next update's merge (`lib/plan.mjs`): no older version is ever rendered again. Its shape changes
 * only with `CONTRACT`.
 *
 * The rendering:
 * - `files`: path → text, the files the kit owns whole;
 * - `copies`: path → its source's path, for each file of `files` that copies a project's own skill;
 * - `block`: the kit's block in `AGENTS.md`;
 * - `json`: path → the kit's keys in an agent's settings file, merged by key;
 * - `sections`: path → `{ begin, end, text }`, the kit's marked part of a project's file, or null;
 * - `seeds`: path → text, the project's starter files, written only where missing;
 * - `folders`: the private context's folders, made where missing;
 * - `renames`: old path → new path, the files this version moved (`mechanism/renames.json`);
 * - `notes`: what the project should know; `adapters`, `codexMcp`: what was wired.
 */

import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { agentId, AGENTS } from './agents.mjs';
import { buildOutputs } from './compose.mjs';

import { normalize } from './markdown.mjs';
import { findSection, git } from './merge.mjs';
import { CONTEXT_FOLDERS, contextReadme, GITIGNORE_BEGIN, GITIGNORE_END, gitignoreSection, ownLines, WORKTREE_INCLUDE } from './scaffold.mjs';
import { CODEX_MCP_BEGIN, CODEX_MCP_END, codexMcpSection, codexServers } from '../project/check.mjs';

export const CONTRACT = 1;

/** Where the kit declares the files it renamed. */
export const RENAMES_FILE = 'mechanism/renames.json';

/** The project's own files the rendering reads: each only as git tracks it (C46). */
const READS = ['.gitignore', '.mcp.json', '.codex/config.toml'];

/** Everything this kit version writes into the project; see the header for its shape. */
export function render({ kitRoot, answers, projectRoot = null, profileText = null, withUnproven = false }) {
  const at = (rel) => path.join(projectRoot, ...rel.split('/'));
  // A file git does not track is never read (C46): the plan refuses one at a path it writes.
  const tracked = projectRoot ? trackedOf(projectRoot, READS) : new Set();
  const read = (rel) => (tracked.has(rel) && existsSync(at(rel)) ? readFileSync(at(rel), 'utf8') : null);
  // The kit's section of .gitignore as this rendering writes it. The copies of the project's own
  // skills are judged by the ignore rules in the plan, against the .gitignore it writes (C22, C40).
  const ignoreSection = gitignoreSection(answers?.envTemplate ?? '.env.example', ownLines(read('.gitignore')));
  const out = buildOutputs(kitRoot, answers, { projectRoot, profileText, withUnproven });
  const notes = [...out.notes];
  const json = agentSettings(out.adapters, out.notices, agentId(out.inputs.settings.agents.lead), { withUnproven });
  let codex = null;
  if (out.codexMcp && projectRoot && !tracked.has('.mcp.json') && existsSync(at('.mcp.json'))) {
    // Codex's copy of MCP servers git does not track (C11): never read, the section left as it is.
    notes.push(".mcp.json is not tracked by git, so the kit does not read it, and the kit's section of .codex/config.toml stays as it is (it mirrors a tracked .mcp.json only): add .mcp.json to git to have it mirrored.");
    codex = keptSection(read('.codex/config.toml'));
  } else if (out.codexMcp) codex = codexSection(read('.mcp.json'), read('.codex/config.toml'));
  return {
    contract: CONTRACT,
    files: out.files,
    copies: out.copies,
    block: out.block,
    json,
    sections: {
      '.gitignore': { begin: GITIGNORE_BEGIN, end: GITIGNORE_END, text: ignoreSection },
      '.codex/config.toml': codex,
    },
    seeds: { 'CLAUDE.md': '@AGENTS.md\n', '.worktreeinclude': WORKTREE_INCLUDE, '.context/README.md': contextReadme() },
    folders: CONTEXT_FOLDERS.map((name) => `.context/${name}/`),
    renames: renames(kitRoot),
    own: out.inputs.own,
    notes,
    adapters: out.adapters,
    codexMcp: out.codexMcp,
  };
}

/** Which of these files git tracks in the project (the index's, so one added but not committed counts). */
function trackedOf(projectRoot, rels) {
  const r = git(['-C', projectRoot, 'ls-files', '-z', '--', ...rels.map((rel) => `:(literal)${rel}`)]);
  return new Set(r.status === 0 ? r.stdout.toString('utf8').split('\0').filter(Boolean) : []);
}

/** The kit's section of `.codex/config.toml` as it stands, rendered again unchanged; null when it has none. */
function keptSection(configText) {
  const found = configText === null ? null : findSection(configText, '.codex/config.toml');
  if (!found) return null;
  const text = normalize(found.text);
  return { begin: CODEX_MCP_BEGIN, end: CODEX_MCP_END, text: text.endsWith('\n') ? text : `${text}\n` };
}

/** Claude Code's folder of a project's sessions and memory: its absolute path, each character not a letter or a digit a dash. */
export const claudeProjectDir = (root, home = os.homedir(), env = process.env) =>
  path.join(env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects', path.resolve(root).replace(/[^a-zA-Z0-9]/g, '-'));

/**
 * The kit's keys in each agent's settings file: the guard's hook entry, the update notice's when it
 * is on, and, for the lead, his choices': what holds told at
 * each session's start, and his number heard where it shows no button (last in their lists: Codex
 * trusts each hook by its place and its text, so the ones before it stay trusted); nothing for an
 * agent the kit does not wire.
 */
export function agentSettings(adapters, notices, lead = null, { withUnproven = false } = {}) {
  const json = {};
  for (const [id, agent] of Object.entries(AGENTS)) {
    const hooks = {};
    if (adapters.includes(id)) {
      // The guard's hook refusing when it gives no answer, where that was proven (or for its proof).
      const closed = agent.guard.failClosed && (agent.guard.failClosed.proven || withUnproven) ? agent.guard.failClosed.hook : null;
      hooks.PreToolUse = [closed ? { ...agent.guard.entry, hooks: agent.guard.entry.hooks.map((hook) => ({ ...hook, ...closed })) } : agent.guard.entry];
      const choice = (part) => id === lead && part?.proven && part.entry;
      const heard = [choice(agent.choices.hear)].filter(Boolean);
      const started = [notices.includes(id) && agent.notice.entry, choice(agent.choices.start)].filter(Boolean);
      if (heard.length) hooks.UserPromptSubmit = heard;
      if (started.length) hooks.SessionStart = started;
    }
    // Its memory off where it takes part, as its guard, once that was proven (or for its proof).
    const memory = adapters.includes(id) && agent.memory && (agent.memory.proven || withUnproven) ? agent.memory.settings : {};
    json[agent.guard.file] = Object.keys(hooks).length ? { ...memory, hooks } : { ...memory };
  }
  return json;
}

/**
 * Codex's copy of the project's MCP servers, the kit's section of `.codex/config.toml`, or null
 * with nothing to mirror. Throws when `.mcp.json` is not JSON, or names a server the config's own
 * part defines too.
 */
function codexSection(mcpText, configText) {
  if (mcpText === null) return null;
  const made = codexMcpSection(mcpText);
  if (made.error) throw new Error(made.error);
  if (!made.section) return null;
  // The config's own part is read past any section the kit keeps there, whatever its marker says.
  const twice = codexServers(ownLines(configText ?? '')).map((s) => s.name).filter((n) => made.mirrored.includes(n));
  if (twice.length)
    throw new Error(`.codex/config.toml defines ${twice.join(', ')} outside the kit's section, and .mcp.json names it too. Keep one: .mcp.json, which the kit mirrors for Codex.`);
  return { begin: CODEX_MCP_BEGIN, end: CODEX_MCP_END, text: made.section };
}

/** The files this version renamed, old path → new path; none when it declares none. */
function renames(kitRoot) {
  const file = path.join(kitRoot, ...RENAMES_FILE.split('/'));
  if (!existsSync(file)) return {};
  const data = JSON.parse(normalize(readFileSync(file, 'utf8')));
  const map = data?.renames ?? {};
  if (map === null || typeof map !== 'object' || Array.isArray(map) || !Object.values(map).every((v) => typeof v === 'string'))
    throw new Error(`${RENAMES_FILE}: "renames" maps each old path to its new path.`);
  return map;
}
