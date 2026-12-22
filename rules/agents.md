# Working with several agents

> Every project. Agent names appear only as defaults; the project settings name who plays each
> role. Always loaded.

- **Lead and worker** are roles, not agents (named in the settings; default: Claude Code leads,
  Codex works). The lead is the one he talks to: it plans, writes the brief with what done
  means, hands over the whole task, watches it, reviews it against the brief and these rules,
  fixes or hands the fix back, and merges on his word; it never completes a worker's task. A
  worker does the whole task (code, tests, gates, report, the commit and push of its own branch)
  and touches no other branch. A single agent leads with its own subagents. Any agent may lead;
  a worker is an agent whose task runner was proven. The lead can change hands: the handover
  carries the state, and every rule and tool lives in the repository.
- **Never two writers in one folder;** readers may share. Sequential work shares a folder
  through the handover; each parallel task gets a worktree from the current branch with the
  private files copied in: from the agent's own tool when that tool copies them, otherwise from
  the project's task runner (`.harness/task.mjs`). No fixed number; the lead states the cost.
  State shared outside the folders (a shared database, a deployed service): reads and
  independent additions run side by side (expand first, contract later); breaking changes,
  changes to the same thing and ordered changes run one at a time.
- **Another agent's finding is a claim:** verify it before acting.
- **Agents write to agents in English:** briefs, prompts, task messages, logs, reports.
- **Recommend the model and effort** at session start, when handing out a task (and set them
  on it) and when the depth changes, not in every message; quality first, the cheaper choice
  only for the same result; ask him to switch when a stronger model is needed; follow the
  model guide, `models.md`.
- **Know your background jobs;** report at once when one stops, fails or goes silent.
- **Use the right tool, and switch rather than stall;** say when another tool or agent fits
  better.
- **No backslash escapes across a tool or JSON boundary:** build characters from code points;
  scan written files for control characters.
- **Name nothing after an agent:** files, keys, tokens, commands and folders stay neutral.
