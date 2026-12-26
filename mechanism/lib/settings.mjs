/**
 * The project settings (`rules/settings.md`): their defaults, their validation, and their
 * rendering into the plain sentences composed into a project's `AGENTS.md`. Each sentence
 * carries the meaning its setting has in "How each setting reads", so the project needs
 * nothing else to read it.
 */

import { levelsInWords as inWords } from '../project/choices.mjs';
import { NEVER, actsToName, asList, isAct, nameable } from '../project/guard.mjs';
import { agentId } from './agents.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
  replies: { language: 'message', arabic: false },
  approval: { mode: 'round' },
  owner: 'developer',
  act: 'repository',
  branches: { working: 'dev', release: ['main'] },
  grants: [],
  buttons: [],
  refused: [],
  lockedDecisions: [],
  roles: [],
  constraints: [],
  agents: { lead: 'Claude Code', workers: ['Codex'] },
  digits: 'latin',
  ports: {},
});

/**
 * The settings an earlier kit knew and this one dropped, each with why: an update takes them out of a
 * project's answers and says so (`lib/plan.mjs`); set by hand, each is refused with its reason.
 */
export const RETIRED = Object.freeze({
  discussionMode:
    "the discussion-mode trial was removed (it misheard his words both ways); the rule on discussions stays, held by the agents' conduct",
});

/** The settings without those this kit dropped: `{ settings, dropped }`, `dropped` naming each with why. */
export function withoutRetired(settings) {
  if (settings === null || typeof settings !== 'object' || Array.isArray(settings)) return { settings, dropped: [] };
  const dropped = Object.keys(RETIRED).filter((key) => Object.hasOwn(settings, key));
  if (!dropped.length) return { settings, dropped };
  const kept = { ...settings };
  for (const key of dropped) delete kept[key];
  return { settings: kept, dropped: dropped.map((key) => `${key}: ${RETIRED[key]}`) };
}

const LEVELS = ['grants', 'buttons', 'refused'];

const OWNERS = {
  developer: 'the developer (his own product)',
  client: 'a client',
  manager: 'a manager',
};

/** The settings with every missing value filled from the defaults; throws on a bad value. */
export function resolveSettings(input = {}) {
  const retired = Object.keys(input).filter((k) => Object.hasOwn(RETIRED, k));
  if (retired.length) throw new Error(`Setting ${retired.map((k) => `${k}: ${RETIRED[k]}`).join('; ')}; take it out of the answers.`);
  const unknown = Object.keys(input).filter((k) => !Object.hasOwn(DEFAULT_SETTINGS, k));
  if (unknown.length) throw new Error(`Unknown setting: ${unknown.join(', ')}.`);
  const s = { ...structuredClone(DEFAULT_SETTINGS), ...structuredClone(input) };
  const fail = (what) => {
    throw new Error(`Setting ${what}.`);
  };
  if (typeof s.replies?.language !== 'string' || !s.replies.language) fail('replies.language must name "message" or a language');
  if (typeof s.replies.arabic !== 'boolean') fail('replies.arabic must be true or false');
  if (s.approval?.mode === 'gated') {
    if (typeof s.approval.word !== 'string' || !s.approval.word) fail('approval.word must name the approval word');
  } else if (s.approval?.mode !== 'round') fail('approval.mode must be "round" or "gated"');
  if (!Object.hasOwn(OWNERS, s.owner)) fail(`owner must be one of ${Object.keys(OWNERS).join(', ')}`);
  if (!['repository', 'repository-and-machine'].includes(s.act)) fail('act must be "repository" or "repository-and-machine"');
  if (s.branches !== null) {
    if (typeof s.branches?.working !== 'string' || !s.branches.working) fail('branches.working must name the working line');
    if (!Array.isArray(s.branches.release) || !s.branches.release.length || !s.branches.release.every((b) => typeof b === 'string' && b))
      fail('branches.release must list at least one release line');
  }
  // Each a list, or the same as text ("push, tags"): a shell passes that whole, whatever it does to quotes.
  const lines = linesOf(s);
  const named = new Map();
  for (const key of LEVELS) {
    const list = Array.isArray(s[key]) && !s[key].every((v) => typeof v === 'string') ? null : asList(s[key]);
    if (!list) fail(`${key} must list acts: the project's (${nameable(lines).slice(0, -Object.keys(NEVER).length).join(', ')}, hosted:<one Supabase project's ref, its 20 letters>), what the guard never does by its kind (as its refusal names it), or a command, cmd:<its first words>`);
    s[key] = list;
    for (const act of list) {
      const command = act.startsWith('cmd:');
      if (!isAct(act, lines)) fail(`${key} names "${act}", which is none of the acts a level may name (${actsToName(lines)})`);
      if (command && key === 'grants') fail(`grants names ${act}: a command the project names takes his button or is refused, so it goes in buttons or refused`);
      if (named.has(act)) fail(`levels name ${act} twice (${named.get(act)} and ${key}): an act has one level`);
      named.set(act, key);
    }
  }
  for (const key of ['lockedDecisions', 'roles', 'constraints']) {
    if (!Array.isArray(s[key]) || !s[key].every((v) => typeof v === 'string' && v)) fail(`${key} must be a list of sentences`);
  }
  if (typeof s.agents?.lead !== 'string' || !s.agents.lead) fail('agents.lead must name the lead');
  if (!Array.isArray(s.agents.workers) || !s.agents.workers.every((w) => typeof w === 'string' && w)) fail('agents.workers must be a list');
  if (!['latin', 'native'].includes(s.digits)) fail('digits must be "latin" or "native"');
  if (s.ports === null || typeof s.ports !== 'object' || Array.isArray(s.ports)) fail('ports must map each app to its port');
  const taken = new Map();
  for (const [app, port] of Object.entries(s.ports)) {
    // A message names the field, never the value given (C46).
    if (!/^[a-z][a-z0-9-]*$/.test(app)) fail('ports: each app is named with lowercase letters, digits and hyphens, a letter first, and one is not');
    if (!Number.isInteger(port) || port < 1024 || port > 65535) fail(`ports.${app} must be a whole number from 1024 to 65535`);
    if (taken.has(port)) fail(`ports.${taken.get(port)} and ports.${app} take the same port: each app takes its own`);
    taken.set(port, app);
  }
  return s;
}

const list = (items) => (items.length ? items.join('; ') : 'none');

/** The lines the guard holds for these settings. */
const linesOf = (s) => (s.branches ? { working: s.branches.working, release: s.branches.release } : { working: null, release: [] });

/** The project's acts at each level, in words, as its answers give them (`project/choices.mjs`): `{ word, button, refused }`. */
export function levelsInWords(input) {
  const s = resolveSettings(input);
  return inWords({ levels: s, lines: linesOf(s), lead: agentId(s.agents.lead) });
}

/** The settings as the Markdown section composed into `AGENTS.md`. */
export function renderSettings(input) {
  const s = resolveSettings(input);
  const lines = [];

  const replies =
    s.replies.language === 'message'
      ? 'Replies: in the language of his message (technical terms do not count); an explicit request ("answer in Arabic") holds for the rest of the session.'
      : `Replies: always in ${s.replies.language}.`;
  lines.push(
    replies +
      ' Files, instructions, briefs and prompts are in English; a draft for someone else is in its reader\'s language; a study document he asks for is in the language he asks for.' +
      (s.replies.arabic ? ' Arabic replies follow the Arabic language pack.' : ''),
  );

  lines.push(
    s.approval.mode === 'round'
      ? 'Approval: a go covers the round, and the outward acts it names.'
      : `Approval: gated; before any file of the work is written (the private records, the handover and the project's logs excepted), describe the end state in the conversation and wait for his word "${s.approval.word}"; a go covers the outward acts it names.`,
  );

  lines.push(
    `Owner of the outcome: ${OWNERS[s.owner]}` +
      (s.owner === 'developer'
        ? '.'
        : '; what changes what they get, pay, promise or risk is theirs to decide: he brings it to them, and agents act on his word. Names and details live in the private context, never here.'),
  );

  lines.push(
    s.act === 'repository'
      ? 'Agents act in this repository only; never on remote servers unless a round grants it.'
      : 'Agents act in this repository and on his machine: a change he asked to keep stays, recorded, and the rest is left as it was found; never on remote servers unless a round grants it.',
  );

  if (s.branches === null) {
    lines.push('Branches: none; this project does not use git: the rules on commits, branches, pushes, worktrees and the commit gate do not apply, the handover is read against the files, and one agent works at a time.');
  } else {
    const chain = [s.branches.working, ...s.branches.release].join(' → ');
    lines.push(
      `Branches: work on ${s.branches.working}; ${chain}, each promotion a fast-forward. A worker pushes only its own branch.`,
    );
  }

  // Who sets the levels and which command says them; none is copied here, where it would go stale at his next word (P6).
  lines.push(
    agentId(s.agents.lead)
      ? `Outward acts: what passes on his word, takes his button${agentId(s.agents.lead) === 'codex' ? ' (where no button shows, the number he types in the chat)' : ''} or is refused is told as each session starts; \`node .harness/choices.mjs\` says and changes it.`
      : `Outward acts: each on his word; no guard of the kit's holds ${s.agents.lead}, and every other agent leaves them to it or to him, but a worker's commit and push of its own branch.`,
  );

  lines.push(`Locked decisions: ${list(s.lockedDecisions)}.`);
  lines.push(`Project roles: ${list(s.roles)}.`);
  lines.push(`Standing constraints: ${list(s.constraints)}. A constraint he states once holds until he lifts it, kept in the project's part of this file.`);

  lines.push(
    s.agents.workers.length
      ? `Agents: ${s.agents.lead} leads; ${s.agents.workers.join(' and ')} ${s.agents.workers.length > 1 ? 'work' : 'works'}.`
      : `Agents: ${s.agents.lead} alone; it leads and may use its own subagents as workers.`,
  );
  const unknown = [s.agents.lead, ...s.agents.workers].filter((n) => !agentId(n));
  if (unknown.length)
    lines.push(`${unknown.join(' and ')} ${unknown.length > 1 ? 'are' : 'is'} not in the kit's registry of agents yet: the rule book only, as far as ${unknown.length > 1 ? 'each reads' : 'it reads'} AGENTS.md; no guard, no task runner.`);

  lines.push(
    s.digits === 'latin'
      ? 'Digits: Latin digits in every locale; Arabic-Indic input is normalised.'
      : "Digits: each locale's own digits; Arabic-Indic input is normalised.",
  );

  const ports = Object.entries(s.ports);
  if (ports.length) {
    const each = ports.map(([app, port]) => `${app} on port ${port}`).join(', ');
    lines.push(`Dev servers: ${each}; each fails rather than move to another port (\`strictPort\`); tests take port 0.`);
  }

  return ['# Project settings', '', ...lines.map((l) => `- ${l}`), ''].join('\n');
}
