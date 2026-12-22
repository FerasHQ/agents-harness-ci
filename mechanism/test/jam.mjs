/**
 * How the kit's tests make one write fail, on every system, for the apply that stops half way.
 */

import { accessSync, chmodSync, constants } from 'node:fs';
import path from 'node:path';

/**
 * Makes the write of one file fail, on every system: the file read-only (Windows refuses to rename
 * a new file over it) and, elsewhere, its folder read-only (on POSIX a rename replaces a read-only
 * file, but no new file can be renamed into a folder that cannot be written). Returns the undo, or
 * null when the account writes anyway (root), and the test is skipped.
 */
export function jam(root, rel) {
  const target = path.join(root, ...rel.split('/'));
  const dir = path.dirname(target);
  const posix = process.platform !== 'win32';
  chmodSync(target, 0o444);
  if (posix) chmodSync(dir, 0o555);
  const undo = () => {
    if (posix) chmodSync(dir, 0o755);
    chmodSync(target, 0o644);
  };
  try {
    accessSync(posix ? dir : target, constants.W_OK);
  } catch {
    return undo;
  }
  undo();
  return null;
}

export const UNJAMMABLE = 'run as an account no permission stops (root): nothing here can refuse a write';
