# Vite + TypeScript client pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-11
> against the Vite, TypeScript, Vitest, typescript-eslint, ESLint, React and MDN docs, the Vite
> security advisories and npm (a documentation check, not yet a build); proven in practice by the
> first project prepared with the kit. When any version below changes, the check is re-run.

## Baseline

- **Security floor: Vite 8.3.7** (or 8.2.5, 8.1.7, 7.3.8, 6.4.6 on older lines): advisory
  GHSA-p4f5-76q4-ffq7 (2026-11-10, critical) allows remote code execution through the
  `__vite-browser-external` virtual module.
- **TypeScript 6.0,** pinned: TypeScript 7.0 (the native port, `latest` since 2026-07-08) ships no
  API, and typescript-eslint supports TypeScript below 6.1 only. The move to 7 waits for
  typescript-eslint's support.
- Node 22.12 or later (Vitest 5 needs it; Vite 8 needs 20.19 or 22.12).

| Package | Version checked |
| --- | --- |
| vite | 8.3.7 |
| typescript | 6.0.3 |
| @vitejs/plugin-react | 6.3.0 |
| vitest | 5.1.0 |
| eslint | 10.14.0 |
| typescript-eslint | 8.72.2 |

## The setup's versions

> What the kit's setup installs for this pack, picked on 2026-11-13: each the newest release at
> least two weeks old then (the monorepo pack's release-age rule), so a project with
> `minimumReleaseAge` installs it. A version above it in this file waits until it is two weeks
> old.

| Package | Installed by the setup |
| --- | --- |
| eslint | 10.13.0 |
| @eslint/js | 10.0.1 |
| typescript-eslint | 8.72.1 |
| typescript | 6.0.3 |
| prettier | 3.9.10 |
| lint-staged | 17.6.0 |

## Traps

- **Vite 8:** Rolldown bundles and Oxc transforms and minifies (esbuild is only optional; the
  `esbuild` option is deprecated for `oxc`); `build.rollupOptions` is an alias of
  `build.rolldownOptions`; `manualChunks` and `advancedChunks` are deprecated for
  `output.codeSplitting`; the default target is `'baseline-widely-available'` (Chrome 111,
  Firefox 114, Safari 16.4); Lightning CSS minifies CSS; the package is ESM-only.
- **Vite's dev server:** `allowedHosts: true` opens it to DNS rebinding and `cors: true` lets any
  site read the source; setting `server.fs.deny` replaces its default list (which covers `.env`
  files, keys and `.git`); the proxy does not check WebSocket origins; the 2025 and 2026 advisories
  were mostly `server.fs` bypasses.
- **Vite env:** values are strings; `vite-env.d.ts` must contain no `import`; Vite ignores the
  tsconfig `target`; `paths` need `resolve.tsconfigPaths`.
- **TypeScript 6.0 defaults:** `strict: true`, `module: esnext`, the current-year `target`,
  `noUncheckedSideEffectImports: true` and `types: []` (so `vite/client` is listed); it deprecates
  `target: es5`, `downlevelIteration`, `moduleResolution` `node` and `classic`, and `baseUrl` as a
  lookup root, and removes `outFile`; TypeScript 7.0 drops them all.
- **`erasableSyntaxOnly`** rejects `enum`, runtime namespaces, parameter properties, `import =`
  and `<T>` assertions, the same syntax Node's type stripping rejects; Node also needs explicit
  extensions and `type` on type-only imports, and ignores the tsconfig.
- **@vitejs/plugin-react 6** has no Babel and no `babel` option; the React Compiler goes through
  `@rolldown/plugin-babel` with `reactCompilerPreset()`, first in the pipeline;
  `@vitejs/plugin-react-swc` is no longer the recommended choice.
- **Vitest 5:** `projects` replaces `workspace`; browser mode is stable, with provider packages
  called as factories (`playwright()`); `coverage.all` is gone, so `coverage.include` is explicit.
- **typescript-eslint:** `tseslint.config()` is deprecated for ESLint's `defineConfig`;
  `switch-exhaustiveness-check` and `consistent-type-imports` sit in no preset but `all` (the
  second conflicts with `verbatimModuleSyntax`); the strict sets are not semver-stable.
- **Browser APIs:** an iPhone has no element fullscreen and no orientation lock; a screen wake
  lock is released when the page hides and is taken again on `visibilitychange`; an
  `AudioContext` stays suspended until a user gesture.

## Not confirmed

The advisory's exact scope (read by a helper as "dev servers exposed with `--host`"); whether
`vite/client` declares `*.css` modules for `noUncheckedSideEffectImports`; TypeScript 7's minimum
target; typescript-eslint's plan for TypeScript 7. The pin and the floor hold regardless.
