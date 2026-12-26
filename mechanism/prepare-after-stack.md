# The prepare sequence, after the stack

> The second half of `/harness-prepare` and `$harness-prepare`. Agreed with the developer on
> 2026-11-10, split from `prepare.md` on 2026-11-15. A new project reads it only once its stack
> record (`.context/rounds/stack-decision.md`) is written and he has approved the choice; an
> existing project comes here from `adopt.md`, its stack being the one the audit found.

## A new project, phase 2: after the stack is chosen

5. **The packs and their enforcers:** the engineering pack and the stack packs, with their lint
   configuration, custom rules and area files.
6. **The environment:**
   - `.gitignore` in labelled sections: tool and language noise from GitHub's official
     templates for the stack (github/gitignore); the project's own artifacts ignored by folder,
     each with a line saying why, never by extension; what an operating system or an editor
     writes by itself is in the kit's section, an editor's shared settings left open to
     commit, and the project's check refuses it tracked; nothing is written to his machine's git
     settings; checked with `git check-ignore -v`.
   - Environments (dev, prod and so on) and an env template holding every key the env files
     hold, under the names the stack pack sets.
   - The agents' tools (skills, plugins, MCP servers) the project needs, found by a web search
     for this project (official first, then what the community uses most), never from a list.
   - Hooks: pre-commit for formatting and lint, pre-push guarding the branches.
   - `launch.json` with the right port.
   - Testing: scripted sign-in, and one test account per role.
   - The CI gates.
7. **Parallel work:** `.worktreeinclude`; `.claude/worktrees/` excluded from git, lint and
   formatting.
8. **GitHub:** his account unless he names an organisation; check that `gh` is signed in; the
   branch policy from the settings; the first commit and push on his word ("solid ground").
9. **Readiness:** a second agent does a small real task, whole (judged by the machine checks,
   the lead's review and his final word, against criteria written in the brief beforehand).

## How the agent runs it

As in `prepare.md`: Every command that works on a project runs from its root as
`node "<kit>/mechanism/bin/harness.mjs" <command> .`; the machine's (`install`, `uninstall`, `profile`,
`refresh`, `skills`), `packs` and `coverage` take no folder. In Windows PowerShell 5.1 a JSON value goes in
single quotes, each double quote inside written `\"`: `answer . settings.ports '{\"web\":5173}'`. Every topic is asked one at a time, as
a choice with a recommendation and its cost, and the kit writes through `plan .` and then
`apply . <plan-id>` on his word, the project committed after each apply.

5. The packs: `packs` lists them. Propose the packs for the chosen stack and the folder each
   applies to (`roots`; the repository root unless it is a monorepo). For each pack with
   `<kit>/rules/stacks/<id>/decision-guides.md`, read it and ask each guide. Set them in the answers
   with the command, each checked at once, the stack's record first (a new pack needs it):
   `answer . stack .context/rounds/stack-decision.md`, `answer . software true`, then
   `answer . packs '[{\"id\":\"<id>\"}]'`; plan, apply on his word, and `check .`. Then write the choices into
   `AGENTS.md` under `## Decisions`, above the kit's block, and make the local commit. A part of
   the stack no kit pack covers gets its own pack, made with him the way `<kit>/rules/packs.md`
   says, in `docs/agents/packs/<id>/` and in the kit's pack shape; the answers name it
   `{ "id": "<id>", "local": true, "roots": [...] }`, and the kit composes it like a kit pack. Once
   he judges it good for every project, it is promoted from a kit session (`harness-promote`).
6. The environment: ask the ports first, one per app that runs a dev server, recommended from a
   port measured free on the machine (for example with
   `node -e "require('net').createServer().listen(5173,()=>process.exit(0)).on('error',()=>process.exit(1))"`),
   into the settings' `ports` (`answer . settings.ports '{\"web\":5173}'`), then
   plan, apply on his word, and the local commit. `setup .` shows the packs' setup after that apply,
   as a diff with an id, writing nothing; on his word, `setup . <setup-id>` writes exactly that. It writes the starter files that load the kit's enforcers (`eslint.config.mjs`,
   `prettier.config.mjs`, `lint-staged.config.mjs`), the scripts (`check`, `lint`, `format`,
   `prepare`) and dev
   dependencies (into the pnpm catalog in a workspace), GitHub's gitignore template for the stack,
   `.prettierignore`'s section, the line endings every checkout takes (`.gitattributes`, only where no
   committed file changes by it), the dev servers in `.claude/launch.json` on the ports the settings
   fix, and it wires the clone's git hooks. It never writes over the project's own files, nor a
   starter beside a config the tool already reads, whatever its name or form, nor a tool's version beside
   the one the project's root declares: what it keeps, and what he must decide, it names. Where it wrote the
   scripts, install the dependencies (`pnpm install`), run the formatter once (`pnpm run format`), and
   `pnpm run check`; a project it wrote none for (its packs have no setup yet, or it has none) runs `check .`,
   and its app, where the stack has one, is created with the stack's own tool on his word. A wire the project drops on
   purpose for a measured necessity is waived in the answers for a time, on his word:
   `"waive": { "<check>": { "why": "<why>", "until": "YYYY-MM-DD" } }` (the previews alone take a reason
   with no end), never left failing; waived before the setup runs, it writes nothing for it. The
   packs with a `setup.json` are built today: pnpm monorepo, the Vite client, the Node server;
   for the others, tell him what their rules ask for and do none of it unasked. The CI starter
   (`setup . --with-unproven`) and the test accounts wait for their proof. An env template holds
   every key the env files hold.

   Then the agents' tools, as `rules/core.md` says ("The agents' tools are chosen for what the
   project needs"):
   - **The needs:** what the agents will need help with in this project (its design, the checks
     in a browser, the docs of the versions in use, its backend, its deploy), each in a line.
   - **The search:** for each need, the web, this time: each agent's official marketplace and the
     stack vendor's docs first, then what the community uses most, with the numbers that show it.
     The kit holds no list; a pack says how a tool is used once chosen, never which to choose.
   - **The check:** for each candidate, who publishes it, its source read, what it can run, reach
     and write, its latest release; propose it as a choice with its reason, its cost and its risk.
   - **For every agent the project names,** whichever agent runs this step: one source per tool
     in the repository, and the kit writes each agent's own copy from it (`agents .` shows where
     each agent keeps its tools). Skills and MCP servers are portable (one skill format, one
     protocol); a plugin belongs to one agent, so prefer what it brings (its skills, its MCP
     servers) when its licence lets them into the repository, and keep the plugin itself only when
     nothing else will do, for the agent it belongs to, the other agents' need met with him (an
     equal tool, or a gap he accepts, written in its row).
   - **The install, on his word only,** in the repository and at an exact version (the guard
     refuses every scope but the project's, and any agent's command that writes his machine):
     - a skill: its one source in `.agents/skills/<name>/`, whoever leads; the next apply writes
       Claude Code's copy in `.claude/skills/<name>/` from the files git tracks there (a file not
       added yet, or one git ignores, is named and not copied), so a skill is changed in its
       source, added to git, then planned and applied;
     - an MCP server: in `.mcp.json`, written directly or with
       `claude mcp add <name> --scope project -- <launcher> <package>@<version>`; Claude Code asks
       him once before it starts a project's server. For Codex, the kit mirrors `.mcp.json` into a
       marked section of `.codex/config.toml` once that part's proof passes (until then he adds it
       there himself, or the row names only the agents that have it); Codex starts a project's
       servers only in a project he marked trusted (measured 2026-11-15: not in an untrusted
       folder);
     - a Claude Code plugin: `claude plugin install <name>@<marketplace> --scope project`, its
       marketplace at the project's scope too; a plugin runs code on his machine, so it takes his
       button unless the project's levels say otherwise (`plugins`);
     - a Codex plugin: Codex installs plugins on his machine only, so he installs it himself, and
       its row names Codex.
   - **The record:** one row per tool in `docs/agents/tools.md`, under the header
     `| Tool | Kind | Agents | For | Source | Version | Checked |` (Kind: `MCP server`, `plugin` or
     `skill`; Agents: `all`, or the agents it serves as the settings name them, one for a
     plugin; Version: the exact version, or `hosted` for a remote server). `check .` refuses a
     tool in those files without its row, an MCP launcher whose package has no exact version, a
     skill outside `.agents/skills/` or whose Claude Code copy differs from its source, and a tool
     missing for an agent its row names. A tool's scratch goes into a git-ignored folder.
7. Parallel work: `.worktreeinclude` names the private files a worktree needs. The first apply wrote
   the base: the private context without its archive and the agents' logs, and no env file. Where a
   worker's task cannot run without one, name that file there, on his word, never one that holds live
   keys. A task's worktree comes from `node .harness/task.mjs start`.
8. GitHub: check `gh auth status`. Creating the repository (his account unless he names an
   organisation; private unless he says otherwise), the branches from the settings, the first
   commit and the first push each wait for his word. A release line's first push is a promotion,
   at the project's level for it. Once what each line deploys is known, propose the levels again
   (`prepare.md`, step 2), and change them on his word: `node .harness/choices.mjs`. Once a hosted
   development project exists, give it its own level, so its changes pass on his word and
   production's keep his button: say its name and its ref to him, production's beside them, then
   `node .harness/choices.mjs word "hosted:<ref>"`.
9. Readiness: write a small real brief in `.context/rounds/` with what done means; run
   `node .harness/task.mjs start <name> --brief <file>`; review the worker's branch against the
   brief; merge on his word; `node .harness/task.mjs close <name>`. Report what passed and what
   did not.
