# Supabase: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **The development database:** a remote dev project shared by the team, changed by expand and
  contract (the default on a machine without Docker); or a local stack (`supabase start`), which
  needs Docker and adds `db diff`, `db dump` and pgTAP tests. Once the remote dev project exists, it
  is given its own level: read its name and ref (`supabase projects list`), say both to him with
  production's beside them, and run `node .harness/choices.mjs word "hosted:<ref>"`; his yes shows
  the ref and its page, where he sees it is the development one.
- **Session storage on Flutter:** the SDK's default (shared preferences) for most apps; secure
  storage through `authOptions.localStorage` for an app holding sensitive data.
- **Backups:** on Pro, the daily backups, or point-in-time recovery once the database passes
  4 GB; on Free, a dump before each production migration (`supabase db dump` needs Docker on
  Windows, so the method is proven per machine). Storage objects are never in a database backup.
