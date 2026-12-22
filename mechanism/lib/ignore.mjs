/**
 * Which paths git would ignore once a plan is applied (C40), so that every file the kit writes
 * reaches the project's commits: judged by the project's ignore rules as the plan leaves them.
 */

import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { decode, git, scratchGit, withScratch } from './merge.mjs';

/** `git check-ignore -v -z` output as `[source, line, pattern, path]` entries. */
function matches(stdout) {
  const parts = stdout.toString('utf8').split('\0');
  const out = [];
  for (let i = 0; i + 3 < parts.length; i += 4) out.push(parts.slice(i, i + 4));
  return out;
}

/** A file's text, or null when there is none (or it is not UTF-8 text). */
function textAt(file) {
  if (!existsSync(file)) return null;
  return decode(readFileSync(file))?.text ?? null;
}

/**
 * A `.gitignore` of the working tree, as git reads it: null when there is none, or when it is a
 * link, which git never follows for one (and nothing behind a link is read: C30).
 */
function treeRules(file) {
  try {
    if (!lstatSync(file).isFile()) return null;
  } catch {
    return null;
  }
  return textAt(file);
}

/**
 * The excludes file git reads for the project: `core.excludesFile`, else its default under the home
 * folder. A relative path is the project's root's, where git reads it from the root and from any
 * folder below it alike (measured with git 2.55; `--path` leaves it relative): the scratch
 * repository that judges the rules is given the same file.
 */
function excludesFile(root) {
  const set = git(['-C', root, 'config', '--path', '--get', 'core.excludesFile']).stdout.toString('utf8').trim();
  if (set) return path.isAbsolute(set) ? set : path.resolve(root, set);
  const config = process.env.XDG_CONFIG_HOME || path.join(process.env.HOME || os.homedir(), '.config');
  return path.join(config, 'git', 'ignore');
}

/**
 * Each of these paths git would ignore once the plan is applied (C40), with the rule that ignores
 * it (`<source>:<line>`, and its pattern only from a file git tracks: `ruleNamer`): every rule
 * file git reads for them, the root `.gitignore` as the
 * plan writes it (`rootText`, the merge's result, the project's lines inside the kit's section
 * included; null: as it stands), each folder's `.gitignore` on their way, the repository's
 * `.git/info/exclude` and the machine's excludes file. Judged by git itself, in a scratch
 * repository that holds those files alone, so their order and precedence are git's. A rule
 * beginning with "!" takes a path back. A file git tracks is never ignored; the private context
 * (`.context/`) is never asked about.
 */
export function wouldIgnore(root, paths, rootText = null) {
  const out = new Map();
  const asked = [...new Set(paths)].filter((rel) => !rel.startsWith('.context/'));
  if (!asked.length) return out;
  const tracked = new Set(git(['-C', root, 'ls-files', '-z', '--', ...asked.map((rel) => `:(literal)${rel}`)]).stdout.toString('utf8').split('\0').filter(Boolean));
  const open = asked.filter((rel) => !tracked.has(rel));
  if (!open.length) return out;
  const rules = new Map();
  for (const rel of open) {
    const parts = rel.split('/');
    for (let i = 0; i < parts.length; i++) {
      const at = [...parts.slice(0, i), '.gitignore'].join('/');
      if (!rules.has(at)) rules.set(at, at === '.gitignore' && rootText !== null ? rootText : treeRules(path.join(root, ...at.split('/'))));
    }
  }
  const infoAt = git(['-C', root, 'rev-parse', '--git-path', 'info/exclude']).stdout.toString('utf8').trim();
  const info = infoAt ? textAt(path.resolve(root, infoAt)) : null;
  const machine = excludesFile(root);
  const ruleNamed = ruleNamer(root, rules, rootText);
  withScratch((dir) => {
    scratchGit(dir, ['init', '-q', '.']);
    for (const [rel, text] of rules) {
      if (text === null) continue;
      mkdirSync(path.dirname(path.join(dir, ...rel.split('/'))), { recursive: true });
      writeFileSync(path.join(dir, ...rel.split('/')), text);
    }
    if (info !== null) writeFileSync(path.join(dir, '.git', 'info', 'exclude'), info);
    const r = scratchGit(dir, ['-c', `core.excludesFile=${machine}`, 'check-ignore', '-v', '--no-index', '-z', '--stdin'], { input: open.join('\0') + '\0' });
    if (r.status !== 0 && r.status !== 1) throw new Error(`git check-ignore failed on the project's ignore rules: ${r.stderr.trim()}`);
    for (const [source, line, pattern, rel] of matches(r.stdout)) if (!pattern.startsWith('!')) out.set(rel, ruleNamed(source, line, pattern));
  });
  return out;
}

/**
 * How a refusal names a rule (C46): its file and line, and its pattern only from a file git tracks,
 * or from the kit's own section of a root .gitignore the plan writes anew (the kit's text). The
 * repository's exclude file, a machine's excludes file and a .gitignore git does not track are
 * the project's private files: their patterns are never quoted.
 */
function ruleNamer(root, rules, rootText) {
  const asked = [...rules.keys()].filter((rel) => rules.get(rel) !== null);
  const listed = asked.length ? git(['-C', root, 'ls-files', '-z', '--', ...asked.map((rel) => `:(literal)${rel}`)]) : null;
  const tracked = new Set(listed?.status === 0 ? listed.stdout.toString('utf8').split('\0').filter(Boolean) : []);
  return (source, line, pattern) => {
    if (tracked.has(source)) return `${source}:${line}: ${pattern}`;
    if (source === '.gitignore' && rootText !== null) return `${source}:${line}, the kit's section: ${pattern}`;
    return `${source}:${line}, a file git does not track, so its rule is not quoted`;
  };
}

/**
 * Each of these paths the repository's own `.gitignore` files would ignore (C22, C40), with the rule
 * (`<file>:<line>: <pattern>`): the ones git tracks, as the working tree holds them, with
 * `overrides` (path → text: the root's as the plan writes it, the copies' own) in their place or
 * beside them. Never `.git/info/exclude` or a machine's global excludes, so the answer is the same
 * on every machine and in CI. Judged in a scratch repository that holds those files alone, so no
 * link of the project is ever crossed.
 */
export function repoIgnored(root, paths, overrides = {}) {
  const out = new Map();
  const asked = [...new Set(paths)];
  if (!asked.length) return out;
  const listed = git(['-C', root, 'ls-files', '-z', '--', ':(glob)**/.gitignore']);
  const files = new Map();
  for (const rel of listed.stdout.toString('utf8').split('\0').filter(Boolean)) {
    const text = treeRules(path.join(root, ...rel.split('/')));
    if (text !== null) files.set(rel, text);
  }
  for (const [rel, text] of Object.entries(overrides)) if (text !== null) files.set(rel, text);
  if (!files.size) return out;
  withScratch((dir) => {
    scratchGit(dir, ['init', '-q', '.']);
    for (const [rel, text] of files) {
      const at = path.join(dir, ...rel.split('/'));
      mkdirSync(path.dirname(at), { recursive: true });
      writeFileSync(at, text);
    }
    const r = scratchGit(dir, ['check-ignore', '-v', '--no-index', '-z', '--stdin'], { input: asked.join('\0') + '\0' });
    if (r.status !== 0 && r.status !== 1) throw new Error(`git check-ignore failed on the project's .gitignore files: ${r.stderr.trim()}`);
    for (const [source, line, pattern, rel] of matches(r.stdout)) if (!pattern.startsWith('!')) out.set(rel, `${source}:${line}: ${pattern}`);
  });
  return out;
}
