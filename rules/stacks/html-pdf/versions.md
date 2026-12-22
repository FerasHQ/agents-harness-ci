# Printed documents pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-11
> against Chrome's docs and source, MDN's compatibility data, the CSS Paged Media and
> Fragmentation drafts, Puppeteer, Playwright, Poppler and the fonts' licences, on a Windows 11
> machine with Chrome 157 installed (a documentation check, not yet a print run); proven in
> practice by the first document project prepared with the kit. When Chrome's major version
> changes, the check is re-run.

## Baseline

| Tool | Version checked |
| --- | --- |
| Chrome (stable) | 157.0.8103.51 |
| Puppeteer | 25.17.0 |
| Playwright | 1.65.0 |
| Poppler | 26.11.0 upstream; 26.09.0 as the community Windows build |

## Traps

- **A missing source:** up to Chrome 153 the command line printed Chrome's own error page and
  exited as if it had succeeded; from 154 it writes no file and reports a page-load error. Both
  are caught only by checking the output.
- **Flags:** one headless mode since Chrome 112 (the old one ships only as
  `chrome-headless-shell`, since 132); `--no-pdf-header-footer` exists since 112, and the old
  `--print-to-pdf-no-header` is gone; `--disable-gpu` is documented only for the old headless.
- **`chrome.exe --version` on Windows opens the browser** instead of printing the version.
- **The command line prints backgrounds and uses the CSS page size;** Puppeteer and Playwright
  default both off, and Playwright also leaves tagging and the outline off. Playwright prints only
  from Chromium.
- **Tagging and outline:** command-line PDFs are tagged by default (`--disable-pdf-tagging` turns
  it off); a document outline needs `--generate-pdf-document-outline` (Chrome 121 or later).
- **Paged media:** `@page` margin boxes since Chrome 131 (still marked experimental), and Chrome
  adds its own header and footer when room allows unless told not to; `break-inside: avoid-page`
  works from 108; an ancestor's `break-inside: avoid` is dropped when break points run short;
  in a right-to-left document the first page is a left page and margin boxes keep their physical
  names; Chrome does not print `<body>` backgrounds.
- **The right-to-left width issue** (bodies about 4.7 mm too wide at `100%`, measured on Chrome
  150) has no matching Chromium issue: widths stay in millimetres, and it is re-measured on each
  major version.
- **Fonts:** local files have opaque origins, so a font is embedded as a `data:` URL; Consolas and
  the other Windows fonts may not be redistributed or converted.
- **Poppler** has no official Windows binaries; the Xpdf `pdftotext` bundled with Git Bash has no
  `-bbox`, and `pdffonts`, `pdfinfo` and `pdftoppm` are absent until Poppler is installed.
- **Other engines:** WeasyPrint does not support right-to-left text, so it is not an option for
  Arabic documents.

## Not confirmed

The browser binary's own exit code on a page-load error; the exact error text for a missing
`file://` source from Chrome 154 (to see in a proof run); whether Chrome loads `@font-face` files
over `file://`; whether its tagged output meets PDF/UA. The output checks hold regardless.
