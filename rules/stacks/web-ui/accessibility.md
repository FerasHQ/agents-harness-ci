---
paths:
  - "src/components/**"
  - "src/features/**/components/**"
  - "src/**/*.tsx"
  - "**/*.astro"
  - "e2e/**"
  - "tests/**"
---

# Web UI: accessibility

- **The target is WCAG 2.2 AA.** Beyond 2.1 it asks: pointer targets of at least 24 by 24 CSS
  pixels (44 for touch-first controls); focus never hidden behind a sticky header; a one-pointer
  alternative to every drag; help in the same place on every page; no information asked twice in
  one flow; sign-in without a memory or puzzle test (paste and password managers allowed).
- **Checked by machines from the first commit:** `eslint-plugin-jsx-a11y` (recommended) in React
  code; axe in the end-to-end tests on every route, with every level tag listed (`wcag2a`,
  `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`), and zero violations. To build and prove: the
  `target-size` rule, which axe leaves off by default, switched on.
- **Keyboard and focus:** a skip link to `#main-content`, proven visible on focus in a real
  browser; a visible `:focus-visible` style on every control (component libraries leave it to
  us); a replaced outline measured at 3:1; custom widgets follow the ARIA Authoring Practices
  keyboard patterns.
- **Every overlay comes from one shared primitive:** `role="dialog"`, `aria-modal`, a name, a
  focus trap, focus restored on close, Esc, scroll lock.
- **Forms:** an error sets `aria-invalid` and `aria-describedby`, is announced with
  `role="alert"`, and focus moves to the first invalid field.
- **Waiting is announced and seen:** a skeleton has one polite `role="status"` with a translated
  line, its boxes `aria-hidden` and its pulse under `motion-safe`; upload progress is a native
  `<progress>`; no wait is told only to screen readers.
- **Links:** `aria-current` uses `page`, `step` or `location`; a link that opens a new tab says
  so.
- **Text over an image or a scene keeps 4.5:1,** with a backing where needed. A labelled scroll
  region may take `tabIndex`.
