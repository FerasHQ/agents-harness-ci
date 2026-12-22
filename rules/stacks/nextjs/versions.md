# Next.js pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-10
> against the official docs and npm (a documentation check, not yet a build); proven in
> practice by the first Next.js project prepared with the kit. When any version below changes,
> the check is re-run.

## Baseline

- Next.js 16.4.6 (stable; 16.4 released 2026-10-06). New projects use 16.4.5 or later: the
  2026-11-03 security release fixed seven advisories there.
- React 19.3 (Next 16.4 ships it).
- TypeScript 6.0, pinned: TypeScript 7.0 ships no API and typescript-eslint supports TypeScript
  below 6.1 only (checked 2026-11-11); the move to 7 waits for that support.
- Node 24 LTS in CI and locally (Maintenance LTS since 2026-10-20, end of life 2028-04-30).
  Node 26 (Active LTS since 2026-10-28) is adopted only once Next documents support for it.
- ESLint 10 (ESLint 9 has been end of life since 2026-08-06), proven by the lint-wiring tests
  in the first project prepared; if that proof fails, ESLint 9 stays until it passes.
- New projects enable Cache Components and Partial Prefetching (recommended from 16.4, the
  default in 17); an existing project moves to them only in its own measured migration. Their
  rules: `rendering-and-caching.md`.
- `experimental.agentUpgrade` stays at its default (`'security'`: reminders of security
  upgrades during dev and build).

| Package | Version checked |
| --- | --- |
| next, eslint-config-next | 16.4.6 |
| react, react-dom | 19.3.1 |
| next-intl | 4.14.10 |
| zustand | 5.1.0 |
| zod | 4.6.7 |
| react-hook-form | 7.91.0 |
| @hookform/resolvers | 7.0.5 |
| tailwindcss | 4.3.5 |
| prettier | 3.9.10 |
| prettier-plugin-tailwindcss | 0.8.1 |
| @base-ui/react | 1.9.0 |
| shadcn | 4.23.0 |
| motion | 14.12.0 |
| babel-plugin-react-compiler | 1.0.0 |
| eslint | 10.14.0 (see traps) |
| eslint-plugin-react-hooks | 7.1.1 |
| eslint-plugin-jsx-a11y | 6.10.2 |
| vitest | 5.1.0 |
| @playwright/test | 1.65.0 |
| @sentry/nextjs | 11.12.0 |
| pnpm | 12.18.0 |

## Traps

- **`middleware` is renamed `proxy`:** `proxy.ts` at the root or in `src`, exporting `proxy`
  (or a default), on the Node.js runtime; a `runtime` option in it throws.
- **`next lint` was removed in 16.0:** run the ESLint CLI with a flat config,
  `defineConfig([...nextVitals, ...nextTs, globalIgnores([...])])`.
- **Turbopack is the default** for dev and build since 16.0 (`--webpack` opts out); bundle
  analysis is `next analyze` (16.1+), and `@next/bundle-analyzer` belongs to webpack.
- **Cache APIs:** `revalidateTag` with one argument is deprecated; `updateTag` and `refresh()`
  work only inside Server Actions.
- **Cache Components:** `cacheComponents` is top-level since 16.0 (`experimental.dynamicIO`,
  `useCache` and `ppr` are gone); `partialPrefetching` (16.3) needs it and must be set
  explicitly; both become the default in Next 17 and the options go away.
- **Under Cache Components** the `dynamic`, `revalidate`, `fetchCache` and `dynamicParams`
  exports error and `runtime` must be removed; an empty `generateStaticParams` (the old ISR
  trick) is a build error; reading `cookies()` no longer makes a route dynamic but fails
  outside `<Suspense>`; `GET` route handlers prerender by default.
- **New names:** `cacheLife`, `cacheTag`, `instant`, the `prefetch` segment export and
  `next/root-params` lost their `unstable_` prefix (16.0–16.3); `io()` (16.3) is preferred over
  `connection()`; `ensureStatic`, `navigation()` and `prefetch()` are new in 16.4.
- **`'use cache'` entries never survive a deploy,** unlike the fetch cache and
  `unstable_cache`; the client router keeps a 30-second minimum stale time.
- **Backend guides that say `export const dynamic = 'force-dynamic'`** for signed-in pages
  break under Cache Components: read the session behind `<Suspense>` instead.
- **Error boundaries:** `retry` is stable since 16.3 (`unstable_retry` in 16.2); `error` is
  typed `unknown`; `global-error` renders its own `<html>` and `<body>`.
- **`agentRules`** is on by default since 16.3; with `false`, `next dev` removes an existing
  Next-managed block (16.4). The kit's own managed block never uses Next's markers.
- **`experimental.agentFeedback`** is on in new apps but needs telemetry, which the pack turns
  off.
- **Request bodies:** `experimental.proxyClientMaxBodySize` (default 10 MB) cuts a larger body
  with only a warning; `serverActions` is still under `experimental` (`bodySizeLimit` default
  1 MB).
- **Async request APIs:** `cookies()`, `params` and `searchParams` are Promises; a global
  `PageProps<'/route'>` types a page.
- **Images:** no optimizer timeout is documented; `images.maximumResponseBody` (default 50 MB,
  from 16.1.2) caps a source image.
- **React:** `cache` is documented for Server Components only; inside an async transition, a
  state update after an `await` needs another `startTransition`.
- **next-intl 4:** the Next 16 setup lives in `src/proxy.ts` and still imports
  `createMiddleware` from `next-intl/middleware`; a nested `NextIntlClientProvider`'s props are
  atomic, so an inner `messages` replaces the outer one (merge by hand); `setRequestLocale` is
  legacy, and the request config reads the locale from `next/root-params`.
- **zustand 5:** a selector returning a new reference may loop forever; wrap it in
  `useShallow` from `zustand/react/shallow`.
- **zod 4:** `.flatten()` and `.format()` are deprecated; use `z.treeifyError`,
  `z.flattenError` or `z.prettifyError`.
- **Tailwind 4:** a JS config is no longer detected (load it with `@config`); Next uses
  `@tailwindcss/postcss`; the Prettier plugin needs `tailwindStylesheet`.
- **Base UI:** `nativeButton` defaults to `true` (set `false` when `render` outputs another
  element); `focusableWhenDisabled` defaults to `false`, so set it where a disabled control must
  stay focusable. shadcn's `init` uses Base UI by default since 2026-07 (`-b radix` for Radix).
- **Motion:** import from `motion/react`; `MotionConfig`'s `reducedMotion` defaults to
  `"never"`, so set `"user"` (it drops transform and layout animations, keeps opacity and
  colour).
- **Sentry 11:** `sendDefaultPii` is removed and an unset `dataCollection` collects everything;
  `ip_address: null` stops IP inference; `deleteSourcemapsAfterUpload` (default `true`) deletes
  client maps only, so server maps need `filesToDeleteAfterUpload`; `telemetry` defaults to
  `true`; `tunnelRoute`'s rewrite mode forwards every request header (never use it), its
  handler mode (11.9+) forwards only the body; `beforeSendSpan` cannot drop spans; a deferred
  browser init is not documented, so the pack's own loader and its test carry it.
- **pnpm 11+:** `allowBuilds` (a map in `pnpm-workspace.yaml`) replaced
  `onlyBuiltDependencies`, `neverBuiltDependencies` and `ignoredBuiltDependencies`; an unlisted
  build is blocked (`strictDepBuilds` defaults to `true`); `packageManager` takes an exact
  version only.
- **ESLint 10:** eslint-plugin-jsx-a11y 6.10.2 declares peers up to ESLint 9 only, so expect a
  peer warning until it moves; the lint-wiring tests prove its rules still run.

## Not confirmed

Release years where a page prints only day and month (Next 16.4.6, Playwright 1.65.0, shadcn
4.23.0); whether `@next/bundle-analyzer` fails under Turbopack;
`experimental.imgOptTimeoutInSeconds` in 16.4; official Node 26 support in Next 16.4;
next-intl's `numberingSystem`; whether `sentry.client.config.ts` is deprecated; a documented
deferred Sentry init; React `cache` inside Server Actions; `recommended-latest` against
`recommended` in eslint-plugin-react-hooks; whether Vitest needs `jsdom` installed separately.
Under Cache Components: whether next-intl works inside `'use cache'`; whether a root-param read
counts as URL data for the App Shell; whether a cookie-bound backend client and its claims check
work inside `'use cache: private'`; whether the proxy runs before a CDN-served static shell; how
the i18n middleware and the session refresh compose in one `proxy.ts`. None of these carries a
rule.
