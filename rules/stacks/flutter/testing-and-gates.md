---
paths:
  - "**/test/**"
  - "**/integration_test/**"
  - "**/analysis_options.yaml"
  - "tools/lints/**"
  - ".github/**"
---

# Flutter: testing, lints and CI

## Testing

- **One `<source>_test.dart` per source file,** in a mirrored `test/` tree; project code is
  imported through its barrel; the vendor SDK is aliased when names clash.
- **mocktail:** mock classes above `main()`, `late` fields set in `setUp`; groups go class →
  method → behaviour, one test per behaviour.
- **Cubit and bloc tests** mock the repository, never the datasource; check the initial state
  first; use `blocTest`; close the cubit.
- **Mapper tests** cover every enum value and every branch; every datasource and repository
  group has an error-path test.
- **Widget tests** go through a `pumpApp` helper with the localization delegates and
  `MockCubit`.
- **A change to a screen is verified by running the app** (a device, an emulator, or Chrome
  for the web) and walking the flow; critical flows (sign-in, payment and the like) also get
  an `integration_test`.

## Lints and the analyzer

- **flutter_lints plus a stricter list** (`avoid_print`, `prefer_const_*`,
  `directives_ordering`, `use_build_context_synchronously`, `cancel_subscriptions`,
  `close_sinks`, `prefer_single_quotes`); `dart analyze --fatal-infos`; generated code
  excluded. Trailing commas are the formatter's job.
- **A custom lint package (`app_lints`) is a Dart analyzer plugin** (`analysis_server_plugin`,
  Dart 3.10+): enabled under `plugins:` in the root `analysis_options.yaml`, its rules switched
  on under `diagnostics:`; `dart analyze` reports them; its fixes are IDE quick-fixes (one
  location or one file at a time). It holds the seven directional rules, with an LTR and an RTL
  fix each, and `prefer_go_router_navigation`.

## Checks to build (each proven by a planted violation)

- `Theme.of` and `Colors.*` inside widgets.
- A literal `SizedBox` or `EdgeInsets` value instead of a token.
- A raw string inside `Text`.
- `?? this.failure` on a nullable field.
- `Failure(` constructed outside `ErrorMapper`.
- `dart:io` in shared code, when the app targets the web.
- A component parameter typed `EdgeInsets` or `BorderRadius` instead of `*Geometry`.
- ARB key parity across locales.
- A missing test file for a repository or a cubit.
- A feature importing another feature's internals.

## CI

- **On every pull request and push to the working line:** bootstrap and `flutter pub get`
  (which regenerates the localization files), analyze (sequential in a monorepo, because the
  analyzer ran out of memory on small runners; it also runs the lint plugin), test, a format
  check (`dart format --set-exit-if-changed`), and a build for every platform the
  project ships (for example Android debug and the web; iOS only on a macOS runner, when
  needed), on a pinned Flutter version.

## Comments

- **`///` on public API;** a header banner on reference files; `// --- Section ---` dividers
  in large files; inline comments say why; no emojis, no commented-out code, no TODO without an
  issue.
