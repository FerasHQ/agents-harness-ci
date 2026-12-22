---
paths:
  - "**/html/**"
  - "**/pdf/**"
  - "templates/**"
  - "scripts/**pdf*"
---

# Printed documents: HTML to PDF

## Sources and templates

- **Each document type has an `html/` source folder and a peer `pdf/` output folder;** the
  generator maps `…/html/x.html` to `…/pdf/x.pdf`. Filenames are lowercase snake_case English
  (`type_NN_topic.html`); the folders carry the scope.
- **One self-contained template per document type** (its CSS embedded), with `[UPPER_SNAKE]`
  placeholders; generation refuses a file that still holds a placeholder.
- **When a document is accepted, its CSS goes back into the template,** so the next document
  starts from the accepted look, never from a drifted template.
- **Relative assets resolve from the source's own location,** and generation reads the source in
  place.
- **Generated PDFs stay out of git;** a distributed PDF is kept by the decision guide, because it
  cannot be reproduced exactly later.

## Page and print rules

- **Every page starts with `<html lang dir>` and `<meta charset="UTF-8">`.**
- **`@page` sets the size and margins per document type;** page numbers and footers sit in `@page`
  margin boxes (`counter(page)`, `counter(pages)`), and Chrome's own header and footer are turned
  off. In right-to-left documents the margin boxes keep their physical names and the first page is
  a left page.
- **The print body's width is set in millimetres,** never `100%`.
- **Breaks:** `break-inside: avoid` on code blocks, boxes, tables and exercises, never on a large
  container (it produced an empty first page, and the rule is dropped when breaks run short);
  headings and file labels stay with what follows (`break-after: avoid`); `orphans` and `widows`
  at 4; major sections start a new page; trailing margins are reset so no blank last page appears.
- **A header repeated on every page comes from a table's `<thead>`,** which Chrome repeats in print
  (and `<tfoot>` too).
- **Content is sized for the page:** code blocks of at most 30 lines (20 preferred), examples
  around 600 px, exercises around 400 px; long code is split into incremental examples.
- **Boxes are told apart in black and white** by their border style (solid, dashed, dotted,
  double); grey legibility is proven on the colour PDF itself, since the `monochrome` media query
  never matches a colour render.

## Mixed direction

- **Code blocks are left-to-right** (`direction: ltr; text-align: left; white-space: pre-wrap`),
  with output styled apart from code; placeholders inside code are English.
- **Arabic inside a left-to-right context** (code, `pre`, a left-to-right table cell) is wrapped in
  an isolate (RLI `&#x2067;` … PDI `&#x2069;`); an English term in Arabic prose sits in a
  left-to-right inline span. To build and prove: a check that flags Arabic in a left-to-right
  element without its isolate.
- **In Arabic prose, an arrow meaning "leads to" points left** (`←`).

## Fonts

- **Fonts follow the decision guide;** the fonts embedded in each build are recorded (`pdffonts`).

## Generation

- **Headless Chrome prints:** `chrome --headless --no-pdf-header-footer --print-to-pdf=<native
  path> <file:/// URL>`; extra flags only where a measurement needs them. Chrome is found through a
  `CHROME` override, then the standard install paths, then the PATH; its version is read from the
  executable's properties (`--version` opens the browser on Windows).
- **The exit code is never trusted:** the output must exist, be larger than a few kilobytes, and
  show no browser error on its first page; a missing output file is a failure too.
- **Render to a staging file** and move it over the target only after it passes: a failed run
  never destroys a good PDF. Test runs write to a separate output folder; distributed PDFs are never
  regenerated in bulk; a batch with any failure exits non-zero.
- **Through Puppeteer or Playwright** (Chromium only), set what the command line does by default:
  `printBackground: true`, `preferCSSPageSize: true`, `tagged: true`, and `outline: true` where a
  document outline is wanted (the command line needs `--generate-pdf-document-outline` for it).

## Verification

- **The final check is his reading of the PDF,** citing page numbers; pagination, orphaned labels
  and broken mixed-direction text are content bugs.
- **Machine checks use Poppler:** embedded fonts (`pdffonts`), tagging and page size (`pdfinfo`),
  margin geometry (`pdftotext -bbox`), grey legibility (`pdftoppm -gray`). Git Bash's own
  `pdftotext` lacks `-bbox`.
- **An exam is checked for its logo and for the header on every page.**

## Windows

- **Native Chrome cannot read Git Bash paths:** convert with `cygpath -m` and build
  `file:///C:/…`; Git Bash's `/tmp` is invisible to native programs.
- **Python prints Arabic only with `PYTHONIOENCODING=utf-8`;** `\r` is stripped from files Python
  writes before bash reads them.
- **Arabic files are edited with file tools,** never with PowerShell string replacement, which
  mangles them; tools that take `/Switch` arguments, and `.bat` files, run from PowerShell, since
  Git Bash rewrites those arguments.
- **`git config core.fileMode false`,** or every script shows as modified; a command for a bash
  script says it runs in Git Bash.
