#!/usr/bin/env node
/**
 * His choices in this project: what agents may do here, for the project, for one round or for one
 * case, changed in the conversation, with no kit on the machine. Written by agents-harness into
 * `.harness/choices.mjs`; Node and git only.
 *
 *   node .harness/choices.mjs                                what holds now
 *   node .harness/choices.mjs word "promote:main"            from now on in this project, on his word
 *   node .harness/choices.mjs word "tags,hosted" --round 48  for this round, 48 hours at most (24 unsaid)
 *   node .harness/choices.mjs word force-push --on task/x    for one branch, tag, remote, file or folder
 *   node .harness/choices.mjs word "hosted:<ref>"            for one hosted project: the development one's
 *   node .harness/choices.mjs end                            the round is over: its permissions end
 *   node .harness/choices.mjs own .harness/hooks.mjs "why"   this script is the project's own from now on
 *   node .harness/choices.mjs kit .harness/hooks.mjs         ... and the kit's again
 *
 * The levels are `word` (on his word, with nothing to click), `button` (his word, then his button),
 * `refused` (left to him) and `default` (the kit's own). The lead runs it on his word; the guard lets a
 * narrowing pass and asks his yes, once, for what widens: his button, or a number he types where the
 * lead shows none. What is strict is no choice: the engineering rules, the checks and the gates.
 *
 * Two hooks run it too: `start` tells each session of the lead's what holds, `hear` takes the number he
 * typed (the guard's `askNumber`).
 */

import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUTTONS, HEARS, HOSTED_PROJECT, NEVER, RANK, choiceInWords, holds, isMade, keepNumbers, levelIn, makeChoice, parseChoice, readNumbers } from './guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const ACT_WORDS = {
  push: (lines) => `pushing ${lines.working}, forward only`,
  'delete-merged': (lines) => `deleting a remote branch already on ${lines.working}`,
  tags: () => 'tags',
  remotes: () => 'another remote',
  hosted: () => 'hosted databases, storage, functions and secrets',
  plugins: () => 'a Claude Code plugin in the project',
};

/** The project's own acts with these lines, in words, in the order they are told: `[act, what it is]`. */
const actsInWords = (lines) => [
  ...(lines.working ? ['push', 'delete-merged'].map((act) => [act, ACT_WORDS[act](lines)]) : []),
  ...lines.release.map((line, i) => [`promote:${line}`, `promoting ${i === 0 ? lines.working : lines.release[i - 1]} to ${line}`]),
  ...['tags', 'remotes', 'hosted', 'plugins'].map((act) => [act, ACT_WORDS[act](lines)]),
];

const commandOf = (act) => `\`${act.slice('cmd:'.length).trim()}\``;
/** One hosted project at its level, beside the one `hosted` has: what resets or deletes it goes no further than that. */
const projectOf = (act, level, hosted) => `the hosted project ${act.slice('hosted:'.length)}${RANK[level] > RANK[hosted] ? ' (but to reset, restore or delete it whole)' : ''}`;
const inWords = (act, lines) => {
  if (act.startsWith('cmd:')) return commandOf(act);
  return actsInWords(lines).find(([name]) => name === act)?.[1] ?? NEVER[act] ?? act;
};

/**
 * The project's acts at each level, in words: `{ word, button, refused }`, each a list. A lifted kind of
 * what the guard never does is named where he put it; the rest of them stay refused unsaid. A lead that
 * can show no yes of his (no button, no number) has what would take one among the refused.
 */
export function levelsInWords({ levels, anchor = null, lines, lead }) {
  const out = { word: [], button: [], refused: [] };
  const put = (act, what) => out[levelIn(levels, anchor, act, lines)].push(what);
  const named = [...new Set([levels, anchor].flatMap((l) => [...(l?.grants ?? []), ...(l?.buttons ?? []), ...(l?.refused ?? [])]))];
  const projects = named.filter((act) => HOSTED_PROJECT.test(act));
  for (const [act, what] of actsInWords(lines)) {
    // A hosted project of its own is told beside the rest of them.
    const at = (a) => levelIn(levels, anchor, a, lines);
    if (act === 'hosted') for (const project of projects) put(project, projectOf(project, at(project), at('hosted')));
    put(act, act === 'hosted' && projects.length ? `every other change of ${what}` : what);
  }
  for (const kind of Object.keys(NEVER)) if (levelIn(levels, anchor, kind, lines) !== 'refused') put(kind, `${NEVER[kind]} (lifted here)`);
  for (const act of named.filter((a) => a.startsWith('cmd:'))) put(act, commandOf(act));
  if (!BUTTONS.has(lead) && !HEARS.has(lead)) return { word: out.word, button: [], refused: [...out.button, ...out.refused] };
  return out;
}

const when = (until) => `${until.slice(0, 16).replace('T', ' ')} UTC`;

/** What holds in this project now, in plain words: one sentence a line. */
export function holdsInWords(root, now = Date.now()) {
  const held = holds(root, now);
  if (!held.lead) return ["No guard of the kit's holds this project's lead: each outward act is on his word, asked for in the conversation."];
  const levels = levelsInWords(held);
  const yes = BUTTONS.has(held.lead) ? 'his button' : 'a number he types here';
  const out = [
    `On his word, with nothing to click: ${[held.lines.working ? 'commits, branches, merges and pull requests' : 'edits', ...levels.word].join('; ')}.`,
    ...(levels.button.length ? [`His word, then ${yes}, last in the round after its report: ${levels.button.join('; ')}.`] : []),
    ...(levels.refused.length ? [`Refused to agents, left to him at the round's end with its command: ${levels.refused.join('; ')}.`] : []),
    "What is never done (a forced push, a line's deletion, reset --hard and the like) is refused, unless named above or below.",
  ];
  const hosted = levelIn(held.levels, held.anchor, 'hosted', held.lines, held.given);
  for (const { act, level, on, until } of held.given)
    out.push(
      `Given ${until ? `for this round, until \`end\` or ${when(until)}` : 'until taken back'}${on ? `, for ${on} alone` : ''}: ${HOSTED_PROJECT.test(act) ? projectOf(act, level, hosted) : inWords(act, held.lines)}: ${{ word: 'on his word', button: `with ${yes}`, refused: 'refused to agents' }[level]}.`,
    );
  if (held.own.length) out.push(`The project's own scripts, no longer the kit's: ${held.own.join(', ')}.`);
  return out;
}

/** Why a choice changed nothing, by what `makeChoice` said. */
const WHY = {
  unconfirmed: 'it goes further than he allowed so far, and his yes was not given for it in this command. Run it alone, plainly spelled, so he is asked.',
  'no-answers': 'this project keeps no .harness/answers.json yet: its kit is older than this command. For a round or a case, add --round or --on.',
  elsewhere: 'this shell may not write the git folder, where his choices are kept. Run it outside the sandbox, or he runs it himself.',
  false: 'this folder has no git repository, where his choices are kept.',
};

/** Is this run an agent's (its shell says so)? What an agent sends is never his word. */
const fromAgentsShell = (env = process.env) => Boolean(env.CLAUDECODE) || Object.keys(env).some((k) => /^CODEX_(SANDBOX|THREAD_ID)/.test(k));

/** The words that say yes beside a number. */
const YES = new Set(['yes', 'ok', 'okay', 'approve', 'approved', 'confirm', 'confirmed', 'go', 'نعم', 'موافق', 'تمام', 'أوك', 'اوك', 'أوكي', 'اوكي', 'أكيد', 'اكيد']);

/**
 * The numbers his message says yes to: those of a message that holds nothing else, but for a plain yes.
 * A number inside a sentence (a question about it, a no, a log he pasted) is not an answer. Four digits
 * each, in his own digits or ours.
 */
export function numbersIn(text) {
  const words = String(text ?? '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .toLowerCase()
    .split(/[\s,.!\u060c\u061b]+/)
    .filter(Boolean);
  return words.every((w) => /^\d{4}$/.test(w) || YES.has(w)) ? words.filter((w) => /^\d{4}$/.test(w)) : [];
}

/**
 * His message, heard (P5): each number it says yes to that this session asked for. A choice is made
 * there and then, for the agent's shell may not write where it is kept; any other act waits for the
 * command, which passes once. Returns what to tell the agent, or null.
 */
export function hear(root, event, env = process.env) {
  if (fromAgentsShell(env) || !event?.session_id) return null;
  const said = new Set(numbersIn(event.prompt));
  if (!said.size) return null;
  let gitDir;
  try {
    gitDir = path.resolve(root, execFileSync('git', ['-C', root, 'rev-parse', '--git-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim());
  } catch {
    return null;
  }
  const kept = readNumbers(gitDir);
  const asked = kept.filter((n) => n.session === event.session_id && !n.heard && said.has(n.number));
  if (!asked.length) return null;
  const told = [];
  for (const n of asked) {
    const results = n.choices.map((choice) => [choice, makeChoice(root, choice, { heard: true })]);
    const made = results.filter(([, result]) => result === 'made').map(([choice]) => choice);
    if (made.length) told.push(`He typed ${n.number}: done, ${made.map(choiceInWords).join('; ')}.`);
    for (const [choice, result] of results) if (result !== 'made') told.push(`He typed ${n.number}, and it changed nothing (${choiceInWords(choice)}): ${WHY[String(result)]}`);
    if (n.again) told.push(`He typed ${n.number}: run that same command again, alone; it passes once.`);
  }
  const over = asked.filter((n) => !n.again);
  keepNumbers(gitDir, kept.filter((n) => !over.includes(n)).map((n) => (asked.includes(n) ? { ...n, heard: true, choices: [] } : n)));
  return told.join(' ') || null;
}

/** What a session of the lead's starts with, or null for a worker's and for another agent's. */
export function startText(root, agent) {
  if (existsSync(path.join(root, '.harness', 'run.json'))) return null;
  if (holds(root).lead !== agent) return null;
  return `What agents may do in this project now (his to change here by a word: \`node .harness/choices.mjs\`):\n${holdsInWords(root).map((line) => `- ${line}`).join('\n')}`;
}

function main() {
  const words = process.argv.slice(2);
  const [verb] = words;
  if (verb === 'start' || verb === 'hear') {
    // A hook: it never stops a session, nor a message; an error is silence.
    try {
      const event = JSON.parse(readFileSync(0, 'utf8') || '{}');
      const text = verb === 'hear' ? hear(ROOT, event) : startText(ROOT, words[words.indexOf('--agent') + 1]);
      if (text) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: verb === 'hear' ? 'UserPromptSubmit' : 'SessionStart', additionalContext: text } }));
    } catch {
      // Nothing heard, nothing told.
    }
    return;
  }
  const choice = parseChoice(words, holds(ROOT).lines, ROOT);
  if (choice.problem) {
    console.error(`Nothing changed: ${choice.problem}`);
    process.exitCode = 2;
    return;
  }
  if (choice.verb !== 'show') {
    let result;
    try {
      result = makeChoice(ROOT, choice);
    } catch (error) {
      // A shell that may not write the git folder (Codex's): the hook made what needed no yes, and what he said yes to.
      if (!['EPERM', 'EACCES', 'EBUSY', 'EROFS'].includes(error.code)) throw error;
      result = isMade(ROOT, choice) ? 'made' : 'elsewhere';
    }
    const why = WHY[String(result)];
    if (why) {
      console.error(`Nothing changed: ${why}`);
      process.exitCode = 1;
      return;
    }
    console.log(`Done: ${choiceInWords(choice)}.`);
    if (choice.file || (choice.acts && choice.hours === null && choice.on === null)) console.log('It is in .harness/answers.json: commit that file on his word, so every clone has it.');
  }
  console.log(holdsInWords(ROOT).map((line) => `- ${line}`).join('\n'));
}

/** Whether this file runs as the command itself, its path compared as the file system resolves it (a linked folder on the way). */
function runAsItself(url) {
  try {
    return realpathSync(path.resolve(process.argv[1])) === realpathSync(fileURLToPath(url));
  } catch {
    return path.resolve(process.argv[1]) === fileURLToPath(url);
  }
}

if (process.argv[1] && runAsItself(import.meta.url)) main();
