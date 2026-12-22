# Landing pages pack: versions and traps

> What the pack was checked against, and the facts tied to a version or a service. Checked on
> 2026-11-11 against Google Search Central, the Open Graph protocol, Cloudflare Turnstile, Google
> Apps Script, libphonenumber-js, the EDPB's GDPR guide and the Saudi PDPL and its Implementing
> Regulation (from SDAIA's Knowledge Center) (a documentation check); proven in practice by the
> first landing site prepared with the kit. When a service or the law changes, the check is re-run.

## Baseline

| Package or service | Version checked |
| --- | --- |
| libphonenumber-js | 1.13.16 |
| Cloudflare Turnstile | free plan: 20 widgets, 10 hostnames each, unlimited challenges |

## Traps

- **Search:** Google ignores `priority` and `changefreq` in a sitemap, and `lastmod` unless it is
  accurate; `hreflang` tags that do not point to each other are ignored, a region code is never used
  alone, and Google does not use `hreflang` or `lang` to detect a page's language; an instant meta
  refresh counts as permanent and a delayed one as temporary; the crawler sends no
  `Accept-Language`; content rendered only in the browser waits in a rendering queue.
- **Structured data:** Google has no rich result for a residential project; `LocalBusiness` needs
  `name` and `address`, with the most specific subtype; a feature is never guaranteed.
- **Open Graph:** `og:title`, `og:type`, `og:image` and `og:url` are required; Facebook asks for at
  least 1200 × 630 at 1.91:1, up to 8 MB.
- **Turnstile:** the widget alone protects nothing; `siteverify` checks a token that lasts 300
  seconds and works once.
- **Apps Script as an endpoint:** it answers 200 even when the script fails; its JSON responses
  redirect to a one-time `script.googleusercontent.com` URL, which the client must follow; a
  `text/plain` POST avoids a preflight; it has quotas (30 simultaneous runs per user, 6 minutes per
  run) that may change without notice; a deployment stops working if its ownership moves across
  domains.
- **Phone numbers:** libphonenumber-js's default metadata (about 80 kB) checks only the length;
  `max` (about 145 kB) or `mobile` (about 95 kB) validate fully.
- **Saudi PDPL:** a privacy notice must be available before collection (Law, Art. 12); at
  collection the visitor is told the legal basis, the purpose, which data is optional, who collects
  it, who receives it and any transfer abroad, what refusing costs, and their rights (Art. 13);
  advertising through personal channels needs prior consent and a clear way to stop (Art. 25);
  consent is separate per purpose and documented (Regulation, Art. 11); withdrawing it and opting
  out of advertising are as easy as giving it, and free (Arts. 12, 28).
- **GDPR:** consent is a clear affirmative act, never a pre-ticked box; marketing needs consent;
  the information is given at the time of collection.

## Not confirmed

X (Twitter) card tags (the documentation was unreadable); Apps Script's CORS headers and its
handling of a preflight; the full text of the GDPR and the ePrivacy rules on email and SMS
marketing; the status of draft PDPL amendments. The consent rule stands, and its wording is
confirmed by the client's legal adviser.
