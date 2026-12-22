# Engineering rules

> Every software project, or the software part of any project. Always loaded; the longer rules
> are in `rules/engineering.detail.md`, read before writing code. Stack packs add the concrete
> patterns for each framework.

## Experts

- **Experts this pack calls:** the senior engineer on every change; the UI/UX designer on any
  user-facing change (responsiveness on every size and input, consistent components, type and
  colour, theming, motion, accessibility, every state: loading, empty, error, overflow,
  truncation); security on sign-in, data, secrets and boundaries; performance on load,
  rendering and runtime cost.

## Structure

- **Clean architecture:** by feature, unless the stack pack names another axis; dependencies
  one way (features never import each other; shared code never imports a feature); shared code
  at the level that owns it, shared once a second feature needs it; a new layer only when
  reuse or complexity asks.
- **Search before you build;** never the same logic twice. Share by meaning, not by look:
  pieces with different intentions stay separate.
- **Build for today, architect for tomorrow:** design for growth and for the platform; never
  over-build.
- **Readable code:** one naming convention, small units, comments only where the logic is not
  self-evident; one name for each thing everywhere.
- **Leave it clean:** remove what your change made dead; a replaced system leaves no trace;
  docs describe mechanisms and change with them.
- **A rule worth having becomes a check** (a lint rule, a test, a hook), proven by planting a
  violation and watching it fail.

## Code quality

- **Errors are values at every boundary:** typed errors mapped to one failure type;
  success-or-failure results; a localized message at display time, never a raw error. Unknown
  is not empty; never test a result or a promise as yes or no; nothing fails silently.
- **Log through the project's logger** and monitoring; never secrets or personal data.
- **One owner and one tool per kind of state** (the stack pack names them); shared state at
  the lowest common owner.
- **Nothing hardcoded:** tokens, a route map, translations, one config module, named
  constants.
- **Localization and text direction from the first line:** every string translated, in every
  language at once; logical start and end, except physical surfaces the pack names;
  mixed-direction text isolated.
- **Security and performance by default:** validate at boundaries, enforce access on the
  server, keep secrets server-side; flag a regression at once.
- **Zero warnings, no escape hatches;** the only exceptions are named in the lint config, with
  their reasons.
- **Framework conventions from the installed version:** before creating or changing a file
  the framework runs by its name or place, read that convention in the installed version's
  docs, never from memory.

## Verification and UI

- **Tests alongside the code:** the success path and every error path; a bug fix comes with
  its test.
- **Done means verified:** the gates as CI runs them (`node .harness/hooks.mjs gate` judges the
  commit, and the push after it waits on nothing), then the real path (typecheck and lint
  never prove behaviour; a tester gets the real setup); a pack may replace component tests with
  its named real-path check; what cannot be verified is blocked, not done.
- **Check every screen** at phone, tablet and desktop sizes, with touch and pointer, in both
  text directions.
- **Accessible to everyone:** WCAG 2.1 AA; keyboard and visible focus; focus kept in dialogs;
  a skip link; reduced motion; contrast 4.5:1 for text and 3:1 for UI; never colour alone; an
  accessibility lint.
- **Show only what works;** enforce access on the route and the server, not by hiding a
  button.
- **Never leave the user guessing:** acknowledge every action at once, on what was clicked;
  every state explains itself; no misleading placeholder.
- **Show a visual choice before settling it:** the real thing in place, or a trial render; his
  literal version beside yours; he judges by eye.
- **A fix removes the cause** on every device; blocking the trigger is a separate, named
  choice.
