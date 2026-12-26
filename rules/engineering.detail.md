# Engineering rules: on demand

> Read before writing code. Claude Code loads this file by itself when it touches code; every
> other agent reaches it through the index line in `AGENTS.md`.

- **Every dependency earns its place.** Record why it is there and what it costs (bytes
  shipped, upkeep); add it when its first consumer needs it; pin its exact version, preferring
  one released at least two weeks ago; permissive licences only; prefer a small tested piece
  of your own code to a heavy dependency. A version held below the latest records why and what
  would reopen it.
- **Local runs and tests never touch production data:** seeds, resets, migrations and test
  suites refuse a production target before they connect.
- **Make the wrong thing impossible rather than avoided:** remove a forbidden option from the
  type, give a tool its own entry point, let the structure refuse what skill would otherwise
  have to remember.
- **Filter your filter:** when sweeping by a pattern (a prefix, a glob, a list of names),
  check its scope against the contract, not against the example you looked at; list what the
  contract names and confirm each one is covered.
- **A checker that skips input says what it skipped.**
- **A document that says something is enforced names the check that enforces it;** a claim
  with no check is a bug, fixed by adding the check or correcting the claim.
- **A fact kept by hand in more than one place is pinned by a test** that fails when the
  copies drift.
- **Generated files are never edited by hand:** regenerate them in the same change as their
  source, and format them after generating.
- **Performance has numbers.** For the web, by default: LCP under 2.5 s, INP under 200 ms,
  CLS under 0.1, measured on a mid-range phone; each stack pack sets its own budgets (bundle
  size, frame time).
- **Judge motion, focus and keyboard behaviour in a displayed browser window,** never a hidden
  one: a hidden pane stops animation frames, focus and key events.
- **Commit messages follow Conventional Commits** (`type(scope): summary`), with scopes named
  after the project's packages or areas.
- **Before proposing a commit, report the checklist:** the files touched; the side effects
  traced; the dev server boots clean; the runtime path verified; the gates pass. Only then
  commit, where his go named it, or propose it.
