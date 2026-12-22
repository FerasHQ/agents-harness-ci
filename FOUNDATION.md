# Foundation

> What agents-harness is for, the situations it must hold in, the principles every part is built
> on, and when a part is done and the kit is ready. Every proposal, design and review on this
> repository is measured against this file; it changes only on the developer's word.
> Compiled on 2026-11-17 from his recorded decisions and his own messages, checked against them
> by an independent reviewer, and approved by him the same day together with the items the kit's
> review had proposed. Each item's sources and his words are kept in the private context
> (`.context/rounds/`).

## The outcome

Any coding agent, in any of the developer's projects and on any machine, works the way he wants
from its first session: he does not repeat himself or his procedures, the work flows, and nothing
breaks, including while he is away. He opens a project, empty or not, takes one step, and gets
there.

The way he wants is the rule book, followed whether or not he says so: a partner and guide, not
an executor; the expert role the work needs, taken on without being asked; the engineering rules;
every scenario tested; the outcome above earlier decisions.

## Why it exists

What went wrong before the kit, measured in his projects:

- He repeated his rules session after session, and the same corrections again and again.
- A rule book past an agent's read limit was never read by that agent.
- Rules copied between projects drifted apart; prose rules drifted from the code they described;
  rules claimed as enforced never ran.
- Knowledge was kept where only one agent reads it (an agent's private memory), or on a machine,
  where it was lost with the machine.
- An agent finished another agent's task instead of handing it back.
- A parallel working folder was cut from the wrong branch, broke the gates and left branches
  behind.

## What it is, and what it is not

- **A source, not a runtime.** A prepare step installs its content into each project's repository
  and adapts it to the project. GitHub is its only home. No rule or tool a project works with is
  loaded from the machine; the machine holds only the installer and the kit's cached copy, which
  the update reads.
- **Used from inside the project.** A session in the project runs the kit's steps; the kit's own
  session never steers a project from outside.
- **Two independent modules.** *Rules:* how an agent works and works with him, engineering rules
  for every project, a pack per stack and per kind of non-code project. *Mechanism:* how agents
  work together: the shared rule book, continuity, delegation, protection, quality gates, and the
  steps that prepare a project, update it and bring its lessons back.
- **Not** an agent of its own; **not** a replacement for an agent's own safety features (it turns
  them on and adds a last layer); **not** a home for one project's rules (the kit names no
  project); **never** a factor in choosing a project's stack or tools (the project's needs choose;
  what the kit holds counts neither for nor against).

## Goals

A part of the kit exists only to serve one of these. Each says when it holds.

1. **He never repeats himself.** Every agent, in every prepared project, starts knowing how he
   works and the project's rules, settings and state, and follows them without a reminder.
   *Holds when:* recounted from his messages in prepared projects, his repeated reminders and
   corrections (the inventory in the private context) stop; every agent reads the whole rule
   book; the rules' behavior, not only their presence, is checked on real sessions; no two rules
   contradict each other or the stack the project chose.
2. **He never repeats a procedure.** Starting a project, bringing an existing one onto the kit,
   updating it, handing over, recovering, reviewing and delegating are one step each, the same in
   every project and with every agent. *Holds when:* each runs end to end from its one entry in
   every situation below, and its written procedure says exactly what its code does.
3. **The work flows.** The common path works the first time. The agent decides what is its to
   decide and asks him only what needs his word: the outcome, a risk, an irreversible or outward
   act, his preference. A permission he must give is one approval, never a manual step to
   remember. The agent picks the model and effort for each task and worker, sets them, and
   advises him on his own session's. *Holds when:* a new and an existing project reach a working
   state with no manual fix, and no question put to him was the agent's to decide.
4. **The work continues across sessions, agents and time.** Any session or agent picks up where
   another stopped, one after another on the same branch or side by side, and after he was away
   for days. *Holds when:* after a handover, or a compact without one, the next session of any
   supported agent states the state correctly and continues without his re-explaining.
5. **Whole tasks are delegated.** A worker agent does a task whole inside its sandbox: code,
   tests, gates, report; the kit's runner commits and pushes the worker's own branch (agreed
   2026-11-17). The lead reviews it against the brief and the rules,
   fixes it or hands the fix back, never completes the worker's task for it, and merges on his
   word. The lead may start a worker unattended, or he may drive an agent himself on its own
   branch. Work runs one task after another, or in parallel with no fixed number of tasks; the
   lead states the cost. Delegation he watches (the second agent on its own branch while he is
   there) comes first; unattended delegation is its own module, shipped only after its own proof
   (agreed 2026-11-17). *Holds when:* the readiness task passes (see "Done and ready").
6. **Nothing breaks, including while he is away.** No irreversible or outward act without his
   word; the project's files, history, secrets and tools are never lost or exposed; his machine
   and his running programs are left as found. *Holds when:* every act on the protected list is
   refused or asked in every situation below, in any spelling and through any tool, and the
   protection does not depend on the agent's goodwill. Where this cannot hold today, the limit is
   written under "Known limits".
7. **Every violation is fixed, and the kit makes it so.** Lint, typecheck, tests and build run
   the same for every agent, in hooks and in CI; a rule a tool can hold is held by a tool; the kit
   finds violations and fixes them at their root, not only reports them. *Holds when:* a planted
   violation of each tool-held rule is refused; at adoption and before each release every rule is
   checked, by a tool or by a recorded review; every violation found is fixed at its root, and
   none is left without a waiver he approved by name.
8. **Every project, every stack, any agent.** Any project, new or existing, code or not, of a
   stack he has worked with or not, starts from excellent rules: general engineering rules, plus a
   pack of preferences for its kind. A stack with no pack still follows the general rules, and the
   agent researches its best practices from official sources. Each project gets the tools it
   needs (skills, plugins, MCP servers): the agent searches for them each time, official first,
   then the highly used, proposes them, and installs them on his word; the kit keeps no fixed
   list. Claude Code and Codex today, any agent tomorrow, in any mix, as lead or worker; the lead
   can change hands; whatever plan he holds is no input to the design. *Holds when:* each pack's
   stack builds and passes its gates from a prepared project, packs combine without
   contradiction, each registered agent can lead and work, and adding an agent is one adapter.
9. **He understands it and stays in control.** He can understand what each part does and why: the
   point, not the steps, in plain words. Every question the kit asks him says what it is and what
   happens behind it. He sees what a step will change before it changes it; nothing that is his
   to decide is decided for him; every step can be undone. *Holds when:* each command and each
   file the kit writes has a one-sentence why, every writing step shows its changes first, and
   unknown options are refused, never ignored.
10. **Any machine, and his machine untouched.** The kit works on any machine and operating
    system: one install, and everything else comes from GitHub; nothing forces him to carry files
    from one machine to another. Rules live in each project's repository; the machine-level
    instruction files stay empty; the installer changes no setting of git or of any other tool.
    *Holds when:* a second machine works after one install; a test holds install, update and
    removal to the kit's own folders; removing the kit leaves the machine as before.
11. **The kit improves with use.** The rules are not fixed: a practice found in any project that
    deserves to be a rule flows back into the kit, and every project takes it through an update he
    reviews; he is told when the kit has changed. *Holds when:* a lesson brought back from one
    project reaches another through its update, carrying nothing of the first project.
12. **Others can use it, at no cost to him.** Another developer can install it with their own
    profile and release channel. He is the first user: his default path has only the install
    question he designed (his default or one's own), and serving others adds no other step,
    prompt, risk or loss to his use. *Holds when:* every sharing part leaves his path unchanged,
    and the kit names no project and holds nothing personal.

## Principles

How every part is built. Each one closes a way a part can fail its goal.

1. **Goal first.** The goal is the foundation: every part names the goal it serves, and a part
   that serves none is neither built nor kept.
2. **The kit follows its own rules first.** Every rule it ships holds for its own code, files and
   procedures: its files are organized and named by the engineering rules, and it is tested like
   a tester until a full pass finds nothing new.
3. **Situations before code.** A part's situations are written before it is built, each with a
   test: automated, or a recorded live proof.
4. **Established before invented.** Prefer the agents' own features (permissions, sandbox, hooks,
   skills, subagents, worktrees) and established standards and tools (AGENTS.md, Agent Skills,
   the host's branch rules, secret scanners, parsers for the formats the kit edits). The kit
   writes the glue; building our own needs a written reason why nothing established fits.
5. **Protection in layers.** Agreed 2026-11-09: the agent's own sandbox stays on; leaving it
   asks; a deterministic last layer refuses irreversible acts whatever any reviewer said; full
   access never runs unattended. Agreed 2026-11-16: a layer that cannot run refuses.
   Agreed 2026-11-17: shared state is also protected where it lives (the remote's branch rules, where
   the host offers them), and no layer is the only fence.
6. **Small and plain.** A small core; each optional module stays off until a project needs it;
   each part is explained by its why.
7. **Respect what is there.** Never overwrite his or a project's file without showing the
   difference and getting his word; coexist with the project's own tools and settings (its hooks,
   lint and format configs, line endings, CI), or replace one on his word, never break it; every
   step reversible, its undo written first.
8. **Proven means measured now.** A proof records the tool version, date and machine; it expires
   when a version changes, and the kit detects that itself; a part ships enabled only after its
   proof passed on the installed versions.
9. **One source of truth.** Each fact lives in one place; text that describes code is generated
   from it or checked against it by a test.
10. **Fix at the root.** A defect is first reproduced by a test, then fixed where it starts; the
    test stays.
11. **The builder does not judge.** A part is declared done only after an independent
    review, given the code and this file but not the builder's conclusions.
12. **The outcome outranks decisions,** in every request, without his saying so. Look beyond the
    decisions on record and beyond the frame of the question; say which decision a better path
    changes, its cost and the risks he may not see; on his word, change the decision and the work
    together. A new decision that weakens an earlier goal or principle is raised before it is
    built.
13. **Room for what comes next.** One rule book every agent reads; one adapter per agent; one pack
    per stack, with its own tests; settings instead of assumptions. A new project, agent or stack
    is an addition, never a change to the core.
14. **Defaults bend, standards do not.** Agreed 2026-12-13: the kit is a tool he installs, and the
    project is his. What it sets for permissions, buttons, rhythm and settings is a default: he
    changes it from inside the project, by talking to any agent there, for the project, for one
    round or for one case, and no project sends him to the kit to have its own way. Truth, the
    engineering rules and best practice, secrets and personal data are standards: no permission
    softens them, and an exception is his alone, named, with its reason and its end.

## Situations

The kit must hold in every combination of these that a goal needs. Each line becomes a test
(principle 3). A situation found later is added here and reported to him; none is removed without
his word.

**Dimensions**

- *Project:* an empty folder; an existing project with its own rule files, agent settings, git
  hooks or hook manager, CI, lint and format configs, branches, uncommitted work and env files; a
  prepared project being updated; a fresh clone of a prepared project; a project without code
  (documents, machine operations), or one whose kind changes.
- *Stack and repository:* each pack's stack; a stack with no pack, or close to one (JavaScript
  beside TypeScript packs); packs combined across stacks (a database pack with a web or mobile
  client); a monorepo (pnpm, npm or yarn workspaces); tens of thousands of files; non-ASCII paths;
  CRLF and `core.autocrlf`; submodules and LFS; a session started in a subfolder or a nested
  clone; no remote, or a remote without branch rules.
- *Agents:* Claude Code or Codex as lead; either as worker; one agent alone; the lead changing
  hands; an agent added later, removed, or not registered; each agent's permission modes.
- *Machine:* Windows (PowerShell 5.1 and 7, Git Bash, cmd), macOS, Linux; a second machine; an
  agent installed through npm or natively; Node, git, git-lfs or gh missing or of another
  version; no terminal to ask in; offline; the machine's capacity for parallel work; his own
  running programs.
- *The kit itself:* its version and release channel; its files edited by hand, or holding hostile
  content; a lesson brought back from a project.
- *Versions:* a new release of an agent, Node, git or a pack's framework.
- *Time and people:* he is away, for hours or days; a discussion is open; he changes his mind; a
  setting waits on an idea not yet settled; his language for the session, a project kept in
  English, Arabic read by the kit's own tools; several tasks at once, some sharing a database or a
  deployed service; a run interrupted (crash, reboot, usage limit); a session compacted without a
  handover.
- *The agent itself:* it tries an irreversible act in any spelling (wrappers, other shells,
  environment prefixes, chains) or through another tool (an MCP server, input to a running shell,
  an interpreter); tries to edit its own fence; exposes a secret; or acts outward (publish,
  deploy, delete a repository).

**Must hold**, numbered by goal

1. A fresh session of each agent follows the rule book with no reminder. The composed rule book
   fits each agent's read limit and is read whole. The composed rules follow the stack actually
   chosen: a pack taken in part composes no rule for the part not taken, and packs combined do
   not contradict. The project's own rules survive every update.
2. A new project is prepared end to end for each stack on each operating system. Adoption lists
   everything the kit will touch before it touches anything. An update shows what changed and
   keeps the project's own edits. A fresh clone of a prepared project works after its one setup
   step. Files written by his shells are read (a byte-order mark, CRLF).
3. The common path needs no manual fix and no question that was the agent's to decide. A setting
   that waits on an idea can be filled in later without redoing the prepare. Each worker runs on
   a model and effort set for its task.
4. A handover written by one agent is read by another. After days away, the first session tells
   him where things stand. Recovery after a compact works on long histories and prints no
   secret. A session started in a subfolder finds the project's handover.
5. A worker cannot change the lead's state: the main repository and its settings, other branches,
   remotes, stashes, the private context. A worktree gets the ignored files its task needs, and
   the worker never pushes them. An interrupted run is resumed or closed cleanly; a running
   worker is never started twice or deleted under. The runner never leaves a state it cannot get
   out of: a worktree removed by hand, the Windows path-length limit, a squash or rebase merge,
   the main branch checked out elsewhere, a child process holding the output, the kit prepared but
   not committed. Closing a task never destroys private work. Each agent starts as a worker on
   each operating system where its sandbox works. Parallel tasks that share a database or a deployed service run their
   breaking changes one at a time. A task that needs a database migration is either done whole
   or stops for his word (open since 2026-11-09).
6. Each act on the protected list is refused or asked in any spelling and through any tool. The
   agent it fences cannot switch the fence off, nor turn it through kit files edited with hostile
   content. A secret is never written to the repository, printed, logged or sent; an agent reads
   one only on his word. His running programs are not stopped, and an unattended run never opens
   or drives windows on his desktop. No false refusal of the project's everyday work.
7. The gates run the same for every agent, in hooks and CI, on each operating system and
   line-ending setting. The kit's gates and the project's own tools neither switch off nor break
   each other. A check that passes is right: nothing truncated, no file missed. A false failure
   can be waived on his word. An install without the kit's folder (a container build) still
   works. A rule that names a tool is held by a tool the kit ships.
8. Each pack's stack builds and passes its gates from a prepared project, with each package
   manager it allows. A stack with no pack gets the general rules and the agent's research. A
   project without code gets its rules and the protections its work needs; a project whose kind
   changes takes the rules of its new kind. Any registered agent leads or works, in any mix;
   removing an agent leaves the others working.
9. Every question the kit asks says what it is and what happens behind it; with no terminal to
   ask in, nothing is decided for him. Every writing step shows its changes first; unknown
   options are refused.
10. A second machine, of any operating system, works after one install, with everything from
    GitHub. A missing git, git-lfs or gh is reported before anything is written. Install, update
    and removal touch only the kit's folders; the install refuses a folder that is not the kit's
    clean clone.
11. Each project knows the kit version and channel it was composed from, and its update shows
    what changed since. A lesson brought back carries no project name or private path.
12. Every sharing part leaves his own path unchanged.

And for every goal: when an agent's version changes, the proofs that depend on it expire and are
re-run before the part is relied on.

## Done and ready

- **A part is done** when every situation it serves passes its test on each operating system it
  applies to, its proofs are current for the installed versions, and every finding of an
  independent review is fixed, or left only with his word, by name.
- **Ready in a project** (his definition, 2026-11-09): a real small task done whole by a second
  agent from inside the project, judged by the machine checks, the lead's review and his final
  word, against criteria written in the brief beforehand. Agreed 2026-11-17: the first run is on a copy
  of the project, with delegation he watches.
- **The kit is ready** when every part it ships is done and the readiness task has passed in a
  real project. The sign is his: his questions stop finding gaps.

## Known limits

Recorded on his word on 2026-11-17. Each is written into the rule book, so every agent and he see
it, and re-measured when an agent's version changes.

- **Claude Code has no OS sandbox on native Windows** (measured on 2.1.326). There, as lead or as
  worker, its protection rests on text-matching layers, which are no security boundary; it works
  unattended only where its sandbox works.
- **A repository whose host offers no branch rules** (his private repositories today) has no fence
  where its shared branches live. In unattended work the worker cannot push, and the kit's code
  pushes only task branches after its checks; git's pre-push hook refuses a push that rewinds or
  deletes them; the lead's pushes need his word. A forced push by an unsandboxed agent is held by text
  layers only.
- **A Claude Code session started in a subfolder applies none of the project's settings.** Workers
  always start at the root; the agent checks where it started and says so.

Added on his word on 2026-11-17 (the second check of the design):

- **A sandboxed Codex reads the files his account lets its sandbox read, his Codex and Claude Code
  logins among them** (measured by their permissions, 2026-11-17). It cannot send them over the
  network; before any push, the kit's code checks a worker's changes for secrets.
- **Codex hooks fail open:** a Codex guard that cannot run lets the call through.
- **Git's hooks can be switched off by an unsandboxed agent:** they stop accidents, not a determined
  agent. They judge a push: a shared branch moved back in a clone alone is not stopped, only recovered
  from git's own record there (his word, 2026-12-12).
- **On git older than 2.54 the kit's hooks are ignored silently:** the install refuses older git,
  and the check and the session-start note say so if git changes later.
- **"Waived by name, on his word" rests on his review:** agents commit under his account, so no tool
  can tell his edit of the waiver ledger from an agent's.
- **A worker given network by its brief is trusted with outward acts** (publish, deploy); such a
  grant is his word, per brief.

## Decisions on record that contradicted this file

Settled on his word on 2026-11-17, in the design step.

1. **The Claude Code worker's `bypassPermissions`** (approved 2026-11-16, against principle 5):
   retired. An unattended worker runs only inside a working sandbox.
2. **Our own parts where established ones exist** (principle 4): the kit's own git hooks (2026-11-13)
   become git's configured hooks; the command line stays free of dependencies (2026-11-11), the
   tools a project needs being that project's own; the composition engine (2026-11-10) is chosen by
   a measured comparison with Copier.

## Open by his word

- The private context across machines: set aside on 2026-11-12 for its own discussion at the end
  of the mechanism phase; until then it stays local. Claude Code's own auto memory is switched off
  in each project (2026-11-17).
- A database migration inside an unattended task: carried as a question since 2026-11-09.
- Signed commits on the kit's own repository, so a machine's refresh can tell his push from a
  takeover of the kit's GitHub by a repository that carries its history: set aside on 2026-11-19,
  to be weighed again when releases begin.

## How this file is used

- Every agent reads it before working on this repository.
- Every proposal names the goal it serves and the situations it adds; every review measures
  against the goals, the principles and the situations.
- A decision on record that contradicts this file is raised to him with its cost and settled on
  his word.
- It changes only on his word; a situation found later is added and reported to him.
