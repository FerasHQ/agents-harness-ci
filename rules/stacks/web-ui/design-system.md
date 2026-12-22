---
paths:
  - "**/*.css"
  - "src/components/**"
  - "src/layouts/**"
  - "src/**/layout.tsx"
  - "index.html"
  - "components.json"
  - "**/*.astro"
---

# Web UI: tokens, theme, type, icons and layout

## Components

- **React apps use shadcn/ui on Base UI,** copied into `src/components/ui/` and owned; never
  mixed with Radix (a Radix example is translated first); class names merged with `cn` from the
  `cn` package. An app with a right-to-left locale installs components with `rtl: true`.
- **An Astro site keeps its own components:** `ui/` for small presentational parts, one section
  per file, React only in islands that need it, hydrated as late as works (`client:visible`,
  `client:idle`).

## Tokens

- **Tailwind 4, CSS-first,** no JavaScript config: raw values are CSS variables on `:root` and on
  each theme or surface, exposed to utilities through `@theme inline`, so one attribute re-skins
  every component.
- **Colours in `oklch`;** tints through `color-mix()` from tokens; every radius derived from one
  `--radius`.
- **Brand tokens stay apart from semantic tokens:** a library's semantic token (`--accent`, for
  example) never carries a brand colour, and a Tailwind default colour name is never redefined.
- **No arbitrary values or raw colours in components,** SVG fills and strokes included: a missing
  size becomes a named token first (`--text-13` with its line height). Held by lint.
- **Class names are never built by interpolation;** a variant maps through a lookup Tailwind can
  scan, and classes from a package are added with `@source`.
- **Custom CSS lives in `@layer base` or `@layer components`,** never unlayered, where it would
  beat every utility.
- **Colour is used with intent:** the primary colour is an accent, never a surface fill; one
  primary action per view; never pure black or white; a state colour always comes with a word;
  dim by removing chroma, never by lowering the opacity of a coloured fill.
- **Tests hold the tokens:** contrast over every pairing the screens render, in every theme
  (4.5:1 for text, 3:1 for large text, controls and a replaced focus outline); a colour class
  naming an undefined token fails (Tailwind emits nothing for it); every hand-kept copy of a token
  (`theme-color`, favicon, canvas colours) is pinned to its source; a surface override's twins
  (class, attribute and media query) are held equal.

## Theme

- **One theme, or light, dark and system,** by the decision guide.
- **A switchable theme is painted before hydration by one pre-paint script** in `<head>`, which
  reads the stored choice (a cookie written only by an explicit choice) and sets the attribute on
  `<html>`, which carries a static default and `suppressHydrationWarning`. The server never reads
  the cookie to paint (under Cache Components that blocks every segment). In React the script is
  rendered so it does not warn (an inline-script helper or `useServerInsertedHTML`) and, in
  development, re-applied after a Strict Mode remount.
- **The switch:** synced across tabs; no transitions while it applies; a page may force a theme,
  which is never saved, and hides the toggle. next-themes is not used.

## Typography

- **Fonts are self-hosted, OFL-licensed only,** through the framework's loader (`next/font/local`,
  Astro's fonts API, or Fontsource), defined in one module that every root (the error root
  included) imports.
- **One font stack for every locale,** Latin face first and Arabic face second, so a mixed
  sentence takes each glyph from its own face; kept outside any `@layer`.
- **A small set of weights;** one fixed class combination per text role. Arabic is never
  letter-spaced or uppercased.

## Icons

- **One icon set per project** (`lucide-react` in React), sized with `size-*`, one stroke weight
  per section, coloured `currentColor`; no Unicode arrows or ticks as icons; logos are generated
  as SVG in `currentColor`.
- **An icon-only control carries its label on the control;** a hand-drawn decorative SVG is
  `aria-hidden` (lucide icons already are).

## Layout

- **Mobile-first,** on a fixed gap scale; one `Container` owns the maximum width and the gutters.
- **A sticky header's height lives in one variable,** matched by `scroll-padding-top`.
- **Full-screen frames use `dvh` and `svh`;** short and landscape-phone viewports get their own
  variants.
- **Nothing moves when state changes:** a logo's box is reserved from its file's size; a
  selected state reserves its width.
- **CSS traps:** a `fieldset` needs `min-inline-size: 0`; `position: sticky` fails under an
  ancestor with overflow; `overflow-x: auto` makes both axes scroll; no `transform`, `filter` or
  `backdrop-filter` on an ancestor of a fixed overlay.
