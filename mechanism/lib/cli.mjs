/**
 * agents-harness: the kit's command line, which `bin/harness.mjs` starts once it has checked the
 * Node it runs on. Node and git only, no dependencies, any operating system. In a project, run it
 * from the project with `.` as the project; a subfolder finds the repository's root. Every command
 * and option is read by one parser: an unknown or misspelled one is refused with the valid ones
 * listed, before anything runs. `<command> --help` says what a command is for, and writes nothing.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn, spawnSync } from 'node:child_process';
import { buildOutputs, CHECK_FILE, CODEX_LIMIT, LOCK_FILE } from './compose.mjs';
import { AGENTS, capabilities } from './agents.mjs';
import { counts, REVIEW_FILE, rules } from './coverage.mjs';
import { audit, formatAudit } from './audit.mjs';
import { promote } from './promote.mjs';
import { setup } from './setup.mjs';
import { CHANNEL_WORDS, install, installPlan, isCache, preflight, refresh, rewriteSkills, uninstallCommand, unmarkedReason } from './install.mjs';
import { packChoices } from './scaffold.mjs';
import { answer, ANSWERS_FILE, projectRoot, readJsonFile } from './answers.mjs';
import { withoutRetired } from './settings.mjs';
import { entriesUnder, isTracked, linkRefusals } from './bounds.mjs';
import { apply, formatPlan, plan } from './plan.mjs';
import { hookState, waivesHooks } from '../project/hooks.mjs';
import { chooseAtInstall, profileMenu, writeOwn } from './profile-cli.mjs';
import { backToDefault, DEFAULT_PROFILE, defaultProfile, ownProfile, profilePath } from './profile.mjs';

const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLI = 'harness.mjs';

const PLAN_OPTIONS = {
  '--answers': { value: '<file.json>', why: 'the answers for a first composition, or all of them replaced; written to .harness/answers.json' },
  '--with-unproven': { why: 'also wire the parts whose live proof has not passed, for that proof only' },
  '--allow-dirty': { why: "render the kit's uncommitted content: the kit's own proofs only" },
};

/**
 * Every command: its arguments (`<required>`, `[optional]`), its options, and why it exists, in
 * one sentence. The parser, the help and the refusals all read this table.
 */
export const COMMANDS = {
  install: { group: 'On a machine', args: [], options: { '--channel': { value: 'main|release', why: 'every change pushed to the kit (main, the default, asked of no one), or its releases only; a rerun keeps it' }, '--profile': { value: 'default|own', why: "the kit's default profile (your own, if any, kept beside it), or one's own written from a few questions" } }, why: "checks the tools, shows what it will write, asks for the profile alone, then writes the entry skills and marks the kit's clone at ~/.harness/kit as its cache; nothing else on the machine" },
  uninstall: { group: 'On a machine', args: [], options: { '--yes': { why: 'remove what it shows without asking: with no terminal, nothing goes without it' }, '--with-profile': { why: 'remove your own profile too, which it keeps otherwise' } }, why: 'shows what the install made (the entry skills, the cache, its record), then removes it on your word, leaving the machine as it was' },
  profile: { group: 'On a machine', args: ['[show|path|default]'], options: {}, why: 'shows, edits or resets the profile this machine composes into its projects' },
  refresh: { group: 'On a machine', args: [], options: {}, why: "moves the kit's cache to its channel's latest (the pushed main, or the latest release), then rewrites the entry skills whose text the kit changed" },
  skills: { group: 'On a machine', args: [], options: {}, why: "rewrites the entry skills the kit wrote whose text this kit changed, and only those; the refresh runs it" },
  packs: { group: 'In a project', args: [], options: {}, why: 'lists the packs the kit holds, once the stack is chosen' },
  plan: { group: 'In a project', args: ['<project>'], options: PLAN_OPTIONS, why: 'shows every write the kit would make in the project, as a unified diff with a plan id, and writes nothing' },
  apply: { group: 'In a project', args: ['<project>', '<plan-id>'], options: PLAN_OPTIONS, why: 'writes exactly the plan that id names, given the same options, and refuses if the project or the kit changed since' },
  answer: { group: 'In a project', args: ['<project>', '[key]', '[value]'], options: {}, why: "shows the project's answers or one of them, or changes one (its value as JSON, or as text), checked like the whole; a plan then shows what it changes" },
  audit: { group: 'In a project', args: ['<project>'], options: {}, why: 'reads an existing project before the kit touches it, and changes nothing' },
  review: { group: 'In a project', args: ['<project>'], options: { '--answers': { value: '<file.json>', why: 'the answers to build it from, before the project has its own' } }, why: 'prints the checklist of the rules no tool holds, for its packs, and writes nothing' },
  coverage: { group: 'In a project', args: [], options: {}, why: "counts how the kit's rules are held: by a tool, by review, by the agents' conduct" },
  agents: { group: 'In a project', args: ['[project]'], options: { '--answers': { value: '<file.json>', why: 'the answers to read the agents from' } }, why: 'says what each agent gets: the rule book, skills, MCP servers, the guard, the worker runner' },
  setup: { group: 'In a project', args: ['<project>', '[setup-id]'], options: { '--with-unproven': { why: 'also write the CI starter, whose proof on GitHub has not passed' } }, why: "shows, then with its id writes, the packs' tools after an apply: starter files that load the kit's enforcers, scripts, dev dependencies, the hooks" },
  check: { group: 'In a project', args: ['<project>'], options: {}, why: "runs the project's own checks (.harness/check.mjs)" },
  size: { group: 'In a project', args: ['<project>'], options: {}, why: "measures AGENTS.md against Codex's limit" },
  promote: { group: 'In a kit session', args: ['<project>', '<id>'], options: { '--into': { value: '<kit clone>', why: 'the clone to copy into, when not this one' } }, why: "checks a project's own pack and copies it into the kit's rules/stacks/<id>/" },
};

/** A refusal of the command line itself: said with the valid choices, exit code 2. */
class Usage extends Error {}

/** One command's usage line. */
function usage(name) {
  const c = COMMANDS[name];
  const options = Object.entries(c.options).map(([o, spec]) => (spec.value ? `[${o} ${spec.value}]` : `[${o}]`));
  return [CLI, name, ...c.args, ...options].join(' ');
}

/** The help: every command, or one with its options. */
function help(name) {
  if (name) {
    const c = COMMANDS[name];
    const options = Object.entries(c.options).map(([o, spec]) => `  ${spec.value ? `${o} ${spec.value}` : o}: ${spec.why}.`);
    return [`${usage(name)}`, '', `It ${c.why}.`, ...(options.length ? ['', 'Options:', ...options] : [])].join('\n');
  }
  const out = [`${CLI}: the agents-harness command line. "${CLI} <command> --help" says more about one.`];
  for (const group of [...new Set(Object.values(COMMANDS).map((c) => c.group))]) {
    out.push('', `${group}:`);
    for (const [cmd, c] of Object.entries(COMMANDS)) if (c.group === group) out.push(`  ${usage(cmd).slice(CLI.length + 1)}`, `      ${c.why}.`);
  }
  return out.join('\n');
}

/** The command line read strictly: `{ command, args, options, help }`; throws `Usage` on anything it does not know. */
function parse(argv) {
  const [command, ...rest] = argv;
  if (command === undefined || command === '--help' || command === '-h' || command === 'help') return { help: true };
  if (!Object.hasOwn(COMMANDS, command)) throw new Usage(`Unknown command "${command}". The commands: ${Object.keys(COMMANDS).join(', ')}.`);
  const spec = COMMANDS[command];
  const valid = Object.keys(spec.options);
  const args = [];
  const options = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--') {
      args.push(...rest.slice(i + 1));
      break;
    }
    if (a === '--help' || a === '-h') return { command, help: true };
    if (!a.startsWith('-') || a === '-') {
      args.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const name = eq > 0 ? a.slice(0, eq) : a;
    if (!valid.includes(name)) throw new Usage(`Unknown option "${name}" for ${command}. ${valid.length ? `Its options: ${valid.join(', ')}.` : 'It takes no option.'}\n${usage(command)}`);
    if (Object.hasOwn(options, name)) throw new Usage(`${name} is given twice.\n${usage(command)}`);
    if (spec.options[name].value) {
      const v = eq > 0 ? a.slice(eq + 1) : rest[++i];
      if (v === undefined || v === '' || (eq < 0 && v.startsWith('--'))) throw new Usage(`${name} needs a value: ${spec.options[name].value}.\n${usage(command)}`);
      options[name] = v;
    } else {
      if (eq > 0) throw new Usage(`${name} takes no value.\n${usage(command)}`);
      options[name] = true;
    }
  }
  const required = spec.args.filter((x) => x.startsWith('<')).length;
  if (args.length < required || args.length > spec.args.length)
    throw new Usage(`${command} takes ${spec.args.length ? spec.args.join(' ') : 'no argument'}${args.length > spec.args.length ? `, not "${args.slice(spec.args.length).join(' ')}"` : ''}.\n${usage(command)}`);
  return { command, args, options };
}

/** A terminal conversation for the profile: one readline for the whole run. */
function terminal() {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const open = (file) => {
    // Explorer on Windows: the path is one argument, never read by cmd (an & or a % in it stays a name).
    const [cmd, args] = process.platform === 'win32' ? ['explorer.exe', [file]] : process.platform === 'darwin' ? ['open', ['-t', file]] : ['xdg-open', [file]];
    try {
      // No program to open it with (none installed, or none on the PATH) is no stop: the path is printed, and he opens it himself.
      const child = spawn(cmd, args, { detached: true, stdio: 'ignore', windowsHide: true });
      child.on('error', () => {});
      child.unref();
    } catch {
      // No opener: the path is printed, and he opens it himself.
    }
  };
  // A terminal that closes before an answer (Ctrl+D, a pipe run dry) decides nothing: the command stops, saying so.
  let shut = false;
  rl.on('close', () => {
    shut = true;
  });
  const ask = (prompt) =>
    new Promise((resolve, reject) => {
      const closed = () => reject(Object.assign(new Error('The terminal closed before an answer: nothing was written.'), { closed: true }));
      if (shut) return closed();
      rl.once('close', closed);
      rl.question(prompt).then(
        (answer) => {
          rl.off('close', closed);
          resolve(answer);
        },
        (error) => {
          rl.off('close', closed);
          reject(error);
        },
      );
    });
  return { io: { ask, print: (text) => console.log(text), open }, close: () => rl.close() };
}

/**
 * The answers file an option names: a relative path from the folder he runs the command in, else
 * from the project's root (C5); one found in neither is named.
 */
function answersOption(project, file) {
  const places = [path.resolve(file), ...(path.isAbsolute(file) || !project ? [] : [path.resolve(project, file)])];
  const found = places.find((p) => existsSync(p));
  if (found) return readJsonFile(found, file);
  throw new Error(`The answers file "${file}" is not found ${places.length > 1 ? `from this folder (${process.cwd()}) or from the project's root (${project})` : `at ${places[0]}`}.`);
}

/**
 * One of the kit's files in the project, for the commands that only read it, read only as git
 * tracks it (C46): one there that git does not track yet is named, once, and never read.
 */
const untrackedNamed = new Set();
function trackedJson(project, rel) {
  const file = path.join(project, ...rel.split('/'));
  if (!existsSync(file)) return null;
  if (!isTracked(project, rel)) {
    if (!untrackedNamed.has(rel)) console.error(`${rel} is not tracked by git yet, so it is not read: commit it, or pass --answers <file.json>.`);
    untrackedNamed.add(rel);
    return null;
  }
  return readJsonFile(file, rel);
}

/**
 * The answers of a project for the commands that only read them: its answers file, else its lock, each as git
 * tracks it; a setting this kit dropped is read past (the next plan takes it out, and says why).
 */
function projectAnswers(project, file) {
  if (file) return answersOption(project, file);
  const held = trackedJson(project, ANSWERS_FILE) ?? trackedJson(project, LOCK_FILE)?.inputs ?? null;
  if (held === null || typeof held !== 'object' || Array.isArray(held)) return held;
  const { settings, dropped } = withoutRetired(held.settings);
  return dropped.length ? { ...held, settings } : held;
}

const bullets = (items) => items.map((i) => `- ${i}`).join('\n');

/** Stops a command that only reads the project when a path it reads lies under a link (C30): nothing behind it is read or printed. */
function refuseLinks(project, paths) {
  const refused = linkRefusals(project, paths);
  if (refused.length) throw new Error(`Nothing was read:\n${bullets(refused)}`);
}

/** The options plan and apply share, as the library takes them. */
function planOptions(options, project) {
  return {
    answers: options['--answers'] ? answersOption(project, options['--answers']) : null,
    withUnproven: options['--with-unproven'] === true,
    allowDirty: options['--allow-dirty'] === true,
  };
}

/** The commands that read a project outside git too: the audit reads any folder before the kit is in. */
const OUTSIDE_GIT = ['audit'];

/**
 * The project a command takes: the root of the repository holding the folder given, from any of its
 * subfolders. A folder that does not exist, or a plan id given in its place, is named as such.
 */
function projectOf(command, target) {
  if (target === undefined) return undefined;
  const dir = path.resolve(target);
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    if (/^[0-9a-f]{16}$/.test(target)) throw new Usage(`${command} takes the project first: "${target}" is a plan id, not a folder.\n${usage(command)}`);
    throw new Usage(`The project "${target}" is not a folder.\n${usage(command)}`);
  }
  try {
    return projectRoot(dir);
  } catch (error) {
    if (OUTSIDE_GIT.includes(command)) return dir;
    throw error;
  }
}

/** Runs one parsed command. */
async function run({ command, args, options }) {
  const [target] = args;
  const project = ['install', 'uninstall', 'profile', 'refresh', 'skills', 'packs', 'coverage'].includes(command) ? undefined : projectOf(command, target);
  if (command === 'apply' && !/^[0-9a-f]{16}$/.test(args[1]))
    throw new Usage(`apply takes <project> <plan-id>: "${args[1]}" is not a plan id (16 characters, 0-9 and a-f, as the plan prints it).\n${usage('apply')}`);
  if (command === 'install') {
    const profile = options['--profile'];
    if (profile !== undefined && !['default', 'own'].includes(profile)) throw new Usage(`--profile is default or own, not "${profile}".\n${usage('install')}`);
    const asked = options['--channel'];
    if (asked !== undefined && !['main', 'release'].includes(asked)) throw new Usage(`--channel is main or release, not "${asked}".\n${usage('install')}`);
    const tty = process.stdin.isTTY === true;
    if (profile === 'own' && !tty) throw new Error('Writing your own profile asks a few questions: run install --profile own in a terminal.');
    // The tools, the clone and the skills' places, before anything is shown, asked or written (I2, I3, I7, I16).
    const checked = preflight({ kitRoot: KIT });
    if (checked.notes.length) console.log(`For you to know:\n${bullets(checked.notes)}`);
    // Without a terminal, a first install takes only its options: nothing is decided for him (I8).
    if (!tty && !checked.marked && profile === undefined && ownProfile() === null)
      throw new Error('No terminal to ask in, and this machine has no install yet: say which profile with --profile default (your own takes a terminal, for its questions: --profile default|own there). Nothing was installed.');
    // No question on the channel: every change pushed to main, or what --channel says; a rerun keeps it (I8).
    const channel = asked ?? checked.channel ?? 'main';
    const planned = installPlan({ kitRoot: KIT, channel });
    // --profile default sets his own profile aside, beside it: shown with what the install writes, before it is done (I8).
    const setAside = profile === 'default' && ownProfile() !== null ? [`${profilePath().replaceAll('\\', '/')}: your own profile, set aside beside it under a name of its own, kept, and the kit's default in force, as --profile default says`] : [];
    console.log(`The install will write:\n${bullets([...planned.writes.map((w) => `${w.path}: ${w.why}`), ...setAside])}\nThe skills' folders, by agent: ${planned.folders.join('; ')}.`);
    console.log(`Updates: ${CHANNEL_WORDS[channel]}.${channel === 'main' ? ` For the releases only: ${CLI} install --channel release` : ''}`);
    // The profile, the one question: its answer is his leave to write what is listed above (I8, I10).
    const why = 'how the agents write to you and work for you';
    // The check run again just before the profile is written, as the install runs it before its own
    // writes: a change made in the cache meanwhile stops it, nothing written (I4, I8).
    const beforeWrite = () => preflight({ kitRoot: KIT });
    if (profile === 'default') {
      if (ownProfile() !== null) beforeWrite();
      const kept = ownProfile() === null ? null : backToDefault();
      console.log(`Profile: the default, ${why}.${kept ? ` Your own is kept beside it, as ${kept}.` : ''} Write your own any time: ${CLI} profile`);
    } else if (profile === undefined && !tty) console.log(ownProfile() === null ? `Profile: the default, ${why}. Write your own any time: ${CLI} profile` : `Profile: your own (${profilePath()}), kept: ${why}.`);
    else {
      const { io, close } = terminal();
      try {
        // Said only when a question follows: an own profile already there is kept without one.
        if (profile === 'own' || ownProfile() === null) io.print('Answering the question below writes what is listed above (Ctrl+C stops the install, nothing written).');
        if (profile === 'own') await writeOwn(KIT, io, { beforeWrite });
        else await chooseAtInstall(KIT, io, { beforeWrite });
      } finally {
        close();
      }
    }
    const result = install({ kitRoot: KIT, channel, checked });
    console.log(`Installed, as listed above${result.written.length < planned.writes.length ? ' (in part)' : ''}. This clone is the kit's cache now: keep it unedited.`);
    const moved = result.notes.filter((n) => !checked.notes.includes(n));
    if (moved.length) console.log(`For you to know:\n${bullets(moved)}`);
    console.log('In a project, run /harness-prepare (Claude Code) or $harness-prepare (Codex).');
  } else if (command === 'uninstall') {
    const term = process.stdin.isTTY ? terminal() : null;
    try {
      process.exitCode = await uninstallCommand({ withProfile: options['--with-profile'] === true, yes: options['--yes'] === true, ask: term ? term.io.ask : null });
    } finally {
      term?.close();
    }
  } else if (command === 'skills') {
    if (!isCache(KIT)) throw new Error(unmarkedReason(KIT) ?? `${KIT.replaceAll('\\', '/')} is not the machine's kit cache: the entry skills name the cache, so only the cache rewrites them.`);
    const { rewritten, left } = rewriteSkills({ kitRoot: KIT });
    console.log(rewritten.length ? `Rewrote the entry skills whose text the kit changed:\n${bullets(rewritten)}` : 'The entry skills are current.');
    if (left.length) console.log(`Left as they are:\n${bullets(left.map((l) => `${l.path}: ${l.why}`))}`);
  } else if (command === 'profile') {
    const [sub] = args;
    if (sub !== undefined && !['show', 'path', 'default'].includes(sub)) throw new Usage(`profile takes show, path or default, not "${sub}".\n${usage('profile')}`);
    if (sub === 'path') console.log(ownProfile() === null ? `The default: ${path.join(KIT, ...DEFAULT_PROFILE.split('/'))}` : profilePath());
    else if (sub === 'show') console.log(ownProfile() ?? defaultProfile(KIT));
    else if (sub === 'default') {
      const kept = backToDefault();
      console.log(kept ? `Profile: the default. Your own is kept beside it, as ${kept}.` : 'Profile: the default already.');
    } else {
      if (!process.stdin.isTTY) throw new Error('The profile menu asks in a terminal; without one: profile show, profile path or profile default.');
      const { io, close } = terminal();
      try {
        await profileMenu(KIT, io);
      } finally {
        close();
      }
    }
  } else if (command === 'refresh') {
    const { from, to, version } = refresh(KIT);
    const at = version ? `${version}, ${to.slice(0, 7)}` : to.slice(0, 7);
    console.log(from === to ? `The kit is current (${at}).` : `The kit moved from ${from.slice(0, 7)} to ${at}.`);
    // The entry skills, by the kit as it is now: the code just moved to runs it (I15).
    const skills = spawnSync(process.execPath, [path.join(KIT, 'mechanism', 'bin', 'harness.mjs'), 'skills'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    if (skills.stdout) process.stdout.write(skills.stdout);
    if (skills.status !== 0) {
      process.stderr.write(skills.stderr || 'The entry skills could not be rewritten.\n');
      process.exitCode = 1;
    }
  } else if (command === 'packs') {
    const { stack, nonCode } = packChoices(KIT);
    console.log(`Stack packs:\n${stack.map((p) => `- ${p.id}: ${p.title}`).join('\n')}\nNon-code packs:\n${nonCode.map((id) => `- ${id}`).join('\n')}`);
  } else if (command === 'plan') {
    const p = await plan(KIT, project, planOptions(options, project));
    console.log(formatPlan(p, { cli: CLI, project: target }));
    // A plan something stops cannot be applied: a script or an agent reads that from the exit (C1).
    if (p.refusals.length) process.exitCode = 1;
  } else if (command === 'apply') {
    const p = await apply(KIT, project, args[1], planOptions(options, project));
    const written = p.changes.filter((c) => !c.folder && c.after !== null).length;
    const removed = p.changes.filter((c) => !c.folder && c.after === null).length;
    const out = [];
    if (p.notes.length) out.push(`For him to know:\n${bullets(p.notes)}`);
    out.push(`Applied plan ${p.id}: ${written} file(s) written, ${removed} removed${p.changes.some((c) => c.folder) ? ', folders made' : ''}.`);
    if (p.conflicts.length) {
      const files = [...new Set(p.conflicts.map((c) => c.path))];
      out.push(`Conflicts: markers written into a Markdown file; any other file took the kit's other changes and kept the project's lines where the two conflict, the kit's lines it did not take listed (resolve each, then check and commit; the check refuses committed markers):\n${bullets(p.conflicts.map((c) => c.text))}\nIn: ${files.join(', ')}`);
    }
    const unwired = hookState(project)?.wired === false && !waivesHooks(project);
    out.push(`Next: ${unwired ? "node .harness/hooks.mjs install (this clone's git hooks are not wired), " : ''}check, then review the change (git diff) and commit it on his word.`);
    console.log(out.join('\n'));
    if (p.conflicts.length) process.exitCode = 1;
  } else if (command === 'answer') {
    const [, key, value] = args;
    const r = answer(KIT, project, key, value);
    if (key === undefined) console.log(JSON.stringify(r.answers, null, 2));
    else if (value === undefined) console.log(r.value === undefined ? `${key}: not set (its default applies)` : `${key}: ${JSON.stringify(r.value)}`);
    else {
      const change = `${key}: ${r.before === undefined ? 'not set' : JSON.stringify(r.before)} -> ${JSON.stringify(r.after)}, in ${ANSWERS_FILE}.`;
      // The guard and git's hook read the levels from the answers at once (G14).
      if (r.recorded === 'narrowed')
        console.log(`${change} It goes further than the guard's record of the levels, and his button was not shown for it: only what it narrows holds. Run it in a command of its own, so his button shows.`);
      else if (/^settings\.(grants|buttons|refused)$/.test(key))
        console.log(`${change} Where the project guard judged this command, it holds from its next call; set any other way, it can only narrow what holds. What holds now: node .harness/choices.mjs, in the project.`);
      else console.log(`${change} Nothing else changed: plan shows what the project's files take from it.`);
      for (const why of r.dropped ?? []) console.log(`${ANSWERS_FILE}: ${why}; the setting left the answers with this change.`);
    }
  } else if (command === 'setup') {
    const unproven = options['--with-unproven'] === true;
    const { written, kept, notes, wires, hooks, id, diff } = setup(KIT, project, { withUnproven: unproven, id: args[1] ?? null });
    if (diff !== undefined) {
      const shown = [diff.trim() || 'It writes no file.'];
      if (kept.length) shown.push(`Kept as they are: ${kept.join(', ')}`);
      if (notes.length) shown.push(`For him to know, or to do:\n${bullets(notes)}`);
      shown.push(`setup ${id}: nothing was written. Write exactly this, on his word, by: harness.mjs setup ${args[0]} ${id}${unproven ? ' --with-unproven' : ''}`);
      console.log(shown.join('\n\n'));
      return;
    }
    const out = [`Wrote: ${written.join(', ') || 'nothing'}`];
    if (kept.length) out.push(`Kept as they are: ${kept.join(', ')}`);
    if (hooks.length) out.push(`Hooks wired in this clone: ${hooks.join(', ')}`);
    out.push(`The checks now hold: ${wires.join(', ') || 'nothing yet'}.`);
    if (notes.length) out.push(`For him to know, or to do:\n${bullets(notes)}`);
    out.push('Next: install the dependencies, then check.');
    console.log(out.join('\n'));
  } else if (command === 'promote') {
    const into = options['--into'] ? path.resolve(options['--into']) : KIT;
    const { copied, lessons } = promote(KIT, project, args[1], { into });
    console.log(`Copied into ${into.replaceAll('\\', '/')}:\n${bullets(copied)}\nNext: re-check its technical rules against the official docs, npm test, his review; the commit waits for his word.`);
    if (lessons.length) console.log(`The project's own rule files, for an ordinary kit round if any reads as general:\n${bullets(lessons)}`);
  } else if (command === 'review') {
    // What it reads of the project (the answers, the lock, its own packs), never through a link (C30).
    refuseLinks(project, [ANSWERS_FILE, LOCK_FILE, 'docs/agents/packs', ...entriesUnder(project, 'docs/agents/packs')]);
    const answers = projectAnswers(project, options['--answers']);
    if (!answers) throw new Error('No answers: pass --answers <file.json>, or compose the project first.');
    // Before the kit's setup is in, no tool holds a rule in this project: review them all. The
    // lock, as git tracks it (C46).
    const held = Boolean(trackedJson(project, LOCK_FILE)?.setup);
    console.log(buildOutputs(KIT, answers, { projectRoot: project, held }).files[REVIEW_FILE]);
  } else if (command === 'agents') {
    let settings = { agents: { lead: AGENTS.claude.name, workers: Object.values(AGENTS).slice(1).map((a) => a.name) } };
    if (project) {
      refuseLinks(project, [ANSWERS_FILE, LOCK_FILE]);
      const answers = projectAnswers(project, options['--answers']);
      if (answers?.settings?.agents) settings = answers.settings;
    }
    console.log(capabilities(settings).map((c) => `- ${c.line}`).join('\n'));
  } else if (command === 'coverage') {
    const c = counts(rules(KIT));
    console.log(`The kit's ${c.total} rules: ${c.tool} held by a tool, ${c.review} reviewed against a project's code, ${c.conduct} on the agents' conduct, ${c.guide} decision guides, ${c.kit} for the kit's procedures.`);
  } else if (command === 'audit') {
    console.log(formatAudit(audit(KIT, project)));
  } else if (command === 'check') {
    const script = path.join(project, ...CHECK_FILE.split('/'));
    if (!existsSync(script)) throw new Error(`${CHECK_FILE} is missing: plan and apply the kit in this project first.`);
    const { checkProject } = await import(pathToFileURL(script).href);
    const problems = checkProject(project);
    if (problems.length) {
      console.error(`Check failed:\n${bullets(problems)}`);
      process.exitCode = 1;
      return;
    }
    console.log('Check passed.');
  } else if (command === 'size') {
    const size = readFileSync(path.join(project, 'AGENTS.md')).length;
    console.log(`AGENTS.md: ${size} of ${CODEX_LIMIT} bytes (${CODEX_LIMIT - size} left).`);
  }
}

/** An error of the kit's own code, not one of its refusals: a slip only its running reaches (I4). */
const faultOfItsOwn = (error) => error instanceof TypeError || error instanceof ReferenceError;

/**
 * What to do about a fault of the kit's own code (I4): for the machine's cache, the two lines that
 * take the kit's latest with git alone, which the README gives for each shell, so the fix pushed
 * after it arrives though the kit cannot refresh itself.
 */
function ownFault() {
  const at = KIT.replaceAll('\\', '/');
  const cache = path.basename(KIT) === 'kit' && path.basename(path.dirname(KIT)) === '.harness';
  if (!cache) return "This is a fault in the kit's own code, not in this machine nor in what was asked: take the kit's latest, then run the command again.";
  return `This is a fault in the kit's own code, not in this machine nor in what was asked. To take the kit's latest with git alone, the fix among it, run these two lines, one after the other (the README's "If the kit cannot update itself" gives them for each shell):\n  git -C "${at}" fetch --no-tags origin main\n  git -C "${at}" checkout --no-overwrite-ignore --detach FETCH_HEAD\nThen run the command again.`;
}

/** Runs the command line on its arguments: the help, or one command; a refusal is said, with its exit code, and a fault of its own named so. */
export async function main(argv) {
  try {
    const parsed = parse(argv);
    if (parsed.help) console.log(help(parsed.command));
    else await run(parsed);
  } catch (error) {
    console.error(error.message);
    if (faultOfItsOwn(error)) console.error(ownFault());
    process.exitCode = error instanceof Usage ? 2 : 1;
  }
}

