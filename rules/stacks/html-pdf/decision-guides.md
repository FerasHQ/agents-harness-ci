# Printed documents: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **Fonts:** pinned, so the same PDF comes out on every machine: OFL fonts only (for example IBM
  Plex Sans Arabic with IBM Plex Mono, or Noto Naskh Arabic with JetBrains Mono), embedded in the
  template as base64 `data:` URLs; never a system font that may not be redistributed (Consolas is
  one).
- **Keeping distributed PDFs:** committed under `distributed/<yyyy-mm-dd>/`, through Git LFS once
  they grow, as the record of what students or clients received; or archived outside the repo in a
  dated folder he backs up.
