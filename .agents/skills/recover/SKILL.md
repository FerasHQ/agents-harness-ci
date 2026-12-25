---
name: recover
description: Rebuild a session's state from its history when it stopped without a handover (a compact, a usage limit, a crash, a closed app), read-only. A Claude Code session of this folder or below it by default; `$recover codex [folder]` reads a Codex session instead.
---

# recover

Codex's own recovery. Follow `.claude/skills/recover/SKILL.md` for where you run and which
history, and `.claude/agents/session-recovery.md` for the procedure and the report: Codex has no
subagent, so do that procedure yourself, read-only, changing nothing, and give the report in its
form, its sources first.

The readers, from the project's root (`git rev-parse --show-toplevel`, absolute, forward slashes):

- A Claude Code session of the root or below it, the newest; `--list` names each with its folder:

  ```bash
  node .claude/skills/recover/read-session.mjs --root "<root>" --tail 50
  ```

- A Codex session (`$recover codex [folder]`) of the folder given, this one when none is, with
  `--below` for its subfolders' sessions too:

  ```bash
  node .claude/skills/recover/read-codex-session.mjs --cwd "<folder>" --below --tail 50
  ```

Both mask secrets of the forms they know; one they do not know may still show: never repeat a key,
token or password you see.
