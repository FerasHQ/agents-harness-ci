---
paths:
  - "supabase/functions/**"
  - "supabase/tests/**"
  - "supabase/seed.sql"
  - "scripts/db/**"
  - "src/lib/realtime/**"
  - ".mcp.json"
  - ".github/**"
---

# Supabase: realtime, edge functions, tests, tools and data

## Realtime

- **Broadcast, not Postgres Changes,** for anything that must scale: Postgres Changes
  authorizes every event per subscriber on one thread.
- **Channels are private:** `private: true` with `realtime.setAuth()`, authorized by policies on
  `realtime.messages` (`realtime.topic()`), and the project's "Allow public access" is off. The
  `realtime` schema is never altered: no objects in it, and no `enable row level security` on
  `realtime.messages` in a migration.
- **One channel registry on each client:** one channel per topic, closed shortly after its last
  listener; never `supabase.channel()` inside a component; event names in one list; the server
  announces only after its commit.
- **Nothing replays a missed message,** except database broadcasts on a private channel (a few
  days, a few at a time): on recovery the client asks again.
- **A security signal never rides on a trigger that calls `realtime.send()`.**
- **Web push:** the notification row is written first; push hosts are allow-listed; a device is
  deleted at its first 404 or 410; no personal data on a lock screen; the service worker handles
  only `push` and `notificationclick` and resolves click paths by origin; permission is asked
  from one button only.

## Edge functions

- **Shape:** `supabase/functions/<name>/index.ts` exporting `{ fetch }` through `withSupabase`
  from `@supabase/server`; a `deno.json` per function; shared code in `supabase/functions/_shared/`.
- **The caller comes from the verified JWT,** never from the body. `verify_jwt` stays on for
  user-facing functions; a function called with the secret key, a webhook or a public function
  turns it off and checks its caller itself.
- **Secrets:** `supabase/functions/.env` locally (git-ignored), `supabase secrets set
  --env-file <file> --remote=<ref>` remotely on his word; no name starts with `SUPABASE_`; the secret key is read from
  `SUPABASE_SECRET_KEYS`.
- **A function never returns a raw error message;** it logs the cause and returns a code. CORS
  allows the app's own origins.
- **Deleting an account deletes everything the user owns,** storage objects included.
- **Deploy** with `supabase functions deploy --use-api --remote=<ref>` (no Docker), on his word.

## Tests and verification

- **RLS is proven by an access test:** it impersonates each real role (`set local role` and
  `request.jwt.claims`) inside one transaction that always rolls back, and asserts what each
  role can and cannot read and write; expected denials run in savepoints, and `42501` counts as
  zero rows. Every new table joins its role sections. With `--pending` it proves unapplied
  migrations inside the same rolled-back transaction. It holds locks, so it runs once, at a
  quiet moment, as a named per-change gate outside CI. Where a local stack runs, pgTAP with
  `supabase test db` may replace it.
- **To build and prove:** a check over the migration files that fails a `create table` in an
  exposed schema without its `enable row level security`, grants and policies in the same file.
- **Seeds and resets refuse production before connecting;** seed passwords are generated per
  run; test accounts are declared in one file; a single-transaction suite finds a row by what it
  says, never by "latest".
- **Test rows on a shared database leave by an update or the product's own flow,** never by a
  delete.

## MCP and CI

- **The MCP is read-only and scoped:** `read_only=true`, `project_ref` of the dev project, and
  only the `features` the work needs. Production is connected only when a task needs production
  evidence, read-only too. Migrations, branches, pause and restore never go through it.
- **CI applies migrations** with `supabase db push --remote=<ref> --yes`, before the deploy,
  with that environment's own credentials; approving a push to a branch whose CI migrates approves that
  migration.

## Data in and out

- **Export** under the reader's own session, so RLS decides what leaves; past the cap it
  refuses, never truncates; CSV carries a BOM, CRLF and guards against formula injection; each
  export is recorded in an audit ledger.
- **Import:** the browser parses and previews; the server validates every row again; a batch
  carries one id; one ledger row counts what landed.
