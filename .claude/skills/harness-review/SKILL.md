---
name: harness-review
description: Review this project's code against every rule no tool holds yet (.harness/review.md), record each deviation with its place and fix, and turn what a tool could hold into a check. Use at adoption, before a release, or when the developer asks whether the project follows its rules.
---

# harness-review

The kit's tools (the guard, `.harness/check.mjs`, the hooks, the setup's lint) hold a few of the
project's rules; the rest hold only if an agent reviews the code against them. This is that
review. Its list is `.harness/review.md`, which the kit writes from its rule-coverage map: every
rule of the project's own files that no tool holds yet, grouped by the file where the project
reads it.

## Steps

1. **Copy the list:** `.harness/review.md` to `.context/rounds/review-<date>.md`. Fill the copy;
   the original is the kit's and is rewritten by its update.
2. **Review each item** against the code, reading the whole rule where the list says it lives (a
   section of `AGENTS.md`, or a file in `docs/agents/rules/`). Mark it:
   - `ok`, with where it was seen (a file and line, a config value, a command's output);
   - `deviation`, with the file and line, what breaks the rule, and the fix at its root;
   - `n/a`, with why the rule does not apply here (for example a pack's React rules in a project
     without React).
   Never "probably": an item not measured stays open. Read only; change nothing during the review.
3. **Split a long list** by section across subagents or workers, each with its section and the
   rule files; another agent's mark is a claim, so check every deviation it reports, and a sample
   of its `ok`s, before you take them.
4. **Report to the developer:** deviations first, each with its rule, place and fix; then the
   counts (ok, deviation, n/a, open). Every deviation is fixed, at its root, on his word (the
   adoption method in the kit's `mechanism/adopt.md`: a wrong rule is fixed in the kit first; a
   waiver only for a measured necessity, with its reason and its exit, on his word).
5. **Make it hold:** for each deviation a tool could catch (a lint rule, a check, a hook, a
   test), propose that tool with the fix, so the next review finds it already held. A tool that
   would serve every project is a lesson for the kit: name it in the report.
6. **Record:** the review's date and its counts in `.context/handover.md`.
