# pnpm monorepo pack

> The short block composed into the `AGENTS.md` of a pnpm workspace, always loaded. The details
> are in `monorepo.md` (Claude Code loads it by its `paths:`; every other agent reads it before
> working in that area). Versions checked: see `versions.md`.

- **Packages are private, scoped, linked with `workspace:*`,** export their `.ts` source, and keep
  every documented boundary under lint.
- **Every version once in the catalog, exact and at least two weeks old;** every exception says
  why and when it goes; settings live in `pnpm-workspace.yaml`.
- **One root `check`,** the same by hand, in the hook and in CI; promotion is a fast-forward push.
  Read `monorepo.md` before touching the workspace, its settings, hooks or CI.
