---
name: get-handover
description: Read .context/handover.md and re-orient to the in-flight state a previous session or another agent left, before continuing its work.
---

# get-handover

Read `.context/handover.md` and orient to the state it captures. This is the one procedure
every agent on this repository uses; Codex reaches it through
`.agents/skills/get-handover/SKILL.md`.

## Steps

0. Check where you run: `git rev-parse --show-prefix`. If it prints a path, the session started
   below the project's root, where the project's hooks (the guard among them) do not run on Claude
   Code and are not known to run on Codex: say that first, and that a session opened at the root
   has them.
1. Read `.context/handover.md`. If it does not exist, tell the developer: `No handover file.
   Run /recover to reconstruct state from session history.` and stop.
2. Parse the frontmatter: `written_at`, `written_by`, `topic`.
3. Compute its age (now minus `written_at`); get now with
   `node -e "console.log(new Date().toISOString().slice(0,19)+'Z')"`.
4. Absorb the five body sections.
5. Report to the developer in one short paragraph, in his reply language:
   - the topic, and who wrote it;
   - its age; if older than 24 hours, flag it: the handover is old, verify it still matches the
     current state before acting;
   - one sentence combining `On progress` and `What's next`.

## Don't

- Don't pre-load: no `git log`, `git show` or reading the files it points to, unless the next
  request needs them.
- Don't trust it over the working tree. If `git status` disagrees with `Where we stand`, show
  the mismatch and ask which reflects reality.
