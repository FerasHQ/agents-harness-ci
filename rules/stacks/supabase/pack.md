# Supabase pack

> The short block composed into the `AGENTS.md` of a project with a Supabase backend, always
> loaded. The details are in this folder's area files (Claude Code loads each by its `paths:`;
> every other agent reads it before working in that area). Versions checked: see `versions.md`.

- **The schema lives only in `supabase/migrations/`,** each file made by `supabase migration
  new`; a hosted project changes only through `supabase db push --remote=<ref>`, previewed with
  `--dry-run`, on his word, never through the MCP; `--yes` only on that word. Read
  `database.md` before touching SQL.
- **A table's migration holds its RLS, grants and policies;** exposure is opt-in; a definer
  function lives outside exposed schemas with `search_path = ''`; after each migration, read the
  security advisor.
- **Keys:** the publishable key in clients, the secret key only on the server and never shown;
  a server client per request; the proxy refreshes the session but never authorizes. Read
  `clients-and-auth.md` (web) or `flutter-client.md` before touching clients or auth.
- **Reads never drop the error; writes `.select()` and treat zero rows as a refusal;** lists
  past 1,000 rows are walked.
- **The MCP is read-only and scoped to the dev project.** Read
  `realtime-functions-and-tools.md` before touching realtime, edge functions, tests or tools.
