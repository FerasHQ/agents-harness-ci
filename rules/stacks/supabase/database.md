---
paths:
  - "supabase/**"
  - "src/types/database.types.ts"
---

# Supabase: migrations, schema, access and types

## Migrations

- **The schema lives only in `supabase/migrations/`:** tables, RLS, grants, policies,
  functions, triggers and buckets, each file made by `supabase migration new <snake_name>`
  (`<YYYYMMDDHHMMSS>_<snake_name>.sql`). A setting changed in the dashboard is written into the
  setup runbook in the same round, for every environment.
- **An applied migration is never edited;** a fix is a new file.
- **No `begin` or `commit` in a file:** the CLI wraps each file in one transaction. A statement
  that cannot run in one (`create index concurrently`, `vacuum`) goes alone in its own file.
- **Migrations reach a hosted project only through the CLI:** `supabase db push --dry-run
  --remote=<ref>` first, then the push on his word. Never through the MCP (`apply_migration`,
  `execute_sql`) or a hand-run script: a history row without its file breaks every later push. A
  history mismatch is fixed with `supabase migration repair`, on his word.
- **A command names the project it changes:** `--remote=<ref>`, never `--remote` alone, whose project
  is whichever this checkout is linked to. The development project's ref has a level of its own
  (`hosted:<ref>`), so the round's go covers its changes; production's are each on his word and at
  his button, and its name is said to him first.
- **An agent never passes `--yes` or sets `SUPABASE_YES`** without his word for that act: the round's
  go, for the development project.
- **Before a production migration a fresh backup exists;** after one that rewrites data, read
  the rows back. Never `--include-seed` or `db reset --remote` on production.
- **Connections:** the direct connection, or the shared pooler in session mode (port 5432) on an
  IPv4-only network; never the transaction pooler (6543) for migrations, dumps or long scripts.
- **A shared database changes by expand and contract:** expand before merge, contract after the
  deploy that stopped using the old shape; contract files wait in `supabase/contract/`, which the
  CLI never reads; a rename ships in two releases.
- **Jobs:** a migration creates the extension and the functions; each environment schedules its
  own jobs after deploy, with URLs and keys read from Vault, never written in a migration. A job
  claims its rows before acting (`for update skip locked`) with a cap per run; a cleanup job
  trims `cron.job_run_details`; at most 8 jobs at once, each under 10 minutes.

## Schema

- **Tables:** plural `snake_case`; `uuid` primary keys; `created_at` and `updated_at`
  `timestamptz not null default now()`; every foreign key indexed; indexes named
  `idx_<table>_<columns>`; `comment on table` for each table.
- **A nullable function argument gets `default null`;** a selected row is never spread into an
  insert.

## Access: grants, RLS and functions

- **Exposure is opt-in:** the first migration revokes the default privileges on `public`
  (tables, sequences and functions, from `anon`, `authenticated` and `service_role`, and
  `execute` on functions from `public`); where a local stack runs, its `config.toml` sets
  `auto_expose_new_tables = false`.
- **A table's migration holds its whole access:** `enable row level security`, its grants and
  its policies, together. Read grants are per table; write grants are per column only where a
  table has columns its writers must never set.
- **RLS is on for every table in an exposed schema.** An empty result where data is expected:
  read the policy first. Never relax a policy to build a feature; access is enforced by policy,
  never by a hidden button.
- **Policies:** one per command, named as a sentence, always `to <role>`; `(select auth.uid())`,
  never a bare call; an index on every column a policy filters on; an update policy has `using`
  and `with check`, and its rows must also pass the select policy.
- **Authorization data lives in `app_metadata`,** never `user_metadata`, which the user can
  change.
- **Views use `security_invoker = true`.**
- **Functions are `security invoker` by default.** A `security definer` function lives outside
  every exposed schema, sets `search_path = ''` and qualifies every name, takes the caller from
  `auth.uid()` (never an argument), raises `42501` when the caller may not act, and has
  `execute` revoked from `public` and every role except the one that calls it.
- **One state change, one function:** a change that touches several rows or tables goes through
  one function that checks the caller, caps its batch and refuses with hints the UI maps to
  words, never a sequence of client writes.
- **After each migration, read the security advisor** (`supabase db advisors --remote`, or the
  MCP's `get_advisors`): no finding stays open unless it is recorded as expected.

## Types

- **TypeScript types are generated:** `supabase gen types --remote=<ref>` into
  `src/types/database.types.ts`, formatted, never edited, regenerated in the same change as its
  migration; services map them to hand-written domain types (`Tables<>`, `TablesInsert<>`,
  `TablesUpdate<>`).
- **A Dart client keeps hand-written models,** with every table, column, bucket and function
  name in one constants module.
