# agents-harness

A developer's reusable way of working with coding agents (Claude Code and Codex today): the
rules every project starts with, and the mechanism that installs them into a project and keeps
them there. Nothing is loaded from the machine at run time: a prepared project holds everything
it needs in its own repository.

The rule book for agents working on this repository is `AGENTS.md`.

## On a new machine

Install git 2.54 or later, Node 22 or later, the GitHub CLI and the agents, and sign in to each.
Then one line downloads the kit, a clone into its own folder `~/.harness/kit` (the machine's
read-only cache of it; keep a separate clone for working on the kit), and installs it; run again,
it skips the download, and a `~/.harness` that is a link (a dotfiles manager's) is refused before
anything is cloned through it. The install checks the tools first, and writes nothing while one it
needs is missing: it shows what it will write, then asks one question, your profile, whose answer
writes it.

PowerShell (5.1 or 7, on any system):

```powershell
if (Test-Path -LiteralPath "$HOME/.harness/kit/mechanism/bin/harness.mjs") { node "$HOME/.harness/kit/mechanism/bin/harness.mjs" install } elseif ((Get-Item -LiteralPath "$HOME/.harness" -Force -ErrorAction Ignore).LinkType) { Write-Error "$HOME/.harness is a link: the kit clones into a folder of its own, never through one. Remove the link, then run this line again." } else { git clone --origin origin https://github.com/FerasHQ/agents-harness "$HOME/.harness/kit"; if ($?) { node "$HOME/.harness/kit/mechanism/bin/harness.mjs" install } }
```

cmd:

```bat
if exist "%USERPROFILE%\.harness\kit\mechanism\bin\harness.mjs" (node "%USERPROFILE%\.harness\kit\mechanism\bin\harness.mjs" install) else (dir /a:l /b "%USERPROFILE%" 2>nul | findstr /l /x /i /c:".harness" >nul && (echo The .harness folder in your home is a link: the kit clones into a folder of its own, never through one. Remove the link, then run this line again. 1>&2) || (git clone --origin origin https://github.com/FerasHQ/agents-harness "%USERPROFILE%\.harness\kit" && node "%USERPROFILE%\.harness\kit\mechanism\bin\harness.mjs" install))
```

Git Bash, macOS, Linux (`USERPROFILE` first: on Windows, Git Bash may keep a `HOME` of its own):

```bash
if [ -f "${USERPROFILE:-$HOME}/.harness/kit/mechanism/bin/harness.mjs" ]; then node "${USERPROFILE:-$HOME}/.harness/kit/mechanism/bin/harness.mjs" install; elif [ -L "${USERPROFILE:-$HOME}/.harness" ]; then echo "${USERPROFILE:-$HOME}/.harness is a link: the kit clones into a folder of its own, never through one. Remove the link, then run this line again." >&2; false; else git clone --origin origin https://github.com/FerasHQ/agents-harness "${USERPROFILE:-$HOME}/.harness/kit" && node "${USERPROFILE:-$HOME}/.harness/kit/mechanism/bin/harness.mjs" install; fi
```

The install writes the entry skills `harness-prepare` and `harness-update` for Claude Code
(`~/.claude/skills/`) and Codex (`~/.agents/skills/`), holding the cache's path and no rules, and
its record of what it made; it changes nothing else on the machine. The cache follows every change
pushed to `main`; for the releases only, install with `--channel release` (a rerun keeps the
choice). The one question is your profile, how the agents write to you and work for you: Enter keeps
the kit's default, `v` shows it first, `o` writes your own from a few questions. Without a terminal
it asks nothing: a first install then takes `--profile default|own`.
Change the profile any time with `node "$HOME/.harness/kit/mechanism/bin/harness.mjs" profile`; a
project takes the change at its next `/harness-update`.

## In a project

Open the agent in the project's folder and run `/harness-prepare` (Claude Code) or
`$harness-prepare` (Codex): typed by name, the only way the kit enters a project. No agent runs
the entry skills of its own accord, so a project you never call it in stays as it was, however
you word a request there. The agent refreshes the cache to the latest pushed kit, asks about
the project's settings and stack, and installs the rules, the guard, the task runner, the checks
and the project skills; an existing project is audited first, changing nothing. The sequences:
`mechanism/prepare.md` (a new project, up to the choice of its stack, made for what the project
needs whatever the kit holds), then `mechanism/prepare-after-stack.md`; `mechanism/adopt.md` for an
existing project. Later, `/harness-update` or `$harness-update` brings a prepared project to
the latest kit after showing what changes (`mechanism/update.md`).

## To remove it

The uninstall shows what it will remove (the entry skills, the cache, the install's record) and
asks once; your own profile stays unless you add `--with-profile` after `uninstall`, and so does
anything the kit did not write. The machine is then as it was, and projects prepared with the kit
keep working. A removal that stops part way (a file a program holds, a closed terminal) is
finished by the same line run again: once the cache is gone, it runs the kit's uninstall left in
`~/.harness/finish` (the same options after `uninstall.mjs`), and where neither is left, it says
so. A repository of yours that borrows
the cache's objects (cloned from it with `--reference` or `--shared`) loses them with it: run
`git repack -a -d` in that repository first.

```powershell
if (Test-Path -LiteralPath "$HOME/.harness/kit/mechanism/bin/harness.mjs") { node "$HOME/.harness/kit/mechanism/bin/harness.mjs" uninstall } elseif (Test-Path -LiteralPath "$HOME/.harness/finish/uninstall.mjs") { node "$HOME/.harness/finish/uninstall.mjs" } else { 'Nothing of the kit is left to run: if ~/.harness is still there, remove it yourself; its profile.md is your profile.' }
```

```bat
if exist "%USERPROFILE%\.harness\kit\mechanism\bin\harness.mjs" (node "%USERPROFILE%\.harness\kit\mechanism\bin\harness.mjs" uninstall) else if exist "%USERPROFILE%\.harness\finish\uninstall.mjs" (node "%USERPROFILE%\.harness\finish\uninstall.mjs") else (echo Nothing of the kit is left to run: if ~/.harness is still there, remove it yourself; its profile.md is your profile.)
```

```bash
if [ -f "${USERPROFILE:-$HOME}/.harness/kit/mechanism/bin/harness.mjs" ]; then node "${USERPROFILE:-$HOME}/.harness/kit/mechanism/bin/harness.mjs" uninstall; elif [ -f "${USERPROFILE:-$HOME}/.harness/finish/uninstall.mjs" ]; then node "${USERPROFILE:-$HOME}/.harness/finish/uninstall.mjs"; else echo "Nothing of the kit is left to run: if ~/.harness is still there, remove it yourself; its profile.md is your profile."; fi
```

## If the kit cannot update itself

A push of the kit whose slip shows only as it runs can stop the kit's own refresh, and with it
`/harness-update`: the kit then says the fault is its own. This line takes the kit's latest with
git alone, the fix among it, without any of the kit's code; then refresh as usual (on the release
channel, that refresh puts the cache back on the latest release). It runs your git as you set it,
as the clone line does, and changes nothing of yours: git refuses to move over a change in the
cache, or over a file there it does not track, ignored or not.

If the kit's command line does not start at all after an update was stopped part way (a power cut
or a closed terminal just as git wrote the kit's own files: an error in `harness.mjs`, or nothing
printed), remove `~/.harness/kit`, which holds nothing of yours unless you put something there,
then run the install line above again.

```powershell
git -C "$HOME/.harness/kit" fetch --no-tags origin main; if ($?) { git -C "$HOME/.harness/kit" checkout --no-overwrite-ignore --detach FETCH_HEAD }
```

```bat
git -C "%USERPROFILE%\.harness\kit" fetch --no-tags origin main && git -C "%USERPROFILE%\.harness\kit" checkout --no-overwrite-ignore --detach FETCH_HEAD
```

```bash
git -C "${USERPROFILE:-$HOME}/.harness/kit" fetch --no-tags origin main && git -C "${USERPROFILE:-$HOME}/.harness/kit" checkout --no-overwrite-ignore --detach FETCH_HEAD
```

## Working on the kit

`npm ci` once (ESLint, for the tests only; the command line itself needs nothing; it also wires the
hook that holds `main` to commits CI passed whole, through GitHub's `gh`), then
`npm test` runs every test; CI runs them on Linux, Windows and macOS. `npm run proof:setup`
proves the packs' setup end to end on a scratch workspace, and `npm run proof:config-order` the
order in which the tools take their config files (both need the network and pnpm). What has been
proven, when and on what: `mechanism/proofs.md`.
