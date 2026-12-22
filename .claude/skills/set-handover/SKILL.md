---
name: set-handover
description: Write the current session's in-flight state to .context/handover.md before a compact, a pause, a session switch or handing work to another agent.
---

# set-handover

Write the current session's in-flight state to `.context/handover.md`, so the next reader
(a later session, or another agent) picks up cleanly. This is the one procedure every agent on
this repository uses; Codex reaches it through `.agents/skills/set-handover/SKILL.md`.

## File format

Three-field YAML frontmatter, then five H2 sections.

Frontmatter:

- `written_at`: ISO 8601 UTC timestamp. Get it with
  `node -e "console.log(new Date().toISOString().slice(0,19)+'Z')"` (works in any shell).
  Never guess it.
- `written_by`: the agent and its model, for example `claude (claude-opus-5-5)` or
  `codex (gpt-6.1-sol)`. More than one agent works here; the reader needs to know whose state
  this is.
- `topic`: three words or fewer, kebab-case, naming the current work thread (for example
  `nextjs-pack-versions`, `handover-tools`). If it is ambiguous, ask the developer first.

Body sections, in this order:

1. `## On progress`: what is actively in flight, including background agents still running
   (1–3 sentences). If nothing is running, say so.
2. `## What's done`: what this work thread produced. Bullets with commit hashes, file paths,
   decisions. A ledger, not a story.
3. `## Where we stand`: branch, recent commits, uncommitted files, blockers, open points. What
   the reader must know before touching anything.
4. `## What's next`: the single next move, or a short numbered list when order matters.
5. `## What the user last asked`: the developer's latest explicit ask, verbatim, in the
   language he wrote it in.

## Authoring rules

- **Pointers, not pre-digestion.** A commit hash over "the first commit"; a file's path over
  "the search code". The reader follows them on demand.
- **Body under about 500 words.** History and decisions belong in
  `.context/rounds/decision-log.md`, not here.
- **Verify before writing.** If unsure what is in flight, ask. If the content would contradict
  `git status`, resolve it first; never record fiction.
- **Nothing is lost.** Before overwriting, move anything in the old handover that is still true
  and lives nowhere else into the file it belongs in.

## The write

- **Ensure the directory.** `.context/handover.md` is project-relative: it resolves inside the
  project you are working in. Create `.context/` if it does not exist.
- **Protect it from commits.** Run `git check-ignore -q .context/handover.md` from the project
  root and branch on the exit code:
  - `0`: already ignored. Do nothing.
  - `1`: a git work tree whose ignore rules do not cover it. Append the block below to the root
    `.gitignore`, after a blank line, creating the file if needed. Never add a duplicate line;
    never ignore more than `.context/`.
  - Any other code (`128` not a repository, `127` no git): skip gitignore handling silently.
- **Write the file.** Overwrite `.context/handover.md` whole: one slot, new replaces old.

```gitignore
# The private context every agent shares (handover, briefs, notes): never commit
.context/
```

## After writing

Return one line: `Handover written: topic=<topic>, written_at=<timestamp>.` Append
` (+ gitignore)` if this run added the `.gitignore` entry. Do not re-read the file.
