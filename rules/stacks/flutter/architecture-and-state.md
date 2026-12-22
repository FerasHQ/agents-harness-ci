---
paths:
  - "**/lib/**/*.dart"
---

# Flutter: architecture and state

## Architecture

- **Layers by feature:** `features/<name>/data/{datasources,models,repositories}` and
  `presentation/{cubit|bloc,screens,widgets}`; data flows one way: UI → Cubit/Bloc →
  Repository → Datasource.
- **Every feature has a repository,** even a trivial one: it is where errors become values.
- **No I/O in the UI or in cubits:** network, storage and plugins live only in datasources;
  app-wide cubits (theme, locale) persist through a repository too.
- **Modules:** code two or more features use becomes a module with a small barrel API;
  modules never import features, and wrap third-party types instead of leaking them.
- **Features never import each other's internals;** state they share lifts to the lowest
  common owner.
- **A feature's barrel exports its screens and its routes function only;** cubits,
  repositories and models stay internal.

## Folder layout

One app:

```
lib/
  app/ (app.dart, router/)   bootstrap.dart   main_<flavor>.dart
  core/ (config, constants, errors, extensions, form, types, monitoring)
  ui/ (components, theme, responsive, image)
  di/   features/   modules/   l10n/
```

A monorepo (two or more apps sharing code):

```
apps/<app>/lib/ (app/, bootstrap.dart, core/, di/, features/, l10n/, main_<flavor>.dart)
packages/app_core/   packages/app_ui/   packages/app_<backend>/   packages/app_l10n/
tools/lints/   config/   docs/
```

Tests mirror the source tree under each package's `test/`.

## State

- **Cubit by default;** Bloc only when it subscribes to an external stream, when event
  traceability matters (security-critical flows), when several events lead to the same
  transition, or when it needs event transformers (debounce, throttle, sequential).
- **One cubit per flow;** a feature may have several.
- **State:** one `final class` extending Equatable, a const constructor, final fields with
  defaults, `Status status` and `Failure? failure`; `props` lists every field. The state file
  (and a bloc's event file) is `part of` its cubit or bloc file.
- **One `Status` enum** (initial, inProgress, success, failure, canceled) with `isX` getters;
  compare with `status.isX`, never `==`; forms use it too; an independent async flow in the
  same state gets its own status field.
- **copyWith:** `x ?? this.x` for non-nullable fields; the `Type? Function()?` wrapper for
  nullable fields that can be cleared (`failure: () => null`); clear the failure on every
  inProgress and success; store the whole Failure on error.
- **A user's cancel is not an error:** the repository returns `Ok(null)`, the cubit emits
  `canceled`.
- **Bloc:** sealed events named `<Subject><Action>Requested`, sealed states for exclusive
  phases, handlers named `_onX`.
- **Async methods return `Future<void>`;** guard re-entry with
  `if (state.status.isInProgress) return;`; a submit validates first.
- **A cubit that needs async setup** has a private constructor and
  `static Future<X> create(...)`, and is provided with `BlocProvider.value`.
- **Provide each cubit at the narrowest scope, lazily:** the route subtree, then the app
  root, then a shared package only when two apps need it. Never override `emit`; side effects
  go in a `BlocListener`.
