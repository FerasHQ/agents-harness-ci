# pnpm monorepo pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-11
> against the pnpm, Node.js, TypeScript, GitHub, git, Husky, lint-staged, Renovate, Dependabot,
> Turborepo and Nx docs, and npm (a documentation check, not yet a run); proven in practice by the
> first workspace prepared with the kit. When any version below changes, the check is re-run.

## Baseline

- pnpm 12 (a native executable, rewritten in Rust; supports Node 18 to 26), its exact version in
  `packageManager`.
- TypeScript 6.0.3 pinned (`latest` is 7.0, which the typed lint cannot use yet).

| Package or action | Version checked |
| --- | --- |
| pnpm | 12.18.0 |
| pnpm/setup | 3.1.2 |
| pnpm/action-setup | 6.1.1 (no Node; supports pnpm 12) |
| actions/setup-node | 7.1.0 |
| lint-staged | 17.6.0 (Node 22.22.1 or later, Git 2.32 or later) |
| turbo, nx | 2.11.10, 24.0.6 (only when the guide calls for them) |

## The setup's versions

> What the kit's setup installs for this pack, picked on 2026-11-13: each the newest release at
> least two weeks old then (the monorepo pack's release-age rule), so a project with
> `minimumReleaseAge` installs it. A version above it in this file waits until it is two weeks
> old.

| Package | Installed by the setup |
| --- | --- |
| pnpm | 12.16.1 |
| prettier | 3.9.10 |
| lint-staged | 17.6.0 |

## Traps

- **Settings moved (pnpm 11):** only auth, registry, TLS, proxy and `local-address` are read from
  `.npmrc`; the `pnpm` field in `package.json` and `npm_config_*` variables are no longer read;
  `onlyBuiltDependencies` and its relatives were removed for `allowBuilds`; `managePackageManagerVersions`
  and friends were replaced by `pmOnFail` (default: pnpm downloads the pinned version).
- **pnpm 12:** an unknown key in `pnpm-workspace.yaml` fails the command; `${NAME}` is expanded
  only in user-level `.npmrc` files; `--frozen-lockfile false` is gone (`--no-frozen-lockfile`);
  `engineStrict` follows dependency edges; the `[since]` filter compares with the merge base
  (12.7); git dependencies resolve over HTTPS.
- **Defaults:** `minimumReleaseAge` is 1440 minutes and non-strict until set explicitly;
  `strictDepBuilds`, `blockExoticSubdeps` and the CI frozen lockfile are on; `trustLockfile`,
  `linkWorkspacePackages`, `injectWorkspacePackages` and `dedupePeers` are off;
  `cleanupUnusedCatalogs` is now `catalogPrune`; `auditConfig.ignoreCves` is not recognised
  (`audit.ignore` takes GHSA ids).
- **Corepack** ships with Node only up to 24; pnpm no longer needs it.
- **Dependabot** reads no dependencies from pnpm 12's two-document lockfile (the default when pnpm
  is pinned): version updates work, alerts and security updates do not.
- **CI actions:** `actions/setup-node` caches only npm automatically since v6; `pnpm/action-setup`
  does not install Node; `pnpm/setup` replaces both and runs `pnpm install` unless told not to.
- **GitHub:** naming any `permissions` entry sets every other to none; workflow lockfiles
  (`.github/workflows/actions.lock`) are generally available since 2026-10-28 and supersede SHA
  pins for repositories that adopt them (reusable workflows still need SHAs).
- **Merge methods:** a merge commit, a squash and a rebase all add or rewrite commits, so only a
  fast-forward push keeps two lines identical; requiring linear history makes pull requests squash
  or rebase.
- **Source exports:** a custom condition is ignored by Node unless passed with `--conditions`, and
  Vite turns `development` into `production` in production builds.
- **lint-staged 17** is ESM, needs Node 22.22.1 or later and Git 2.32 or later, and does not merge
  configs across packages.

## Not confirmed

Whether a pull-request rule blocks a fast-forward push whose checks passed; whether Vite and
Vitest read TypeScript's `customConditions`; whether `allowBuilds` gates the root's own `prepare`
script; whether Renovate honours pnpm's `minimumReleaseAge`; how Dependabot handles named catalogs.
None of these carries a rule beyond the first workspace's proof.
