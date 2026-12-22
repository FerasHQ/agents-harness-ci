/**
 * The paths the kit takes from any source, and the files of a project's skill it copies: what can
 * stand on every system the project may be cloned on. No imports, so every module can read it; the
 * project's check keeps a copy of `copyLeftOut` (`project/check.mjs`), and a kit test holds the two
 * equal.
 */

/**
 * Why a path any source names (the answers, the lock, the kit's rendering and renames, the kit's
 * record of its text, the journal) cannot stand, or null when it can: it is relative, stays inside
 * the project, and stays out of `.git`, the repository itself (in any letter case, which a
 * case-insensitive file system reads as the same folder). It holds no control character (a line
 * break would make it two lines of a file such as `.gitignore`), no backslash (its parts are
 * joined by "/" alone, so the checks of a link or a way out on its way see each of them: C46), and
 * none of the spellings Windows reads as another name: a colon (a drive, or a stream of a file),
 * and a part ending in a dot or a space, which Windows drops (`.git.` is `.git`). `root` allows the
 * project's root ('', '.').
 */
export function pathProblem(rel, { root = false } = {}) {
  if (typeof rel !== 'string') return 'is not a path';
  if (root && ['', '.', './'].includes(rel)) return null;
  if (!rel) return 'is empty';
  if (/[\u0000-\u001f\u007f]/.test(rel)) return 'holds a control character (a line break, a tab)';
  if (/^[A-Za-z]:/.test(rel)) return 'names a drive';
  if (/^[\\/]/.test(rel)) return 'is absolute';
  if (rel.includes('\\')) return 'holds a backslash: a path the kit takes holds "/" only, so every check sees each of its parts';
  if (rel.includes(':')) return 'holds a colon, which Windows reads as a stream of a file';
  const parts = rel.split(/[\\/]/);
  if (parts.includes('..')) return 'leaves the project (..)';
  if (parts.some((part) => /[. ]$/.test(part))) return 'has a part ending in a dot or a space, which Windows drops (".git." is ".git")';
  if (parts.some((part) => part.toLowerCase() === '.git')) return 'lies in .git, the repository itself';
  return null;
}

/**
 * Why a file of one of the project's own skills is left out of its copies, or null when it is
 * copied (C22): its path in the skill (`<name>/<rel>`) is one not every system can hold (any
 * `pathProblem`, or a "#", which the kit's record keeps for a part of a file), or its bytes are not
 * text. `bytes` null judges the name alone. A link and a file git would ignore are left out too,
 * by the walk and by git; the check applies the same rule.
 */
export function copyLeftOut(rel, bytes = null) {
  const problem = rel.includes('#') ? 'holds "#", which the kit\'s record keeps for a part of a file' : pathProblem(rel);
  if (problem) return `its name ${problem}`;
  if (bytes === null) return null;
  const text = bytes.toString('utf8');
  return Buffer.from(text, 'utf8').equals(bytes) && !text.includes('\0') ? null : 'it is not text';
}
