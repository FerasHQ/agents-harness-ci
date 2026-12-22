---
paths:
  - "src/app/**"
  - "src/proxy.ts"
  - "src/lib/routes.ts"
  - "src/config/**"
  - "src/i18n/**"
---

# Next.js: routing and configuration

## Routing

- **No hardcoded routes:** `routes.x()` from `src/lib/routes.ts`, returning internal,
  unprefixed paths.
- **A localized app** keeps every page under `app/[locale]/` and navigates only through its
  i18n navigation module; lint refuses `next/link` and `next/navigation`'s `useRouter` and
  `usePathname`.
- **An internal path becomes an address only at the edges;** absolute links come from the
  app's configured URL, never from the request `Host`.
- **The edge entry is `src/proxy.ts`;** it refreshes the session on the response it returns.
- **A client-owned URL parameter is written shallowly,** never with `router.push`.
- **Layered error boundaries:** `global-error.tsx` with its own `<html>` and hardcoded
  bilingual text; a root `not-found`; a locale `error` and `not-found`; per shell, one boundary
  above it and one inside; a boundary recovers with `retry()` (it re-fetches), never
  `reset()`, and narrows `error` (typed `unknown`) before reading it.
- **`loading.tsx` cascades to nested segments:** give an index page its own route group for
  its skeleton.
- **Navigations are interruptible** (the last click wins); one navigation transition, owned by
  a provider, keeps the top progress bar lit until the commit.
- **A scheduled job's route is POST only** and authenticates itself with a constant-time token
  check.
- **A `next` or `returnTo` path is resolved and its origin compared,** the backslash case
  included.

## Configuration

- **Server env only through `src/config/env.ts`:** `server-only`, a Zod schema parsed at
  startup, exporting `env`, `isDev` and `isProd`; client code reads only `NEXT_PUBLIC_*`, never
  a credential; a test holds the env template to the schema.
- **The environment's name comes from the host** (for example `VERCEL_ENV`), never from the
  app's own variable; nothing reaches monitoring from a machine unless a run opts in.
