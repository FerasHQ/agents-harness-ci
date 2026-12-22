# Flutter pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-10
> against the official docs and pub.dev (a documentation check, not yet a build); proven in
> practice by the first Flutter project prepared with the kit. When any version below changes,
> the check is re-run.

## Baseline

- Flutter 3.47.9 (stable, 2026-10-29) with Dart 3.13.7; Flutter 3.50 was tentative for
  November 2026.
- New projects: SDK constraint `^3.13`, Flutter 3.47 or later.

| Package | Version checked |
| --- | --- |
| flutter_bloc | 9.1.1 |
| bloc | 9.2.1 |
| bloc_test | 10.0.0 |
| equatable | 3.0.0 |
| formz | 0.8.1 |
| go_router | 18.1.4 |
| get_it | 9.3.0 |
| shared_preferences | 2.5.6 |
| cached_network_image | 4.0.6 |
| image_picker | 1.2.4 |
| cross_file | 0.3.x (see traps) |
| crop_your_image | 2.0.1 |
| sentry_flutter | 10.3.0 |
| supabase_flutter | 2.18.3 |
| mocktail | 1.0.5 |
| flutter_lints | 6.0.0 |
| melos | 8.10.1 |
| analysis_server_plugin | 0.3.26 |
| material_ui | 1.11.0 |

## Traps

- **Material moved out of the SDK:** `material_ui` and `cupertino_ui` 1.0 from Flutter 3.47;
  the in-SDK `package:flutter/material.dart` is deprecated in 3.50. go_router 18 and
  cached_network_image 4 already depend on `material_ui`.
- **custom_lint is archived** (2026-03-24); custom rules are analyzer plugins
  (`analysis_server_plugin`), whose fixes cannot be applied in bulk.
- **`require_trailing_commas` does nothing** at language version 3.7 or later: the tall-style
  formatter handles trailing commas (`formatter: trailing_commas: preserve` keeps hand-written
  ones).
- **Zones:** `ensureInitialized` outside a zone and `runApp` inside it raises "Zone
  mismatch"; the current error-handling docs no longer use `runZonedGuarded`.
- **gen-l10n:** the synthetic `flutter_gen` package is gone; files are generated into `lib/`;
  `output-dir` defaults to `arb-dir`; `nullable-getter` defaults to true.
- **go_router:** case-sensitive since 15; a ShellRoute notifies the root observers by default
  since 17 (`notifyRootObserver`); `onEnter` runs once before any redirect, against the
  literal URI.
- **cross_file 0.4 breaks `XFile`** (`XFile(path)`, `fromData`, `path`, `saveTo` removed);
  image_picker still uses 0.3, so stay on 0.3 until it moves.
- **flutter_screenutil:** no release since 2024-05-31, open release-mode and web issues;
  dropped from the pack.
- **SnackBar:** one with an action no longer dismisses itself since 3.38 (`persist: false`
  for the old behaviour).
- **`ColorScheme.fromSeed`** changed four on-container colours in 3.41: re-check their
  contrast.
- **equatable 3.0:** `EquatableMixin` removed; nested comparison no longer checks the runtime
  type; `toString` no longer overridden.
- **get_it 9:** disposal runs strictly last-in, first-out.
- **Melos 8:** pub workspaces (`workspace:` in the root pubspec, `resolution: workspace` in
  members); its config lives under `melos:` in the root pubspec; `melos analyze` defaults to
  `--fatal-infos`.
- **Android flavors with AGP 9:** `resValue` in a flavor fails; put `app_name` in
  `strings.xml`.
- **Integration tests:** `integration_test` remains the official package; Patrol is named for
  native interactions (permission dialogs, notifications).
- **WidgetSpan in RTL text (3.50):** spans follow the bidi visual order; remove workarounds,
  update goldens.
