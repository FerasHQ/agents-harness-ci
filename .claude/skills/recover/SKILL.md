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

## Which history

Claude Code keeps each folder's session logs under `~/.claude/projects/<slug>/`, where
`<slug>` is the folder's absolute path as Windows writes it, with every non-alphanumeric
character replaced by `-`. Compute the directory with node, never from `pwd` (Git Bash prints
`/c/Users/…`, which gives a folder that does not exist):

```bash
node -e "console.log(require('path').join(require('os').homedir(), '.claude', 'projects', process.cwd().replace(/[^a-zA-Z0-9]/g, '-')))"
```

Run it from the folder the session was opened in (the repository root), not a subfolder.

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
  - **Session log directory:** computed above; for `codex`, **Codex session of:** the folder
    instead.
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
