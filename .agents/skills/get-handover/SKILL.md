---
name: get-handover
description: Read .context/handover.md and re-orient to the in-flight state another session or agent left, before continuing its work.
---

# get-handover

Follow the procedure in `.claude/skills/get-handover/SKILL.md` exactly. It is the one
procedure every agent on this repository uses.

Where it says to run `/recover` when the file is missing: that skill is Claude Code's. Tell the
developer the handover is missing and ask how to proceed. If a Codex session left the work,
offer to read its history with `node .claude/skills/recover/read-codex-session.mjs` (the newest
session of this folder; `--cwd <folder>` for another, such as a worker's worktree; `--list` for
all); if a Claude Code session left it, he can run `/recover` there.
