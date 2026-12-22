# Astro pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-11
> against Astro's docs, upgrade guides and npm, with a probe project built on Windows 11 (astro
> 7.4.10, Tailwind 4.3.5, Node 24.18.0) to measure the redirects, `astro check` and `@reference`;
> proven in practice by the first Astro site prepared with the kit. When Astro's major version
> changes, the check is re-run.

## Baseline

| Package | Version checked |
| --- | --- |
| astro | 7.4.10 (Node 22.23.4 or later) |
| @astrojs/check | 0.9.12 |
| @astrojs/sitemap | 3.7.4 |
| @astrojs/react | 7.1.7 |

## Traps

- **Astro 6** removed `<ViewTransitions />` (now `<ClientRouter />`), `Astro.glob()` (now
  `import.meta.glob()`), legacy content collections and CommonJS config files; made the Fonts API
  stable; renders `<script>` and `<style>` in source order; always inlines `import.meta.env`;
  crops images by default and never upscales; and made `redirectToDefaultLocale` default to
  `false`.
- **Astro 7** builds with Vite 8; its compiler errors on invalid HTML (an unclosed tag); Markdown
  goes through Sätteri, so remark and rehype plugins need `@astrojs/markdown-remark`;
  `compressHTML: 'jsx'` can remove a space between inline elements; `src/fetch.ts` is reserved;
  `@astrojs/db` is gone.
- **Redirects on static output** are HTML pages: a configured redirect is an instant meta refresh
  with `noindex`; the i18n root redirect (`redirectToDefaultLocale: true`) is a **2-second** meta
  refresh, which Google treats as temporary (both measured). A real redirect lives in the host's
  file: Apache `RedirectMatch 302 "^/$" "/ar/"`; Netlify `/ /ar/ 302!` (the `!` beats an existing
  file); Cloudflare Pages `_redirects` (302 by default, always followed, no language rules).
- **`astro build` does no type checking;** `astro check` exits 1 on errors and asks to install
  `@astrojs/check` and `typescript` on first run.
- **Tailwind's `@apply` in a component `<style>`** fails without `@reference` to the main
  stylesheet (measured).
- **`astro:env`** supports strings, numbers, enums and booleans; secrets never go to the client;
  `validateSecrets` is off by default; the module works only inside the Astro context.
- **Server islands and form actions** need an adapter and on-demand rendering.
- **`<ClientRouter />`** runs bundled scripts once: re-initialise them on `astro:page-load`.

## Not confirmed

Astro's own guidance on `@reference`; whether actions called from client scripts need an adapter;
whether an adapter writes the host's redirect file for the i18n root.
