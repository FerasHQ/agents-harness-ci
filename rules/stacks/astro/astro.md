---
paths:
  - "astro.config.*"
  - "src/pages/**"
  - "src/layouts/**"
  - "src/components/**"
  - "src/content.config.ts"
  - "**/*.astro"
  - "public/**"
---

# Astro

- **Static output by default;** an adapter only when the host runs one, or when server islands or
  form actions need it. `site` is set, from the env with a production default.
- **The layout:** `src/pages` (one `[locale]` page built through `getStaticPaths` over the locale
  registry; `index.astro` is always present and owns `/`), `src/layouts`,
  `src/components/{ui,sections,islands}`, `src/styles`; collections in `src/content.config.ts`
  with schemas from `astro/zod`.
- **Copy lives in the locale messages; facts in one config module** or a content collection.
- **An island only where interaction needs one:** strings and `dir` are resolved in `.astro` and
  passed as props; `client:visible` below the fold, `client:idle` for an island that renders
  nothing until opened, `client:load` only for what must work at once, `client:media` for a control
  one screen size uses; small behaviour is a plain `<script>`.
- **`astro:env` holds every variable,** typed; secrets are server-only; env entries, dependencies
  and scripts no live code uses are removed.
- **Styles:** Tailwind through the Vite plugin, custom CSS in `@layer`; a component `<style>` is
  scoped, and `@apply` inside it needs `@reference` to the main stylesheet.
- **Images through `<Image>`** (it crops by default and never upscales), larger variants through
  `getImage`; fonts through the Fonts API.
- **Redirects on static output are meta-refresh pages,** so real redirects live in the host's file
  in `public/` (`.htaccess`, `_redirects`).
- **A form on a static host posts to an external endpoint;** Astro actions need on-demand pages.
- **Page transitions are the browser's native ones;** `<ClientRouter />` only when needed, with
  scripts re-initialised on `astro:page-load`.
- **The sitemap** comes from `@astrojs/sitemap` with its `i18n` option.
- **Checks:** `astro check && astro build` (the build does no type checking); the TypeScript major
  is the one `astro check` supports; with React islands, the JSX runtimes are listed in
  `optimizeDeps.include`.
- **The compiler is strict about invalid HTML,** and the default HTML compression can remove a space
  between inline elements: check inline spacing in both languages.
