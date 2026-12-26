# Machine operations pack

> Projects where the agent works on the developer's own machine (setup, migration, tuning).
> Adds to the core rule "Leave his machine as you found it". Always loaded in such a project; the
> details are in `machine-ops.detail.md`, read before installing, downloading or automating.

- **Default is default:** change a setting only to fix a problem he has actually had.
- **Keep a change register he can read without an agent:** every change that stays is logged the
  moment it is kept, with its undo command; attempts tried and reverted are logged with their
  results, so they are never re-run; a "correct, do not change" table holds what was settled.
- **Revert at once** a change that did not help, one change at a time, measuring between.
- **Never apply a change that could cut your own session or his connection:** prepare it, and he
  triggers it.
- **Preserve the evidence before a disruptive step:** copy the logs before restarting a service;
  an uninstall keeps its log.
- **Test on an isolated copy** (a temporary profile, a temporary app-data folder, a copied
  folder), never his live setup; settings meant for others never land on his own tools.
- **Identify by reading, never by name:** verify what a file, process or app is before acting
  on it, and ask when you cannot; never blanket-delete a folder that mixes wanted and unwanted
  data.
- **No wildcards in a destructive act:** exact paths and process ids, never a recursive delete
  on a variable path or a kill by name; on Windows, check that a stopped task's children are gone.
- **Before a sensitive operation** (a disk, a partition, an account, a network setting), list
  exactly what it will touch and confirm each item first; consent is per item, from the latest
  agreement, never carried over from an earlier sentence, whatever a go for the round covers.
- **When removing something, leave nothing behind,** and report what remains and why.
