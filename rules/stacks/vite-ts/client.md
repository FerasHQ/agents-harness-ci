---
paths:
  - "vite.config.*"
  - "vitest.config.*"
  - "tsconfig*.json"
  - "eslint.config.*"
  - "index.html"
  - "src/**"
---

# Vite + TypeScript client

## Toolchain and TypeScript

- **Vite with its own bundler and transforms,** pinned at or above the security floor in
  `versions.md`. Vite never type-checks: `tsc --noEmit` runs in the typecheck gate.
- **The tsconfig:** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`, `verbatimModuleSyntax`, `isolatedModules`,
  `erasableSyntaxOnly`, `noEmit`, `allowImportingTsExtensions`, `moduleResolution: "bundler"`,
  `module: "preserve"`, `types: ["vite/client"]`, `skipLibCheck`; unused names caught by the
  compiler or the lint.
- **Only syntax that erases:** no `enum` (an `as const` array and its derived union), no runtime
  namespaces, no parameter properties; type-only imports say `type`.
- **Relative imports carry their `.ts` extension,** so the same files run under Node's type
  stripping in a shared package.
- **Typed lint:** typescript-eslint's strict type-checked set with `projectService`, plus
  `switch-exhaustiveness-check` switched on; `no-console` is an error except in the logger.

## Layout

- **`src/` is organised by concern or feature, never by file type;** no `utils`, `helpers`,
  `common` or `misc` folders; code moves to a shared place at its second real consumer.
- **Boundaries are held by `no-restricted-imports`,** relative paths that climb out included, each
  guard proven by planting a violation; a shared package exports subpaths only.
- **At most one path alias** (`@/*`), the same in the tsconfig and the Vite config.

## Env and configuration

- **`import.meta.env` is read only in `src/config/env.ts`** (`BASE_URL` included): every variable
  typed in `ImportMetaEnv` with `strictImportMetaEnv`, validated at startup, every problem listed
  before it throws, the result frozen; the reader takes the env and the location as parameters,
  so its tests run in Node.
- **A `VITE_` value is public:** never a secret behind it.
- **A flavor is a `--mode`;** only the env template is committed: development's values are the
  defaults in `src/config/env.ts`, a deploy's come from its host's build configuration, local
  overrides from `.env.local` (git-ignored); every build pins `NODE_ENV=production`; dev tools
  are granted by flavor, never in production.

## State and data

- **State follows the decision guide.**
- **Data crossing a trust line** (the network, storage, the URL) is validated at its gateway
  before it reaches state; state mirrored from the server is written only by its gateway.
- **Every storage access is wrapped in `try`/`catch`,** and what it returns is validated.

## Assets

- **Imported, hashed assets by default;** `public/` only for names that must stay stable, covered
  by a manifest test and a revalidating cache policy.
- **Fonts are self-hosted.** Workers are created as `new Worker(new URL('./x.ts',
  import.meta.url), { type: 'module' })`; globs and asset URLs take literal arguments.

## Errors and logging

- **`error` and `unhandledrejection` handlers are installed first in the entry;** one logger, with
  levels per flavor, is the only code that writes to the console, and errors reach the
  monitoring door.
- **In React:** `StrictMode` from the first commit; an error boundary around the shell and each
  lazily loaded module.

## Testing

- **Vitest with `projects`:** the `node` environment for logic; the DOM environment by the
  decision guide; `globals: false`; tests beside their subject; the Vitest config reuses the Vite
  config through `mergeConfig`, never repeating its plugins or aliases.
- **Every runtime bug gets a named regression test;** a `*.guard.test.ts` holds each convention
  the types cannot.

## Build and dev server

- **Every shipped page is a build input;** a dev-only page never is.
- **The build target is decided once** (Vite's Baseline default unless the project's browsers
  need another) and the tsconfig `target` and `lib` match it.
- **Source maps are `'hidden'`,** uploaded to the monitoring service and never served.
- **Heavy routes and libraries load through dynamic `import()`;** chunks are shaped with
  `codeSplitting`, never the deprecated `manualChunks`; a package of pure definitions declares
  `"sideEffects": false`. To build and prove: a gzip budget per entry, checked on the production
  build.
- **The dev server:** `strictPort` on dev and preview; localhost only, the network reached through
  one explicit command; never `allowedHosts: true` or `cors: true`; `server.fs.deny` extended,
  never replaced (setting it drops the defaults); the API proxied so development is same-origin.
- **`vite preview` is never a production server.**
