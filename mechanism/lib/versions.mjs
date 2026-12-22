/**
 * The kit's version as a plan renders it: the files of a commit, read from the kit's git objects
 * into a scratch folder (the kit's own working tree and index are never touched, so only committed
 * content reaches a project), and that version's own renderer loaded from there. No older version
 * is ever rendered: the base of a merge is the kit's own text the project keeps
 * (`.harness/base.json`, `lib/plan.mjs`).
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { gitEnv } from './install.mjs';
import { git } from './merge.mjs';

/**
 * git in the kit's clone, in the environment the kit's own git runs in: the calling session's git
 * places, settings and traces never reach it, nor does gpg or an fsmonitor daemon start (I16).
 */
export const kitGit = (kitRoot, args, options = {}) => git(['-c', 'core.fsmonitor=false', '-c', 'log.showSignature=false', '-C', kitRoot, ...args], { ...options, env: gitEnv(process.env) });

/** The render contract this kit reads: what `render` takes and returns (`lib/render.mjs`). */
export const READS_CONTRACT = 1;

const trees = new Map();

/** Whether this clone holds this commit; the clone itself answers, never a cache of another one. */
export function hasCommit(kitRoot, commit) {
  if (!/^[0-9a-f]{40,64}$/.test(String(commit ?? ''))) return false;
  return kitGit(kitRoot, ['cat-file', '-e', `${commit}^{commit}`]).status === 0;
}

/** Whether commit `a` comes before commit `b` in the clone's history (`a` an ancestor of `b`). */
export function isAncestor(kitRoot, a, b) {
  return kitGit(kitRoot, ['merge-base', '--is-ancestor', a, b]).status === 0;
}

/**
 * The files of a kit commit in a scratch folder, written from its git objects; one folder per
 * commit for the whole run (a commit names its files, whichever clone holds it), removed when the
 * process ends. A clone missing one of the commit's objects is refused by name, never read as an
 * empty file.
 */
export function materialize(kitRoot, commit) {
  const key = String(commit);
  if (trees.has(key)) return trees.get(key);
  const list = kitGit(kitRoot, ['ls-tree', '-r', '-z', '--full-tree', commit]);
  if (list.status !== 0) throw new Error(`the kit's clone cannot list ${commit}: ${list.stderr.trim()}`);
  const entries = list.stdout
    .toString('utf8')
    .split('\0')
    .filter(Boolean)
    .map((line) => {
      const tab = line.indexOf('\t');
      const [mode, type, oid] = line.slice(0, tab).split(' ');
      return { mode, type, oid, rel: line.slice(tab + 1) };
    })
    // Files only: a link or a submodule is nothing a renderer reads.
    .filter((e) => e.type === 'blob' && e.mode !== '120000' && !e.rel.split('/').some((s) => s === '..' || s === ''));
  const batch = kitGit(kitRoot, ['cat-file', '--batch'], { input: entries.map((e) => e.oid).join('\n') + '\n' });
  if (batch.status !== 0) throw new Error(`the kit's clone cannot read ${commit}: ${batch.stderr.trim()}`);
  const out = batch.stdout;
  const blobs = [];
  let at = 0;
  for (const e of entries) {
    const nl = out.indexOf(10, at);
    const head = out.subarray(at, nl).toString('utf8').split(' ');
    if (head[1] !== 'blob')
      throw new Error(`The kit's clone lacks ${e.rel} of commit ${commit} (object ${e.oid} is ${head[1] ?? 'unreadable'}): it is damaged or partial; refresh it, or clone the kit again. Nothing was written.`);
    const size = Number(head[2]);
    blobs.push([e.rel, out.subarray(nl + 1, nl + 1 + size)]);
    at = nl + 1 + size + 1;
  }
  if (!trees.size) process.once('exit', () => trees.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
  const dir = mkdtempSync(path.join(os.tmpdir(), 'harness-kit-'));
  trees.set(key, dir);
  for (const [rel, bytes] of blobs) {
    const file = path.join(dir, ...rel.split('/'));
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
  return dir;
}

/**
 * The renderer of the kit version whose files are in `dir`: a function of `{ answers,
 * projectRoot, profileText, withUnproven }` returning that version's rendering. Throws, saying
 * why, when the version has none this kit can read.
 */
export async function rendererAt(dir) {
  const contract = path.join(dir, 'mechanism', 'lib', 'render.mjs');
  if (!existsSync(contract)) throw new Error(`the kit at ${dir} holds no renderer (mechanism/lib/render.mjs)`);
  const mod = await import(pathToFileURL(contract).href);
  if (mod.CONTRACT !== READS_CONTRACT || typeof mod.render !== 'function')
    throw new Error(`its renderer keeps render contract ${mod.CONTRACT}, and this kit reads ${READS_CONTRACT}`);
  return async (options) => mod.render({ ...options, kitRoot: dir });
}
