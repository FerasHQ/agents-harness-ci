/**
 * The profile's conversation in a terminal: the question at install, viewing the default, writing
 * one's own from a few questions, and changing it later (`harness.mjs profile`). `io` is
 * `{ ask(prompt) -> Promise<string>, print(text), open?(file) }`, so the tests drive it with
 * scripted answers.
 */

import { backToDefault, defaultProfile, ownProfile, profileFromAnswers, profilePath, profileProblem, profileSummary, QUESTIONS, shellGuess, writeOwnProfile } from './profile.mjs';
import { readFileSync } from 'node:fs';

const key = async (io, prompt) => (await io.ask(prompt)).trim().toLowerCase();
const changeLine = 'Change it any time: harness.mjs profile';

/**
 * The question at install; returns 'default' or 'own'. An own profile already there is kept.
 * `beforeWrite` runs just before an own profile is written: the install's check run again, so a
 * change made while it asked stops it before anything is written (I4, I8).
 */
export async function chooseAtInstall(kitRoot, io, { home, beforeWrite } = {}) {
  if (ownProfile(home) !== null) {
    io.print(`Profile: your own (${profilePath(home)}), kept. ${changeLine}`);
    return 'own';
  }
  io.print('Your profile: how the agents write to you, show you choices, and work for you.');
  for (;;) {
    const a = await key(io, '  [Enter] use the default   [v] view it first   [o] write your own: ');
    if (a === '') return useDefault(io);
    if (a === 'o') return writeOwn(kitRoot, io, { home, beforeWrite });
    if (a === 'v') {
      const chosen = await viewDefault(kitRoot, io, { home, beforeWrite });
      if (chosen) return chosen;
    }
  }
}

function useDefault(io) {
  io.print(`Profile: the default. ${changeLine}`);
  return 'default';
}

/** The default in short, then in full on asking; returns the choice, or null to ask again. */
async function viewDefault(kitRoot, io, { home, beforeWrite } = {}) {
  const text = defaultProfile(kitRoot);
  io.print(['The default profile, in short:', ...profileSummary(text).map((l) => `  - ${l}`)].join('\n'));
  for (;;) {
    const a = await key(io, '  [Enter] use it   [f] show it in full   [o] write your own: ');
    if (a === '') return useDefault(io);
    if (a === 'o') return writeOwn(kitRoot, io, { home, beforeWrite });
    if (a === 'f') io.print(text);
  }
}

/** A few questions, the profile they make shown, then saved, edited or asked again; `beforeWrite` runs just before it is saved. */
export async function writeOwn(kitRoot, io, { home, beforeWrite } = {}) {
  for (;;) {
    const answers = {};
    for (const [i, q] of QUESTIONS.entries()) {
      const first = q.id === 'shell' ? shellGuess() : 0;
      const others = q.options.map((o, n) => ({ ...o, n })).filter((o) => o.n !== first);
      const found = q.id === 'shell' ? ' (found on this machine)' : '';
      const line = [`[Enter] ${q.options[first].label}${found}`, ...others.map((o, k) => `[${k + 2}] ${o.label}`)].join('   ');
      const a = await key(io, `${i + 1}/${QUESTIONS.length + 1} ${q.ask}\n    ${line}: `);
      const pick = Number(a);
      answers[q.id] = a === '' || !Number.isInteger(pick) || pick < 2 || pick > others.length + 1 ? first : others[pick - 2].n;
    }
    const note = await io.ask(`${QUESTIONS.length + 1}/${QUESTIONS.length + 1} Anything else the agents should know about you? (optional)\n    > `);
    const text = profileFromAnswers(kitRoot, answers, note);
    io.print(['Your profile:', ...profileSummary(text).map((l) => `  - ${l}`)].join('\n'));
    for (;;) {
      const a = await key(io, '  [Enter] save it   [e] edit it in your editor   [r] answer again: ');
      if (a === 'r') break;
      if (a === '' || a === 'e') {
        beforeWrite?.();
        const file = writeOwnProfile(text, home);
        if (a === 'e') await editInPlace(io, file);
        io.print(`Profile: your own, saved in ${file}. ${changeLine}`);
        return 'own';
      }
    }
  }
}

/** Opens the profile for him to edit, and waits until it is a profile again. */
async function editInPlace(io, file) {
  io.open?.(file);
  for (;;) {
    try {
      await io.ask(`  Edit ${file} in your editor, save it, then press Enter here: `);
    } catch (error) {
      // Saved already: the terminal closing here says so, never that nothing was written.
      if (error?.closed) throw Object.assign(new Error(`The terminal closed before an answer: your profile is in ${file}, as you left it; nothing else was written.`), { closed: true });
      throw error;
    }
    const problem = profileProblem(readFileSync(file, 'utf8'));
    if (!problem) return;
    io.print(`  Not yet: ${problem}`);
  }
}

/** `harness.mjs profile`: the profile this machine composes, and what can change it. */
export async function profileMenu(kitRoot, io, { home } = {}) {
  const own = ownProfile(home);
  io.print(own === null ? 'Profile: the default (the kit\'s).' : `Profile: your own (${profilePath(home)}).`);
  const choices = own === null ? '  [v] view   [o] write your own   [Enter] leave: ' : '  [v] view   [e] edit in your editor   [o] answer the questions again   [d] back to the default   [Enter] leave: ';
  for (;;) {
    const a = await key(io, choices);
    if (a === '') return own === null ? 'default' : 'own';
    if (a === 'v') io.print(own ?? defaultProfile(kitRoot));
    if (a === 'o') return after(io, await writeOwn(kitRoot, io, { home }));
    if (own !== null && a === 'e') {
      await editInPlace(io, profilePath(home));
      return after(io, 'own');
    }
    if (own !== null && a === 'd') {
      const kept = backToDefault(home);
      io.print(`Profile: the default. Your own is kept beside it, as ${kept}.`);
      return after(io, 'default');
    }
  }
}

function after(io, chosen) {
  io.print("Projects take this at their next /harness-update, which shows the change first (a project names its profile in its answers: \"profile\": \"own\" or \"default\").");
  return chosen;
}
