# Enforcers

> What holds a rule without anyone having to remember it. Agreed with the developer on
> 2026-11-10 as the list to build in phase 3. Each one is built, then proven, and only then
> enabled ("Design for every situation; ship only what is proven").

## 1. The irreversible-acts guard, for every agent

- Refuses, whatever an auto-reviewer approved: a worker's push to any branch but its own; a
  push to a release line that is not a fast-forward to a commit already on the line below it;
  any forced push, and any deletion of the working line or a release line (the lines named in the
  project settings) or of a branch holding more than the working line; `reset --hard`, `clean -f`,
  force-deleting branches; writing or deleting outside the working folder (the system temp folder excepted);
  changing global git configuration; skipping or moving the project's git hooks; the stack's
  database writers; opening windows on the developer's desktop during a tasked run.
- Generalised from a guard already proven in one of his projects; one adapter per agent in
  that agent's own hook format (Claude Code: PreToolUse in `.claude/settings.json`; Codex:
  `.codex/hooks.json`).
- Each act at the project's level for it (his words, 2026-12-01 and 2026-12-06): on his word, with
  nothing to click; his word and then his button (what reaches production, last in the round); or
  refused and left to him. Recurring work never waits on a click. The levels are defaults he changes
  in the project by a word (2026-12-13): `project/choices.mjs`, the project's own command, moves an
  act for the project, for one round or for one case; what widens takes his yes once, his button, or
  a number he types where the lead shows none. A refusal names its kind, which a choice may lift.
  One hosted project, the development one's, takes a level of its own (`hosted:<ref>`, 2026-12-13).

## 2. The discussion-mode guard (trial)

- Recognises his words for discussion ("read only", «لا تنفذ», "for discussion") on prompt
  submission, and blocks edits and commands until he says go.
- Both Claude Code and Codex expose the two events it needs (prompt submission, before a tool
  runs).
- Risk: it may miss a phrasing he uses, or block what he did not mean to block. Trial first;
  enabled only once proven.
- Built in M5a (`project/mode.mjs`, the setting `discussionMode`, off by default): drafts in
  `.context/` stay open, as the rule on discussions asks; edits elsewhere and history changes wait
  for his go word. Its live run on Codex is in `proofs.md`.

## 3. The kit's own checks, in every prepared project

- The composed `AGENTS.md` stays under 32 KiB.
- Generated parts (the harness block in `AGENTS.md`, Claude Code's rule copies) were not
  edited by hand; a script of `.harness/` he made the project's own (`own`) is the project's.
- `.context/` is ignored by git, and committed files cite it only by its top-level names.
- The project's env template holds every key its env files hold, whatever names the stack
  pack sets; a file compiled into a client holds publishable values only.
- No env file but the template is tracked by git (built 2026-11-13, in `project/check.mjs`).

## 4. Pack enforcers

- Each stack pack brings its own, in its `setup.json`, composed into `.harness/enforce/` and
  loaded by the project's starter files; the project's checks hold the wiring, and its git hooks
  (`.harness/hooks.mjs`) run the gate and the promotion guard. Built in M5a: the env-access rule
  and the tools of the pnpm monorepo, the Vite client and the Node server. Still to build, for
  example: a lint rule refusing physical-direction CSS (left, right) outside the physical
  surfaces the pack names, a search for retired names after a rename, an automated walk through
  the pages that fails on any console error.

## 5. Measuring how well the rules hold

- `extract-user-messages.py` (kept in the developer's private context) re-run on new sessions:
  count his corrections per rule and compare them with the baseline measured on 2026-11-09.
- A correction that keeps coming back means the rule's wording is weak: rewrite it, or move it
  into an enforcer.

## Left out of the first version

- A hook that flags "for you to do" lists at the end of a reply: judging that needs meaning,
  not text matching, so it would misfire. Reconsider if measurement shows the written rule is
  not enough.
