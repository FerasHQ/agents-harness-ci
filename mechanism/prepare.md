# The prepare sequence

> What `/harness-prepare` (Claude Code) and `$harness-prepare` (Codex) do in a project, built
> from how the developer opens a project. Agreed with the developer on 2026-11-10; split in three
> on 2026-11-15, so the stack is chosen before the agent reads anything about the kit's packs.
> The state between steps is recorded in the project, so a stopped run resumes where it stopped.

This file is the start of every route, and it names no pack and no stack on purpose. A new
project follows it to the choice of its stack, then `prepare-after-stack.md`. An existing project
goes to `adopt.md` at step 1.

Begin only when he called it by name (`/harness-prepare` in Claude Code, `$harness-prepare` in
Codex). If you came to it of your own accord, stop here, change nothing, and tell him in one line
that the kit can prepare this project when he calls it: an entry skill an older kit wrote may
still let an agent run it unasked.

Before step 1, once the entry skill's refresh is done: `node "<kit>/mechanism/bin/harness.mjs"
skills` (it takes no folder). It writes the machine's entry skills as this kit writes them, which
a refresh run by an older kit leaves as they were (say what it rewrote, in a line).

## A new project, phase 1: before the stack is chosen

1. **Orient.** Read what is in the folder. If it is a git repository, check its state; if not,
   propose `git init`.
2. **The project settings** (`rules/settings.md`): ask each as a choice with a recommendation;
   record the answers.
3. **What does not depend on the stack:** the core rules, the developer's profile, the Arabic
   language pack when replies may be Arabic; `.context/` with its fixed layout and the
   handover; a base `.gitignore` with the agents' local files and `.context/`.
4. **Discuss the idea, the requirements and the stack,** one topic at a time; record every
   decision in the project. The stack is chosen for what the project needs, and for nothing
   else: what the kit holds is no criterion, for it or against it.

## How the agent runs it

`<kit>` is the path the entry skill names. Every command that works on a project runs from its root as
`node "<kit>/mechanism/bin/harness.mjs" <command> .`; the machine's (`install`, `uninstall`, `profile`,
`refresh`, `skills`), `packs` and `coverage` take no folder. In Windows PowerShell 5.1 a JSON value goes in
single quotes, each double quote inside written `\"`: `answer . settings.ports '{\"web\":5173}'`. The commands only write files; the conversation is the
agent's. Ask one topic at a time, each as a choice with a recommendation and
its cost. A stopped run resumes: read what the folder already holds (`.harness/answers.json`,
`.harness/lock.json`, `.context/`, `AGENTS.md`) and carry on from the first step not done; a
project whose stack record is written and approved carries on in `prepare-after-stack.md`.

The kit writes into the project in two commands. `plan .` shows every write it would make, as a
diff with a plan id, and writes nothing: show him its summary and everything it lists for him.
`apply . <plan-id>`, with the same options, writes exactly that plan, on his word, and refuses
when the project or the kit changed since (plan again). A plan refuses to write a file that holds
uncommitted changes, since git is the apply's undo, so the project is committed after each apply,
before the next plan: a local commit; nothing is pushed before step 8 of
`prepare-after-stack.md`. When asking his go for the round, list these commits among its acts.
After the first apply the answers live in `.harness/answers.json`, committed with the project:
change one with `answer . <key> <value>` (checked at once) or in the file itself (an agent through the command only: the guard holds the file); the next plan
checks them all and shows what they change. The lock (`.harness/lock.json`) and the kit's record
of the text it wrote (`.harness/base.json`, the base of the next update's merge) are committed
with it, and only the kit writes them.

1. Orient: list the folder; `git status` if it is a repository. An existing project (code, or an
   `AGENTS.md` without the kit's markers) takes its own route: follow `<kit>/mechanism/adopt.md`
   from here. An empty folder without git: propose `git init -b <working line>`.
   In a sandbox that runs as its own account (Codex on Windows), run it with escalated
   permissions: a repository the sandbox's account creates is one the developer's own git
   refuses as "dubious ownership" (measured 2026-11-12).
2. The settings: read `<kit>/rules/settings.md` and ask each setting. Write the answers to
   `.context/rounds/prepare-answers.json` in this shape; the first plan reads them (step 3):

   ```json
   {
     "settings": {
       "replies": { "language": "message", "arabic": true },
       "approval": { "mode": "round" },
       "owner": "developer",
       "act": "repository",
       "branches": { "working": "dev", "release": ["main"] },
       "grants": [],
       "buttons": [],
       "refused": [],
       "lockedDecisions": [],
       "roles": [],
       "constraints": [],
       "agents": { "lead": "Claude Code", "workers": ["Codex"] },
       "digits": "latin",
       "ports": {}
     },
     "packs": [],
     "profile": "default"
   }
   ```

   The answers' other keys, each where a project needs it: `"software"` (true where code is written;
   the packs say so on their own), `"code"` (the paths the engineering rules cover, where they are not
   the packs'), `"nonCode"` (a project with no code: `[{ "id": "teaching" }]` or `"machine-ops"`, with
   `"roots"`), `"envTemplate"` (the env template's path, `.env.example` unless named), `"waive"`,
   `"stack"` and `"own"` (below and in `prepare-after-stack.md`). In the settings, `"branches": null`
   is a project with no git lines, `"act": "repository-and-machine"` one whose agents work on his
   machine too, and `"approval": { "mode": "gated", "word": "<his word>" }` one that waits for his
   approval word before any file is written.

   The project's levels (`grants`, `buttons`, `refused`; `settings.md` says what each act is and
   its default): read what each line deploys (its CI, its host) and what stands behind it (users, a
   hosted database). Recurring work passes on his word, and what reaches production takes his
   button; name the project's own roads to production that are no push (a deploy command, a pull
   request's merge, a workflow run by hand) as `cmd:<its first words>` in `buttons`, and its hosted
   development project, where it has one, as `hosted:<ref>` in `grants`. Propose only
   what differs from the defaults, in one message, each act with its reason, for him to approve at
   once. A project that deploys nothing yet keeps the defaults, and is asked again once its hosting
   is set. Say that none of it is fixed: he changes it at any time by a word in the project, for good,
   for a round or for a case.

   The ports are asked in phase 2, once the apps are known.

   The profile is not asked here: it was chosen once, at install. `"profile"` is `"own"` when his
   own profile is on this machine (`node "<kit>/mechanism/bin/harness.mjs" profile path` names it),
   else `"default"`; say which in the summary of this step.

   The agents: any agent may be named, as the lead (the one he talks to) or as a worker (one that
   takes a whole task in its own worktree). Before he chooses, show him what each one gets:
   `agents . --answers .context/rounds/prepare-answers.json` prints, for each agent he names, how
   it reads the rule book, where its skills and MCP servers live, and whether its guard and its
   worker runner are proven. An agent the kit's registry does not hold gets the rule book only;
   say so. The lead can change later (`update.md`, "Changing the
   agents or the lead").

3. What does not depend on the stack:
   `plan . --answers .context/rounds/prepare-answers.json` (the rules, the guard, the runner, the
   checks, the project skills, the `.gitignore` section, `.worktreeinclude`, the `.context/`
   layout); on his word, `apply . <plan-id> --answers .context/rounds/prepare-answers.json`; then
   `node .harness/hooks.mjs install`, which wires this clone's git hooks (each clone has its own; it
   writes in the clone's git folder alone), `check .` and the local commit. Write the handover with `set-handover`.
4. The idea, the requirements and the stack, one topic at a time. Each decision goes into
   `.context/rounds/decision-log.md`. What the project is goes into `AGENTS.md`, above the kit's
   block, under `## What this is` (the kit never touches text outside its markers).

   The stack is chosen for what the project needs, and for nothing else:
   - **The needs first:** who uses it and on what, its data, its scale, offline use, languages,
     hosting, cost, and his constraints. They are the criteria.
   - **Then the options:** the strongest candidates for those needs, from the current official
     sources and what practitioners recommend today, each with its strengths, its costs and
     the sources read. Recommend one, with its reasons.
   - **What the kit holds is no criterion,** for an option or against it. Until the choice is
     recorded and approved, do not list the kit's packs (no `packs`), open its `rules/stacks/`,
     or read `prepare-after-stack.md`. A stack the kit has no pack for gets its own pack after the
     choice, as part of the work; that work never weighs against it.

   Write the choice to `.context/rounds/stack-decision.md`, in three sections: `## Needs` (the
   criteria); `## Options` (two or more, each under its own `### ` heading, with its strengths,
   its costs and the official sources read); `## Choice` (the choice and why, and his approval
   with its date). The plan refuses packs until the answers name this record as `"stack"`.

Once he has approved the choice, read `<kit>/mechanism/prepare-after-stack.md` and carry on from
its step 5.
