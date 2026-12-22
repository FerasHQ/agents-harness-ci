/**
 * The developer's profile: how the agents write to him, show him choices and work for him. The
 * kit's default is `rules/working-with-the-developer.md`; a person who wants their own writes it
 * once on their machine (`~/.harness/profile.md`, by `install` or `profile`), and each project
 * that names it (`"profile": "own"` in its answers) composes it in. Like the kit itself, the file
 * on the machine is only a source: no agent reads it at run time; the project holds its copy.
 */

import { closeSync, constants, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { linkOnTheWay } from './install.mjs';

export const DEFAULT_PROFILE = 'rules/working-with-the-developer.md';

const normalize = (text) => text.replace(/^﻿/, '').replace(/\r\n?/g, '\n');

/** Where a person's own profile lives on their machine. */
export function profilePath(home = os.homedir()) {
  return path.join(home, '.harness', 'profile.md');
}

/** The kit's default profile, as text. */
export function defaultProfile(kitRoot) {
  return normalize(readFileSync(path.join(kitRoot, ...DEFAULT_PROFILE.split('/')), 'utf8'));
}

/** A person's own profile, or null when they keep the default. */
export function ownProfile(home = os.homedir()) {
  const file = profilePath(home);
  return existsSync(file) ? normalize(readFileSync(file, 'utf8')) : null;
}

/**
 * The profile text a project composes: null for the kit's default (the composer reads it as it
 * always has), the person's own when the project's answers name it. Throws when the answers name
 * an own profile this machine does not hold, before anything is written.
 */
export function profileFor(inputs, home = os.homedir()) {
  if ((inputs?.profile ?? 'default') === 'default') return null;
  const own = ownProfile(home);
  if (own === null)
    throw new Error(`This project composes its owner's own profile, and ${profilePath(home)} is not on this machine: copy it there, or set "profile" to "default" in the answers.`);
  const problem = profileProblem(own);
  if (problem) throw new Error(`${profilePath(home)}: ${problem}`);
  return own;
}

/** Why a profile's text cannot be composed, or null when it can: read as the composer reads it (a byte-order mark an editor saved, and CR line ends, set aside). */
export function profileProblem(text) {
  const read = normalize(text);
  if (!/^# \S/m.test(read)) return 'a profile starts with its title, a line beginning with "# ".';
  if (!/^- \*\*/m.test(read)) return 'a profile holds its rules as bullets, each starting with "- **".';
  return null;
}

/** One line per rule of a profile: the bold lead of each bullet. */
export function profileSummary(text) {
  return [...normalize(text).matchAll(/^- \*\*(.+?)\*\*/gm)].map((m) => m[1].replace(/[:;,.]$/, ''));
}

/**
 * The questions a person answers to write their own profile. Each one starts from the kit's
 * default and, for an answer other than the first, puts its own rule in place of the default's
 * rule with that lead; the rest of the default stays.
 */
export const QUESTIONS = [
  {
    id: 'answers',
    ask: 'How should answers read?',
    lead: 'Write so he understands the first time:',
    options: [
      { label: 'outcome first, short', rule: null },
      { label: 'full explanations', rule: '- **Write so he understands the first time:** the outcome first, then the full explanation: the reasons, the steps and the terms, each defined at first use; never "as I said".' },
    ],
  },
  {
    id: 'choices',
    ask: 'When there is a choice to make?',
    lead: 'Decisions as clear choices:',
    options: [
      { label: 'options, your recommendation first', rule: null },
      { label: 'pick the best and tell me', rule: '- **Decisions taken for him:** pick the best option yourself, then tell him what you chose and why in one line; ask only when the choice is his by the project\'s settings (cost, scope, an outward act).' },
    ],
  },
  {
    id: 'routine',
    ask: 'Routine work?',
    lead: 'Do the routine work yourself;',
    options: [
      { label: 'do it, ask only what needs me', rule: null },
      { label: 'ask before each step', rule: '- **Ask before each step:** say what you will do next and wait for his yes before doing it; a human step gets numbered steps with the exact URL, screen, field and on-screen label, each command explained first.' },
    ],
  },
  {
    id: 'shell',
    ask: 'Your shell?',
    lead: 'Commands run as written in his shell:',
    options: [
      { label: 'Windows PowerShell 5.1', rule: null },
      { label: 'PowerShell 7', rule: '- **Commands run as written in his shell:** PowerShell 7 (`&&` and `||` work); no bash-only syntax unless you name the other shell.' },
      { label: 'bash or zsh (macOS, Linux, WSL)', rule: '- **Commands run as written in his shell:** bash or zsh; no PowerShell syntax unless you name the other shell.' },
    ],
  },
];

/** The shell this machine most likely runs commands in, as the index of the shell question's option. */
export function shellGuess(platform = process.platform, env = process.env) {
  if (platform !== 'win32') return 2;
  return /PowerShell\\7|pwsh/i.test(env.PSModulePath ?? '') && !/WindowsPowerShell\\v1\.0\\Modules$/i.test(env.PSModulePath ?? '') ? 1 : 0;
}

/** A person's own profile from their answers (`{ id: optionIndex }`) and an optional note. */
export function profileFromAnswers(kitRoot, answers = {}, note = '') {
  let text = defaultProfile(kitRoot);
  for (const q of QUESTIONS) {
    const rule = q.options[answers[q.id] ?? 0]?.rule;
    if (!rule) continue;
    const start = text.indexOf(`- **${q.lead}`);
    if (start < 0) throw new Error(`The default profile has no rule "${q.lead}" for the question "${q.ask}".`);
    const next = text.slice(start + 1).search(/\n(?:- \*\*|#|\n)/);
    const end = next < 0 ? text.length : start + 1 + next;
    text = text.slice(0, start) + rule + text.slice(end);
  }
  text = text.replace(/^> The developer's profile:[\s\S]*?\n\n/m, "> Their own profile, written from the kit's default and their answers. Edit it freely: the\n> project takes a change at its next update.\n\n");
  const extra = String(note ?? '').trim();
  if (extra) text = text.trimEnd() + `\n- **Also, in his own words:** ${extra.replace(/\s+/g, ' ')}\n`;
  return text.endsWith('\n') ? text : text + '\n';
}


/**
 * Writes a person's own profile; returns its path. One already there is kept beside it first, under
 * a name of its own, so no profile of his is ever lost; the file is written whole, never through a
 * link (`~/.harness/profile.md` a link is refused) nor into a file a hard link shares.
 */
export function writeOwnProfile(text, home = os.homedir(), now = new Date()) {
  const problem = profileProblem(text);
  if (problem) throw new Error(problem);
  const file = profilePath(home);
  const linked = linkOnTheWay(home, file);
  if (linked) throw new Error(`${linked.replaceAll('\\', '/')} is a link: the kit writes no profile through one. Edit your profile where the link leads, or remove the link.`);
  mkdirSync(path.dirname(file), { recursive: true });
  const body = text.endsWith('\n') ? text : text + '\n';
  // The one there kept first, a copy beside it: the profile is never missing while it is replaced.
  if (existsSync(file) && normalize(readFileSync(file, 'utf8')) !== normalize(body)) keepBeside(file, now, false);
  const temp = `${file}.${process.pid}-${Date.now()}.new`;
  writeFileSync(temp, body, { encoding: 'utf8', flag: 'wx' });
  renameSync(temp, file);
  return file;
}

/**
 * Keeps a profile beside it, under a dated name of its own (I8): a name taken whole or not at all,
 * so two writes at once never keep two profiles under one name, nor one over another kept. A copy,
 * the profile staying until it is replaced whole; or the profile itself set aside (`move`) into the
 * name taken first. Returns that name, or null when the profile went meanwhile (another write set it
 * aside, keeping it).
 */
function keepBeside(file, now, move) {
  // His own day, as his clock reads it.
  const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  for (let n = 1; ; n++) {
    const name = `${file}.${day}${n > 1 ? `-${n}` : ''}.bak`;
    try {
      if (move) closeSync(openSync(name, 'wx'));
      else copyFileSync(file, name, constants.COPYFILE_EXCL);
    } catch (error) {
      if (error.code === 'EEXIST') continue;
      if (error.code === 'ENOENT' && !move) return null;
      throw error;
    }
    if (!move) return name;
    try {
      renameSync(file, name);
      return name;
    } catch (error) {
      rmSync(name, { force: true });
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
}

/** Back to the kit's default: the own profile is kept beside, renamed, never deleted nor written over another kept one. */
export function backToDefault(home = os.homedir(), now = new Date()) {
  const file = profilePath(home);
  const linked = linkOnTheWay(home, file);
  if (linked) throw new Error(`${linked.replaceAll('\\', '/')} is a link: the kit sets no profile aside through one. Do it where the link leads, or remove the link.`);
  if (!existsSync(file)) return null;
  return keepBeside(file, now, true);
}
