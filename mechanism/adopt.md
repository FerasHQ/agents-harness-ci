# The adoption sequence: an existing project

> What `/harness-prepare` and `$harness-prepare` do in a project that already exists (code, or an
> `AGENTS.md` without the kit's markers); `prepare.md` sends it here at step 1. Agreed with the
> developer on 2026-11-10, split from `prepare.md` on 2026-11-15. Its stack is the one the audit
> finds, so it reads the packs from the start.

## The route

1. **Audit first, changing nothing:** what exists, what conflicts with the kit, the rule files
   and their sizes, the agents' private memories, the versions in use.
2. **Review, changing nothing:** the project's code against every rule no tool holds yet (the
   `harness-review` procedure, over the checklist the composer writes for its packs); each
   deviation recorded with its place and its fix.
3. **A report and a plan:** what moves where, what is removed, what stays the project's own;
   including moving lessons from an agent's private memory into the repo's files, and the fix of
   every deviation the review found.
4. **Apply on his word only;** then the checks; then the review again; then the readiness proof.

Every deviation the audit finds (a broken rule, a defect, a strange habit) is fixed at its root,
never worked around, whatever it takes (restructuring, deleting or adding files, rebuilding a
part):

1. Name the rule it breaks.
2. Check that rule against the official sources; a rule that is wrong is fixed in the kit first.
3. Where two of the kit's rules disagree, the kit is made consistent first, in its own round.
4. Move the project fully onto the rule, and prove it still works.
5. Add the enforcer that stops it coming back (a check, a lint rule, a hook, a test).
6. A waiver only for a measured necessity, with its reason and its exit, on his word: a check's waiver
   carries its end date in the answers, and the check fails from that date.

Adoption is done when the project passes the kit's checks with no waiver he has not approved.

## How the agent runs it

As in `prepare.md`: Every command that works on a project runs from its root as
`node "<kit>/mechanism/bin/harness.mjs" <command> .`; the machine's (`install`, `uninstall`, `profile`,
`refresh`, `skills`), `packs` and `coverage` take no folder. In Windows PowerShell 5.1 a JSON value goes in
single quotes, each double quote inside written `\"`: `answer . settings.ports '{\"web\":5173}'`. Every topic is asked one at a time, as
a choice with a recommendation and its cost.

1. Audit, changing nothing: `audit .` prints the report; keep it as
   `.context/rounds/audit-<date>.md` and walk him through it: the rule books and their sizes
   against Codex's 32 KiB, the agents' setup and where the kit would write over it, the private
   folders and whether git ignores them, the private memories it counted, the stack and the
   packs it suggests, and the room left once the kit's block is in.
   Then the review, changing nothing: the project's code against every rule of its packs that no
   tool holds yet. Before the kit is in, build the checklist from the packs the audit suggests:
   write them as the answers' start, `.context/rounds/adopt-answers.json` (`{ "packs": [{ "id": "<id>" }] }`,
   completed at step 3); `review . --answers .context/rounds/adopt-answers.json` prints the checklist
   without writing (the kit writes it as `.harness/review.md` once it is in), and follow the `harness-review` procedure
   (`<kit>/.claude/skills/harness-review/SKILL.md`).
2. The plan, with him, in `.context/rounds/adopt-plan.md`, item by item: every deviation the
   review found, with its fix at the root; what moves into the
   project's own part of `AGENTS.md`; what becomes the project's own rule files
   (`docs/agents/rules/<name>.md`, each with the `paths` it covers, their Claude Code copies
   written by `node .harness/check.mjs --copies`); what is dropped as a duplicate of a kit rule;
   what stays. Read the agents' private memories with him and move the rules and lessons in them
   into the repository's files. Every path the audit lists as one the kit would write over gets
   its decision (moved aside, removed, or kept as the project's own: the plan shows it as a
   conflict for his decision). Every agent tool the audit lists (its MCP servers, plugins and
   skills) is checked like a new one (`prepare-after-stack.md`, step 6, the agents' tools): kept
   and recorded in `docs/agents/tools.md`, pinned, replaced, or removed; and a search for what the
   project needs and does not have yet.
3. The settings and the packs: as step 2 of `prepare.md` and step 5 of `prepare-after-stack.md`,
   with the audit as the stack's record (`"stack": ".context/rounds/audit-<date>.md"`), completing
   `.context/rounds/adopt-answers.json`.
4. Apply, on his word only: carry out the adoption plan, and commit it (a local commit, on his
   word). Then the kit's plan, `plan . --answers .context/rounds/adopt-answers.json`, writing
   nothing: it adds the kit's block at the end of the existing `AGENTS.md`, refuses a rule book
   past Codex's limit, merges an agent's existing settings by key, shows a file of the project's
   own at a path the kit writes as a conflict for his decision, and names each skill of the
   project's still in `.claude/skills/<name>/` (moved to its one source, `.agents/skills/<name>/`,
   then planned again: the kit writes Claude Code's copy). Walk him through it; on his word,
   `apply . <plan-id> --answers .context/rounds/adopt-answers.json`; resolve each conflict with
   him; `node .harness/hooks.mjs install`, which wires this clone's git hooks; `check .`; the local
   commit; then the readiness task (step 9 of `prepare-after-stack.md`).

A project with hooks of its own (Husky, lefthook, a hook in git's folder) keeps them, unchanged: the
kit's run beside (git 2.54 and later), and where the project's pre-commit runs lint-staged already,
the kit's does not run it again. Its `prepare` script keeps its own command first, then the kit's, for
example `husky && node .harness/hooks.mjs install || exit 0`; run `prepare` once by hand after changing
it, since pnpm runs none where nothing is left to install.
