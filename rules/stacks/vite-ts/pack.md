# Vite + TypeScript client pack

> The short block composed into the `AGENTS.md` of a project with a Vite + TypeScript browser
> client, always loaded. The details are in `client.md` (Claude Code loads it by its `paths:`;
> every other agent reads it before working in that area). Versions checked: see `versions.md`.

- **Strict TypeScript that only erases:** no `enum`, runtime namespaces or parameter properties;
  relative imports carry `.ts`; Vite never type-checks, `tsc --noEmit` does.
- **`import.meta.env` only in `src/config/env.ts`,** validated and frozen; a `VITE_` value is
  public.
- **Organised by concern, boundaries held by lint;** data validated at every trust line.
- **The dev server stays on localhost** unless one explicit command opens it; never
  `allowedHosts: true`, `cors: true` or a replaced `fs.deny`. Read `client.md` before touching the
  client's config, structure or build.
