# Project settings

> The choices that differ from project to project, so they cannot be one rule. The prepare step
> asks for each, records the answers in the project's `.harness/answers.json`, and renders them
> into the project's `AGENTS.md` as plain sentences. Agreed with the developer on 2026-11-10
> (the ninth, Agents, with group 9; the tenth, Digits, after the rescan).

| Setting | Values | Default |
| --- | --- | --- |
| Reply language | the language of his message, or one fixed language | his message's language |
| Approval | `round`: a go covers the round; `gated`: describe the end state, write nothing until his approval word | `round` |
| Owner of the outcome | the developer, a client, or a manager | the developer |
| Where agents act | this repository only, or the repository and his machine | this repository only |
| Branches | no git; a working line and its release lines (for example `dev` → `main`, or `dev` → `staging` → `main`) | working line `dev`, release line `main` |
| The project's levels (`grants`, `buttons`, `refused`) | each a list of acts: `push`, `delete-merged`, `promote:<line>`, `tags`, `remotes`, `hosted`, `hosted:<ref>`, `plugins`, a kind of what the guard never does, or a command (`cmd:<its first words>`, in `buttons` or `refused`) | none named: each act at its default |
| Locked decisions | a list owned by the project | none |
| Project roles | a list, one line each (e.g. game designer, teaching partner, transparent implementer) | none |
| Standing constraints | a list (e.g. free tools only, the VPN must stay up, distributed material is frozen) | none |
| Agents | the lead and the workers | Claude Code leads, Codex works |
| Digits | Latin digits in every locale, or each locale's own digits | Latin digits |
| Dev server ports | each app's port (for example `client: 5173`) | none |

## How each setting reads

- **Reply language.** Reply in the language of his message; technical terms do not count. An
  explicit request ("answer in Arabic") holds for the rest of the session. A project may fix
  one language. Whatever the reply language: files, instructions, briefs and prompts are in
  English; a draft for someone else is in its reader's language; a study document he asks for
  is in the language he asks for. When replies may be in Arabic, the Arabic language pack
  applies (`rules/languages/arabic.md`).
- **Approval.** `round` follows "A go gets the whole job": a go covers the round, and the outward
  acts it names. `gated` adds: before any file is
  written, describe the end state in the conversation and wait for the approval word the
  project names.
- **Owner of the outcome.** Who decides what changes what they get, pay, promise or risk (see
  "Decide what is ours"). Names and details live in the private context folder,
  never in the rendered settings.
- **Where agents act.** Remote servers are never touched unless a round grants it.
- **Branches.** The setting names the working line (where the lead integrates, e.g. `dev`)
  and the release lines (e.g. `staging`, `main`). A worker pushes only its own branch. The lead
  pushes the working line on his word. A release line only moves forward to a commit already
  on the line below it (a fast-forward promotion, each on his word); the guard refuses any
  forced or backward move, any deletion of a line, and any push to a release line that is not such
  a promotion, unless the project's levels name the kind.
- **The project's levels** (`grants`, `buttons`, `refused`). His word in the chat is the
  permission. Each act the guard judges has one level: on his word, with nothing to click
  (`grants`); his word and then his button, last in the round after its report (`buttons`); or
  refused to agents and left to him at the round's end with its command (`refused`). An act none
  names takes its default: recurring work on his word (`push`, the working line's push, forward
  only; `delete-merged`, a remote branch whose commits the remote's working line holds;
  `promote:<line>` for every release line but the last), and what reaches production with his
  button (the last release line's promotion; `tags`; `remotes`, another remote; `hosted`, the
  changes of hosted services the packs know: databases, storage, functions, secrets; `plugins`, a
  Claude Code plugin in the project). One hosted project may have a level of its own, `hosted:<ref>`
  (Supabase's: its ref, the 20 letters in its address): the development project's, in `grants`, so its
  changes pass on his word and every other's keep his button. It holds where the command names that
  project whole (`--remote=<ref>`); one that names none is refused with how to, and what resets,
  restores or deletes a project whole stays at `hosted`. A project names its own roads to production that are no push
  (a deploy, a pull request's merge, a workflow run by hand) as commands, `cmd:<its first words>`,
  in `buttons` or `refused`. A commit, a branch, a merge and a pull request need no level. What the
  guard never does (a forced push, the deletion of a line, `reset --hard`, its other refusals,
  each named by its kind) stays refused unless a level names the kind. The levels are the lead's
  alone: a worker and an agent that does not lead get none; a mode where nothing judges whether he
  said it (`bypassPermissions`, `dontAsk`) gets none, and an agent whose button the kit has not
  measured (Codex, today) takes his number, typed in the chat, in its place. Git's own pre-push hook (`.harness/hooks.mjs`) holds an
  agent's push to the same levels, by what it really moves; a push of his own it holds only to the
  lines. Both read them at every call, so the lead changes them in the conversation on his word, with
  the project's own command and no kit: `node .harness/choices.mjs word|button|refused|default
  "<acts>"`, for the project; with `--round [hours]` for this round, until `end` or its hour (24 unless
  he says more, 168 at most); with `--on <name>` for one case, a branch, a tag, a remote, or a file or
  folder. A narrowing passes; a widening takes his yes once, at the round's start (`core.md`,
  "Defaults are his to change"). The agent proposes them after reading what each line deploys
  (its CI, its host) and what stands behind it (users, a hosted database).
- **Locked decisions.** The exception named in "The outcome outranks decisions".
- **Standing constraints.** A constraint he states once holds until he lifts it, kept in the
  project's part of `AGENTS.md`, as the rest of his word.
- **Agents.** Who leads and who works (see "Lead and worker" in `rules/agents.md`). A single
  agent is the lead and may use its own subagents as workers. Any agent may be named; the kit's
  registry of agents (`mechanism/lib/agents.mjs`) says what each one gets, and `agents` prints it
  before he chooses. A worker runs only when its task runner was proven; an agent the registry
  does not hold gets the rule book only, and the rendered settings say so. The lead can change
  at any point (`mechanism/update.md`).
- **Digits.** Which digits the product shows in each locale. Input typed in Arabic-Indic
  digits is normalised either way.
- **Dev server ports.** One fixed port per app that runs a dev server, recommended at prepare
  from a port measured free on the machine. The dev server fails rather than move
  (`strictPort`), the preview configuration (`.claude/launch.json`) uses the same port, and tests
  take port 0.

## Rendered example

```
## Project settings
- Replies: in the language of his message (technical terms do not count); an explicit request ("answer in Arabic") holds for the rest of the session. Files, instructions, briefs and prompts are in English; a draft for someone else is in its reader's language; a study document he asks for is in the language he asks for. Arabic replies follow the Arabic language pack.
- Approval: a go covers the round, and the outward acts it names.
- Owner of the outcome: the developer (his own product).
- Agents act in this repository only; never on remote servers unless a round grants it.
- Branches: work on dev; dev → staging → main, each promotion a fast-forward. A worker pushes only its own branch.
- Outward acts: what passes on his word, takes his button or is refused is told as each session starts; `node .harness/choices.mjs` says and changes it.
- Locked decisions: none.
- Project roles: game designer.
- Standing constraints: none. A constraint he states once holds until he lifts it, kept in the project's part of this file.
- Agents: Claude Code leads; Codex works.
- Digits: Latin digits in every locale; Arabic-Indic input is normalised.
```
