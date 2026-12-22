# Next.js pack

> The short block composed into a Next.js (App Router) project's `AGENTS.md`, always loaded.
> The details are in this folder's area files (Claude Code loads each by its `paths:`; every
> other agent reads it before working in that area). Versions checked: see `versions.md`.

- **Features in `src/features/<f>/`;** `src/app/` holds routes only; features never import
  each other (lint zones). Every file is kebab-case. Read `architecture-and-data.md` before
  touching a feature.
- **Server Components by default;** `'use client'` only for client state, 3D, browser APIs or
  handlers; server-only modules import `'server-only'`.
- **Reads through services returning `Result<T>`; writes through `'use server'` actions** that
  validate with Zod and return `{ok, error}`, never throw. Browser state in Zustand; React
  Query only for client-polled or highly interactive data.
- **Cache Components in new projects:** every await runs per request unless `'use cache'`
  holds it; runtime reads sit inside `<Suspense>`; nothing below a cache scope reads the
  request. Read `rendering-and-caching.md` before touching data, routes or caching.
- **Routes only through `routes.x()`;** env only through `src/config/env.ts`. Read
  `routing-and-config.md` before touching routes, the proxy, boundaries or env.
- **Waiting is never blind:** acknowledge on the clicked element at once, a progress bar after
  300 ms, a skeleton only when it matches; `pending` and `held` on buttons. Read
  `ui-and-forms.md` before any UI or form change.
- **One logger and one monitoring door;** no `console`. Read `errors-and-performance.md`
  before touching errors, logging, monitoring or performance.
- **Gates:** pnpm; lint with `--max-warnings 0`, typecheck, test, build; the real path checked
  by kind of change; convention files read from the installed version's docs first. Read
  `testing-and-gates.md` before writing tests or touching CI, config or tools.
