---
paths:
  - "src/**/*.ts"
  - "src/**/*.tsx"
  - "next.config.*"
---

# Next.js: rendering and caching (Cache Components)

> New projects enable Cache Components and Partial Prefetching. An existing project follows
> these rules only after its own migration.

## Setup

- **Both flags sit at the top level of the Next config:** `cacheComponents: true` and
  `partialPrefetching: true`; an unset `partialPrefetching` warns and acts as `false`.
- **An existing project switches only in its own measured migration,** never as a side
  change: route by route under `instant = false`, time and random calls fixed first.

## Rendering

- **Every await runs per request unless a cache directive holds it;** no route-level switch
  exists.
- **Every runtime read sits inside a `<Suspense>` boundary, at the leaf that needs it:**
  `cookies()`, `headers()`, `connection()`, awaited `params` and `searchParams`, uncached data.
  Pass `params` and `searchParams` down unawaited; never await the session at the top of a
  layout, which holds the whole segment.
- **One boundary around the whole page is not a fix:** it passes with an empty shell; static
  and cached UI stay outside it. A fallback is deterministic and never renders `children`.
- **Time and randomness are an explicit choice:** inside a cache directive for one shared
  value, or after `await io()` inside `<Suspense>` for a fresh one; `connection()` only when a
  real request is needed. A bare call fails the build.
- **Client hooks that read the route sit inside `<Suspense>`** (`useSearchParams` always).
- **Routes stay mounted after navigation:** reset dialogs, form state and `useActionState`
  results explicitly where they must not survive.

## Caching

- **`'use cache'` goes at the top of an async function, component or file,** with one
  `cacheLife` and its `cacheTag`s in the same scope; never on a route handler's export or in
  the proxy. Prefer tags over paths when revalidating.
- **Nothing below a cache scope reads the request:** `cookies()`, `headers()`,
  `searchParams`, `connection()` and any service that reads the session throw there. Read
  outside and pass plain values in; never pass a runtime promise (the build hangs). On a
  dynamic route this can pass `next build` and fail only at `next start`.
- **A cached function takes and returns plain data,** and its inputs are its cache key: no
  class instances (an `Error` included), functions or `URL` objects; a `Result` crossing the
  boundary carries plain error codes.
- **Keys and tags are plain text:** stable ids only, never tokens, emails or other personal
  data.
- **Lifetimes decide the shell:** `expire` under 5 minutes or `revalidate: 0` leaves the
  prerender; `stale` under 5 minutes leaves the App Shell.
- **React `cache` only deduplicates within one render:** it is invisible inside a cache scope
  and does nothing in actions or route handlers.
- **Cache entries live per instance and per deploy:** `'use cache: remote'` only for expensive
  or rate-limited shared reads; `unstable_cache` only where data must survive a deploy.

## Per-user data

- **Session-dependent UI streams behind `<Suspense>`,** never in the static shell.
- **Per-user data is read per request,** not cached on the server, until the backend's pack
  proves an identity-safe way (the documented ways, an unexported cached function keyed by the
  user id or `'use cache: private'`, are unproven with a cookie-bound backend client).
- **Never `'use cache: remote'` for user-specific data.**
- **Every action and route handler re-reads and verifies the session;** a layout redirect or a
  UI check protects nothing.

## Route config, prefetching and locale

- **No `dynamic`, `revalidate`, `fetchCache`, `dynamicParams` or `runtime` exports:** they
  error or are unsupported. Use a cache directive with `cacheLife`, `<Suspense>`, or
  `notFound()`.
- **`instant = false` is a local, deliberate opt-out** (a migration, or request data that gates
  a whole route), placed as low as possible.
- **`ensureStatic` only on routes that must stay static** (marketing pages, docs, catalogues).
- **`GET` route handlers prerender like pages** unless they read the request.
- **A plain `<Link>` prefetches the App Shell;** `prefetch={true}` only where URL-specific
  cached content is worth a server call per visible link, never on long lists.
- **`generateStaticParams` returns at least one real value;** an empty array fails the build.
- **The `[locale]` root layout lists every locale in `generateStaticParams`,** reads the locale
  through `next/root-params` (as next-intl's request config does) and sends an unknown value to
  `notFound()`; actions and route handlers pass the locale explicitly; no `setRequestLocale` in
  new code.

## Verification

- **Read the validation output, not the response:** a failing route still returns `200` in
  dev. Check the dev overlay and the dev log, then run
  `next build` (`--debug-prerender` for stack traces) before a route is done.
