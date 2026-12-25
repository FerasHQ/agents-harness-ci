---
name: recover
description: Reconstruct this folder's Claude Code session state from its history through the session-recovery subagent, after a compact without a handover or when the context is compromised. `/recover codex [folder]` reads a Codex session's history instead, to pick up work it left half done.
argument-hint: '[codex [folder]] [depth]'
---

# recover

Spawn the `session-recovery` subagent to rebuild the in-flight state from this folder's Claude
Code session history. Use it when a compact fired without `/set-handover`, or when you are
losing context and need a rescue.

With `codex` as the first argument it reads a Codex session instead: the newest one that worked
in the folder given (this folder when none is), for example a Codex worker's worktree, when a
usage limit, a crash or a closed app stopped it half way. See "A Codex session" below.

## Where you run

Check it first: `git rev-parse --show-prefix`. If it prints a path, this session started below
the project's root, where the project's hooks (the guard among them) do not run on Claude Code and
are not known to run on Codex: say that first, and that a session opened at the root has them.

## Which history

Claude Code keeps each folder's session logs under `~/.claude/projects/<slug>/`, one folder per
folder a session was opened in, a subfolder's apart. The reader finds them all from the project's
root, each by the folder its log records (never by the directory's name alone, which a sibling
project's can share), so there is no directory to compute: give it the root, absolute, with
forward slashes (`git rev-parse --show-toplevel`):

```bash
node .claude/skills/recover/read-session.mjs --root "<root>" --list
```

`--list` names each session with its folder, newest first; without it the reader reads the newest.

## A Codex session

Codex keeps one log per session, a "rollout", under `~/.codex/sessions/YYYY/MM/DD/` (or
`$CODEX_HOME/sessions/`), and moves it to `archived_sessions/` beside `sessions/` when
archived. Each rollout records the folder it worked in, and the reader beside this file
(`read-codex-session.mjs`) finds a folder's sessions by it, so there is no directory to
compute: give the folder absolute, with forward slashes.

## Invocation

Call the Agent tool with:

- `subagent_type`: `session-recovery`
- `description`: `Recover session state from history`
- `prompt`: a self-contained brief giving:
  - **Project root:** the root above, for the reader's `--root`; for `codex`, **Codex session
    of:** the folder instead (and **below:** yes, to take its subfolders' sessions too).
  - **Working folder:** this session's folder (absolute, forward slashes), whose git state to
    read and where the reader scripts live.
  - **Depth:** the numeric argument if one was passed (`$ARGUMENTS`), otherwise `50`.
  - **Handover file:** `.context/handover.md` in the working folder (it may not exist).
  - **Compact summary:** if one is visible in your context, pass it verbatim; otherwise say
    none is available.

## After the subagent returns

- Show its report to the developer as it is; do not edit or re-summarise it. Explain it around
  it in his reply language if it is not already.
- Do not re-read its sources yourself: the subagent exists to keep your context clean.
- Pass on every contradiction, staleness warning or ambiguity it flags.
