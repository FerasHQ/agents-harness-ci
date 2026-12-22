---
paths:
  - "src/lib/supabase/**"
  - "src/lib/db/**"
  - "src/proxy.ts"
  - "src/**/services/**"
  - "src/**/actions/**"
  - "src/config/**"
---

# Supabase: keys, auth, the web client, reads and errors

## Keys

- **New projects use the new keys only:** the publishable key in anything shipped
  (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), the secret key only in
  code we run (`SUPABASE_SECRET_KEY`, server-only, never prefixed). The legacy `anon` and
  `service_role` keys stay deactivated, and the project signs JWTs with an asymmetric key.
- **The secret key, the database URL and tokens never appear** in a field, a reply, a log, a
  commit or a client bundle. A database webhook or `pg_net` call sends the secret key on the
  `apikey` header, read from Vault.

## Clients (web)

- **Three server clients, each typed with `Database`:** the cookie-bound client under RLS for
  everything a user sees; a cookie-free public client for anonymous reads; an admin client with
  the secret key in a `server-only` module, where each call site states why it may bypass RLS. A
  member's screen is never fed from the admin client; an anonymous form files as `anon`.
- **A server client is created per request,** never held in module scope (one user's session
  would reach another's request). The browser client is created only in client code.
- **The proxy refreshes the session:** create the client, call `getClaims()` with nothing in
  between, and return the response that carries the cookies and the cache headers `setAll` was
  given. A substitute response (for example the i18n middleware's) gets those cookies and those
  three headers copied onto it. To build and prove: one `proxy.ts` composing the i18n
  middleware and the session refresh, with its matchers reconciled, held by a test.
- **The proxy is not authorization:** it reads only the cookie, never the database. Every page,
  action and route handler verifies the user itself; a layout's check does not re-run on a soft
  navigation.
- **Which check:** `getClaims()` to protect pages and data; `getUser()` where a session revoked
  elsewhere must stop at once (it is the only check that sees a revocation); `getSession()` is
  never trusted on the server.
- **Cookies keep `@supabase/ssr`'s defaults;** `httpOnly` is not set, because the browser
  client needs the refresh token. A refused cookie write in a Server Component is caught and
  left to the proxy.
- **Under Cache Components** the cookie-bound client lives only behind `<Suspense>`, never
  inside a cache scope. To build and prove: anonymous public reads cached with the cookie-free
  client (no session persisted) inside `'use cache'`.

## Auth

- **Sign out locally:** `signOut({ scope: 'local' })` (supabase-js defaults to global), through
  a server action; a failed sign-out is handled, never assumed; if the revoke fails, the
  `sb-<ref>-auth-token` cookies (possibly chunked) are cleared.
- **An ended session lands on a "session ended" page,** checked in the same round of reads as
  the page's data.
- **Settings:** access tokens last one hour; passwords of at least 12 characters, checked in the
  app and the auth server, no composition rules, leaked-password screening on where the plan
  has it; MFA enforced through `aal2` in policies where a project needs it; an invitation-only
  project keeps public sign-up off and sends the link only by e-mail; a custom access token hook
  is wired by hand after its migration, in every environment.
- **Redirect URLs** are exact paths in production; wildcards only for development and previews.

## Reads and writes

- **Never take only `data` or `count`:** every query goes through the project's read helpers
  (`rows`, `maybeRow`, `counted`), which turn an error into a failed `Result`; unknown is not
  empty. Held by a lint rule.
- **Every write `.select()`s and treats zero rows as a refusal:** RLS filters a write without
  an error.
- **A filter compares a column to a value,** never to another column. A non-null assertion in a
  mapper matches a real database constraint.
- **Retry a write only when its answer never arrived** and the write is conditional on the
  state it expects; a form is never retried automatically.
- **Paging:** every sort goes through one tested order plan that ends in the natural order, then
  `id`; nullable sort terms take `nullsFirst: false`; a page past the end (`PGRST103`) redirects
  to the last real page.
- **Long lists:** the Data API returns at most 1,000 rows, even to the secret key, so a list
  that can pass that is walked page by page (`everyRow`); children are reached through their
  parent or an `!inner` join, never a long `in()` list (send ids in slices of 200); a large
  table is counted `planned` or `estimated`, not `exact`.
- **Sorting:** a status sorts by a stored rank column whose order a test pins to the code;
  identifiers sort with a natural ICU collation (reindex after an ICU upgrade); a related
  table's column sorts with `table(col)`.

## Errors

- **One mapper turns Supabase errors into the app's failures:** `42501` → forbidden, `PGRST116`
  → not found, `23505` → conflict (by constraint name, the same sentence as the live check),
  `PGRST103` → out of range; auth errors by their `code`, never by message text.
