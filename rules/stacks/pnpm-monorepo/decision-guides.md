# pnpm monorepo: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **Dependency updates:** Renovate (`config:best-practices`, `minimumReleaseAge: "14 days"`,
  `rangeStrategy: "pin"`, catalogs and action digests updated), once its GitHub app is installed;
  Dependabot only where its gap is accepted (with pnpm 12's lockfile it raises no alerts and no
  security updates), with a 14-day cooldown. Either way, the scheduled audit runs.
- **A task runner:** none while `pnpm -r` is enough; Turborepo or Nx once caching or affected runs
  measurably pay, across three or more independently built packages.
