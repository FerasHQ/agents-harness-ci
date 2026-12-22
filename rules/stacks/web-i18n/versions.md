# Web i18n pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-10
> against the official docs, the CLDR data, npm and the web-features Baseline data, with the
> formatting measured on Windows 11 in Node 24.18.0 (ICU 78.3, CLDR 48) and Chromium 156; proven
> in practice by the first project prepared with the kit. When any version below changes, the
> check is re-run.

## Baseline

- CLDR 49 (2026-10-22); Node 24 and 26 bundle ICU 78.3; Chrome 157 ICU 78-2; Firefox 160 ICU
  78.3; Safari's ICU not confirmed.
- next-intl and `use-intl` 4.14 (ICU MessageFormat 1).

| Package | Version checked |
| --- | --- |
| next-intl, use-intl | 4.14.10 |
| eslint-plugin-better-tailwindcss | 4.11.0 |
| astro (i18n routing) | 7.4.9 |

## Traps

- **Digits:** since CLDR 46 a bare `ar` formats with Latin digits, while `ar-SA`, `ar-EG`,
  `ar-KW`, `ar-QA`, `ar-BH`, `ar-OM`, `ar-JO`, `ar-IQ`, `ar-SY`, `ar-LB`, `ar-PS`, `ar-YE` and
  other regions keep Arabic-Indic digits; `ar-AE` and the Maghreb use Latin. An explicit
  `numberingSystem` beats the `-u-nu-` key, and an unknown value is ignored without an error.
- **Arabic output carries invisible marks:** short dates carry U+200F, percentages and
  negatives U+200E (`ar-SA` uses U+061C); a test that compares strings must expect them.
- **next-intl:** a message's `#` and bare `{v, number}` ignore the named formats (in the
  precompiled path too); a global date format named `short`, `medium`, `long` or `full` replaces
  the built-in style of both dates and times; `onError` and `getMessageFallback` are not
  inherited by Client Components; a nested provider's `messages` replace the outer ones.
- **next-intl with Next 16.3+:** the request config reads the locale from `next/root-params`;
  `setRequestLocale` is legacy; root params do not work in Route Handlers or Server Actions,
  which pass the locale explicitly; `dynamicParams = false` does not work under Cache
  Components, so an unknown locale calls `notFound()`.
- **Plurals:** CLDR's Arabic rules give zero, one, two, few (3–10 of each hundred), many (11–99)
  and other (hundreds, thousands, decimals); an explicit `=n` case is matched before the
  categories; CLDR 50 will drop redundant plural cases.
- **Tailwind 4.2** deprecated `start-*` and `end-*` for `inset-s-*` and `inset-e-*`; the `rtl:`
  variant matches `:dir(rtl)` and `[dir="rtl"]`.
- **The logical-properties lint** (`better-tailwindcss/enforce-logical-properties`) also maps the
  block axis (`pt`, `top`, `h`, `w`), so it is limited to the inline axis through its `ignore`
  option.
- **`Intl.Locale.prototype.getTextInfo()`** is Baseline only since 2026-07; the older `textInfo`
  getter is missing in Chromium.
- **i18next** pluralizes by key suffixes, not ICU; **Astro's i18n** routes but does not translate,
  and its recipe sets `lang` but never `dir`.
- **MessageFormat 2** is stable in CLDR, but next-intl and FormatJS still use MessageFormat 1;
  `Intl.MessageFormat` is a stage 1 proposal.

## Not confirmed

Safari's ICU and its Arabic output; output in Node 26, Chrome 157 and Firefox 160 (Chromium 156
and Node 24 were measured); whether next-intl's `numberingSystem` in a named format works at run
time; whether next-intl's precompiled runtime supports `offset`. None of these carries a rule.
