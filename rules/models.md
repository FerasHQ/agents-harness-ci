# Choosing a model and its effort

> Read when recommending a model or an effort: at session start, when handing out a task, and
> when the depth of the work changes. Every project. The rule "Recommend the model and effort"
> points here.

- **Quality first:** the most capable model the agent offers, at a high effort, for the lead's
  conversation, plans and reviews; architecture and design; security; a bug whose cause is not
  known; a review against the rules; anything other work will build on. A cheaper model or a
  lower effort only where it gives the same result, shown on that kind of work: a mechanical
  change fully specified, formatting, a search or a summary the lead then checks.
- **Effort follows depth, not habit:** raise it when the work shows shallow reasoning (missed
  cases, a fix that treats a symptom) or when the stakes rise; lower it for a routine step; the
  top effort only for the hardest step, since it costs the most time and tokens.
- **Set it on every subagent and worker:** by its task's depth, never left to a default. A
  headless run takes the agent's own default, which may not be the session's model; set
  `--model` and `--effort` on the task runner, and the model on a subagent when it starts. Its
  result is a claim the lead verifies, so a cheaper reader serves when the lead checks it.
- **Say it, then ask:** recommend in one line with the reason; when the work needs a stronger
  model than the session runs, ask him to switch and say what the current one risks; never
  switch his session's model yourself.
- **Record what was used** for work that matters (the model, its effort, the date) in the task's
  report or the decision log, so a choice that worked is repeated and one that failed is not.

## How each agent takes them

Measured on 2026-11-16 (Claude Code again on 2026-12-25), Windows 11, as each version's own help
and runs show; re-measured when a version changes.

- **Claude Code 2.1.346:** the session's model menu, or `claude --model <name>` and
  `--effort low|medium|high|xhigh|max`. Run headless (`claude -p`) without `--model` or a
  setting that names one, it starts on `claude-opus-5-5` (as its start reports).
- **Codex CLI 0.167.0:** `codex -m <model>` and `-c model_reasoning_effort="<level>"` (the task
  runner takes `low`, `medium`, `high`, `xhigh`). Run without either, it used `gpt-6-astra` at
  `high`.
- **The task runner:** `node .harness/task.mjs start <name> --brief <file> --model <m> --effort <e>`
  for either agent.

## What has worked

| Work | Agent and model | Effort |
| --- | --- | --- |
| Leading: design, reviews, live proofs | Claude Code, Opus 5.5 | xhigh |
| A worker's whole task in its worktree | Codex, set on the task (`gpt-6-astra` worked) | set on the task (`high` worked) |
| A worker's whole task in its worktree | Claude Code, set on the task (Sonnet 5 worked) | set on the task |
| Reading or searching wide for the lead, its findings checked | Claude Code subagents, the session's model | the session's |
