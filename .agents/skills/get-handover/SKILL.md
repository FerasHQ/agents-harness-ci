---
name: get-handover
description: Read .context/handover.md and re-orient to the in-flight state another session or agent left, before continuing its work.
---

# get-handover

Follow the procedure in `.claude/skills/get-handover/SKILL.md` exactly. It is the one
procedure every agent on this repository uses.

Where it says to run `/recover` when the file is missing: here it is `$recover`, Codex's own
(`.agents/skills/recover/SKILL.md`), which reads a Claude Code or a Codex session's history.
