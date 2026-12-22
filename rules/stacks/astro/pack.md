# Astro pack

> The short block composed into the `AGENTS.md` of an Astro site, always loaded. The details are
> in `astro.md` (Claude Code loads it by its `paths:`; every other agent reads it before working in
> that area). Versions checked: see `versions.md`.

- **Static by default;** one `[locale]` page over the locale registry; real redirects in the host's
  file.
- **Islands only where needed,** fed resolved strings; small behaviour in plain scripts.
- **Every variable in `astro:env`;** `astro check && astro build` before handover. Read `astro.md`
  before touching the config, pages, components or styles.
