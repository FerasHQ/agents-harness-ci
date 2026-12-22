/**
 * How the kit's tests compose a project, the way the kit does: a plan, then its apply. They render
 * this checkout's working tree (the kit's own proofs: the code under test, committed or not), in a
 * git repository where each change is committed before the next plan and after each apply, as he
 * commits each update. `mechanism/test/composer.test.mjs` holds the composer's own situations.
 */

import './isolate.mjs';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { apply, plan } from '../lib/plan.mjs';
import { install } from '../project/hooks.mjs';

export const KIT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const git = (cwd, ...args) =>
  execFileSync('git', ['-c', 'user.name=kit test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

/** Commits whatever the project holds, when anything changed. */
export function commitAll(root, message = 'work') {
  if (!existsSync(path.join(root, '.git'))) git(root, 'init', '-q');
  git(root, 'add', '-A');
  if (git(root, 'status', '--porcelain').trim()) git(root, 'commit', '-q', '--no-verify', '-m', message);
}

/**
 * Composes the project from these answers (`answers` null: its own answers file) and returns the
 * plan applied; throws on what stops the plan. The parts whose proof has not passed are wired
 * unless `withUnproven` is false: the tests test the code that wires them.
 */
export async function compose(root, answers, { withUnproven = true, home = undefined } = {}) {
  commitAll(root, 'the project');
  const options = { answers, allowDirty: true, withUnproven, home };
  const p = await plan(KIT, root, options);
  if (p.refusals.length) throw new Error(`The plan is refused:\n${p.refusals.join('\n')}`);
  const done = await apply(KIT, root, p.id, options);
  commitAll(root, 'the kit');
  // This clone's hooks, as the procedures wire them after an apply.
  install(root);
  return done;
}

/** The paths a plan or an apply removed. */
export const removed = (p) => p.changes.filter((c) => !c.folder && c.after === null).map((c) => c.path);
