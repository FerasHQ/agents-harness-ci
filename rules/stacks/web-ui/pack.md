# Web UI pack

> The short block composed into the `AGENTS.md` of a project with a web interface (Next.js,
> Vite + React, Astro), always loaded. The details are in this folder's area files (Claude Code
> loads each by its `paths:`; every other agent reads it before working in that area). Versions
> checked: see `versions.md`.

- **Tokens, never values:** Tailwind 4 CSS-first, tokens exposed through `@theme inline`; no
  arbitrary values or raw colours in components; custom CSS inside a layer. Read
  `design-system.md` before touching styles, components, the theme, fonts or icons.
- **Components:** shadcn on Base UI in React, owned in `src/components/ui/`; one component per
  kind of control.
- **A switchable theme is painted before hydration** by one pre-paint script; the server never
  reads the theme cookie.
- **WCAG 2.2 AA:** jsx-a11y in lint, axe on every route in end-to-end tests; every wait seen;
  overlays from one shared primitive. Read `accessibility.md` before any UI a user touches.
- **Motion honours reduced motion at every root,** and content never waits on it. Read
  `motion-and-media.md` before animating or adding images.
