---
paths:
  - "packages/app_supabase/**"
  - "lib/**/data/**"
  - "lib/bootstrap*.dart"
---

# Supabase: the Flutter client

- **One initializer, called from `bootstrap`:** `Supabase.initialize(url:, publishableKey:)`
  (never `anonKey`); the client is registered in DI; the URL and key come per flavor through
  `--dart-define-from-file` and are read only in `AppConfig`.
- **Datasources take the client, catch the vendor exception and pass it to one Supabase error
  mapper;** repositories return `Result`. Errors map by `code` (`AuthException.code`,
  `PostgrestException.code`); message text is matched only inside the mapper, as a last resort.
- **Auth state:** `onAuthStateChange` always has an `onError` (without it a network error
  crashes the app); events map to an app enum, and an event the app does not handle keeps the
  current state, never a sign-out.
- **Deep links:** PKCE (the default); every `redirectTo` and `emailRedirectTo` is explicit and
  listed among the project's redirect URLs; the Android intent filter and the iOS URL type are
  declared; universal links preferred.
- **Session storage** follows the decision guide (the SDK's default or secure storage).
- **Tests:** datasources are tested with mocked `SupabaseClient` and `GoTrueClient`
  (mocktail); the error mapper branch by branch.
