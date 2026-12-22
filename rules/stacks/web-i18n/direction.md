---
paths:
  - "src/**/*.tsx"
  - "src/components/**"
  - "**/*.css"
  - "**/*.astro"
  - "eslint.config.*"
  - "e2e/**"
  - "tests/**"
---

# Web i18n: text direction

## Mixed-direction text

- **Isolate a value, never flip its box:** text whose direction is unknown (a name, user text,
  data) sits in `<bdi>`, or the project's isolation helper inside a translated sentence; each part
  of a composed label is isolated on its own; user text interpolated into a message is always
  isolated.
- **Inputs:** a free-text input or textarea takes `dir="auto"`; `dir="ltr"` only for values that
  are never Arabic (e-mail, phone, URL, codes, numbers), their inline runs and spatial control
  groups. Base direction is never set with CSS.
- **A name of unknown direction truncates** with `dir="auto"` on the text, alignment from the
  locale and the full name on hover.
- **Tables keep one edge per column:** text at the start; quantities at the right in both
  languages; a number that names something stands with the text.
- **Ranges, times and phone numbers in Arabic text** are checked in the right-to-left locale in
  a visible browser.

## Layout direction

- **Logical classes only:** `ms`/`me`, `ps`/`pe`, `inset-s`/`inset-e` (never the deprecated
  `start-*`/`end-*`), `text-start`/`text-end`, `rounded-s`/`rounded-e`, `border-s`/`border-e`,
  `scroll-ms`/`scroll-me`, `float-start`/`float-end`; logical properties in plain CSS. To build
  and prove: the logical-properties lint rule, limited to the inline axis; a deliberate physical
  surface (a gallery where left means "previous" in every locale) is listed in its ignore list
  with the reason.
- **Whatever depends on direction follows `dir`:** transforms, transform origins, gradients and
  animations take `rtl:` variants, scoped to the breakpoint they belong to (an unscoped `rtl:`
  beats a breakpoint override).
- **In React, the root is wrapped in the component library's direction provider,** so menus and
  dialogs rendered in a portal take the locale's direction.
- **A canvas or a generated image takes its direction from the locale,** never a hard-coded
  value.

## Icons, logos and images

- **Horizontal direction icons** (arrows, chevrons, back and forward, undo, reply) are mirrored in
  right-to-left by one method, `rtl:-scale-x-100`; an icon with no direction is never flipped.
- **Logos, photos and images are never mirrored;** a logo beside a name is ordered by the name's
  direction.
- **No arrow characters in messages:** an arrow is an icon.

## Checks

- **A smoke test per locale** checks `lang` and `dir` on `<html>`, again after a switch.
- **Right-to-left screens are reviewed in a visible browser in both locales:** mixed runs,
  truncation, icon flips and anything that depends on direction.
