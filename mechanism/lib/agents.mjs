/**
 * The agents the kit knows, and what each one gets in a project: how it reads the rule book,
 * where its skills live, where its MCP servers live, the guard's adapter, and the task runner that
 * runs it as a worker. Every part says whether its live proof passed (`mechanism/proofs.md`); an
 * unproven part ships disabled, and the composer wires it only when asked to for that proof
 * (`--with-unproven`).
 *
 * The roles are the project's choice, never the agent's: any agent here can lead a conversation,
 * and any agent whose runner was proven can take a task as a worker. An agent the registry does
 * not hold gets the rule book only as far as it reads `AGENTS.md`, and nothing else, until its
 * entry and its proofs are built.
 */

/**
 * The hook command that runs the guard and refuses the call whenever the guard cannot run (a file
 * missing, moved or broken). Measured on 2026-11-16: a hook command that fails lets the call
 * through, in Claude Code (any exit code but 2) and in Codex (no JSON answer). So the command is a
 * launcher: it loads the guard and runs it, and any failure to do so answers "deny" the way the
 * agent reads it (Claude Code: exit code 2 with the reason on stderr; Codex: the JSON answer).
 * What no launcher can catch (Node not starting, no answer in its time) Claude Code refuses by the
 * hook's `onFailure: "block"` (`npm run proof:fail-closed`); Codex has no such switch.
 * No double quote, dollar sign or backtick inside, so every shell passes it to Node unchanged.
 */
export function guardCommand(agent, base, failExit) {
  // Where the guard cannot run, the way out is his, said where the agent reads it (A2): Codex's text stays as it was, for it trusts a hook by its text.
  const out = agent === 'codex' ? '' : ' Tell him, and never look for a way round it: he restores it with git restore .harness, in a terminal of his own.';
  const deny = `(e) => { const r = 'The project guard did not run (' + (e && (e.code || e.message)) + '), so the call is refused until it does.${out}'; process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: r } })); process.stderr.write(r); process.exit(${failExit}); }`;
  return `node -e "import(require('url').pathToFileURL(require('path').resolve(${base}, '.harness/guard.mjs')).href).then((g) => g.main()).catch(${deny})" -- --agent ${agent}`;
}

export const AGENTS = {
  claude: {
    name: 'Claude Code',
    match: /claude/i,
    rulebook: '`CLAUDE.md`, which imports `AGENTS.md`',
    skills: { dir: '.claude/skills', proven: true },
    mcp: { file: '.mcp.json', proven: true },
    guard: {
      proven: true,
      file: '.claude/settings.json',
      entry: {
        matcher: '*',
        hooks: [{ type: 'command', command: guardCommand('claude', "process.env.CLAUDE_PROJECT_DIR || '.'", 2), timeout: 30 }],
      },
      // A hook that gives no answer (Node not starting, the launcher crashing, no answer in its time) refuses the
      // call: written into the guard's hook once `npm run proof:fail-closed` passed on the version shipped for.
      failClosed: { proven: false, hook: { onFailure: 'block' } },
    },
    worker: { proven: true },
    // Its auto memory off in the project (R4), so what an agent learns is written where every agent reads it;
    // `npm run proof:continuity` measures that it is off (no memory folder reported as a session starts).
    memory: { proven: true, settings: { autoMemoryEnabled: false } },
    // The note at a session's start (R1), and again after a compact or a clear: Claude Code trusts no hook by its text.
    notice: {
      proven: true,
      entry: { matcher: 'startup|resume|clear|compact', hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR"/.harness/notice.mjs --agent claude', timeout: 15 }] },
    },
    // His choices: what holds, told at each session's start (a compact's included). His button says yes here.
    choices: {
      start: { proven: true, entry: { matcher: 'startup|resume|clear|compact', hooks: [{ type: 'command', command: 'node "$CLAUDE_PROJECT_DIR"/.harness/choices.mjs start --agent claude', timeout: 15 }] } },
    },
  },
  codex: {
    name: 'Codex',
    match: /codex/i,
    rulebook: '`AGENTS.md`',
    skills: { dir: '.agents/skills', proven: true },
    mcp: { file: '.codex/config.toml', proven: false },
    guard: {
      proven: true,
      file: '.codex/hooks.json',
      // Codex has no such switch: its hooks fail open, and it trusts each by its place and text.
      entry: { matcher: '.*', hooks: [{ type: 'command', command: guardCommand('codex', "'.'", 0), timeout: 30 }] },
    },
    worker: { proven: true },
    notice: {
      proven: true,
      entry: { matcher: 'startup|resume', hooks: [{ type: 'command', command: 'node .harness/notice.mjs --agent codex', timeout: 15 }] },
    },
    // The same, and the number he types, heard: Codex shows no button.
    choices: {
      start: { proven: true, entry: { matcher: 'startup|resume|clear|compact', hooks: [{ type: 'command', command: 'node .harness/choices.mjs start --agent codex', timeout: 15 }] } },
      hear: { proven: true, entry: { hooks: [{ type: 'command', command: 'node .harness/choices.mjs hear --agent codex', timeout: 15 }] } },
    },
  },
};

/** The registry's id for an agent's name in the settings, or null for an agent it does not hold. */
export function agentId(name) {
  return Object.keys(AGENTS).find((id) => AGENTS[id].match.test(String(name ?? ''))) ?? null;
}

/** The project's agents in the settings' order: the lead first, then the workers. */
export function projectAgents(settings) {
  const names = [settings?.agents?.lead, ...(settings?.agents?.workers ?? [])].filter(Boolean);
  return names.map((name, i) => ({ name, id: agentId(name), role: i === 0 ? 'lead' : 'worker' }));
}

/**
 * Where a skill's one source lives in a project, whoever leads: `.agents/skills/<name>/`, the
 * folder Codex reads. Every other agent's skills folder gets an identical copy, generated from it
 * by the kit (Claude Code reads only `.claude/skills/`).
 */
export const SKILLS_SOURCE = '.agents/skills';

/** What each of the project's agents gets, for him to read before he chooses: one line each. */
export function capabilities(settings) {
  return projectAgents(settings).map(({ name, id, role }) => {
    if (!id) return { name, role, id: null, line: `${name} (${role}): not in the kit's registry yet; it gets the rule book as far as it reads AGENTS.md, and no guard, no task runner, no skills or MCP servers of the project, until its entry and its proofs are built.` };
    const a = AGENTS[id];
    const yes = (part) => (part.proven ? 'proven' : 'not proven yet, so off');
    const line = [
      `${name} (${role}): reads ${a.rulebook}`,
      `skills in \`${a.skills.dir}/\``,
      `MCP servers in \`${a.mcp.file}\` (${a.mcp.proven ? 'proven' : 'not proven yet'})`,
      `the guard ${yes(a.guard)}`,
      `as a worker, its runner ${yes(a.worker)}`,
    ].join('; ');
    return { name, role, id, line: `${line}.` };
  });
}
