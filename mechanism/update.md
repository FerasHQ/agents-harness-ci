# The update sequence

> What `/harness-update` (Claude Code) and `$harness-update` (Codex) do in a project the kit
> prepared: bring it to the kit's latest pushed version. Agreed with the developer on
> 2026-11-12 (M4b).

`<kit>` is the path the entry skill names. Every command that works on a project runs from its root as
`node "<kit>/mechanism/bin/harness.mjs" <command> .`; the machine's (`install`, `uninstall`, `profile`,
`refresh`, `skills`), `packs` and `coverage` take no folder. In Windows PowerShell 5.1 a JSON value goes in
single quotes, each double quote inside written `\"`: `answer . settings.ports '{\"web\":5173}'`.

Begin only when he called it by name (`/harness-update` in Claude Code, `$harness-update` in
Codex). If you came to it of your own accord, stop here, change nothing, and tell him in one line
that the kit can update this project when he calls it: an entry skill an older kit wrote may
still let an agent run it unasked.

The kit says when it has moved: at the start of each session, a project's agents tell him in one
line when the kit is past the version the project holds, on its channel (the update notice,
`.harness/notice.mjs`, asking GitHub at most once a day, the machine's kit cache without the network),
with the handover's state and what stops the kit's hooks.

1. **Refresh** the kit (the entry skill's first step). If it refuses, stop and tell him why. Then
   `node "<kit>/mechanism/bin/harness.mjs" skills`: it writes the machine's entry skills as this
   kit writes them, which a refresh run by an older kit leaves as they were.
2. **The plan:** `plan .` writes nothing. It shows the kit's commits since the project's lock
   (and the release notes between two releases), then every write the update would make, as a
   diff with a plan id: the kit's changes merged with the project's own edits, the files added
   and removed, the kit's block in `AGENTS.md`, what he should know, and anything that stops it.
   A file it would write that holds uncommitted changes stops it: commit or stash that work first,
   on his word. So do a path that lies under a link, in a submodule or in a repository of its own
   inside the project, a file the project holds in another letter case, and a file the project's
   ignore rules would keep out of git; each refusal says what to do. A kit clone older than the
   version the project holds is refused too: refresh it (step 1), then plan again. A lock from
   before the kit kept its record of its own text (format 1) is read as one whose record is
   missing: each part its hashes prove the project never edited takes the new text, and any other
   is shown as a conflict. A lock that is missing while the record is there is refused, with the
   commit to restore it from. Show him this, in short.
3. **Conflicts first.** Where the project and the kit changed the same lines, the plan shows a
   conflict with the three texts: the project's, the kit's previous (its record of the text it
   last wrote, `.harness/base.json`) and the kit's new. A part that record lacks is named: it takes
   the kit's new text where the lock proves the project never edited it, keeps the project's where
   the kit changed nothing there, and any other shows as a conflict of two texts; a kit section of
   `.gitignore` takes the kit's text, the old section's own patterns moved above it, each named.
   Go through each with him before applying: what an edit holds may belong in the project's own
   files (its part of `AGENTS.md`, or its own rule files in `docs/agents/rules/`), letting the
   kit's text back. A file the project edited that the kit no longer writes stays, for his word.
   Claude Code's copy of a project skill is never merged: an edit there is refused by name, and
   belongs in its source, `.agents/skills/<name>/`. Nor is the kit's machinery in `.harness/` (the
   guard, the scripts the hooks run, the check, the task runner, the enforcers, the review
   checklist): an edit there is shown and put back, with a note; but a script he made the project's own
   ("What he changes in the project himself") is merged like any other file.
   Then give him one list of every difference between the project and what the kit would write or ask:
   the plan's diff, what it says the kit asks that the project's version did not (the rules no tool holds,
   for the review; those a tool now holds, which the check says), what the setup shows (step 4), and what
   the project's adoption left open (its plan and review in the private context). Class each: **kept**, a
   difference that breaks no sentence of the rule book (the project's own, said once, never asked again
   where his decisions record it: `lockedDecisions`, `## Decisions`); **proposed**, one that breaks a
   sentence, quoted, with its fix, or an exception for a measured necessity, his word, with its reason and
   its end; **the kit is wrong**, a text of the kit's that fails here with no rule behind it, or a rule the
   official sources do not bear out (fixed in the kit, never waived here); **undecided**, with what is
   known. Quote the project's reason where one is written. He decides once. A decision kept until a
   condition in words ("until the typed lint supports TypeScript 7") is read again at each update, and
   raised where the condition now holds.
4. **Apply, setup and check:** on his word, `apply . <plan-id>`: it writes exactly the plan shown,
   and refuses when the project or the kit changed since (plan again). A conflict in a Markdown
   file is written with markers, never in its frontmatter; any other file (a script, JSON, TOML,
   `.gitignore`), and a frontmatter, takes the kit's other changes and keeps the project's lines
   where the two conflict, and the apply lists the kit's lines it did not take. Either way the
   apply exits non-zero: resolve each with him (keep what belongs, delete the markers, or bring in
   the kit's lines); the check refuses committed markers. A file resolved to the kit's new text
   passes the check at once; any other resolution is the project's edit, which the check names
   until the next plan and apply record it.
   Then `setup .` when the project has a pack with a setup: it shows what it would add, as a diff with an
   id (it adds only what is missing, writes over no choice of the project's, and names what it kept); on
   his word, `setup . <setup-id>` writes exactly that; else `node .harness/hooks.mjs install`, which wires
   this clone's git hooks. Then the dependencies installed, the project's formatter, `check .`, and the
   project's own whole gate (its `check` script): what fails there is shown to him with the diff, before
   the commit is proposed. An apply stopped half way
   (a write that failed) is finished by the next plan and apply while the project has not moved
   on; after a commit, a branch switch or a change to a file it wrote, the plan sets the stopped
   apply aside, says so, and plans from the project as it is.
5. **Review and commit:** show him the change (`git diff --stat`, and the kit's own words from
   step 2). The commit holds the lock and the kit's record of its text (`.harness/lock.json`,
   `.harness/base.json`), the base of the next update. The commit and the push wait for his word.

Two branches that each took a kit update (the lead's and a worker's, or two machines'), merged:
when git leaves markers in `.harness/lock.json` or `.harness/base.json`, the plan refuses them and
names the way out. Take both files from one side of the merge, together:
`git checkout HEAD -- .harness/lock.json .harness/base.json` (this branch's) or
`git checkout MERGE_HEAD -- .harness/lock.json .harness/base.json` (the branch merged in); not
`--ours` or `--theirs`, which keep what git merged on its own where the two did not conflict.
Commit the merge, then steps 2 to 5: the other side's kit text shows as the project's edits, and
any part of the record that does not match the lock counts as missing, never overwritten.

A project's own pack that the kit now holds (promoted) is named by the plan, with whether the
kit's copy still equals the local one. Moving onto the kit's copy is his word: set the pack again
without `"local"` (`answer . packs '<json>'`), then steps 2 to 5; the local folder can go afterwards.

His profile comes from the same place every time: the kit's default, or his own on this machine
(`harness.mjs profile`) when the answers say `"profile": "own"`; a change to either reaches the
project at step 4 and shows in the plan first.

A new setting or pack in the kit changes nothing by itself, but what it gives agents is named by the
plan where the answers name none: the project keeps its answers in
`.harness/answers.json`, and the defaults fill what they do not name. To take a new pack or change
an answer, change the answers with him before step 2 (`answer . <key> <value>`, checked at once;
he may edit the file himself, an agent only through the command); the plan checks them all. A pack the project does not hold yet is a stack
decision: it is chosen the way `prepare.md` says in step 4, its record named in the answers as
`"stack"`, and the plan refuses it otherwise.

## What he changes in the project himself

Permissions, buttons, rhythm and settings are the kit's defaults, and the project is his: he changes them
in the conversation, with any agent that leads there, and no update and no kit is part of it
(`<kit>/rules/settings.md`, "The project's levels"; `core.md`, "Defaults are his to change"). The
project's own command does it, from its root, the acts between double quotes in every shell:

- `node .harness/choices.mjs` says what holds now.
- `node .harness/choices.mjs word "promote:main"` is for the project, until changed: in its answers, to
  commit on his word, and in this clone's record from that command on. `button`, `refused` and `default`
  (the kit's own) in the same way.
- `--round 48` makes it this round's, until `node .harness/choices.mjs end` or its hour. `--on task/x`
  makes it one branch's, tag's, remote's, file's or folder's.
- `node .harness/choices.mjs word "hosted:<ref>"` is for one hosted project, the development one's: its
  changes pass on his word, and every other's keep his button. A project that has one and names none is
  asked once, its name and ref said to him with production's beside them.
- `own .harness/<script>.mjs "why"` makes a script of the kit's the project's own: its lead edits it, the
  check lets it stand, and step 2 merges the kit's changes into it. `kit .harness/<script>.mjs` gives it
  back, and the next apply writes the kit's text. The enforcers of the engineering rules
  (`.harness/enforce/`) and the kit's records are never owned.

What narrows passes on his word. What widens takes his yes once, for exactly that change: his button, or,
where the lead shows none, a number the guard gives and he types in the conversation. A fault of the kit's
is lifted here the same way, at once; a line in `rounds/kit-lessons.md` of the private context is welcome,
and never a task of the project's.

The kit's `answer` still changes a level (`answer . settings.buttons "promote:main"`), as it changes any
other answer, with his button where it widens.

## Changing the agents or the lead

Any agent may lead, and the lead can change at any point: a new agent, a subscription that ends,
a worker that should lead. The rules, the handover and the project's tools live in the
repository, never in an agent's private memory, so nothing goes with the agent that leaves.

1. **The agent that leaves writes the handover** (`set-handover`), when it still can; otherwise
   the new lead rebuilds the state (`recover`, or `recover codex` for a Codex session).
2. **Show him what each agent would get:** `agents . --answers <file>` with the new settings.
3. **The new settings:** change `settings.agents` in the answers with him (`lead`, `workers`),
   then plan, apply on his word, and check. The kit wires the guard for the agents named and
   removes it for those that left.
4. **What the check names next:** a project skill keeps its one source in
   `.agents/skills/<name>/` whoever leads, so no skill moves; one still in `.claude/skills/<name>/`
   from before is moved there once (the plan names it). A tool row that names an agent no longer
   in the settings is corrected.
5. **The new lead reads the handover** (`get-handover`) and carries on; the commit waits for his
   word.

