// The recovery readers' line splitter (R6): a stream's lines, split on "\n" alone, a "\r" before it dropped, empty
// lines skipped. Not readline: it also splits on U+2028 and U+2029, which JSON leaves raw inside a string, and so
// cut a log's entry in two. A line is kept only until it is handed on, however long. Read-only; Node only.

/** The lines of a stream of text (its encoding set). */
export async function* splitLines(input) {
  let parts = [];
  for await (const chunk of input) {
    const text = String(chunk);
    let start = 0;
    let at;
    while ((at = text.indexOf('\n', start)) >= 0) {
      parts.push(text.slice(start, at));
      const line = parts.join('').replace(/\r$/, '');
      parts = [];
      if (line) yield line;
      start = at + 1;
    }
    if (start < text.length) parts.push(text.slice(start));
  }
  const last = parts.join('').replace(/\r$/, '');
  if (last) yield last;
}
