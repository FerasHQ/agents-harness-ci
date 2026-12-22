/**
 * Where the project's own repository ends, for every path the kit reads or writes there: a link on a
 * path's way (C30), and a path that leaves the repository (C41: a submodule, a nested repository, a
 * path git stores as a link, the git folder whatever its spelling). Checked before any content behind
 * a path is read, by the plan, its apply and the answer command alike.
 */

import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { git } from './merge.mjs';

/** Whether the project's file system ignores letter case, as git found when it made the repository. */
export const icaseOf = (root) => git(['-C', root, 'config', '--bool', 'core.ignorecase']).stdout.toString('utf8').trim() === 'true';

/** Whether a path lies in a folder, both as the file system resolves them, letter case folded where the system ignores it. */
export function inside(folder, file) {
  const fold = (p) => (process.platform === 'win32' || process.platform === 'darwin' ? p.toLowerCase() : p);
  const rel = path.relative(fold(folder), fold(file));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * What bounds the project's own repository: its git folders (its own, and the common one its
 * worktrees share), as the file system resolves them; and the paths git stores as a link or a
 * submodule (modes 120000 and 160000), by their name in the index.
 */
export function boundaries(root, icase) {
  const key = (rel) => (icase ? rel.toLowerCase() : rel);
  const named = git(['-C', root, 'rev-parse', '--git-dir', '--git-common-dir']).stdout.toString('utf8').split('\n').filter(Boolean);
  const gitDirs = [...new Set(named.map((d) => path.resolve(root, d)).filter((d) => existsSync(d)).map((d) => realpathSync.native(d)))];
  const special = new Map();
  for (const entry of git(['-C', root, 'ls-files', '-s', '-z']).stdout.toString('utf8').split('\0')) {
    const mode = entry.slice(0, 6);
    const tab = entry.indexOf('\t');
    if (tab > 0 && (mode === '120000' || mode === '160000')) special.set(key(entry.slice(tab + 1)), { rel: entry.slice(tab + 1), mode });
  }
  return { gitDirs, special, key };
}

/**
 * Why a path the plan touches would leave the project's own repository (C41), or null: git stores
 * it, or a folder on its way, as a link or a submodule; a folder on its way holds a repository of
 * its own (`.git`); or it resolves inside the repository's git folder whatever its spelling (a short
 * name such as `GIT~1`), judged by the deepest part of it that exists, as the file system resolves it.
 */
export function boundaryProblem(root, bounds, rel) {
  const parts = rel.split('/');
  for (let i = 1; i <= parts.length; i++) {
    const held = bounds.special.get(bounds.key(parts.slice(0, i).join('/')));
    if (!held) continue;
    if (held.mode === '160000')
      return `${rel} lies in ${held.rel}, a submodule (a repository of its own): the composer writes only into the project's own repository, and a file there would belong to the other one. Move the submodule to another path, then plan again.`;
    return `${rel}${held.rel === rel ? ' is' : ` lies under ${held.rel}, which is`} stored by git as a link (mode 120000), whatever this checkout made of it: the composer never writes, moves or deletes through a link. Make it a file or a folder of the project's own (git rm --cached, then commit), then plan again.`;
  }
  let dir = root;
  for (let i = 0; i < parts.length - 1; i++) {
    dir = path.join(dir, parts[i]);
    if (existsSync(path.join(dir, '.git')))
      return `${rel} lies in ${parts.slice(0, i + 1).join('/')}, which holds a repository of its own (.git): the composer writes only into the project's own repository. Move that repository out of the project, then plan again.`;
  }
  for (let i = parts.length; i > 0; i--) {
    const there = path.join(root, ...parts.slice(0, i));
    if (!existsSync(there)) continue;
    if (bounds.gitDirs.some((g) => inside(g, realpathSync.native(there))))
      return `${rel} resolves inside the repository's git folder, whatever its spelling: the composer never writes, moves or deletes there. The path comes from the lock, the record or the kit, and that file needs a fix.`;
    break;
  }
  return null;
}

/**
 * Every path under a folder of the project, found by its name alone, a link listed and never
 * entered: what the plan reads from a folder it walks whole (the project's own packs) is checked
 * before a byte of it is read. None when the folder is not there.
 */
export function entriesUnder(root, rel) {
  const found = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(path.join(root, ...dir.split('/')), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      found.push(`${dir}/${entry.name}`);
      if (entry.isDirectory() && entry.name.toLowerCase() !== '.git') walk(`${dir}/${entry.name}`);
    }
  };
  walk(rel);
  return found;
}

/** The first part of a path, from the root down, that is a link, or null. */
export function linkOn(root, rel) {
  let dir = root;
  const parts = rel.split('/');
  for (let i = 0; i < parts.length; i++) {
    dir = path.join(dir, parts[i]);
    let stat;
    try {
      stat = lstatSync(dir);
    } catch {
      return null;
    }
    if (stat.isSymbolicLink()) return parts.slice(0, i + 1).join('/');
  }
  return null;
}

/** The refusal of a path a link carries outside the project (C30). */
export const linkRefusal = (rel, link) =>
  `${rel} lies under ${link}, a link: the composer never writes, moves or deletes through a link (what it points to lies outside the project). Put a folder of the project's own in its place, or leave the kit out of it, then plan again.`;

/**
 * The refusals of paths the plan only reads, each named once: a link on its way (C30). Never
 * written, they cannot leave the repository (C41): a submodule or a repository of its own there is
 * read as the folder it is.
 */
export function linkRefusals(root, paths) {
  const refusals = [];
  for (const raw of new Set(paths)) {
    const rel = raw.replace(/\/$/, '');
    const link = linkOn(root, rel);
    if (link) refusals.push(linkRefusal(rel, link));
  }
  return refusals;
}

/**
 * The refusals of these paths, each named once: a link on its way, or a way out of the project's own
 * repository. Returns `{ refusals, crossing }`, `crossing` the paths refused, never to be read.
 */
export function boundsRefusals(root, paths, bounds) {
  const refusals = [];
  const crossing = new Set();
  for (const raw of new Set(paths)) {
    const rel = raw.replace(/\/$/, '');
    const link = linkOn(root, rel);
    const crossed = boundaryProblem(root, bounds, rel);
    if (link) refusals.push(linkRefusal(rel, link));
    if (crossed) refusals.push(crossed);
    if (link || crossed) crossing.add(raw);
  }
  return { refusals, crossing };
}

/**
 * The refusals of the files there that git does not track, at paths the kit writes (C3, C46): git
 * could not give one back, and nothing of it is read. Found with git before any merge reads it;
 * `again`, the way on (the plan's, or the setup's).
 */
export function openRefusals({ untracked, ignored }, { who = 'the plan', again = 'plan again' } = {}) {
  return [
    ...untracked.map((rel) => `${rel} is there and git does not track it, so git holds no copy of it, and ${who} would write over it: commit it, or move it aside, then ${again}.`),
    ...ignored.map((rel) => `${rel} is there and ignored by git, so git holds no copy of it, and ${who} would write over it: move it aside (keep its text elsewhere), then ${again}.`),
  ];
}

/**
 * What git holds no copy of among these paths (C3, C46), matched ignoring letter case where the
 * project's file system does (`agents.md` holds the work of `AGENTS.md`): `{ changed, untracked,
 * ignored }`, `changed` each path git tracks with uncommitted changes, `untracked` each file there
 * that git does not track, `ignored` each file there that git ignores. Asked of git with its
 * ignored files shown, so none is passed over; nothing is read. Git names a folder it ignores
 * whole, not the files in it: a path of the plan in that folder counts when a file is there (a seed
 * of the private context, written only where none is, meets none).
 */
export function statusOf(root, paths, icase) {
  const changed = [];
  const untracked = [];
  const ignored = [];
  const magic = icase ? ':(literal,icase)' : ':(literal)';
  const key = (p) => (icase ? p.toLowerCase() : p);
  const fileThere = (rel) => {
    try {
      return !lstatSync(path.join(root, ...rel.split('/'))).isDirectory();
    } catch {
      return false;
    }
  };
  for (let i = 0; i < paths.length; i += 100) {
    const batch = paths.slice(i, i + 100);
    // A question, not a change: git's index is left as it is (no refresh, no lock taken).
    const r = git(['-C', root, 'status', '--porcelain=v1', '-z', '--untracked-files=all', '--ignored=matching', '--', ...batch.map((p) => `${magic}${p}`)], { env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
    if (r.status !== 0) throw new Error(`git status failed in the project: ${r.stderr.trim()}`);
    const parts = r.stdout.toString('utf8').split('\0');
    for (let j = 0; j < parts.length; j++) {
      if (!parts[j]) continue;
      const code = parts[j].slice(0, 2);
      const rel = parts[j].slice(3);
      if (code === '!!' && rel.endsWith('/')) ignored.push(...batch.filter((p) => key(p).startsWith(key(rel)) && fileThere(p)));
      else if (code === '!!') ignored.push(rel);
      else if (code === '??') untracked.push(rel);
      else changed.push(`${rel} (changed)`);
      if (code[0] === 'R' || code[0] === 'C') j++;
    }
  }
  return { changed, untracked: [...new Set(untracked)], ignored: [...new Set(ignored)] };
}

/** Whether git tracks this file (the index's, so one added but not committed counts). */
export function isTracked(root, rel) {
  const r = git(['-C', root, 'ls-files', '-z', '--', `:(literal)${rel}`]);
  return r.status === 0 && r.stdout.length > 0;
}

/**
 * The refusals of what git stores as a link (mode 120000) or a submodule (160000) in a folder the
 * kit reads whole (the project's own packs): whatever the checkout made of it, nothing is read
 * through it (C30, C46).
 */
export function storedLinks(root, bounds, folder) {
  const key = bounds.key(`${folder}/`);
  return [...bounds.special.entries()].filter(([k]) => k.startsWith(key)).map(([, s]) => boundaryProblem(root, bounds, s.rel));
}
