---
paths:
  - "src/pages/**"
  - "src/layouts/**"
  - "src/app/**/page.tsx"
  - "src/app/**/layout.tsx"
  - "src/components/sections/**"
  - "src/**/lead*"
  - "public/**"
---

# Landing and marketing pages

## Purpose and content

- **One job per page:** the conversion is named, and every call to action leads to it.
- **Every fact traces to a source the client confirmed;** a claim that cannot be verified is
  dropped, and an open fact becomes a question to the client.
- **A value shown in two places comes from one source** (a card's price equals the form's option).
- **The launch state is honest:** no placeholder items, invented numbers or fake testimonials.
- **Copy is specific, never clever;** each language says the same thing, written natively.
- **Nothing on the first screen waits on a script to appear;** content and final numbers are in
  the HTML, and motion only enhances them.

## Search and sharing

- **Every page's head:** a `<title>` and a meta description in the page's language, unique per
  page; an absolute canonical in the same language; `hreflang` for every version plus
  `x-default`, reciprocal and fully qualified; Open Graph `og:title`, `og:type`, `og:url` (the
  canonical), `og:image` (1200 × 630, with its alt), `og:locale` and `og:locale:alternate`.
- **A sitemap with the language alternates,** listed in `robots.txt`; structured data only for what
  the page shows, with the most specific supported type.
- **Staging is `noindex`** (a meta tag or header), never blocked in `robots.txt`, where the crawler
  could not see it.
- **The root's language redirect is a real HTTP redirect on the host** (302 until the URLs
  settle), never a meta refresh; no automatic redirect between language versions; the language
  switch is a real link carrying `hreflang`.
- **Core Web Vitals at the 75th percentile:** LCP within 2.5 s, INP within 200 ms, CLS within 0.1;
  a first-paint JavaScript budget, measured.
- **A QR code or a printed link carries the final URL with its campaign parameters,** generated
  late or behind a redirect that stays stable.

## Lead capture

- **Few required fields;** everything else optional and clearable; every field collected is
  stored, or it is not collected.
- **A per-item call to action prefills the form,** and survives a click before hydration.
- **The phone field:** one left-to-right `type="tel"` input with `autocomplete="tel"`, a country
  picker defaulting to the main market, native digits normalised, stored in E.164; a validation
  library's metadata is chosen knowingly (the smallest checks only the length).
- **The form validates on submit, then live;** focus moves to the first invalid field; the server
  validates again with the same rules.
- **Four states:** idle, sending (the button held), success (with "send another"), failure (the
  data kept, a retry offered). A storage failure reaches the visitor as a failure, never a false
  success; where the backend cannot set status codes, success is read from the response body.
- **Spam:** a honeypot and a time trap, checked on the server, with a silent success for bots; a
  challenge widget ships only together with its server-side verification; the endpoint is rate
  limited where the host allows.
- **At the point of collection,** the visitor sees what is collected, why, by whom, whether it
  leaves the country, their rights, and a link to the privacy notice; consent to be contacted is a
  separate, unticked choice for each purpose, recorded so it can be proven, and withdrawn as easily
  as given. The notice's wording is confirmed by the client or their legal adviser.
- **Lead data never reaches logs or analytics.**

## Verification

- **Smoke tests run against the production build:** the root redirect, `lang` and `dir`, the head
  tags, and a submission to a stubbed endpoint; one real submission on staging before each release.
