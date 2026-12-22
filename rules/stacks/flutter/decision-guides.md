# Flutter: decision guides

> The principle is fixed; the method is chosen per project by these criteria. The prepare step
> asks, and the project's choice is written into its own rules.

- **Domain or use-case layer:** none by default; add a use case when orchestrating several
  repositories, holding complex business rules, or sharing logic across cubits.
- **Web target:** when the app targets the web, shared code uses no `dart:io` (files as
  `XFile` and bytes; see `versions.md` for the `cross_file` version) and platform exceptions
  are caught at the datasource; a mobile-only app may use `dart:io` inside datasources.
- **One app or a monorepo:** two or more apps sharing code means Melos on a pub workspace,
  with packages `app_core`, `app_ui`, `app_<backend>` and `app_l10n`; packages never import
  apps; apps never import each other.
- **Crash reporting:** always an `ErrorReporter` interface with a no-op default; the service
  (Sentry, Firebase Crashlytics, or none) is chosen per project and enabled only when its
  config exists; hooks on `FlutterError.onError`, `PlatformDispatcher.instance.onError` and
  `BlocObserver.onError`; no `runZonedGuarded` (if a reporter needs a zone, run
  `ensureInitialized` and `runApp` inside that same zone); never personal data.
- **Models by hand or generated:** by hand by default (no build_runner); code generation only
  when the number or shape of models makes hand-writing error-prone.
