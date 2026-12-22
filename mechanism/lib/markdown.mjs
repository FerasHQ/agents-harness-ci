/**
 * Small, strict Markdown helpers for the kit's rule files: the frontmatter, the title, the
 * authoring note under it, heading levels and file references. Strict on purpose: a rule file
 * that does not have the expected shape is an error, never silently composed.
 */

const NL = '\n';

/** The text with a leading byte-order mark removed and every line ending made `\n`. */
export function normalize(text) {
  return text.replace(/^﻿/, '').replace(/\r\n?/g, NL);
}

/**
 * Splits a file into its frontmatter and body. The frontmatter is the small YAML subset the
 * rule files use: `key: value` lines and `key:` followed by `  - "item"` lines. Returns
 * `{ data, body }`, with `data` null when the file has no frontmatter.
 */
export function splitFrontmatter(text, name = 'file') {
  if (!text.startsWith('---' + NL)) return { data: null, body: text };
  const end = text.indexOf(NL + '---' + NL, 3);
  if (end < 0) throw new Error(`${name}: the frontmatter is never closed.`);
  const data = {};
  let list = null;
  for (const line of text.slice(4, end).split(NL)) {
    if (line.trim() === '') continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item) {
      if (!list) throw new Error(`${name}: a list item has no key above it: "${line}".`);
      list.push(unquote(item[1]));
      continue;
    }
    const pair = /^([A-Za-z][\w-]*):\s*(.*)$/.exec(line);
    if (!pair) throw new Error(`${name}: unreadable frontmatter line: "${line}".`);
    if (pair[2] === '') {
      list = data[pair[1]] = [];
    } else {
      list = null;
      data[pair[1]] = unquote(pair[2]);
    }
  }
  return { data, body: text.slice(end + 5) };
}

function unquote(value) {
  const v = value.trim();
  return /^(["']).*\1$/.test(v) ? v.slice(1, -1) : v;
}

/**
 * The title and the text after it, with the authoring note dropped: the block of `>` lines
 * right under the title, which speaks about the file to its authors, never to an agent.
 */
export function splitTitle(body, name = 'file') {
  const lines = body.split(NL);
  let i = 0;
  while (i < lines.length && lines[i].trim() === '') i++;
  const title = /^# (.+)$/.exec(lines[i] ?? '');
  if (!title) throw new Error(`${name}: the first line of the body is not a "# " title.`);
  i++;
  const restStart = i;
  while (i < lines.length && lines[i].trim() === '') i++;
  let note = '';
  if ((lines[i] ?? '').startsWith('>')) {
    const start = i;
    while (i < lines.length && lines[i].startsWith('>')) i++;
    note = lines.slice(start, i).join(NL);
  } else {
    i = restStart;
  }
  return { title: title[1].trim(), note, rest: trimBlankLines(lines.slice(i).join(NL)) };
}

/** Removes blank lines at both ends, keeps one final newline. */
export function trimBlankLines(text) {
  return text.replace(/^(\s*\n)+/, '').replace(/\s+$/, '') + NL;
}

/** Every heading outside fenced code moved `by` levels deeper (capped at six). */
export function demoteHeadings(text, by = 1) {
  let fence = null;
  return text
    .split(NL)
    .map((line) => {
      const f = /^(\s*)(`{3,}|~{3,})/.exec(line);
      if (f) {
        if (!fence) fence = f[2][0];
        else if (f[2][0] === fence) fence = null;
        return line;
      }
      if (fence) return line;
      const h = /^(#{1,6}) /.exec(line);
      if (!h) return line;
      const level = Math.min(6, h[1].length + by);
      return '#'.repeat(level) + line.slice(h[1].length);
    })
    .join(NL);
}

/** Every file name or path inside backticks that ends in `.md`, in order. */
export function markdownRefs(text) {
  return [...text.matchAll(/`([^`\s]+\.md)`/g)].map((m) => m[1]);
}

/** Backticked references rewritten through `map` (a name → a path); others are left alone. */
export function rewriteRefs(text, map) {
  return text.replace(/`([^`\s]+\.md)`/g, (whole, ref) =>
    Object.hasOwn(map, ref) ? '`' + map[ref] + '`' : whole,
  );
}

/** A frontmatter block holding only a `paths` list, in the form Claude Code reads. */
export function pathsFrontmatter(paths) {
  return ['---', 'paths:', ...paths.map((p) => `  - "${p}"`), '---', ''].join(NL);
}
