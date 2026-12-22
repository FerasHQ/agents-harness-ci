# Web UI pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-10
> against the official docs, npm and the web-features Baseline data (a documentation check, not
> yet a build); proven in practice by the first project prepared with the kit. When any version
> below changes, the check is re-run.

## Baseline

- Tailwind 4.3 (CSS-first); browser floor Chrome 111, Safari 16.4, Firefox 128.
- shadcn CLI 4.x on Base UI 1.x; React 19.3.
- WCAG 2.2 AA (ISO/IEC 40500:2025; EN 301 549 of 2026 uses it).

| Package | Version checked |
| --- | --- |
| tailwindcss, @tailwindcss/vite, @tailwindcss/postcss | 4.3.5 |
| shadcn | 4.23.0 |
| cn | 0.5.2 |
| @base-ui/react | 1.9.0 |
| lucide-react | 1.71.0 |
| motion | 14.12.0 |
| gsap | 3.15.1 |
| @gsap/react | 2.1.2 |
| lenis | 1.3.27 |
| @axe-core/playwright | 4.14.0 |
| eslint-plugin-jsx-a11y | 6.10.2 |

## Traps

- **Tailwind 4:** a token that references another variable needs `@theme inline`; unlayered CSS
  beats every utility; `@layer utilities` became `@utility`; class names built at run time are
  never generated; on Astro, Tailwind is the Vite plugin, not an integration, and `<style>`
  blocks in components need `@reference`.
- **shadcn:** `init` uses Base UI by default since 2026-07-02 (`-b radix` for Radix); components
  import `cn` from the `cn` package since 2026-09-03 (`migrate cn` replaces `clsx` and
  `tailwind-merge`); `rtl: true` in `components.json` rewrites physical classes to logical at
  install time (new styles only; pass `dir` to portals); `destructive` has no foreground token.
- **Base UI:** `nativeButton` defaults to `true`; `focusableWhenDisabled` defaults to `false`;
  focus styling is left to the app; `DirectionProvider` sets the direction for portaled parts.
- **Theme:** next-themes has had no release since 0.4.6 (2025-03-11) and has open issues with
  React 19's script warning and with Cache Components. Next documents the pre-paint script, an
  inline-script helper that renders `text/plain` on the client, and re-applying attributes after
  a Strict Mode remount.
- **lucide-react 1.x:** icons are `aria-hidden` by default; `absoluteStrokeWidth` is deprecated
  for `nonScalingStroke`; brand icons were removed; `DynamicIcon` imports every icon.
- **Motion 13+:** `@emotion/is-prop-valid` is gone (explicit `isValidProp`); `reducedMotion`
  defaults to "never"; `layout` animations need `domMax` under `LazyMotion`.
- **GSAP** is free, commercial use included, except inside no-code animation builders.
- **Lenis** honours reduced motion by default and does not support CSS scroll-snap.
- **React 19.3 `<ViewTransition>`** is stable and does not honour reduced motion by itself.
- **Astro's fonts API** is stable since Astro 6.
- **eslint-plugin-jsx-a11y 6.10.2** declares ESLint up to 9 only (support for 10 is open).
- **axe:** level tags are not cumulative (list every one); there is no `wcag22a` tag; the
  `target-size` rule is off by default.
- **Baseline:** `field-sizing`, `scrollbar-gutter`, `@property` and `@starting-style` are only
  newly available: progressive enhancement, never required.

## Not confirmed

Whether the `wcag22aa` tag switches on `target-size`; where next/font's `@font-face` sits in the
layer order; how `@tailwindcss/turbopack` is used; shadcn's `rtl` key in its reference and mixing
bases; `useServerInsertedHTML` under Cache Components prerendering. None of these carries a rule.
