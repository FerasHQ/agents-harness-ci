# Supabase pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-10
> against the official docs, the CLI's source, npm and pub.dev (a documentation check, not yet
> a run: nothing was executed against Supabase); proven in practice by the first project
> prepared with the kit. When any version below changes, the check is re-run.

## Baseline

- Supabase CLI 3.1.0 (v3 since 2026-11-02), pinned in the project as a dev dependency and run
  with `npx supabase`; v2 receives fixes only; v4 is in prerelease.
- `@supabase/supabase-js` 2.119.0 (needs Node 22 or later; TypeScript 5.0 or later from
  2027-01-31); `@supabase/ssr` 0.12.7 (still labelled beta; peer `@supabase/supabase-js
  ^2.114.0`); `@supabase/server` 1.x for Edge Functions.
- `supabase_flutter` 2.18.3 (Dart 3.9, Flutter 3.35 or later). v3 stable was planned for
  2026-11-11: re-check before the next Flutter project.
- Postgres 17 on new projects; Edge Functions on Deno 2.1.
- Project setup: new API keys only, asymmetric JWT signing keys, Data API exposure opt-in.

| Package or tool | Version checked |
| --- | --- |
| supabase (CLI, npm) | 3.1.0 |
| @supabase/supabase-js | 2.119.0 |
| @supabase/ssr | 0.12.7 |
| supabase_flutter | 2.18.3 |
| @supabase/mcp-server-supabase | 0.16.1 (the hosted server is the documented path) |

## Traps

- **CLI v3:** commands target the local stack by default; one `--remote` flag replaces
  `--linked`, `--project-ref` and `--db-url` (removed in v4); every hosted change needs `--yes`,
  and an agent is never prompted, so a hosted change without it fails and changes nothing. Read in
  the source of v3.6.0 (2026-12-13; not run): `--remote=<ref>` (20 lowercase letters) is that project,
  whatever is linked; `--remote` alone is `SUPABASE_PROJECT_ID`, else the linked one; its value is
  written after `=`, for after a space it may be read as the command's own word.
- **Docker on Windows:** `start`, `db reset`, `db diff`, `db pull`, `db dump`, local
  `gen types` and `test db` need it; the native runtime does not support Windows. `link`,
  `migration new`, `db push --remote`, `migration list` and `repair`, `gen types --remote`,
  `db advisors --remote` and `functions deploy --use-api` do not (read in the source, to prove).
- **Migration history** is `supabase_migrations.schema_migrations`, compared by version only; a
  version without its file fails `db push`; explicit `begin`/`commit` in a file breaks the
  CLI's transaction; `create index concurrently` loses atomicity and fails on branches.
- **The MCP's `apply_migration`** writes a history row on every call; `execute_sql` writes none.
- **Data API exposure:** new `public` tables need an explicit `GRANT` (default for new projects
  from 2026-05-30, applied to existing projects on 2026-10-30); new functions stay executable by
  `PUBLIC` until revoked; new branches start without default privileges.
- **Keys:** `sb_publishable_` and `sb_secret_` are not JWTs and go on the `apikey` header; the
  secret key returns 401 from a browser; the legacy `anon` and `service_role` keys are
  deprecated by the end of 2026; inside Edge Functions `SUPABASE_ANON_KEY` and
  `SUPABASE_SERVICE_ROLE_KEY` hold the legacy keys, the new ones are in `SUPABASE_SECRET_KEYS`
  and `SUPABASE_PUBLISHABLE_KEYS` (JSON, first key `default`).
- **`getClaims()`** verifies locally only with asymmetric keys; with the legacy secret it calls
  the Auth server on every request.
- **`@supabase/ssr` 0.12.6:** the cache headers arrive only with a server client's first cookie
  write; a reused client loses them. Cookie defaults: `sameSite: lax`, `httpOnly: false`,
  400 days.
- **Sign-out:** supabase-js defaults to `global`, Dart to `local`; since 2.119 a failed global
  sign-out keeps the local session.
- **supabase-js:** the `lock` options are deprecated (removed in v3; use `auth.dispose()`);
  functions-js no longer sends a new key as a Bearer token (2.110.4).
- **Next.js:** Supabase's own advanced guide still says `export const dynamic =
  'force-dynamic'`, which errors under Cache Components; the `with-supabase` example's proxy
  does not apply the cache headers.
- **Data API limits:** at most 1,000 rows per request, for the secret key too; `PGRST103` is an
  invalid range; postgrest-js warns at 8,000 URL characters.
- **Realtime:** the `realtime` schema is locked; "Allow public access" is on until turned off;
  replay covers only database broadcasts on private channels (72 hours to 4 days, 25 per
  request).
- **Cron:** `cron.job_run_details` is never cleaned automatically; `migration squash` drops
  cron jobs, buckets and Vault secrets.
- **supabase_flutter v3:** packages renamed (`supabase_auth` and others), `publishableKey`
  required, `order()` ascending by default (the compiler does not catch it), `AuthState`
  sealed.

## Not confirmed

Nothing was run against Supabase on this machine; whether the 2026-10-30 grant change reached
existing projects; how the hosted `apply_migration` picks its version; a server-side URL limit;
today's PostgREST version and Postgres minor; gitless branching's status; `db push` falling
back to the pooler; Dart type generation; whether new projects still get legacy keys; passkeys'
and MFA recovery codes' current status; Set-Cookie on prerendered responses; the backend client
inside `'use cache: private'`; Supabase with next-intl. None of these carries a rule.
