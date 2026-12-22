---
paths:
  - "src/**/*.tsx"
  - "src/lib/validations/**"
---

# Next.js: forms, components and the vocabulary of waiting

## Forms

- **TypeScript strict; Zod at every boundary** (input, API, env); types come from `z.infer`;
  schemas live in `src/lib/validations/<x>.schema.ts`.
- **React Hook Form with `zodResolver`;** Zod messages are translation keys; Submit is off
  while submitting.
- **A value the database keeps unique is checked while the user types,** compared exactly as
  the index compares it; the database's refusal is mapped by constraint name to the same
  sentence.
- **Never `.trim()` inside `onChange`;** normalise at save.
- **A sending form has `aria-busy`;** a refused action restores the button and keeps the
  fields; a sheet holding a sending form stays mounted.

## Waiting

- **Waiting has a vocabulary:** acknowledge within about 100 ms, on the element clicked; a
  progress bar after 300 ms; an inline link hint at about 150 ms, delayed in CSS, not a timer;
  a skeleton only when it matches the route's shape; a bar never parks at a fake percentage.
- **`Button` has two wait props:** `pending` on the control that started the work (a spinner in
  place of its icon, `aria-busy`, focus kept) and `held` on the controls another write holds;
  lint refuses `disabled={pending}` and a hand-placed spinner.
- **Writes are single-flight:** block what cannot be undone, never block what can be
  interrupted.
- **Optimistic paint only for single-field flips:** applied at the shared source, dropped when
  fresh data arrives, rolled back on refusal, with derived values recomputed.
- **A confirm dialog acts on the snapshot it opened on;** while its write runs, Confirm spins,
  Cancel is held and Escape is refused.
- **A drawer closes either at once (`close`) or after the write (`closeAfterWrite`).**
- **A surface holding work that cannot be rebuilt takes a refresh hold;** background
  refreshers defer to it.
- **Every `next/dynamic` on a click path has a `loading` shaped like what is coming,** and its
  chunk is preloaded on hover or focus; lint refuses `dynamic()` without `loading`.

## Components

- **Commit on the act:** no Save drafts inside a shell that refetches; never reset state on
  prop identity, compare values.
- **A link's side effects run in its `onNavigate` handler, never `onClick`,** so Ctrl-click
  opens a new tab without them.
- **A link styled as a button is a link carrying the button classes,** never a `Button`
  rendering a `Link`.
- **One component per kind of control;** a selected state reserves its bold width, so a choice
  never pushes its neighbours.
- **Shared primitives take every assistive text** (`aria-label`, `alt`, `title`,
  `placeholder`) as a required prop, never an English default.
- **Keys:** one Esc leaves one layer; a disabled control stays focusable (`aria-disabled`); a
  press on a control never also acts on the surface beneath.
- **A failure overlay never covers the way out;** what it blocks becomes `inert`.
- **React:** a `setState` updater only computes; component tests render under `<StrictMode>`;
  follow the React Compiler lint; listeners and observers attach through callback refs with
  cleanup.
- **Tables never hide a column silently:** secondary columns step aside below `md`, the
  identity column truncates, badges never wrap, an edge fade shows overflow; decided once in a
  `DataTable`.
- **Copy is confirmed on the button itself** (a tick and "Copied" for 2 s); a menu label never
  changes shape with hidden state.
- **Every network image goes through a `SafeImage`:** a failure shows the "no image"
  placeholder, and image failures are never logged.
