---
paths:
  - "**/lib/**/*.dart"
  - "config/**"
---

# Flutter: navigation, dependency injection, configuration, observability

## Navigation (go_router)

- **go_router owns route navigation** (`context.go`, `push`, `pop`); `Navigator` only closes
  dialogs, drawers and sheets; a lint enforces it.
- **Route paths are constants** in `abstract final class Routes`, all lowercase, with
  functions for routes that take parameters; never a raw path.
- **Each feature has a `routes.dart`** returning `List<RouteBase>`; the central router only
  composes them (redirect, ShellRoute, an `errorBuilder` with a localized 404).
- **Auth gating** through `redirect` plus `refreshListenable` on the auth bloc; the listener
  cancels its subscription in `dispose`.
- **The router is created once,** never inside a builder that rebuilds on theme or locale
  changes.
- **A route builder provides its scoped `BlocProvider`,** with dependencies from get_it.
- **One `NavigatorObserver` per navigator;** a ShellRoute with its own observer sets
  `notifyRootObserver: false`, or the root observers count its screens too.

## Dependency injection and startup

- **get_it with manual registration** (no injectable): `configureDependencies(flavor)` in
  `di/injection.dart`; services and shared repositories are lazy singletons; cubits are never
  registered, they are created in `BlocProvider(create:)`; all wiring happens there, never
  inline in routes or widgets.
- **Constructors take required named parameters.**
- **Startup:** `main_<flavor>.dart` calls `bootstrap(Flavor)`: `ensureInitialized`, backend
  init, DI, `Bloc.observer`, error hooks, `runApp`, all in the same zone (no
  `runZonedGuarded`).

## Configuration and flavors

- **Environment** through `--dart-define-from-file=config/<flavor>.env`, every read through
  `AppConfig`; the `*.env.example` files are tracked and the real ones ignored; a client build
  holds publishable keys only.
- **An optional integration depends on its config** and falls back to a no-op
  implementation, so the app runs before any backend exists.
- **Flavors:** dev, staging, prod (Android `productFlavors` with `applicationIdSuffix`; iOS
  xcconfig files and schemes; none on the web).

## Observability

- **An `AnalyticsClient` interface** with a no-op default; events as constants; a route
  observer tracks screens; calls are `unawaited`; analytics never crashes the app, and its
  errors go to the logger, never swallowed.
- **The `BlocObserver`** is verbose only in dev and forwards errors to the reporter.
