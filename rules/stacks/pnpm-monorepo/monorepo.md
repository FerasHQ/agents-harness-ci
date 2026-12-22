---
paths:
  - "pnpm-workspace.yaml"
  - ".npmrc"
  - "package.json"
  - "**/package.json"
  - "tsconfig*.json"
  - "eslint.config.*"
  - "vitest.config.*"
  - ".lintstagedrc*"
  - "lint-staged.config.*"
  - ".github/**"
  - "renovate.json"
---

# pnpm monorepo: workspace, settings, gate, hooks, CI and branches

## Workspace

- **`apps/*` for what ships, `packages/*` for what is shared;** every package `private: true`,
  scoped `@<project>/<name>`; internal dependencies `workspace:*`.
- **Internal packages export their `.ts` source** through `exports`, with no build of their own;
  subpath exports that name a concern, over one root barrel. A package that also ships built output
  adds a source condition named for the project (`@<project>/source`), never `development`, which
  Vite turns off in production builds.
- **Workspace packages stay symlinked, never injected:** Node runs `.ts` only outside
  `node_modules`, and resolves a symlink to its real path.
- **No TypeScript project references** while packages export source. One `tsconfig.base.json`
  holds the strict flags; a package adds only its `lib` and `types`; a package used on both sides
  takes an ES-only `lib` and `types: []`; the root's config files are typechecked too.
- **Every documented boundary between packages is enforced** with `no-restricted-imports`
  (package names and relative paths that climb out), each proven by a planted violation.

## pnpm settings

- **Settings live in `pnpm-workspace.yaml`;** `.npmrc` holds only the registry and auth, and is
  git-ignored when it holds a token. An unknown key fails the command, so a removed setting is
  deleted, never left.
- **Every version is declared once, in the catalog** (`catalog:`), exact (`saveExact: true`), and
  at least two weeks old (`minimumReleaseAge: 20160`, strict once set). A security fix younger
  than that enters through `minimumReleaseAgeExclude`, naming its advisory, and leaves once it has
  aged.
- **Every exception carries its reason and its exit:** a version held below the latest, an
  override, an `allowBuilds` entry, a release-age exclusion.
- **pnpm's exact version is pinned in `packageManager`,** and pnpm switches itself to it (no
  Corepack); `engines` with `engineStrict: true`; `nodeLinker: isolated`; `blockExoticSubdeps`
  stays on and `trustLockfile` stays off.

## Scripts and the gate

- **One root `check`** (typecheck, lint, format check, test), run the same by hand, in the pre-push
  hook and in CI; `pnpm -r` runs in dependency order; `--filter "...[origin/<base>]"` narrows to
  what changed.
- **One root ESLint flat config, one Prettier config, one Vitest config with a project per
  package;** in-repo worktree folders are ignored by ESLint and Prettier, which do not read
  `.gitignore`.
- **No task runner** until the decision guide says so.

## Hooks

- **The kit's hooks** (`.harness/hooks.mjs`, wired in each clone by `"prepare": "node
  .harness/hooks.mjs install"`): pre-commit runs `pnpm exec lint-staged` on staged files; pre-push
  runs the promotion guard from the Branches setting (fast-forward only, never a deletion), then
  the root `check`, then Git LFS's upload when the repository keeps files in LFS (it takes the
  place of LFS's own pre-push). No hook is skipped (`--no-verify`) or moved (`core.hooksPath`).
  The hooks themselves are tested in the kit.

## CI

- **`permissions: contents: read` at the top;** third-party actions pinned to a commit SHA (to
  build and prove: GitHub's workflow lockfile); a pinned runner image; one concurrency group per
  branch.
- **pnpm through `pnpm/setup`** (its version from `packageManager`, the cache on); the install
  frozen; the gate `pnpm run check`, then the build; a deploy runs in the same workflow, only after
  the gate.
- **A scheduled audit** (`pnpm audit`, high and above); an ignored advisory is listed by its GHSA id
  with its reason.

## Branches

- **Promotion between the Branches setting's lines is a fast-forward push** (`git push origin
  dev:main`), never a merge button: every GitHub merge method adds or rewrites commits.
- **On GitHub,** the promoted line has rulesets for linear history, required checks and blocked
  force pushes, with no pull-request rule or a bypass for the one who promotes; where the plan
  cannot protect a private repository's branches, the pre-push hook is the seatbelt.
