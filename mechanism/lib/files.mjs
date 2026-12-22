/**
 * How the kit writes a file into a project, the plan's apply and the setup's lock alike: whole,
 * never in place (C42). The new bytes go to a file of their own, flushed to disk, in the git folder
 * (`harness-tmp/`, which git never commits), then renamed into the file's place.
 */

import { randomBytes } from 'node:crypto';
import { chmodSync, closeSync, existsSync, fsyncSync, mkdirSync, openSync, renameSync, rmSync, statSync, writeSync } from 'node:fs';
import path from 'node:path';
import { git } from './merge.mjs';

/** Where a new file waits to be renamed into place: in the repository's git folder. */
export function tempFolder(root) {
  const r = git(['-C', root, 'rev-parse', '--git-dir']);
  if (r.status !== 0) throw new Error(`git cannot name the git folder of ${root}: ${r.stderr.trim()}`);
  return path.resolve(root, r.stdout.toString('utf8').trim(), 'harness-tmp');
}

/** The temp folder, made empty: a folder a stopped apply left behind is removed first. */
export function freshTempFolder(root) {
  const dir = tempFolder(root);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  return dir;
}

const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * A rename, tried again a few times, briefly, while Windows holds the file a moment (an indexer or
 * an antivirus reading it): its refusal then passes in a few milliseconds. A file that stays held,
 * or read-only, fails after the last try.
 */
function renameRetrying(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      renameSync(from, to);
      return;
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt === 5) throw error;
      pause(20 * attempt);
    }
  }
}

/**
 * Bytes written to a new file, every one of them, and flushed to disk before it takes any file's
 * place. A write may take fewer bytes than asked (a full disk, a signal): it is written on from where
 * it stopped, and a write that takes none stops it (C42). `write` stands in for `writeSync` in the
 * kit's tests.
 */
function writeDurably(file, bytes, write = writeSync) {
  const fd = openSync(file, 'wx');
  try {
    for (let done = 0; done < bytes.length; ) {
      const wrote = write(fd, bytes, done, bytes.length - done);
      if (!(wrote > 0)) throw Object.assign(new Error(`writing ${file} stopped after ${done} of ${bytes.length} bytes`), { code: 'ESHORTWRITE' });
      done += wrote;
    }
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}

/**
 * A file written whole: a new file in `tempDir`, flushed, renamed into its place, so a hard link at
 * the path is broken rather than written through (the file it shares, outside the project, never
 * changes), and a write that stops leaves the old file or the new one, never part of one. A new
 * file beside it only when the git folder lies on another volume, which a rename cannot cross
 * (EXDEV). The file keeps its mode where the system has one (not on Windows).
 */
export function replaceFile(file, bytes, tempDir, { write = writeSync } = {}) {
  const mode = process.platform !== 'win32' && existsSync(file) ? statSync(file).mode & 0o7777 : null;
  const attempt = (dir) => {
    const temp = path.join(dir, `.${path.basename(file)}.${randomBytes(6).toString('hex')}.harness-new`);
    try {
      writeDurably(temp, bytes, write);
      if (mode !== null) chmodSync(temp, mode);
      renameRetrying(temp, file);
    } finally {
      rmSync(temp, { force: true });
    }
  };
  try {
    attempt(tempDir);
  } catch (error) {
    if (error.code !== 'EXDEV') throw error;
    attempt(path.dirname(file));
  }
}
