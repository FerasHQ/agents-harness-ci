---
paths:
  - "**/lib/**/*.dart"
  - "**/*.arb"
---

# Flutter: UI, theme, responsiveness, localization, forms, images, performance

## Theme and tokens

- **Material comes from `package:material_ui`** (Cupertino from `package:cupertino_ui`),
  never `package:flutter/material.dart`; an older project migrates with
  `dart fix --apply --code=migrate_design_widgets`; the design components' localizations come
  from `GlobalMaterialLocalizations.delegates`.
- **Material 3:** an `AppTheme` enum; a `BaseTheme` assembling one file per component theme;
  light and dark from `ColorScheme.fromSeed` through `ThemeColors` (`ColorPair`);
  `WidgetStateHelper` for interaction states.
- **The theme follows the user's choice:** light, dark or the system's, with a way back to the
  system's; the system overlays (status and navigation bars) are styled in a `BlocListener`.
- **Widgets read the theme only through** `context.theme`, `context.colorScheme` and
  `context.textTheme`; never `Theme.of`, never `Colors.*` or `Color(0x…)` in a widget; text
  styles come from `textTheme`.
- **Every colour change** is made and checked in both themes, to WCAG AA.
- **Tokens on a scale** (`xxs` to `xxl`) in `AppGaps`, `AppPadding` and `AppValues` (spacing,
  radius, animation, `formMaxWidth`, `contentMaxWidth`), plus a few semantic names built from
  the scale for repeated roles (`AppPadding.screen`); no magic numbers in layout.
- **Component parameters take the `*Geometry` types** (`EdgeInsetsGeometry`,
  `BorderRadiusGeometry`), so directional values can be passed.

## Responsiveness

- **Material 3 breakpoints in every app** (no proportional-scaling package): `WindowSize`
  compact < 600, medium < 840, expanded < 1200, large < 1600, extraLarge above;
  `ResponsiveBuilder` from the local constraints (`LayoutBuilder`); window-level questions
  through `MediaQuery.sizeOf`; never branch on the device type; text sizes from `textTheme`;
  maximum widths from `AppValues`.

## Localization and text direction

- **ARB with gen-l10n** (`generate: true`, `nullable-getter: false`): files are generated
  under `lib/` (the `arb-dir` or `output-dir`) and imported by path, no synthetic package;
  every user-facing string in every locale at once; keys prefixed `error*` and `validation*`;
  generated files are not committed: `flutter pub get` regenerates them, locally and in CI.
- **One accessor in widgets: `context.l10n`.**
- **Monorepo:** a shared strings package (errors, validation, fallback) plus per-app strings.
- **`LocaleCubit`** persists the choice, resolves the system locale against the supported
  list, and carries a "following the system" flag; language names show in their own script.
- **Directional APIs only** (`EdgeInsetsDirectional`, `fromSTEB`, `PositionedDirectional`,
  `AlignmentDirectional`, `TextAlign.start/end`, `BorderDirectional`,
  `BorderRadiusDirectional`), enforced by the seven directional lints with an LTR and an RTL
  quick-fix.
- **Emails, URLs, phone numbers and codes** get `TextDirection.ltr`; user content takes its
  direction from its first strong character; an ARB placeholder that may hold text of the
  other direction is wrapped in FSI…PDI.
- **Digits** follow the project's Digits setting.

## Forms

- **Every input extends `BaseFormzInput<T, E>`** with `errorText(BuildContext)` (an
  exhaustive switch including null) and valid/invalid; one error enum per input; ARB keys
  `validation<Input><Error>`; screens only set `errorText: state.field.errorText(context)`;
  inputs live in shared core; dependent inputs are revalidated.

## Images and loading

- **Every image goes through the sealed `AppImage`** (asset, network, file as `XFile`),
  rendered by `AppImageWidget` (cached, a placeholder, an error fallback); asset paths live in
  `AppAssets`; a re-uploaded image's URL gets a version query.
- **Loading is driven by `Status`;** buttons take `isLoading`;
  `CircularProgressIndicator.adaptive()`; `isInProgressOrSuccess` keeps a submit disabled
  after success; empty, overflow and truncation states are designed too.

## Performance

- **`const` everywhere;** Equatable states; `.builder` for long lists; no work inside
  `build()`; `buildWhen` or `context.select` for scoped rebuilds; lazy, scoped cubits.
