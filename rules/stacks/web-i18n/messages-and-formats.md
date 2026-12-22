---
paths:
  - "messages/**"
  - "src/i18n/**"
  - "src/lib/format*"
  - "src/**/*.tsx"
  - "src/**/*.ts"
  - "**/*.astro"
---

# Web i18n: locales, messages, formats and Arabic copy

## Locales

- **The library:** next-intl in Next.js (its routing and setup are in the Next.js pack); `use-intl`,
  next-intl's core, in a Vite + React app; Astro's own i18n routing with `use-intl`'s core
  (`createTranslator`, `createFormatter`) in an Astro site (to prove). One message syntax, ICU,
  everywhere.
- **One locale registry** declares each locale's tag, direction and label. It alone sets `lang`
  and `dir` on `<html>`, before the first paint: at build in Astro, in the root layout in Next,
  in the HTML and before the first render in a single-page app. A test checks its directions
  against `Intl.Locale.prototype.getTextInfo()`.
- **Each locale has its own title, description, `og:locale` and `hreflang` alternates** (with
  `x-default`). The locale switcher's labels carry their own `lang`.

## Messages

- **Every visible and assistive string goes through the translator,** in every locale in the
  same change; error codes and validation messages are keys.
- **Message files are raw UTF-8;** only invisible characters (ZWJ, LRM, NBSP) are escaped, and
  no script re-escapes the rest.
- **A key check proves every key the code uses exists in every locale** (static keys, template
  prefixes, ICU arguments, rich-text tags) and reports what it could not read; a parity test holds
  every bundle's key tree equal; each translator is bound on its own line so the check can read
  it. To build and prove: typed message arguments (next-intl's generated message declarations).
- **A client receives only the namespaces it uses;** translated labels pass as props where they
  can. Copy for one entry (an admin area) ships only in that entry, and merged bundles share no
  root key.
- **Stored data holds stable keys, never localized labels.** Localized database text is
  `{en?, ar?}`, read through one picker with a fallback, never sorted by the object.

## Formats and digits

- **Numbers, dates, lists and relative times go only through the project's format wrappers,**
  which read named formats declared once; lint refuses `new Intl.*`, `Intl.X()`, `toLocale*` and
  the library's raw formatter hooks outside them.
- **No global date format is named `short`, `medium`, `long` or `full`:** such a name replaces
  the built-in style of both dates and times in every message.
- **Digits follow the project's Digits setting.** Latin digits are set with `numberingSystem:
  'latn'` in every named format, never in the locale tag. A message's `#` and bare
  `{v, number}` ignore named formats, so the catalogue rewrites them at load; a test proves it on
  an engine whose Arabic defaults are Arabic-Indic.
- **Arabic-Indic and Persian digits typed into a numeric or code input become ASCII.**
- **Numbers and prices are arguments,** never written pre-formatted into a message.
- **Times:** every timestamp is formatted with an explicit `timeZone`; `relativeTime` takes a
  `now` never earlier than the moment.

## Plurals, sorting and Arabic copy

- **Every countable string is an ICU plural;** no fixed noun follows a variable number.
- **Arabic plurals have all six forms** (`zero`, `one`, `two`, `few`, `many`, `other`): `one` and
  `two` say the count in words, without a digit; `few`, `many` and `other` each take their own
  noun form; the sentence decides the case.
- **Arabic copy** uses Arabic punctuation (`،` `؛` `؟`); lists are joined by the list format,
  never a hard-coded comma; the register and the form of address follow the decision guide.
- **Arabic text is compared through the project's one normalizer.**
- **Names sort with one shared comparator** built on `Intl.Collator` with `numeric: true`; a
  list the database pages keeps the database's order, never re-sorted on the client.
