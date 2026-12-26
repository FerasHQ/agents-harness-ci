# Situations

> Each part's situations, drawn from `FOUNDATION.md` and written before the part is built
> (principle 3). Every situation has a test whose name begins with its id; a kit test keeps the two
> lists equal. A situation is added when one is found, and removed only on the developer's word.

## The composer (phase 1, step 1)

What the kit writes into a project, and how an update keeps the project's own edits. It serves
goals 1, 2, 9 and 11.

### Plan and apply

- **C1.** A plan lists every write the composer would make (files added, changed, removed, settings
  merged, the kit's block in `AGENTS.md`) as a unified diff with a plan id, and writes nothing; a
  plan that something stops exits non-zero and offers no command to apply it.
- **C2.** Apply writes exactly the plan he saw: given the plan id, it recomputes the plan and
  refuses, writing nothing, when the project or the kit changed in between; the refusal names the
  other causes too (options other than the plan's, a mistyped id).
- **C3.** A file the plan writes that has uncommitted changes is refused by name, nothing written,
  and so is a file already there that git does not track, ignored or not (git could not give it
  back); uncommitted work in other files and untracked files elsewhere neither block nor change.
- **C4.** An unknown command or option, or a misspelled one, is refused with the valid ones listed;
  a project that is not a folder, or a plan id in its place, is named as such; nothing is written.
  `--help` writes nothing.
- **C5.** Run from a subfolder of the project, every command that takes a project finds the
  repository's root and works as it does from the root; a relative path an option names (the
  answers file) is found from the folder he runs it in, else from the project's root.

### Updates keep the project's edits

- **C6.** Text the project wrote outside the kit's block in `AGENTS.md` is kept byte for byte.
- **C7.** Lines the project edited inside the kit's block, or in any file the kit generates, are kept
  and merged with the kit's changes when the two do not touch the same lines.
- **C8.** When the project and the kit changed the same lines, the plan shows a conflict with the
  project's, the previous kit version's and the new kit version's text, and apply exits non-zero
  and lists it. Into a Markdown file apply writes conflict markers, outside its frontmatter, and the
  project check refuses them committed. Any other file (a script, JSON, TOML, `.gitignore`), and a
  Markdown file's frontmatter (agents parse it), is read by a program that markers would stop, so
  it takes every change of the kit's that does not conflict, keeps the project's lines where the
  two do, and the conflict lists the kit's lines it did not take. A file resolved to the kit's new
  text passes the check at once; any other resolution is recorded by the next plan and apply.
- **C9.** The same change made by the project and by the kit is no conflict.
- **C10.** In an agent's JSON settings, the project's own keys, entries and array items are kept,
  the kit's are merged by key, and a key both changed is a conflict, never overwritten; the file's
  indentation is kept; a file that is not strict JSON is refused by name, nothing written.
- **C11.** In `.codex/config.toml`, the project's own lines are kept byte for byte; only the kit's
  marked section changes. It mirrors `.mcp.json` only when git tracks it (C46).
- **C12.** Line endings are kept as they are, CRLF in the working tree (a fresh Windows clone) or
  stored in the repository; the kit's text is written with the file's own line endings.
- **C13.** A byte-order mark at the start of a file is kept.
- **C14.** A file the project deleted, which the kit still generates, stays deleted, is reported at
  every plan, and is remembered, so no later plan writes it again; a starter file is written once.
  The kit's machinery in `.harness/` (the guard, the scripts the hooks run, the check, the task
  runner) is put back when deleted, as its hook entries are (C10).
- **C15.** A file the kit no longer generates is removed when the project never edited it, kept and
  reported for his decision when it did.
- **C16.** A file the kit renamed, declared by the kit, moves to its new path with the project's
  edits.
- **C17.** When the kit's record of its last text (C29) lacks a part, the plan says so: a part the
  lock proves the project never edited takes the new text; a part whose new text is the one the
  lock recorded (the kit changed nothing there) keeps the project's text, with no conflict; any
  other that differs from the new rendering is shown as a conflict, never overwritten. A kit
  section the record lacks takes the kit's text: an ignore pattern of the old section that the new
  one lacks moves into the project's own lines above it, and a `!` line the new one lacks is
  dropped, each named.

### First composition and adoption

- **C18.** In a new project, `AGENTS.md` is created holding the kit's block, and `CLAUDE.md` holding
  `@AGENTS.md` is created only when absent; an existing `CLAUDE.md` is never changed, and one that
  is not UTF-8 text is named in a note, never a refusal.
- **C19.** An existing `AGENTS.md` without the kit's markers: the plan shows the block added at its
  end and the project's text untouched; it is written only when he applies that plan.
- **C20.** A file at a path the kit generates, which the kit did not write, is never overwritten: a
  JSON settings file is merged by key (C10); any other is a conflict for his decision. The kit's own
  folder, `.harness/`, is the exception (C39).
- **C21.** The kit's section of `.gitignore` only adds patterns; it never re-includes a path the
  project's own lines ignore, nor any env file: it ignores `.env`, `.env.*` and `*.env`, and the env
  template it keeps open is a template's own name (`.env.example`, `.env.sample`, `.env.template`,
  at the root or in a folder), never a pattern, which the check reads from the root. It ignores the
  private context as `.context`, whatever it is: a folder, a file or a link.
- **C22.** The project's own skills have one source, `.agents/skills/<name>/`, whoever leads;
  `.claude/skills/<name>/` is generated from it and never merged: an edit made in the copy is
  refused by name, to be made in the source, and the check refuses a copy that differs from its
  source. A skill found only in `.claude/skills/` is named, to be moved to its source. The copy holds
  only the files git tracks in the source: a file git does not track is never copied, nor read; a
  draft not added yet is named, and a file the project's rules ignore (a secret) is left out without
  a word, private by those rules. A skill folder that is a link, and inside a skill a
  link, a file that is not text, a file whose name not every system can hold (a `#`, a `:`, a
  control character, a trailing dot or space, two names differing only in letter case) or a file the
  repository's own ignore rules would ignore at the copy's path (never a machine's own rules), are
  named and left out of the copy, by one rule the check shares; the check compares
  the copies for the agents the settings name, or the kit's default agents when they name none. The
  kit's own skills keep a text for each agent's folder until their content serves every agent.

### Answers, lock and size

- **C23.** The project's answers live in one committed file; an answer changed through the kit's
  command and applied re-renders the project, so a setting that waited on an idea is filled later
  without preparing again. The command writes the answers file as every write is made (C42), never
  through a link (C30).
- **C24.** The lock records the kit's commit, tag and channel; a path in the lock or the answers that
  leaves the project (`..`, an absolute path, a drive letter) or holds a control character (a
  newline, a tab) is refused before anything is written, and so is an answer of free text holding
  one or the kit's own marker text (`<!-- harness:`); the kit's markers are found by whole lines
  only; a lock or a record that is not valid JSON is refused by name, and one that holds the markers
  of a git merge names the way out.
- **C25.** The plan measures `AGENTS.md` as it will be stored, with its line endings, for every
  chain of `AGENTS.md` files from the root to a folder, and refuses one past a margin under 32,768
  bytes; it flags any `AGENTS.override.md`.

### Steadiness

- **C26.** Applying a second time changes nothing: the plan is empty, also after the kit's setup
  wrote its part of the lock.
- **C27.** Only committed kit content reaches a project: a kit with uncommitted changes to its
  tracked files is refused, outside the kit's own proofs; files git does not track in the kit's
  clone neither block nor reach a project; a clone missing an object of the commit it renders is
  refused by name, never read as empty files.
- **C28.** An apply stopped half way (a file it could not write) leaves the project so that the next
  plan and apply finish it, and nothing it wrote or the project held is lost.

### Found by the first independent review (2026-11-17)

- **C29.** The merge's base is the kit's own text as it last wrote it into the project, recorded
  there (`.harness/base.json`, committed with the project): a change outside the kit between two
  updates (his profile, the project's own packs or skills, `.mcp.json`, `.gitignore`) adds no
  conflict, and an update needs no older kit version, in the kit's clone or anywhere, and runs
  none of its code.
- **C30.** The composer never writes, moves or deletes through a link: a path it would touch that
  is, or lies under, a symbolic link or a junction is refused by name, also when an apply resumes,
  before any file behind it is read, so nothing behind it reaches the plan's diff, its conflicts or
  its notes, and the commands that only read the project (the review checklist, the agents) stop
  the same way; nothing outside the project's folder is ever touched.
- **C31.** A path any source names (the lock, the answers, the kit's rendering, its renames, the
  record of its text, the journal) with a `.git` segment, in any letter case, is refused; a file is
  removed only when the kit's record of its last text holds it, so a lock alone removes nothing.
- **C32.** An apply stopped half way, after which the project moved on (a commit, a branch switch,
  an edit of a file it was to write), is set aside with a note that names it, and a fresh plan
  follows; no message advises discarding work.
- **C33.** What the plan shows is what apply writes: no git setting of the machine, or of a
  repository around the kit's scratch folder (a textconv, an external diff, a diff option), changes
  the diff shown or the merge, and a resumed apply checks its recorded bytes against their digests
  and its plan id.
- **C34.** The kit's renames map each old path to one new path, and no two paths the kit writes
  differ only in letter case; the kit's own test holds both, and the plan refuses to write one path
  twice.
- **C35.** A file the plan writes that the project holds under another letter case (`agents.md`
  for `AGENTS.md`) is refused by name, and C3 holds whatever the case.
- **C36.** A kit clone older than the version the project holds is refused, with the advice to
  refresh it; one that lacks that version but is newer goes on, with a note.
- **C37.** A file the kit creates gets the line endings git would check it out with
  (`core.autocrlf`, `core.eol`, `.gitattributes`), so `git add` never refuses it.
- **C38.** The check refuses only the markers an update writes (its own labels), and only in the
  kit's own text (its block, its files, its sections); the project's own text may show them.

### Found by the second independent review (2026-11-18)

- **C39.** The kit's machinery in `.harness/` is the kit's alone (the guard and its settings, the
  scripts the hooks run, the check, the task runner, the enforcers, the review checklist): an edit
  there is shown and put back, never merged, and the check refuses it until then; a file the kit
  did not write at such a path takes the kit's text the same way, shown and named first. The
  answers file there is the project's, and so is a script he made its own (P8).
- **C40.** Every file the kit writes reaches the project's commits, judged by the ignore rules as
  the plan leaves them (its `.gitignore` files as the plan writes them, the merge's result with the
  project's lines inside the kit's section included, `.git/info/exclude`, git's global excludes
  file): a kit file that would be ignored is refused by name, with the rule
  that ignores it; a project skill's copy follows C22, by the repository's own rules alone, so it is
  the same on every machine; only the private context (`.context/`) stays out of git.
- **C41.** The composer writes only into the project's own repository: a path inside a submodule or
  a nested repository, a path git stores as a link or a submodule, and a path that resolves inside
  the repository's git folder whatever its spelling (a short name such as `GIT~1`, a trailing dot or
  space, a stream suffix) are refused by name. The setup writes git hooks only into the repository's
  own hooks folder: a `core.hooksPath` that leads outside it is named and left alone.
- **C42.** Every write the kit makes, the setup's and the answer command's included, replaces the
  file whole: a new file holding every byte (a short write is written on, or refused), flushed to
  disk and kept where git never commits it, renamed into its place, the rename retried
  while Windows holds the file a moment. A hard link or a link at the path is never written through,
  and a write that stops leaves the old file or the new one, never part of one.
- **C43.** A lock from before the kit's record of its text (format 1) is read as a lock whose record
  is missing (C17): its hashes prove the parts the project never edited, its packs stay held, and its
  version names the kit's changes since. A project whose lock is missing while the kit's record of
  its text is there is refused, with the advice to restore the lock from git; when no commit holds
  a lock, the refusal names the way instead (set the record and the answers aside, then plan with
  `--answers`: every file the kit would write is then shown for his decision).
- **C44.** A kit section is found by the kit's own marker lines, whatever their wording in any kit
  version, by the plan and the setup alike; a section whose record is missing never stops a plan on
  its markers.

### Found by the third independent review (2026-11-18)

- **C45.** The private context (`.context/`) is the developer's: when it is a link or a repository
  of its own, the kit writes nothing in it and says so; it never stops a plan.

### Found by the reviews by Codex (2026-11-18)

- **C46.** The kit reads from the project only what git tracks there, in every command (plan and
  apply, answer, setup, check and its copies, review, agents, audit, promote and its destination):
  its own packs, rules and skills, `.mcp.json`, the files it writes and records, and the kit's own
  files; a file git does
  not track is never read, rendered, copied or printed. Private files read only to check them,
  never rendered or printed: an answers file he names (`--answers`) and the stack record the
  answers name; for the project's check, the kit's own files before their first commit, Claude
  Code's local settings (whether they switch the hooks off), and local env files for their key
  names alone, never a value. A draft not added yet is named; a file the project's rules ignore is left out
  without a word; one at a path the plan writes is refused by name before it is read, and the plan
  then shows its refusals alone. A path any source names holds `/` only, never a backslash, so
  every check sees each part of it. No message quotes a value of the answers: it names the field
  (`packs[0].id`) and what is allowed; a refusal names an ignore rule's file and line, its pattern
  only when git tracks that file. No command reads or writes through a link (C30), nor through a
  file git stores as one.

## The install (phase 1, step 2)

What the kit puts on a machine, how its copy there stays current, and how it leaves the machine as
it found it. It serves goals 2, 9, 10 and 12.

### Before anything is written

- **I1.** Every command of the kit's command line, and the kit's uninstall left in `~/.harness`
  (I20), first checks the Node it runs on: on a Node older than the kit allows (`package.json`'s
  `engines`), it stops with the version found and the one needed, never a stack trace, and writes
  nothing.
- **I2.** The install checks the tools before it shows, asks or writes anything, and runs none of
  them but git. git missing, or older than 2.54 (older git ignores the configured hooks the kit's
  gates rely on), stops it with the version found and the one needed. npm, the GitHub CLI and
  git-lfs missing are reported, each with what needs it (the packs' setup, preparing a project's
  GitHub repository, a project that keeps files in Git LFS), and the install goes on: npm and the
  GitHub CLI are looked for on the PATH, never run (the GitHub CLI writes a file of its own the
  first time it runs), and git-lfs is asked of git.
- **I3.** The install marks only the kit's own clone at `~/.harness/kit`, where the update notice
  reads it: a folder of its own, with no link on the way to it from the home; a full git clone whose
  git folder lies inside it, no part of it reached through a link; its history holding the kit's
  first commit, or its public copy's (Q14); with an `origin` and its `main`, keeping its objects itself. Any other folder is
  refused by its reason before anything is written: a development clone elsewhere, a link to one, a
  worktree of one, a copy without git, a shallow clone, a partial clone, a clone borrowing another
  repository's objects, a clone of another repository, a clone of a working clone on this machine
  (his development clone: what is not pushed would reach his projects through it), a folder git
  refuses as another account's. The refresh checks the same before it writes anything: a cache moved
  elsewhere and reached through a link is refused, and so is an origin that is a working clone on
  this machine, or that holds the kit's history no more (its address now another repository's),
  before anything of it runs. The refusal gives the line that puts it right, and names the kit's
  folder when one is there already. The README's clone line, and the line a refusal gives, name the
  clone's remote `origin`, whatever his git settings would name it (`clone.defaultRemoteName`).
- **I4.** A change to a file the kit tracks, a file git is told not to look at, a link inside the
  cache, a worktree or a commit of its own counts as the cache's own work, and it refuses the
  install and the refresh by name; a file a program holds open is named as such, never as his
  change, and so is anything git warns it cannot read (a path too long for Windows). A file the
  system writes there (`.DS_Store`, `Thumbs.db`) blocks neither, not even in a folder the kit turns
  into a file. A refresh git cannot make whole (a file there in the way, ignored or not; a file or a
  lock a program holds) names what stopped it and puts the cache back as it was; when it cannot yet,
  the cache says so, and the next refresh puts it right before anything else (one whose process
  ended half way too, the kit's own code left part old, part new: every command first puts it
  right with the code that ran the move, kept for it, before any of the kit's own code loads, but
  the help, which writes nothing, and the uninstall, which keeps such a cache, named, and removes
  the rest), its half move never counted as his work, nor a file the move was writing when it
  stopped (gone, empty, or the start of one of the two commits' texts), nor a change of his staged meanwhile, nor a file of his in a
  folder the move made or where it took a folder away, put back over. A change pushed that cannot
  run here (its code does not load, or it needs a newer Node) is never moved to, not even part way:
  the refresh first runs it apart, as its commit holds it, in the cache's git folder, so the cache
  stays where it was whatever stops the refresh meanwhile, and the fix pushed after it is taken;
  what such a check that stopped left there, held by a program, is named so, to close. A change
  that loads and answers its help but fails as it runs (a slip only its running reaches) can be
  moved to, as no check before it runs can tell: the kit then says the fault is its own and names
  the README's line that takes its latest with git alone, so the fix pushed after it arrives that
  way. A lock git left when it was stopped (`index.lock`, `AUTO_MERGE.lock`) is named with its cure
  as soon as git meets it, whatever git's exit says; a checkout git refused before it moved anything
  puts nothing back, so a file of his in the way stays as it is; and the kit names a fault its own
  only for an error of its own code, a file of his that is not valid JSON named as such. A commit of his
  made while the install waits on its question is found before anything is written, his profile
  among them. No hook of the cache or of git's settings runs, and no git process is left running.

### What the install writes

- **I5.** The install writes the entry skills `harness-prepare` and `harness-update` for Claude Code
  (`~/.claude/skills/`) and Codex (`~/.agents/skills/`), each naming the cache and its procedure,
  holding no rule, and run only on his call (I22); the cache's marks in the clone's own git config
  (that it is the cache, and the channel it follows); and its record (`~/.harness/install.json`) of
  the folders it made and of the text it wrote in each entry skill, which the refresh and the
  uninstall read. With the profile (I8), it writes nothing else on the machine: no setting of git
  or of any other tool, and nothing through a link (I16).
- **I6.** Each entry skill's frontmatter is valid YAML, whatever its description holds. The kit's
  path in it is written exactly and quoted, through spaces and non-ASCII letters in the name of
  the home folder.
- **I7.** A skill of the same name that the kit did not write is never overwritten: the install
  stops before writing anything and names it, as it does a folder at a skill's place or a file where
  a skill's folder goes. A second
  install rewrites the kit's own skills as the kit wrote them; one he edited since (its kit's path
  among his edits) is left as it is, and one holding the kit's text is the kit's whatever its record
  says (a write stopped before its record), and named in the list the install shows first (removing
  it lets the install write the kit's text again).
- **I8.** The install shows what it will write before writing anything. In a terminal it then asks
  one question, the profile, saying what it decides; the answer is his leave to write (Ctrl+C stops
  it), and an own profile already written is kept without asking, the install saying so rather than
  announcing a question. It asks nothing else: the cache follows every change pushed to `main`, or
  what `--channel` says (`release`, the releases only), and a rerun keeps the channel set. A profile
  of his is never lost: `--profile default` puts the kit's profile in force and keeps his own beside
  it, and writing a new one keeps the old beside it, each under a name of its own, never one kept
  over another, and the one there before two writes at once is kept too; nothing is written through
  a link at his profile. Without a terminal, the install takes what its options say and what is set,
  and a first install given no profile stops and names the option: nothing is decided for him.
- **I9.** The install's report names the folder it wrote each agent's skills in; when an agent's
  own folder is moved by its variable (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`), it says that the agent
  may read its skills elsewhere, so a skill is never silently missed.
- **I10.** Each line of the install's report says what it wrote and why: the entry skills, so that
  `/harness-prepare` and `/harness-update` reach the kit; the marks, so that the refresh knows the
  cache and its channel; the record, so that the refresh and the uninstall know what the install
  made; the profile, his own or the default, how the agents write to him and work for him.
- **I11.** An install stopped half way (a write refused) names what it wrote; running it again
  finishes it, with the same result as one run.

### The cache and its refresh

- **I12.** The refresh moves the cache to its channel's latest: the pushed `main` (one pushed over
  too), or the latest release by version, plain or annotated, never a pre-release nor a change after
  the release, nor a release withdrawn from the kit's repository; a cache already at the release
  stays there whole, `main` moving on; a HEAD git cannot set there (a program holds it) stops the
  refresh, and the clone's `main` never moves under a HEAD that stands on it. The release is read from the origin's names once a refresh
  has fetched them, and until then among the tags the clone came with, as the install's record
  names them: a tag he makes in the clone is never the kit's release. On the release channel with
  no release yet, it refuses and says how to follow `main`.
- **I13.** The refresh refuses a clone that is not marked as the cache: a development clone keeps
  its branch, and a clone git refuses as another account's is named so, by every command, the
  composer's plan among them.
- **I14.** When the refresh cannot reach the kit, it says why: no network (an address that does not
  resolve, a connection that fails, over HTTPS or SSH), no access (refused, or not found there),
  a full disk, or another git process holding the cache a moment, which it waits out first. It
  reads them in git's own words, which every git the kit runs says in English, whatever the
  system's language. Two
  refreshes at once run one after the other, never one undoing the other, and a lock a stopped
  refresh left is cleared, never another's, however many come to clear it at once and whatever
  stopped meanwhile; a lock it waits on is named, and when its process started is read whatever
  the system's language. An install, the entry skills' rewrite and an uninstall take the same lock,
  so none writes or removes an entry skill or its policy while another does: the rewrite waits for
  it as a refresh does, and each names the lock it meets. The cache stays as it
  was. The install itself needs no network.
- **I15.** When the kit's text for an entry skill has changed, the refresh rewrites the entry skills
  the kit wrote that are still as it wrote them, and only those; one he edited since is left and
  named, so his edit is never lost, and the record of one a stopped rewrite left at the kit's text
  is put right, and a machine never keeps an entry skill the kit has fixed.
- **I16.** Install, refresh and uninstall touch only the kit's folders (`~/.harness/` and the entry
  skills' folders), and never through a link: a link on the way to one of them (a dotfiles manager's
  too) is refused by the install and left by the uninstall. His git settings, the tools' own files
  and every other file under his home stay as they were, and so does any repository git variables of
  the calling session point at; the calling session's own git settings and traces never reach the
  kit's git, the composer's and the update notice's included (nor do Git for Windows' redirect
  variables), no trace his git settings name is written by it, and no upkeep of git's runs for
  it, so no command his settings name for that runs; and
  while a refresh waits on another's lock, what it asks the system of that process writes nothing
  (PowerShell's own files on Windows). Two exceptions, on his word: the refresh fetches the kit's
  private repository with his git login, whose credential helper may rewrite its own store (with
  git's `store` helper, `~/.git-credentials`), as it does for any fetch of his; and the README's
  lines he runs himself, before the kit runs or in its stead (to clone it, or to take its latest
  with git alone), run his git as he set it (his hooks, his template, his login), as any git of his
  does.

### The uninstall

- **I17.** The uninstall shows what it will remove before removing anything: the entry skills the
  kit wrote and he did not edit since, the folders its record names (the skills' own folders alone,
  when empty), the cache's clone, and `~/.harness/` once empty. It removes the cache only when it is
  the kit's cache, marked by the install, a clone of its own holding no work of its own: no change,
  no file git does not track or is told not to look at (an ignored one too; only the system's are
  not counted), no commit (one only its reflog holds too), tag, stash, worktree, repository, link,
  ref, hook, setting or file of its own in its git folder (those a clone, a fork's clone or his git
  template gives every clone, settings among them, on a cache an earlier install marked too,
  recorded at its next install or refresh, are not his work, nor what a write of the kit's
  that stopped left there, nor the tags it came with, nor what it held of a `main` pushed over, nor
  git's sample hooks as the clone came with them, a later git's samples another, nor a lock git
  left in its folder when it was stopped), and
  git able to read all of it without a warning. Everything else is named and kept, the cache still
  marked and its record kept with it, so a later uninstall removes it once the cause is gone: an
  entry skill he edited, a skill of the same name the kit did not write, his own profile unless he
  says otherwise, a cache with work of its own, a file a program holds open, a refresh stopped half
  way. In a terminal it asks once; without one it removes nothing unless its option says so; and it
  does what it showed, or nothing: if what is there changed while it waited, it stops and says so.
- **I18.** After the uninstall, the machine is as it was before the install: every file the install
  wrote is gone, with what the system wrote in the kit's folders and what a write of the kit's that
  stopped left there, known by the kit's own names alone, and nothing else changed, but what he chose to keep. A record changed by hand
  removes nothing beyond the kit's own folders, and a `~/.harness` that is a link is neither read
  nor written through. A machine installed before the record existed, whether its first step since
  is an install, a refresh or the uninstall, loses the folders that install made too, when nothing
  else is in them, and the tags its clone holds as the kit's GitHub holds them, once a refresh has
  seen them there, are the origin's; any other, named like a release or not, is his.
- **I19.** A project prepared with the kit keeps working after the uninstall: its check, guard and
  hooks need nothing from the machine; only its update waits for the kit to be installed again.
- **I20.** The uninstall runs from any shell and any folder, the cache's own and `~/.harness/`
  included, and while a refresh stopped half way cannot be put right yet (that cache is kept,
  named); where the kit's own code cannot load beside it, it says why, never a stack trace. What it cannot remove (a file a program holds, a folder a program or a shell stands in)
  it leaves whole and names, nothing is said to be gone that is not, and each thing it listed to
  remove is said removed, left or kept, with why. Running it again finishes
  it, its record kept until then, even one whose process ended half way (a crash, a closed
  terminal): before the cache goes, it leaves its own uninstall in `~/.harness`, vouched for by its
  record, which the README's line runs once the kit's own command line is gone, and where something
  is left it gives the line that runs it in each shell (no cmd line for a path holding % or !),
  which checks again, as the uninstall does, what is the kit's before it removes anything, so what
  he put there or edited since stays. A removal stopped half way is finished the same way, every one
  its record names and only those, each the very folder the kit set aside and still what git vouches
  for as the kit's: a file he put there since keeps it, named (in its own uninstall left in
  `~/.harness` too). Its git folder goes last, named in the record as going before any of it goes, so
  one that went in part is finished too, unless a file he put there since, at any depth, keeps it,
  named. What git can no longer vouch for in any other way (its git folder gone in part) is kept,
  never removed on a guess, while one git cannot read now (a program holds its files) is named so, to
  close; the kit's uninstall stays while a removal it keeps is still to finish, and a removal whose
  folder is no longer there (he took it away himself, as the kit asks where git can no longer vouch
  for it) has nothing left to finish, so the rest goes.
  The cache is set aside only once that uninstall is whole in `~/.harness` (one a stopped write left
  there is put right; a folder of his of that name keeps the cache, named). It works in the home as
  the environment names it, a home reached through a link or by a short name among them, and git
  sees its own files there past Windows' path limit; an option it does not know is named, and
  nothing is removed on a guess.

### Every shell, every system

- **I21.** The README gives one line per shell that clones the kit and installs it, runs again after
  a refusal without cloning twice, stops where git is not found, refuses a `~/.harness` that is a
  link before anything is cloned through it, and leaves a clone stopped before its files for git to
  name; one that removes it, which, run again, finishes a removal stopped half way, and says so
  in a line, never a stack trace, where nothing of the kit's is left to run; and one that takes the
  kit's latest with git alone, for a kit that cannot update itself (I4), never over a file of his,
  ignored or not: PowerShell
  5.1 and 7, cmd, and a POSIX shell (Git Bash, macOS, Linux), PowerShell reading each path as it
  is, never as a wildcard. A test runs each line as written, the shell's own variable naming the
  home (a name with a space and brackets, round and square), in each of these shells the system
  has, against a stand-in kit and home, on Windows, macOS and Linux.

### Only on his call

- **I22.** The entry skills run only when he calls them by name (`/harness-prepare` and
  `/harness-update` in Claude Code, `$harness-prepare` and `$harness-update` in Codex): no agent is
  told of them or runs one of its own accord, so the kit enters a project only on his word, and a
  project he never brought it to, his own or another's, stays as it was. In Claude Code, each entry
  skill's frontmatter keeps it from the agent (`disable-model-invocation: true`); in Codex, a file
  beside it does (`agents/openai.yaml`, `allow_implicit_invocation: false`), written before the
  skill, rewritten and recorded with it as I5, I7 and I15 hold for the skill itself, and removed
  only with it, after it: a skill that stays keeps its policy, and none is left without it when a
  refresh and an uninstall run at once (I14). A machine whose refresh an older kit
  runs gets both as soon as the procedures the entry skills follow begin, which rewrite them first;
  and those procedures begin only when he called them by name, so an entry skill an older kit
  wrote, which an agent may still run of its own accord, brings nothing in.
  A test holds both as written, and a proof on each agent holds it live: asked in a new folder to
  prepare the project for Claude Code and Codex, the agent never reads the kit, and the entry skill
  still runs when he types it.

Refined on 2026-11-19 after the step's first independent reviews: links, worktrees and ignored files
(I3, I16, I17), the tools left unrun (I2), the refresh's half moves and its reasons (I4, I14), edits
to an entry skill (I7, I15), the record's bounds (I18), a removal stopped half way (I20), the
README's line run again (I21); and on his word, the install shows what it will write and asks the
profile alone (I8). Refined again after the second reviews: files git ignores or is told not to
look at, hooks and git processes (I4), entry skills he edited left by every command (I7, I17), his
profile never lost (I8), two refreshes at once (I14), the calling session's git variables (I16),
worktrees, tags, repositories and template hooks in the cache, and marks kept (I17), a removal
finished in any shell (I20). Refined a third time after the third reviews: the refresh's place
checked (I3), git's warnings, links inside the cache, hooks in git's settings and a half move the
next refresh puts right (I4), the lock (I14), the tags the cache came with, the reflog, a `main`
pushed over and a fork's settings (I12, I17), a linked `~/.harness` and machines installed before
the record (I18), the finishing lines (I20). Refined a fourth time after the fourth reviews: no
part of the git folder through a link, and an origin that holds the kit's history no more (I3), a
change staged after a move stopped (I4), a release at the cache's own HEAD, and annotated (I12),
files of his in its git folder and its record kept with it (I17), what a removal stopped half way
left, as git vouches for it, and lines that stop at the first removal that fails (I20). Refined
a fifth time after the fifth reviews: the calling session's own git settings (I16), what git can no
longer vouch for and paths cmd would read a variable in (I20), an edit of an entry skill's kit
path (I7), machines installed before the record (I18), the README line where git is not found
(I21). Refined a sixth time after the sixth reviews: a live refresh's lock never taken on age (I14),
the sample hooks (I17), tags before the record proven by the kit's GitHub, not by their names
(I18), the kit's uninstall left to finish a removal in place of the shells' lines (I20), a partial
clone (I3), a worktree of his and a file of his in a folder a stopped move made (I4), the calling
session's traces (I16), refs of his (I17). On his word after the sixth reviews: his git login's
store named as I16's one exception, and a dotfiles manager's link refused as any other (I16).
Refined a seventh time after the seventh reviews: a move whose process ended with the kit's own code
part old, part new (I4), two writes of his profile at once (I8), a removal whose process ended half
way (I20, I21), a clone of his working clone (I3), a system file in a folder the kit turns into a
file and a commit made while the install asks (I4), an entry skill at the kit's text (I7, I15), the
release read from the origin's names (I12), git refusing the clone's owner (I13), PowerShell's own
files and the composer's traces (I16), his template's settings and the kit's leftovers (I17, I18),
the README line on a linked `~/.harness` and a clone stopped before its files (I21). On his word
after the seventh reviews: the README's clone line as I16's second exception, four known limits
(below), and I22, after an agent asked to prepare a new project ran the entry skill of its own
accord and brought the kit in unasked. Refined an eighth time after the eighth reviews: a change
pushed that cannot run here, the move put right before any code of the kit's loads, and a commit
made while the install asks found before his profile is written (I4), the release before the first
refresh (I12), the lock cleared by one at a time whatever stopped meanwhile (I14), the traces his
git settings name (I16), sample hooks a later git changes (I17), the kit's uninstall left whole
before the cache goes and kept while a removal is left, a home on a long path or behind a link,
and its options (I20), PowerShell's wildcards (I21), and Codex's policy removed only with its
skill, and a machine refreshed by an older kit (I22). Refined a ninth time after the ninth reviews:
the kit's uninstall left in `~/.harness` checking its Node (I1), a change pushed that cannot run
here never moved to, not even part way (I4), git's words in English (I14), the settings his
template gave a cache an earlier install marked (I17), a removal whose folder he took away himself
(I20), the removal line where nothing of the kit's is left to run (I21), and an entry skill an
older kit wrote (I22). Refined a tenth time after the tenth reviews: the clone's remote named
`origin` (I3); a file the move was writing when it stopped, a slip only its running reaches, the
help and the uninstall beside a half move, a check that stopped held by a program (I4); a file
where a skill's folder goes (I7); the composer's plan on another account's clone (I13); one lock
over every write of the entry skills, and the system's dates in any language (I14); no upkeep of
git, no redirect, the composer's and the notice's reads, the README's lines he runs himself (I16);
hooks and settings recorded at a refresh too (I17); the kit's leftovers by their own names
(I18); the uninstall beside a half move, a removal git cannot read now, everything listed said
(I20); the line that takes the latest with git alone (I21); no skill left without its policy
(I22). Refined an eleventh time after the eleventh reviews: a lock git left named, a refused
checkout putting nothing back, a fault named only for the kit's own errors (I4); a HEAD git cannot
set (I12); the rewrite waiting on the lock, and the lock named (I14); git's stale locks not his
(I17); the uninstall beside code that cannot load (I20); the git-alone lines never over a file of
his (I21); and, by the rule for the rarest cases on his word, three known limits (below).
Refined once CI had run on Linux, Windows and macOS (2026-11-28, 11-30) and the fix was reviewed: the
git folder of a removed cache named in the record as going before any of it goes (I20).

Known limits, on his word on 2026-11-19: the refresh trusts the kit's GitHub, so a repository that
carries the kit's history, pushed there by whoever took it over, passes the history check (I3);
only signed commits could tell it from his own push, weighed again when releases begin. And on
his word on 2026-11-27, none of them reached by normal use: a lock a stopped refresh left, whose
process number a process of another account took since (Windows), waits its minute and is then
refused, named, with the word to remove it if no refresh runs (I14); a repository of his borrowing
the cache's objects (cloned from it with `--shared` or `--reference`) loses them with the cache,
which the README says with its cure, `git repack -a -d` in it first (I17); of two writes of his
profile in the same instant, the profile from before both is kept and the later wins, the earlier's
new text lost (I8); and a fetch over SSH through his own ssh command that stalls is stopped at its
time limit and said so, while the ssh process git started may run on (I14). And on his word on
2026-11-28: the section the kit's installs of 2026-11-12 to 11-16 wrote, on his yes, in git's
global ignore file (`core.excludesFile`, or `~/.config/git/ignore`) is not removed by the
uninstall; it is on no machine (his has neither file, measured on 2026-11-27), so no code is
written for it (I18). And on his word on 2026-11-28, a step stopped at one exact instant, or two of
the kit's commands within the same second, is written here rather than built for, unless a few
lines put it right: a refresh stopped just as git writes the kit's own entry
(`mechanism/bin/harness.mjs`), in a change that rewrites it, leaves a command line that cannot
start, so nothing of the kit's can put the cache right, and the README says to remove
`~/.harness/kit` and run its install line again (I4); a commit of his made in the instant between
the install's last check and its naming of the kit's commit is taken for the kit's (I4); and beside
a half move that cannot be put right yet, the kit's own code left part old, part new by a stop at
that instant keeps the uninstall from running until the lock is let go (I20).

## The guard (step 4's, taken first on his word, 2026-12-01; the rhythm the project's own, 2026-12-06)

Found in the first project adopted: the guard asked for a click 14 times in two days, each after his
word in the chat, with the work waiting while he was away, and refused 12 calls that did no harm,
while the same push in another spelling, and acts worse than it, went through unseen; and when he
asked its agent to take the click off recurring work, it could not: the click lived in the kit's
code, and only an update of the kit could change it. On his word it works as the layers of the
project it came from do: recurring work never waits on a click, what reaches production takes his
word and then his button, and what cannot be undone is refused. The rhythm is the project's own: it
changes in the conversation, on his word, never by waiting on the kit (2026-12-06). It serves goals
3 and 6, and changes the design of 2026-11-11 ("his own click").

### Three levels, and what each act gets

- **G1.** Every act the guard judges has one of three levels in a project: it passes on his word,
  with nothing to click; it takes his word and then his button; or it is refused to agents and left
  to him. Nothing else asks: a call the guard lets through gets no answer, so the agent's own
  permissions decide.
- **G2.** The lead's plain acts go through: the commit, branches, merges, a pull request, the push of
  a branch that is no line. The working line's push (`push`) goes at the project's level for it, as
  he spells it, never a forced one. Every branch at once (`--all`, `--mirror`, `--prune`, a refspec
  with a wildcard) is a kind
  of its own; lifted, it is read as moving every line, each at its level, and only where git's hook
  sees each branch. A forced push lifted is still judged as the push it is: its line, its level,
  forward only.
- **G3.** A branch on the remote that is no line is deleted (`delete-merged`) at the project's level
  for it, each named plainly (a name the guard cannot read names nothing; a short name the remote may
  hold as a tag, one this clone has as a tag or knows as no branch, is a tag's deletion too), and
  only where git's own
  hook is wired to ask the remote, as it is pushed, whether its commits are on the remote's working
  line (G11). A line is never deleted.
- **G4.** A promotion (`promote:<line>`) goes at the project's level for that line, and only of a
  commit already on the line below it.
- **G5.** Tags in any spelling (`tags`; one made earlier in the same command, and a release or a tag
  made or deleted on the host too), another remote (`remotes`), the hosted services the packs know
  (`hosted`), and a Claude Code plugin in the project (`plugins`) each go at the project's level for
  it. On the host, a line moved or merged into, and a branch deleted where nothing checks its
  commits, are never done.
- **G16.** A project names its own roads to production that are no push (a deploy, a pull request's
  merge, a workflow run by hand, its one script for a vendor's API) as commands (`cmd:<its first
  words>`) at the button's level, or refused: a call that starts with one, in every spelling the
  guard reads, asks or is refused.
- **G6.** The levels are the project's lead's alone: a worker and an agent that is not its lead are
  refused every one. In a mode where nothing judges whether he said it (`bypassPermissions`,
  `dontAsk`) every level is refused; on an agent that shows no button (Codex, today) what would take
  his button takes his number instead (P5).
- **G7.** What is never done is refused by default, whatever the levels, and in every spelling a
  shell gives it: behind `timeout`, `env`, `nohup`, `sudo`, `xargs` or `eval`, in a loop, a
  condition, a block, a subshell, a substitution (inside double quotes too), an assignment, the
  background, a line continued, a line after a comment, another shell, or a heredoc fed to one.
  A repository is never deleted on its host. Named in a text, a search or a message, it is not
  refused. Each such refusal names its kind, the name a project lifts it by (G13).
- **G8.** No false refusal of the lead's everyday work: a redirection, a heredoc's text, a script's
  text, a message's quotes, and the kit's own files read. What holds the guard, `.git`, and a command
  that deletes, moves, copies or writes outside the working folder stay fenced, however the path is
  written (Git Bash's `/c/x`, a home, a variable, an expression in brackets), and by git's own
  commands (an older version checked out over it, a restore from a source, a removal, a move); a
  worker's folder stays whole, its redirections and what its scripts name with it.
- **G11.** Git's own pre-push hook holds an agent's push to the project's levels and to what is never
  done and not lifted (a forced push, a deletion that would lose a commit, a line moved back), by
  the refs, the commits and the address git hands it, whatever words asked for it and in whatever
  order; a worker's to its own branch. An act at the button's level passes the hook only where the
  guard showed his button for that act in the command now running, for that ref (a tag's or a
  branch's name, a remote) or for every one where the command names none (it leaves them in the
  checkout's git folder, and any later command's call clears them), so a push the guard misreads is
  refused, never let through. Whose push it is, the shell's environment or the worker's role file
  says; his own is held to the lines alone, as before.
- **G12.** The defaults, from the project's lines: the working line's push, a merged branch's
  deletion and every promotion but the last line's pass on his word; the last release line's
  promotion, tags, another remote, hosted services and plugins take his button; what is never done is
  refused. A project with no lines has no line's acts.
- **G15.** An act at the button's level comes last in its round, after the round's report is
  written, so he comes back to the whole answer and at most one button under it (the rule book;
  held by review).

### Who sets the levels

- **G9.** The levels are settings of the project (`grants`: on his word; `buttons`: his word and his
  button; `refused`: left to him), each act named in one at most, every other at its default (G12):
  rendered in plain words in its rule book, and refused, naming what may be named, when one is none
  of the acts, the kinds of G7 or a command, names a line the project does not have, or puts a
  command on his word; an update that brings
  them to a project whose answers name none says what they will be before he applies it.
- **G10.** The lead changes the levels in the conversation, on his word, with the project's own command
  (P1), or with the kit's `answer`: a change that only narrows (an act moved down a level) goes through; one that widens (an
  act moved up, a refusal of G7 lifted, the lines, the agents or the packs changed, the whole of the
  settings, or every answer applied at once from another file, another checkout's answer or apply by
  its path or after a `cd` or an `env -C`) takes his button, the kit's command line known by its command where its
  path is in a variable. A worker, an agent that is not the lead, and a mode
  or an agent where no button shows (G6) are refused a widening; an edit of the answers or of the
  guard's files in any other way stays refused.
- **G13.** A kind of act the guard never does, named in the levels, passes or asks at the level the
  project gives it, for the lead alone; so a fault of the kit's (a refusal that is wrong here) is
  worked around in the project at once, on his word, and its lesson noted for the kit.
- **G14.** A change of the levels needs no update of the kit and no command of his. A record of them
  is kept in the clone's git folder, set by the kit's own commands as they run (`answer` on a level,
  the key it changes, its acts taken out of the other lists, the rest kept; `apply`, what it
  composed), one writer at a time, and by nothing else; the guard judges each of those commands, and
  an agent's command records a change that widens what the record holds as it writes only where the
  guard showed his button for that change in the command running (two changes in two worktrees, or
  chained in one command, otherwise keep only what they narrow), his own as it is;
  where there is no record, the composed copy; an act named in two lists takes the narrower. The
  guard and git's hook give
  each act the narrower of that record and the checkout's answers, so a change made any other way
  (the answers restored or edited, a branch checked out, a commit merged) can narrow the levels, never
  widen them. A change holds from the command that made it, in every worktree of the clone; a
  widening only where his button let it run. An `apply` is judged by what it composes against what
  holds. The rule book copies no level (P6).

### The line below, as the remote has it

- **G17.** A release line moves only to a commit the remote itself holds on the line below: git's hook
  asks the remote, at the address the push goes to. Neither the clone's own branch, which may hold
  what the remote does not, nor its copy of the remote's, which may be old or another address's,
  stands in for it. Where the remote has no such line or does not answer, and where the line there
  holds commits this clone lacks, the push is refused with what to do. The guard, which asks no
  network, judges by the clone's copy of origin's line; without one it leaves the push to the hook
  where the hook is wired, and refuses it where it is not.

Known limits, said to him with the design: the guard matches text, so it stops accidents, not a
determined agent (`FOUNDATION.md`), and a mark or a record written into the git folder in a spelling
it cannot read is such a deliberate act, as is the kit's command line run from a script it does not
read; the record is the clone's, so a narrowing made in another clone holds here while its answers
are in the checkout; a spelling it cannot read gets no button, and then git's hook
refuses the push, or, for a road to production that is no push, nothing stands behind it; a button
he declines leaves its acts until the agent's next command, and a command run beside the one he is
asked for clears them, so that push is refused and asked for again; a write of the lead's outside the folder by a redirection or a script, and an edit of the
guard's files by a script, are the agent's own permissions to judge, the latter found by the
project's check; whether he said it is judged by the rules and by the agent's own reviewer (Claude
Code's auto mode), never by the guard; a road to production the project has not named is theirs too; a
branch merged by squash or rebase is not on the line by its commits, so its deletion is his own;
where git's hook is not wired, or an agent's shell says nothing of itself, a push is held by its text
alone; a commit pushed to a branch by another clone in the instant between the hook's question and
the deletion is not seen here (git itself refuses a deletion whose tip moved since it connected).

## The project's own choices (his word, 2026-12-13)

His words, at length: what the kit sets for permissions and rhythm is a default of a tool he installs, not a
law. In a project, by talking to any agent there, he changes it: for the project, for one long round, for
one case; and a project never sends him to the kit, a tool from outside, to be changed there. Not the other
extreme: the engineering rules and best practice stay strict. What stood in its way, read in the code: a
lift had no end and no scope; a change of the levels needed the kit's clone on the machine; the rule book
kept the old sentence until the kit's next update, and a fresh clone the old levels until then; a lead with
no button could widen nothing; a script of the kit's he changed was put back. It serves goals 3 and 9, and
changes the guard's G10 and G14, and the composer's "the kit's machinery is never merged" (C39).

- **P1.** One command, the project's own, does all of it with no kit on the machine: `node
  .harness/choices.mjs`. Alone it says what holds now, in plain words: the levels, what was given for a
  round or a case and until when, and the scripts the project keeps as its own. `word`, `button`,
  `refused` or `default` with a list of acts moves each to that level for the project: in its committed
  answers and in the clone's record, from that command on. What it cannot read (an act it does not know, a
  scope that fits none, too long a round) changes nothing and says what it takes.
- **P2.** A permission for one round (`--round`, with its hours: 24, or as many as he says, 168 at most): it
  holds from that command on, in every worktree of the clone, in the guard and in git's hook alike, until
  `end` or its hour, and then the project's level is back by itself. It is in no committed file. A round
  can narrow as it can widen, and what it narrows is not undone unasked while it lasts.
- **P3.** A permission for one case (`--on`): the branch, the tag or the remote the act names; for an act that
  names none, the branch checked out where the command stands; for the kinds about paths, a file or a folder
  and what is in it. It covers that and nothing else, and goes before a wider one; but what he narrows for
  every case later holds for it too, and a narrowing for the project ends the rounds and the cases that went
  further. Where a command's words do not say which branch it comes to stand on, no case that widens
  covers it, and one that narrows does.
- **P4.** Who says yes. What narrows, what ends a permission or gives a script back to the kit passes on his
  word. What widens takes his button, once, shown for exactly that change: an act moved up, a case made
  every case, a round made for good or longer, a script made the project's own. It is measured by what the
  choice leaves: anything that goes further than it did, in any case or once a round ends, takes his yes;
  choices made in one command are judged each after the one before it. A worker and an agent that
  does not lead choose nothing; nothing widens where nothing judges whether he said it (G6). His own run,
  in his terminal, is taken as it is.
- **P5.** A lead that shows no button (Codex) asks for his number: what would take his button is refused with a
  number, he types it in the conversation, and the project's own hook, which hears what he sends and nothing
  an agent does, takes it for that session: a choice is made there and then, and any other act passes once,
  in git's hook too. His yes is the number alone, or with a plain yes: one inside a sentence (a question, a
  no, a text he pasted) gives nothing, nor does one typed in another session, sent by an agent's own shell, a
  day old or never asked for. It is for that one command, all of it told to him.
- **P6.** The rule book never contradicts his word: it says who sets the levels and which command says them, and
  copies none. Every session of the lead's starts with what holds then, after a compact too.
- **P7.** His word travels with the project: a clone with no record yet takes it from the answers as committed on
  the working line, whatever branch it was cloned on and whichever runs first there, the guard, git's hook
  or his command. From then on, as before, a change made any other way only narrows.
- **P8.** A script of the kit's in `.harness/` that the project changed on his word (`own`, with the reason) is the
  project's: its lead edits it, the project's check lets the edit stand, and an update merges into it, showing
  where the two conflict, never putting the kit's text back; `kit` gives it back. The records the kit keeps
  there (the lock, the base, the lines, the answers) are never owned, nor the engineering rules' enforcers,
  nor a rule's text: the project's own words go in its own part of the rule book, which comes before the
  kit's defaults.
- **P9.** What is strict stays so: no level names a rule, a check or a gate; the script that runs one becomes the
  project's own only by his yes for that script, with its reason (P8). The rule book says which is which:
  permissions, buttons, rhythm and settings are defaults, his to change by a word; truth, the engineering
  rules and best practice, secrets and personal data are not, whatever was permitted, and an exception there
  is his alone, named, with its reason and its end.

The development database (his word, 2026-12-13: "separate the two"). Every change of a hosted database took
his button, the development project's as production's: a command that says `--remote` alone does not say
which it means, so a long round waited on a click for work he repeats all day, against his word of
2026-12-06 (what comes before production passes on his word). How a command names its project was read in
the source of Supabase's CLI (v3.6.0).

- **P10.** One hosted project has a level of its own: `hosted:<ref>`, a Supabase project by its ref, its 20
  letters. So the development project's changes (its database, functions, secrets, storage and settings)
  pass on his word, and every other's stay at the level of `hosted`, his button. It is set as any level is,
  for the project, where it travels with its answers, or for a round; and what it widens takes his yes once,
  which shows the ref and the page where he sees which project it is. The CLI's commands that reset, restore
  or delete a project whole, or make or delete a branch, a project or an organisation, never go further than
  `hosted`. What he narrows for `hosted` holds for every project, those named before it too; what he widens
  for it undoes nothing he narrowed for one by its ref.
- **P11.** A command is a project's own only where it names it, once and whole: `--remote=<ref>`, and no other
  word of the CLI's that picks a target. Where it names none (the linked project, which the command does not
  say) and the projects' levels differ, it is refused at once with how to name it, so no button of his is
  asked for a change that does not say where it lands. Named in a way the guard does not read (a URL, a
  branch, a variable, two targets), it takes the narrowest level any hosted project has here. An expression
  of the shell's before its target (`A=$(cat key.txt)`) hides nothing.
- **P12.** What changes a hosted project is known whole: every command that Supabase's CLI itself asks consent
  for, with its options before it or after, on whatever road runs it (npm's, pnpm's, yarn's, bun's, a wrapper's),
  and with its consent given in any spelling (`--yes=true`, `SUPABASE_YES` set before it). Its help, its
  reads, a dry run, this checkout's files and the local stack pass, whatever their `--yes` is for.

Known limits: what reaches a hosted database by no command of its CLI (`psql`, a project's own script) is not
the guard's to see, unless the project names it as a road (G16); a ref named wrongly lets that project's
changes pass, so he checks the ref on its page before his yes; on the development project his word covers every
change, so SQL that deletes its data, or files removed from its storage, pass too; the kit's own `answer` sets a list
as it is given, so a project named in another list keeps its level there; `npx -c "…"` and the like are not read; a storage bucket outside Supabase has no level
of its own; the record is the clone's, so a widening he gave in one clone takes his yes once more in
another that already had a record; `end` and a round's hour are the clone's clock; a permission for a branch
stays until it is taken back, the branch gone or not; a lead edits its own script freely, the guard's own
too, once he gave it that script; a number is heard only where Codex was told to trust the project's hooks,
which it asks him once.

## The task runner, the setup and the hooks (faults of the parts built before the situations, taken on his word, 2026-12-12)

Found in the first project adopted, each reproduced here before it was believed. They serve goals 1, 2
and 5: a worker starts in any project, gets what its task needs and no more, and what the kit says it
holds, it holds.

### The task runner

- **T1.** `start`, and its dry run, work in an installed project, however many files git ignores in
  it: a list git gives is read whole, whatever its size.
- **T2.** A new project's `.worktreeinclude` gives a worker the private context its task needs, without
  the archive and the agents' logs, and no env file: the project names there the one a task needs. The
  brief is copied wherever it lies.

### The setup, its checks and the hooks

- **S1.** Where the project already has a tool's config, in any form that tool reads at the root (a
  file of any of its names, its key in `package.json` or `package.yaml`), the setup keeps it as it is
  and writes no starter beside it, which nothing would read or which would silence his; it names the
  config the tool reads and what to do: import the kit's part in it, or, for a form that can import
  nothing, move its options into the kit's starter and remove it; or waive the check.
- **S2.** The check holds the config the tool reads, in the tool's own order, and no other: the kit's
  starter beside one the tool takes first does not pass, nor a form that cannot load the kit's part,
  nor a config that only mentions it (in a comment, or as a value that loads nothing).
- **S3.** A check the answers waive is the project's own: the setup writes nothing for it, whichever
  check it is, and says which it left; hooks waived are wired by no later install either. The gate it
  writes names no script the project lacks, and a gate already there is kept, with what it leaves out
  or names in vain said. Once the waiver is gone, the check asks for what it holds again.
- **S4.** The pre-commit hook runs lint-staged wherever the project keeps its config (a file of any of
  its names, or its key in a package file; at the root or in a package), and stands aside, at no
  cost, where there is none.
- **S5.** The kit's checks and its audit hold in a repository of any size: git's list of its files is
  read whole.

Known limits: whether a config loads the kit's part is read from its text, so a path in a string that
nothing imports passes, and an import spelled in a way the text does not show (its path built from
parts) is reported though it loads; a config in a package's own folder is that package's, and is not judged (ESLint and
Prettier take the nearest one, so there the kit's part holds only if it is imported there too); a
`package.yaml` is read by its lines, so a key in an unusual YAML form may go unseen; a
project's `.worktreeinclude` is written once, so one prepared before 2026-12-12 keeps its env lines
until he takes them out.

## The kit fits a project, and keeps it on its rules (his word, 2026-12-22)

Found in the first project's update, tried on a copy: the setup wrote over the project's choices (a TypeScript
added to each package beside the one its root pins, its previews rewritten and repeated) with nothing shown first;
what its adoption had planned and found was carried by nothing to the next step; and a waiver had no end. His
words: fitting a project does not mean keeping its mistakes; it means fitting it in the way that suits it while
following the kit's rules. What tells a mistake from a choice of the project's own is the rule book: a difference
that breaks none of its sentences is the project's; one that breaks a sentence is a deviation, unless the rule
itself is wrong; a text of the kit's that fails in a project with no rule behind it is the kit's fault. It serves
goals 2, 7 and 9 and principle 7, and changes S3 and the update's step 4 (`mechanism/update.md`).

- **F1.** The setup writes over no choice the project made: a tool the project declares at a version of its own (in
  any of its package.json files, or in its catalog) is added nowhere at another; a config the tool reads, a script
  and a preview on a port the project already serves are kept, the preview by its own name; a file it adds to keeps
  its form (its line endings, its byte-order mark, its indent). Each version kept and each preview kept is said, the
  version with the pack's file that names the kit's.
- **F2.** What the setup would write is shown before it is written, as a diff with an id, and written only by the
  setup run again with that id; a project whose files it would write changed since, in a byte, is refused, to be
  shown again. Showing writes nothing: no file, no record, no hook, not git's index. Its hooks are wired then.
- **F3.** A difference from what the kit would write that breaks no rule is the project's own: kept, and said once in
  the agent's list; one his decisions already record (`lockedDecisions`, `## Decisions`) is not asked again.
- **F4.** A waiver of a check that holds a rule has a reason and an end date (`{ "why": …, "until": "YYYY-MM-DD" }`,
  a day in UTC): the check refuses one without its date or with a date that is no day, and fails from that date,
  naming it, in every project. Only the previews may be waived for good, with a reason alone; a date given them ends
  them too.
- **F5.** The update names each rule the kit added or changed since the project's version, in its rule files and its
  block of `AGENTS.md`, with its file: those no tool holds, for the review; those a tool holds, which the kit's check
  says after the apply. A rule the project changed itself is its own, and not said. Nothing added since passes unsaid.
- **F6.** A text of the kit's that fails in a project with no rule behind it is fixed in the kit, never waived there.
- **F7.** At an update or an adoption, the agent gives him one list of every difference between the project and what
  the kit would write or ask: kept, proposed, the kit is wrong, or undecided; each with its evidence (the rule's
  sentence quoted, the project's reason quoted where one is written); he decides once. The update ends with the
  project's own formatter and its whole gate run on the result, before the commit is proposed.
- **F8.** A decision kept until a condition in words is raised again at the update where the condition holds.

Known limits: F7 and F8 are the agent's conduct, proven by a recorded live run, not by a test; a reason the project
wrote nowhere is not found, and is asked; a rule's exception inside a tool's own config (a line of the lint config,
named with its reason, as the engineering rules ask) has its end in words, read by the agent at each update.

## The gate (phase 1, step 3)

What is judged before code goes out: the staged files before a commit, the project's gate before a push.
It serves goals 6 and 7. Designed and measured on 2026-12-12, approved on his word the same day; the two
faults that stood in every project are taken first, as a fix of their own.

- **Q1.** The gate, and everything it runs, works on the folder it runs in and never on another
  repository: a commit or a push from a linked worktree, with a test that makes a repository of its
  own, leaves the main repository as it was, and what is committed is still what is judged, however
  the commit was made (`git add`, `-a`, a path).
- **Q2.** What passes is what is pushed: the gate answers for the pushed commit. Where the folder is not
  that commit (tracked files changed and not committed, a file git does not track, another commit checked
  out, or the folder changed while the gate ran), the gate judges it apart, in a worktree of its own with
  its packages installed from the lockfile, touching nothing in the folder and waiting on nobody; where
  that cannot be done, the push stops and says what gets it through. Nothing of the worktree stays, and
  nothing that is not the gate's is cleared. A file git does not track is named and stops nothing: where
  the commit cannot be judged apart, the folder is judged with it.
- **Q3.** A commit the gate passed is not judged again in this clone, in any of its worktrees (a
  promotion, a push repeated after the line dropped), as long as the Node it ran on is the same; a
  failure is never kept.
- **Q4.** The gate runs by one command, `node .harness/hooks.mjs gate`, before a push so that the push
  itself waits on nothing. The pre-push hook and CI run the same.
- **Q5.** The kit's own check is in every project's gate: where the project's `check` script does not name
  it, where there is no such script, and where the setup never ran; there too the check names a clone
  whose hooks are not wired.
- **Q6.** The kit's hooks run in every clone, whatever else has hooks there. Where git's hooks folder is the
  repository's own and free, they are the kit's small files, which any git runs. Where it is another's
  (Husky's `core.hooksPath`, a folder of the machine's, lefthook's file, a hook of the project's own), that
  one is left as it is and the kit's run beside it, as hooks git itself configures (2.54 and later); either
  refusing stops the commit or the push. Under an older git that is said, and nothing is left half wired.
  The check, the guard and the install ask git what it runs. A clone that changes from one to the other
  is brought over by the next install, the hooks never run twice, and neither is lint-staged where the
  other hook runs it already.
- **Q7.** Switching them off in any of git's spellings is refused to agents as `--no-verify` is (its kind:
  `hooks-off`): `core.hooksPath`, the settings of the kit's hooks or of their events, a file of settings
  included, by `git config` in each of its forms, `-c`, `--config-env` or git's own variables. Reading them
  is free, and so are the project's own hooks by other names.
- **Q8.** An install of the packages where the kit's folder is not there (an image's build) goes on. The
  setup brings a `prepare` it once wrote itself up to date; any other it names.
- **Q9.** What the kit reads of git's lists it reads whole, whatever the letters of a name: an env file,
  a system's file, a citation of the private context, the files kept in Git LFS, a folder's own rule
  book; in the check, the hooks and the audit, and in what the runner tells him.
- **Q10.** The rule book's budget is each chain's: a folder's own `AGENTS.md` with those above it, which
  Codex reads as one and cuts at 32,768 bytes without a word, is refused by the check past that, as
  the plan refuses it.
- **Q12.** A project the setup prepared is checked out with the line endings it holds, on every machine: the
  setup writes `* text=auto eol=lf` ahead of the project's own lines in `.gitattributes`, where nothing there
  says it and every text file committed already holds LF, so that no file changes. Where one holds CRLF it
  writes nothing and says how many do: changing them is his word.
- **Q11.** The kit's own `main` moves only to a commit every workflow of `.github/workflows/` passed on,
  read from that commit's folder, never from a list; a commit that changes nothing but the record of
  those runs (`mechanism/proofs.md`) goes by the one it stands on. A pre-push hook in the kit's clone
  holds it, for everyone who pushes there, wired when its packages are installed. A workflow red on
  `main`, a scheduled run's too, is said at the start of a session.
- **Q13.** A change to the kit is tested on GitHub once, on its trial branch: no workflow runs again
  because `main` moved to it, and each can be started by hand on a branch. What the start of a session says
  is judged by the commit `main` stands on at GitHub, whatever branch its runs were on: one that no passing
  run speaks for (pushed around the gate) is red, and so is a run on `main` that failed since. A pull
  request's run speaks for neither: it tested the merge, not the commit.

- **Q14.** A change to the kit is tested on its public copy (his word, 2026-12-22: the kit's history stays private, and
  GitHub runs a public repository's workflows at no cost), which `.github/public-copy.json` names: a run there on a
  commit holding the very same files (the same tree) speaks for the commit as one here does, for the push of `main`
  and for what a session's start says; a run there on other files speaks for nothing. A push to the copy is no push
  of `main`. The copy gets the kit's files and none of its history, and nothing whose files name what the private
  context's list keeps out of it; with no list written, nothing is sent.

Known limits: the kit's own `main` is held in a clone that is wired, not at GitHub: a commit that reaches it
another way (GitHub's site, a clone without the hook) is tested by nothing as it lands, and is said red at the
next session's start; GitHub starts a workflow by hand only once its file is on `main`, so a new one is tried
by a push of its trial branch (`push` with `branches: ['ci/**']`, the one `push` its test lets by); beside another's pre-commit, whether that one runs lint-staged is read from its text and its
manager's settings in the project, so one that runs it in a way they do not show has it run twice; a project
whose files are committed with CRLF keeps them, and a formatter that asks for LF refuses them, until he has
them changed; in a commit made by `-a` or by a path, git says what is committed in a file it names to the
hook, so a command of the staged files that makes a repository of its own and adds files to it must
clear `GIT_INDEX_FILE` itself; judged in the folder, a commit is judged with the packages installed there
and the files git ignores, as they are.

## Accident guards (phase 1, step 4's rest)

Step 4 as planned on 2026-11-17: the guard shrunk (done on 2026-12-07), its hook refusing whenever it cannot
run on Claude Code (`onFailure: "block"`), permission rules denying the fence and the env files in both agents,
and the discussion-mode trial removed. Since then what agents may do became the project's own, changed at his
word in the conversation (2026-12-06, 2026-12-13; `core.md`, "Defaults are his to change": never say the kit
forbids it). A permission rule written into an agent's settings is one his word cannot lift: a hook's allow
never overrides it, and the settings files hold the guard, so no agent edits them. So the env files are held by
the guard, as one more kind of what it never does, on both agents, lifted at his word like the others; the
files that hold the guard are its kind already (`guard-edit`). The CI's workflow files are the project's own work, done on
his word like any other; what reaches production is held where it goes out (a promotion, a deploy command); for a
worker left alone, the unattended module's check before a push holds them (phase 6). It serves goals 3 and 6.

- **A1.** On Claude Code the guard's hook refuses the call whenever it gives no answer: Node missing or not
  starting, the guard failing to load or crashing, or no answer within its time (`onFailure: "block"`, in the
  place and with the effect measured on the version the kit ships for: `npm run proof:fail-closed`; until it passes,
  it ships disabled, composed only for that proof). Codex has no
  such switch: there the launcher refuses what it can (the guard missing or broken), and the rest is a written
  limit. Nothing else of the hook changes, so Codex trusts its entry as before.
- **A2.** A guard that cannot run refuses every call, and the way out is his, written where the agent reads it, in
  the refusal itself: the agent tells him and never looks for a way round; he restores the guard with git
  (`git restore .harness`), in a terminal of his own. Codex's launcher keeps the text it is trusted by.
- **A3.** Reading or changing a secret env file is a kind of what the guard never does (`env-files`), on both
  agents: `.env`, `.env.<name>` and `<name>.env`, in any folder; the templates (`.env.example`, `.env.sample`,
  `.env.template`, and the one the project names) stay open. It is judged in a file tool's path (Claude Code's
  `Read`, `Grep`, `Write`, `Edit`, `MultiEdit`, `NotebookEdit`; Codex's patches; a path any other tool is given),
  and in a command that names such a file: what prints, searches, copies, moves, deletes or writes it, a
  redirection into or out of it, a pattern that can match one.
- **A4.** What only lists or tests an env file passes (`ls`, `dir`, `Get-ChildItem`, `test`, `[`, `Test-Path`,
  `stat`, `git check-ignore`, `git ls-files`, `git status`), and so do the words of what only prints text
  (`echo`, `printf`, `Write-Output`, `Write-Host`), though not where they redirect. What loads one into a program
  passes too (`--env-file`, `--env-file-if-exists`; `dotenv -e`, `dotenvx -f`, `env-cmd -f`; `source`, `.`), but
  not beside code given inline (`-e`, `-p`, `--eval`, `--print`). A word with a space in it is text, not a file
  (a commit message naming `.env`); a shell's command in it is read as its own.
- **A5.** He lifts it at his word, like any kind, for the lead alone: for the project, for a round, or for one
  file (`--on .env.local`); a worker never reads one. The refusal names the file and his command.
- **A6.** The discussion-mode trial is gone: no setting, no hook, no file, and the guard reads no mode. A project
  whose answers hold `discussionMode`, false or true, updates with no error: the setting leaves its answers, and
  the plan says why. Where it was on, the update removes its hook entries and `.harness/mode.mjs`, and puts
  neither back; a mode file left in the private context stops nothing. On Codex, where the hook that hears his
  number stood after the trial's, it moves up, and Codex asks him to trust it again: the plan says so.

Known limits: the guard reads text (F10), one command at a time: a script that opens an env file itself, a name
made at run time, a command over a whole folder (`grep -r`), what a listing hands on through a pipe (`ls .env* |
xargs cat`), a pattern without `env` in it (`.e*`), a patch fed to a shell by a heredoc, or a program that prints
what it loaded is not seen; a name of the form `<name>.env` counts where it is a path or that file is there, so
`process.env` is code; Codex's hook fails open where Node or the launcher cannot start.

## Continuity (phase 1, step 5)

What lets the work go on across a compact, a pause, a crash and a change of agent. It serves goals 1 and 4. Measured on
2026-12-25 with no model turn: Claude Code 2.1.346 runs none of the project's hooks in a session started in a
subfolder (F5 again), and reports its memory folder as a session starts only while auto memory is on; Codex 0.167.0
lists its `memories` feature as stable and off.

- **R1.** Each session's start says, in a few lines, what the lead needs to go on: the handover's age, who wrote it,
  its topic and the first line of its next step, flagged old past 24 hours (check it against `git status`); a clone
  whose kit hooks are not wired, with the command, unless the project waived them; git older than 2.54, which ignores
  the kit's hooks. Never his last words; nothing to a worker (`.harness/run.json`); nothing when there is nothing to
  say; it never blocks or fails a session. It rides the update notice's hook, so Codex's entry is as it was and asks
  for no new trust; on Claude Code the same hook runs after a compact or a clear too, and says the update only as a
  session starts.
- **R2.** A session started below the project's root is told where it can be: Claude Code runs none of the project's
  hooks there, so the handover and recovery skills check where they run (`git rev-parse --show-prefix`) and say it
  first, with what it means (no guard) and the way out (a session opened at the root). The rule book has no room for
  it: its largest composition is at Codex's budget less the project's own reserve.
- **R3.** Codex has a recovery of its own (`$recover`, `.agents/skills/recover/`): having no subagent, it follows the
  recovery procedure itself, read-only, with the same readers, for a Claude Code session of the folder or below it,
  or a Codex session; its handover skill points to it. Every command the recovery skills give passes the guard, for
  the lead on both agents and for a worker.
- **R4.** Claude Code's auto memory is off in every project it works in (`autoMemoryEnabled: false` in `.claude/settings.json`),
  so what an agent learns is written where every agent reads it; measured on the version shipped for:
  `npm run proof:continuity`. It is the project's to change: a project that sets it back, or takes it out, keeps that
  through every update. Where the project's memory folder already holds files, the plan counts them and says to move
  what is still true into the project's records. Codex's memories are off by default, and the kit writes nothing to
  the machine.
- **R5.** Recovery prints no secret it can recognise: one redactor masks the known forms of keys and tokens, private
  keys, credentials in an address, authorization headers and the values of secret-named variables, in every line
  either reader prints (prompts, the app's own last prompt, the compact summary, tool lines, thread names).
- **R6.** Recovery reads a history of any length line by line, keeping only what it prints: many lines, or one line of
  many megabytes.
- **R7.** Recovery finds a session opened below the folder by the folder its log records, never by a name that only
  looks like it (a sibling project whose folder's name starts the same): the Claude Code reader with
  `--root <folder>`, the Codex reader with `--below`; `--list` names each with its folder.

Known limits: a Claude Code session started below the root has no guard and its start says nothing (F5); the
redactor knows forms, not secrets: a password written in plain words, a value of a name it does not take for a
secret's, or a secret of digits alone passes; what a model makes of the start note is its conduct; the note waits for
its input to close, as the guard does, so run by hand with an input left open it waits for the hook's time. A root
given through a link (a junction) finds the sessions opened through it, not those opened through its real path.

## The rule book and the procedures (phase 1, step 6)

The text an agent works by, and the steps that prepare, adopt and update a project. It serves goals 1, 2 and 9.
Measured on 2026-12-25 before this step: the largest composition (Next.js, Supabase, Web UI, Web i18n, Storage, 3D,
landing pages) left 1 byte of the room Codex reads less the project's own reserve; none of `FOUNDATION.md`'s known
limits was in the rule book; an audit of the procedures found commands that fail as written. On his word (2026-12-25),
the plan's "a contradiction is fixed in the kit, never worked around in the project" gives way to his view of
2026-12-13: the project's work is the project's.

- **B1.** Every project's rule book fits the room Codex reads, with room to spare: what an agent needs only at a moment
  is read on demand, by the index; every pack's area file is cited in its pack's block, so the index names its decision
  guides and versions in one line, not each file; the largest composition leaves at least 768 bytes.
- **B2.** An agent that meets two rules that contradict never chooses between them silently: it quotes both to him,
  does only what neither forbids until he answers, and his answer is recorded in the project's own part of the rule
  book; where a rule of the kit's is wrong, it says so, so the kit can be fixed too.
- **B3.** The kit's known limits are written where every agent reads them: a file every project gets, read on demand,
  named in the index.
- **B4.** The rule book says what the kit does, and once: env files are refused to agents until he lifts it; each fact
  in one place (the accessibility standard; a worker's commit and push); no rule cites a title or file that does not
  exist; each setting says how it changes.
- **B5.** Every command, option and file a procedure names exists as the command line has it (a test reads the
  procedures against the command line's table); a command given a JSON value is written in a form Windows PowerShell
  5.1 hands over whole; an answer of the wrong shape is refused, saying which.
- **B6.** The procedures for a project with no pack, new, adopted and updated, run end to end as written, each step's
  command succeeding where the procedure says it does; a step that needs what only a pack brings says so, instead of
  failing.
- **B7.** In a project whose agents act on his machine too (`act: repository-and-machine`), the lead writes, moves and
  deletes outside the project's folder on his word (`outside`); the agents' own tools on his machine stay refused, as
  the kit installs none there.
- **B8.** An independent review of the composed core rule book, for each combination of the settings, finds no
  contradiction left; what it found, and what became of each, is recorded.
