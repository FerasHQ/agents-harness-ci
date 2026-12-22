# Printed documents (HTML → PDF) pack

> The short block composed into the `AGENTS.md` of a project that prints documents from HTML,
> always loaded. The details are in `documents.md` (Claude Code loads it by its `paths:`; every
> other agent reads it before working in that area). Versions checked: see `versions.md`.

- **One self-contained template per document type;** an accepted document's CSS goes back into
  it; no placeholder survives generation.
- **Print rules:** `@page` margin boxes for numbers, widths in millimetres, breaks avoided only on
  small blocks, Arabic isolated inside code, boxes distinct in black and white.
- **Headless Chrome's exit code is never trusted:** the output is checked, rendered to a staging
  file, and a distributed PDF is never regenerated in bulk.
- **He judges the PDF itself.** Read `documents.md` before touching templates, documents or the
  generator.
