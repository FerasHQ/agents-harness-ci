---
paths:
  - "**/*.test.ts"
  - "**/*.test.tsx"
  - "e2e/**"
  - "eslint.config.*"
  - ".github/**"
  - "next.config.*"
  - ".mcp.json"
  - "package.json"
---

# Next.js: testing, verification, lint, CI and tools

## Testing

- **Tests sit beside the code** (`x.service.test.ts`); shared utilities live in `src/test/`.
- **A scanner test requires a sibling test** for every service, store, mapper and hook.
- **What each kind tests:** services, the success and every error path of their `Result`; Zod
  schemas; hooks inside a provider; critical component flows; end-to-end flows in Playwright;
  coverage of at least 80% for services and utils.
- **Vitest with jsdom;** `server-only` stubbed; tests under `scripts/**` included; async Server
  Components are left to Playwright.
- **Lint-wiring tests** run the project's own ESLint config over probe code, one per custom
  rule.
- **Our own copy of a framework type is pinned** by a test against `node_modules`.
- **A live-database suite runs only with real credentials,** and never against production.

## Verification

- **Before touching a convention file** (`proxy`, `layout`, `page`, `route`, `loading`,
  `error`, `not-found`, `instrumentation`, `global-error`, `template`, `default`), read the
  installed version's own docs in `node_modules/next/dist/docs/` first, then the page's `.md`
  on nextjs.org/docs (the latest version).
- **The runtime check by kind of change:** a route, a browser walk; a component, mount and
  interact; the proxy, a real HTTP request; an action, realistic inputs; a hook or a store, a
  component that uses it.
- **Sign in by script:** a dev-login script serves the credentials once, behind a nonce, on
  loopback, for two minutes; one standing test account per role, declared in a JSON file.
- **Browser checks:** streaming and Suspense are verified in Playwright, never in an in-app
  pane that does not run streamed scripts; a minimised window never hydrates; wait for
  `networkidle` before a screenshot; reload once before believing a hydration error.
- **Dev server hygiene:** never build while `next dev` runs in the same tree; clear `.next`
  after a crash; walk on the host the dev server knows (`127.0.0.1` is not `localhost`).
- **Tool scratch goes into a git-ignored `.<tool>-mcp/` folder;** the root holds config and
  docs only.

## Lint, formatting, hooks and CI

- **Package manager: pnpm,** its exact version pinned in `packageManager`; install scripts
  allowed only by name, in `allowBuilds` (`pnpm-workspace.yaml`).
- **ESLint flat config:** Next's core-web-vitals and typescript sets, the full jsx-a11y
  recommended set, and the project's own doors (navigation, formatting, waiting, monitoring,
  encoder, link-as-button, feature zones); `no-console` is an error; `--max-warnings 0`.
- **To build and prove:** a ban on physical-direction classes outside the named physical
  surfaces, on raw `process.env` outside `config/`, on `text-[Npx]`, and on libraries the pack
  replaces.
- **Prettier:** `semi`, `singleQuote`, `trailingComma: all`, width 80, `lf`, with
  `prettier-plugin-tailwindcss`, its `tailwindStylesheet` set to the CSS entry.
- **The kit's hooks** (`.harness/hooks.mjs`): lint-staged on staged files before a commit; before
  a push, the promotion guard from the Branches setting, then the gate.
- **CI on Node 24 with read-only permissions:** lint, typecheck (with the Result check), test,
  build; placeholder env values; installs with scripts ignored;
  `persist-credentials: false`.
- **Release:** migrate, then deploy; each branch has its own secrets; a missing secret skips
  with a notice; no deploy runs ahead of its migrations.

## Next config and the agents' tools

- **`next.config`:** `agentRules: false` (the project's `AGENTS.md` is written by hand);
  `experimental.serverActions.bodySizeLimit` (default 1 MB) below
  `experimental.proxyClientMaxBodySize` (default 10 MB; a larger body is cut with only a
  warning, never refused); `allowedDevOrigins`; `outputFileTracingIncludes` for native
  dependencies; monitoring without a tunnel, every source map deleted after upload (server
  maps too), telemetry off.
- **An MCP server the project chose** (the agents' tools, chosen for what the project needs) is
  pinned in `.mcp.json`, never `@latest`; a backend's MCP stays read-only.
