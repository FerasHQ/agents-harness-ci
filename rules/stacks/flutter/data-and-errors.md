---
paths:
  - "**/lib/**/*.dart"
---

# Flutter: data and errors

## The error pipeline

- **Datasource:** the only caller of an SDK, a plugin or HTTP; catches vendor exceptions and
  throws a typed `AppException`; never returns a Result or user text; returns null when the
  user cancels; string matching on vendor messages happens only in the vendor mapper.
- **Repository:** catches everything and returns `Result<T>`
  (`Err(ErrorMapper.toFailure(e, st))`); never throws; retries and backoff live here or in the
  client, never in core.
- **Cubit:** `result.when(ok:, err:)`, no try/catch; never builds JSON or knows column names;
  never pulls single fields out of a Failure.
- **UI:** no try/catch, no I/O; one-off effects (snackbar, navigation) in a `BlocListener`
  with `listenWhen` on a status change; text through `failure.message(context)` at display
  time; may branch on `retryable` and `severity`.
- **The types:** `sealed class AppException` with typed subclasses carrying enums; one
  `ErrorMapper.toFailure`; an `ErrorInfo` catalog (code `domain.snake_case`, a localized
  message resolver, severity info/warning/error, retryable); one `Failure` type, equal by code,
  built only by the mapper; states hold `Failure?`, never a String; `Result<T>` is sealed
  `Ok`/`Err` with `when`, `map`, `flatMap`, `unwrapOr`.
- **Adding an error:** the exception if needed, the ErrorInfo entry, the mapping, an `error*`
  key in every locale, then regenerate.

## Local storage

- **Preferences through `SharedPreferencesAsync`** (or `SharedPreferencesWithCache`) inside a
  datasource, never the legacy `SharedPreferences.getInstance()`.

## Models

- **Models are immutable:** a const constructor, final fields, Equatable, copyWith; the model
  owns its wire format (`fromJson` with explicit casts, `toJson`, a partial-update map);
  column names come from table constants.
- **No `Model` suffix:** one class is both the model and its wire format, so it is named by
  the thing (`Profile`, not `ProfileModel`).

## Logging and reporting

- **`AppLogger`** in core wraps `dart:developer`; nothing calls `print` or `log` directly;
  errors also go to the `ErrorReporter`.
