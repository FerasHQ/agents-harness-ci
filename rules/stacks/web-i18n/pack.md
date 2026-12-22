# Web i18n pack

> The short block composed into the `AGENTS.md` of a web project with more than one locale or a
> right-to-left locale, always loaded. The details are in this folder's area files (Claude Code
> loads each by its `paths:`; every other agent reads it before working in that area). Versions
> checked: see `versions.md`.

- **Every string goes through the translator, in every locale in the same change;** a key check
  and a parity test hold the bundles. Read `messages-and-formats.md` before touching copy,
  messages, numbers or dates.
- **Formats only through the project's wrappers;** digits follow the Digits setting; Arabic
  plurals take all six forms; stored data holds keys, never labels.
- **One locale registry sets `lang` and `dir` on `<html>` before the first paint.**
- **Isolate values, never flip boxes:** free-text inputs take `dir="auto"`, `dir="ltr"` only for
  values that are never Arabic; logical classes only; direction icons mirrored by one method.
  Read `direction.md` before touching layout, CSS, icons or mixed-direction text.
