# Flutter pack

> The short block composed into a Flutter project's `AGENTS.md`, always loaded. The details
> are in this folder's area files (Claude Code loads each by its `paths:`; every other agent
> reads it before working in that area). Versions checked: see `versions.md`.

- **Material through `package:material_ui`** (and `cupertino_ui`), never
  `package:flutter/material.dart`; SDK `^3.13`, Flutter 3.47 or later.
- **Layers by feature:** `data/` (datasources, models, repositories) and `presentation/`
  (cubit or bloc, screens, widgets); UI → Cubit/Bloc → Repository → Datasource, one way; every
  feature has a repository. Read `architecture-and-state.md` before touching a feature.
- **Cubit by default;** Bloc only for an external stream, event traceability, several events
  leading to one transition, or event transformers.
- **Errors are values:** the datasource throws a typed `AppException`; the repository returns
  `Result<T>` through `ErrorMapper.toFailure`; the cubit keeps `Failure?`, never a String; the
  UI shows `failure.message(context)`. Read `data-and-errors.md` before touching data or
  errors.
- **State:** a `final` Equatable class with `Status status` and `Failure? failure`; `copyWith`
  clears a nullable field with `() => null`.
- **Log through `AppLogger`;** report failures through `ErrorReporter`.
- **Navigation through go_router** with route constants; dependencies through get_it, wired
  only in `di/injection.dart`; config only through `AppConfig`. Read `app-shell.md`.
- **The theme only through the context extensions;** tokens, never magic numbers; directional
  APIs only; strings through `context.l10n`. Read `ui.md` before any UI change.
- **Gates:** `flutter pub get`, analyze (`--fatal-infos`, which also runs the lint plugin),
  test, format check, and a build for every shipped platform; a screen change is verified by running the app and walking the flow. Read
  `testing-and-gates.md` before writing tests or touching CI.
