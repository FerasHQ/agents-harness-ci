# Packs

> How a pack (for a stack, or for a kind of non-code work) is shaped, made and composed. Agreed
> with the developer on 2026-11-10. Every stack he has worked with gets its full pack in the
> kit now; each records the versions it was checked against in its `versions.md`.

## Shape

- **A short block in `AGENTS.md`** (about 1.5 KB): the state tools, the error pipeline, the
  check commands, and the rules an agent must always know. The composed `AGENTS.md` stays under
  Codex's 32 KiB, held by a test.
- **Area files with the details** in the project's `docs/agents/rules/<pack>.<area>.md`, each
  with a `paths:` list. Claude Code loads one by itself when it touches a path it names; every other
  agent reaches it through an index line in `AGENTS.md`.
- **Its setup, when it brings tools** (`setup.json`): the executable form of its rules on tools,
  lint, formatting and the gate: exact dev dependencies at least two weeks old (recorded in its
  `versions.md`), its lint at its own folders, its staged-file commands, its dev server and its
  GitHub gitignore template. The kit composes its enforcer code from it; the setup writes the
  project's starter files once.

## Three kinds of content (agreed 2026-11-10)

- **Fixed preferences:** what holds in every project of that stack (for example, in Flutter:
  Cubit by default, Bloc only when Cubit is not enough; layers by feature; the shape of the
  error pipeline).
- **Decision guides:** the principle is fixed and the method is chosen per project by written
  criteria (for example, responsiveness by proportional scaling for a phone-only app, by
  breakpoints for the web or very different screens; which crash-reporting service; which
  backend; one app or a monorepo; a domain layer or not).
- **Version traps:** facts tied to a version, re-checked whenever that version changes.

A rule a past project broke enters the pack as a rule together with the enforcer that stops it
being broken again, never as the project had it. Where his past practice falls short of
verified best practice, the agent proposes the improvement in the pack's round, and he
decides.

## What every pack defines

- Patterns and tools: state, folder layout, the error pipeline, routing, translations and text
  direction, design tokens.
- Verification: test tools and commands, the gates, how to exercise the real path.
- Enforcement: lint configuration, custom rules, hooks.
- What it adds to a project: how the stack's tools are used once the project chose them (which
  skills, plugins and MCP servers to install is searched for each project, never listed in a
  pack: `rules/core.md`); how the dev server's port is set. A pack holds rule files (`.md`) and
  its setup (`setup.json`) only: the kit refuses any other file in it, so a skill or a template it
  needs is the project's own, or the kit's mechanism.
- Known traps, each with its cause and its rule.

## How a pack is made

Sources in this order: the official docs of the version the project uses; then proven community
practice (the framework's own guides and examples, widely adopted style guides); then the
developer's past projects, which tell what he prefers and which traps were measured there,
never what the framework's best practice is. Every technical rule in a pack is verified against
the first two before it is written; his past projects are a starting point to check, not an
authority. The pack records the versions it was verified against; when one changes, the check
is re-run. Technical correctness is the agents' responsibility: he decides preferences and
outcomes, and the pack carries the verified practice.

A stack with no pack yet: the prepare step proposes one, made the same way, in the project's
`docs/agents/packs/<id>/` and in a kit pack's shape, and the project uses it from the start; once
he approves it for every project, it is promoted to the harness from a kit session, after its
checks and a fresh check against the official docs.

## Composition

- A project takes as many packs as it needs (for example Next.js with Supabase).
- Each pack applies to its own folders only (the engineering pack to `scripts/` in a teaching
  project, the teaching pack to the lessons).

## The packs

One folder per stack in `rules/stacks/`, and the non-code packs in `rules/non-code/`. Each stack
pack holds `pack.md` (its block), its area files, `decision-guides.md` and `versions.md`.
