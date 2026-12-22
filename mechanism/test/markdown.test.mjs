import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  demoteHeadings,
  markdownRefs,
  normalize,
  pathsFrontmatter,
  rewriteRefs,
  splitFrontmatter,
  splitTitle,
} from '../lib/markdown.mjs';

test('normalize drops a byte-order mark and makes every line ending \\n', () => {
  assert.equal(normalize('﻿a\r\nb\rc\n'), 'a\nb\nc\n');
});

test('splitFrontmatter reads paths lists and scalars', () => {
  const { data, body } = splitFrontmatter('---\npaths:\n  - "src/**"\n  - \'lib/*.ts\'\nkind: area\n---\n\n# T\n');
  assert.deepEqual(data, { paths: ['src/**', 'lib/*.ts'], kind: 'area' });
  assert.equal(body, '\n# T\n');
});

test('splitFrontmatter: no frontmatter, unclosed, or unreadable', () => {
  assert.deepEqual(splitFrontmatter('# T\n'), { data: null, body: '# T\n' });
  assert.throws(() => splitFrontmatter('---\npaths:\n  - a\n'), /never closed/);
  assert.throws(() => splitFrontmatter('---\n  - a\n---\n'), /no key above it/);
  assert.throws(() => splitFrontmatter('---\nnot yaml at all\n---\n'), /unreadable/);
});

test('splitTitle drops the authoring note under the title, and only that', () => {
  const { title, note, rest } = splitTitle('\n# Core rules\n\n> About this file.\n> Second line.\n\n## Roles\n\n> A quote in the body stays.\n');
  assert.equal(title, 'Core rules');
  assert.equal(note, '> About this file.\n> Second line.');
  assert.equal(rest, '## Roles\n\n> A quote in the body stays.\n');
});

test('splitTitle keeps the body when there is no note, and needs a title', () => {
  assert.equal(splitTitle('# T\n\n- a rule\n').rest, '- a rule\n');
  assert.throws(() => splitTitle('no title\n'), /not a "# " title/);
});

test('demoteHeadings moves headings down, never inside fenced code, capped at six', () => {
  const text = '# A\n## B\n```md\n# not a heading\n```\n###### F\n~~~\n## nor this\n~~~\n';
  assert.equal(demoteHeadings(text), '## A\n### B\n```md\n# not a heading\n```\n###### F\n~~~\n## nor this\n~~~\n');
});

test('markdownRefs and rewriteRefs touch only backticked .md names in the map', () => {
  const text = 'Read `a.md` and `b.md`, not a.md or `c.txt`.';
  assert.deepEqual(markdownRefs(text), ['a.md', 'b.md']);
  assert.equal(rewriteRefs(text, { 'a.md': 'docs/x.a.md' }), 'Read `docs/x.a.md` and `b.md`, not a.md or `c.txt`.');
});

test('pathsFrontmatter writes the form Claude Code reads', () => {
  assert.equal(pathsFrontmatter(['src/**', '.github/**']), '---\npaths:\n  - "src/**"\n  - ".github/**"\n---\n');
});
