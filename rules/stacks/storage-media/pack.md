# Storage and media pack

> The short block composed into the `AGENTS.md` of a project that stores user files or media,
> always loaded. The details are in `storage.md` (Claude Code loads it by its `paths:`; every
> other agent reads it before working in that area). Versions checked: see `versions.md`.

- **Keys, never URLs;** opaque keys minted by the server; one storage port, its contract suite
  passed by every driver.
- **Files go straight from the browser to the store** on a short-lived, create-only ticket, and a
  commit action admits them (size, magic bytes, dimensions, normalisation) or deletes them.
- **Never overwrite; a retraction purges the CDN;** every key belongs to one row, and the orphan
  sweep spares the young. Read `storage.md` before touching uploads, storage or images.
