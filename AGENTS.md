# agents-harness

> The rule book for every coding agent working on this repository. Claude Code reads it through
> `CLAUDE.md`; Codex reads it directly; any other agent should too. Keep it short: it must stay
> well under 32 KiB, where Codex stops reading without a word.

## What this is

agents-harness is the developer's reusable way of working with coding agents (Claude Code and
Codex today, any agent tomorrow). It is a **source**: a prepare step installs its content into
each of his project repositories and adapts it to the project's stack. Nothing here is loaded
from the machine at run time.

It has two independent modules:

- **Mechanism**: how agents work together. The shared rule-book structure, the rule-copy
  generator and its tests, the handover skills, the tasked-run runner, the guard, worktree
  support. Built and proven in one of the developer's projects first; here it is extracted
  and generalised (where its source lives: `.context/handover.md`).
- **Rules**: the content, called the golden rules. A core for every project, how to work with
  the developer, an engineering pack, a pack per stack, packs for non-code projects. Designed
  with the developer, item by item.

What the kit is for, and the yardstick for every proposal, design and review: `FOUNDATION.md`
(its outcome, goals, principles, situations, and when a part is done and the kit is ready). Read
it at session start.

Current state and next steps: `.context/handover.md`. At session start run `npm run ci` too: it says
what each workflow made of the commit `main` stands on, and a red one is told to him first.

## How we work here

- **Discussion first.** Be a partner and a guide, not an executor. Recommend with reasons and
  say what each choice costs; the developer decides. Build only what was agreed, and only when
  he says so.
- **Verified answers only.** Say what you read or measured, and say plainly when you have not.
  Never "most likely".
- **The outcome outranks decisions,** in every request, without his saying so: when a better
  path appears, look beyond the decisions on record and the frame of the question; say which
  decision it changes, the cost and the risks he may not see; on his word, change the decision
  and the work together. Never a quiet compromise.
- **No chains of deferrals.** Finish what is agreed in the round it belongs to. Anything that
  must wait: say what, why and what it costs. It is his call.
- **No commits, pushes, migrations or long waits during a discussion.** Local edits only.
  Commit and push only on his explicit word for that act.
- **Design for every situation; ship only what is proven.**
  - The design leaves room for any future case (an adapter per agent, settings instead of
    assumptions), so nothing is locked to today's limits.
  - What the kit ships and enables is only what was measured working. A part that cannot be
    proven yet is left out, or ships disabled together with its proof command, and is enabled
    only after that proof passes.
  - Every proof records the tool version, the date and the machine. It expires when a version
    changes and must be re-run.
- **Other projects are read-only from here.** Never change anything in another repository from
  this one. Read only the projects he names, when the discussion needs them.
- **The kit names no project.** Rules are general: every rule file is composed into every
  project's `AGENTS.md`, so none of them mentions a project. Where a rule came from, which
  project seeds which pack, and where code is extracted from stay in the private context.
- **`main` is what machines follow:** it moves only to a commit every workflow of
  `.github/workflows/` passed on. They run on the kit's public copy, which holds its files and none
  of its history (GitHub charges nothing there): `node .github/public-copy.mjs push` sends the
  commit's files and starts them; once they passed, push `main`. Nothing the private context's
  `agents/public-deny.txt` lists ever goes there. This clone's pre-push hook holds it, once `npm ci`
  wired it.
- **Releases, on his word only.** A machine follows `main` (every pushed change; the default)
  or the releases only. A release is a `## vX.Y.Z (date)` section in `CHANGELOG.md` for what
  changed since the last one, in its users' words, then the tag `vX.Y.Z` on a `main` commit whose
  CI passed, pushed. The major for a change a project must act on (a setting renamed, a file
  moved), the minor for a new part, the patch for a fix.
- **Rules live in each project's repository, never on the machine.** The machine-level
  instruction files (`~/.claude/CLAUDE.md`, `~/.codex/AGENTS.md`) stay empty. An installer tool
  may live on the machine; the rules it installs never do, and it changes no setting of git or of
  any other tool there (a kit test holds the install to its own folders).

## Writing to the developer

- Every reply to him is in Arabic. Everything else stays in English: files, instructions,
  briefs, prompts, code, comments, commit messages.
- Lead with the outcome. Short answers to short questions.
- Arabic that renders right, with right-to-left text beside left-to-right text:
  - technical words stay in English inline, never translated (repo, commit, push, lane);
  - paths, commands and code go in code formatting, on their own line when long;
  - never start a sentence, a bullet or a table cell with an English word or with code: start
    it with an Arabic word, or the line's direction flips;
  - keyboard keys by their printed names (Ctrl, Shift, Esc);
  - diagrams and drawn widgets (SVG) carry English text only, because Arabic breaks inside
    them; explain them in Arabic around them.

## Private context

`.context/` is private and never committed: git ignores it, and it must stay that way. Its map
is `.context/README.md`. Read `.context/handover.md` and `.context/about/context-brief.md` at
session start. Anything personal about the developer lives there, never in a committed file.

Write the handover with the `set-handover` skill and read it with `get-handover`. After a
compact without a handover, Claude Code's `/recover` (Codex's `$recover`) rebuilds the state from session history.

## Layout

| Path | What it holds |
| --- | --- |
| `README.md` | What the kit is, and the two commands that install it on a machine. |
| `FOUNDATION.md` | What the kit is for: the outcome, goals, principles and situations, and when a part is done and the kit is ready. Every proposal, design and review is measured against it. |
| `rules/` | The rules module. Always loaded in a project: `core.md`, `working-with-the-developer.md` (the developer's profile), `agents.md`, `engineering.md` (software projects), the rendered `settings.md`, `languages/arabic.md` when replies may be Arabic. Read on demand: `engineering.detail.md`. Also `packs.md` (how packs are made), `non-code/`, and one folder per stack pack. |
| `mechanism/` | The mechanism module: `prepare.md` (a new project up to the choice of its stack, made for what the project needs before anything about the packs is read; every route starts there), `prepare-after-stack.md` (the rest of a new project), `adopt.md` (an existing project) and `update.md` (the agreed prepare, adoption and update sequences), `enforcers.md` (the agreed list of enforcers to build), `proofs.md` (what was proven, when, on what), `situations.md` (each part's situations, written before it is built, one test each), `renames.json` (the files the kit renamed in a project), `coverage.json` (how each rule is held: by a tool, by review, by the agents' conduct), `bin/harness.mjs` (the command line's entry, which checks the Node it runs on first), `lib/` (the command line's commands, the registry of agents and what each one gets, the composer (its rendering, the plan and apply with their three-way merge against the kit's record of its own text, the answers and the lock, its rules for paths, ignored files and whole-file writes), the rule coverage and each project's review checklist, the packs' setup and its enforcer files, the install, its refresh and uninstall, the scaffold, the audit, the promotion), `templates/` (what the scaffold and the setup write), `project/` (what each project receives: the checks, the guard, his choices' command, the task runner, the update notice, the git hooks, the kit's ESLint rules; the composer wires the guard into Claude Code and Codex), `test/` (`npm test`; ESLint is the kit's one dependency, for tests only: `npm ci` first), `proof/` (`npm run proof:setup`, the setup end to end, and `npm run proof:config-order`, which config file each tool takes, both with the network; `npm run proof:entry-skills`, the entry skills run only on his call, live on an agent). |
| `.claude/skills/`, `.claude/agents/` | This repository's own Claude Code tools: the `set-handover`, `get-handover`, `recover` and `harness-review` skills and the `session-recovery` subagent (shipped to every project), and `harness-promote` (the kit's own). |
| `.github/` | `main-gate.mjs`, what holds the kit's own `main` (`npm run ci` says its state). `public-copy.mjs` and `public-copy.json`, the public copy the workflows run on. `workflows/`, the kit's CI, each started there by hand for a change: `test.yml` (Linux on every Node line the kit allows), `test-windows.yml` and `test-macos.yml` (Windows and macOS, weekly too) and `proof-setup.yml` (the setup end to end, weekly too). |
| `.agents/skills/` | The same handover skills and `recover` for Codex and other agents; each follows its Claude procedure (`recover` does the subagent's itself). |
| `.context/` | Private and never committed (see "Private context"). |

The rule files are sources: the prepare step composes them into each project's `AGENTS.md`.
They are not instructions for working on this repository; this file is.
