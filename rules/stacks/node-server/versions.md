# Node server pack: versions and traps

> What the pack was checked against, and the facts tied to a version. Checked on 2026-11-11
> against the Node.js docs and release schedule, the ws, Fastify, Socket.IO, pino and Zod docs,
> docker-node and Docker, pnpm, OWASP and npm (a documentation check, not yet a run); proven in
> practice by the first project prepared with the kit. When any version below changes, the check
> is re-run.

## Baseline

- Node 24 (Maintenance LTS since 2026-10-20, end of life 2028-04-30), the line in use on the
  machine and in CI; Node 26 (Active LTS since 2026-10-28) once the other packs move. From Node 27
  every line is LTS, one a year.
- TypeScript 6.0 for type checks (the Vite pack's reason); Node runs the source by type
  stripping, stable since 24.12.

| Package | Version checked |
| --- | --- |
| ws | 8.22.2 (8.21.0 or later: a fragment-flood fix) |
| fastify | 5.12.8 |
| @fastify/type-provider-zod | 1.0.3 (Zod 4.2 or later) |
| @fastify/websocket | 11.3.7 |
| @fastify/cors, helmet, rate-limit, static | 11.4.1, 13.2.0, 11.2.2, 10.1.10 |
| socket.io | 4.8.4 |
| pino | 10.4.0 |
| zod | 4.6.7 |

## The setup's versions

> What the kit's setup installs for this pack, picked on 2026-11-13: each the newest release at
> least two weeks old then (the monorepo pack's release-age rule), so a project with
> `minimumReleaseAge` installs it. A version above it in this file waits until it is two weeks
> old.

| Package | Installed by the setup |
| --- | --- |
| eslint | 10.13.0 |
| @eslint/js | 10.0.1 |
| typescript-eslint | 8.72.1 |
| typescript | 6.0.3 |
| prettier | 3.9.10 |
| lint-staged | 17.6.0 |
| @types/node | 24.19.2 |

## Traps

- **Type stripping:** the tsconfig is ignored, so `paths` fail (use `#` subpath imports);
  extensions are mandatory; type-only imports need `type`; `enum`, runtime namespaces and
  parameter properties fail; `.ts` under `node_modules` is refused (workspace packages run from
  their real path); `--experimental-transform-types` is gone in Node 26.
- **Env files:** `--env-file`, `--env-file-if-exists` and `process.loadEnvFile` are stable since
  24.10; a variable already in the environment wins over the file.
- **The permission model** on Node 24 does not restrict the network (that came in 25, still
  experimental).
- **Process events:** a `uncaughtException` listener removes the default exit (the process then
  exits 0 unless the code is set); `unhandledRejection` defaults to `throw`; a SIGTERM or SIGINT
  listener removes the default exit; Windows has no SIGTERM.
- **HTTP server:** `closeAllConnections()` does not destroy upgraded WebSocket sockets; defaults
  `keepAliveTimeout` 5000 (plus a 1000 buffer since 24.6), `requestTimeout` 300000,
  `headersTimeout` at most 60000.
- **ws:** `maxPayload` defaults to 100 MiB; `wss.close()` leaves existing clients open; the docs
  prefer the HTTP `upgrade` event over `verifyClient`; server compression is off by default and
  costly when on.
- **Fastify 5:** `requestTimeout` and `connectionTimeout` default to 0; `trustProxy` no longer
  accepts a hop count; `bodyLimit` defaults to 1 MiB; `fastify-socket.io` supports Fastify 4 only,
  so Socket.IO attaches with `new Server(fastify.server)` and a `preClose` hook.
- **Socket.IO:** its CORS covers long-polling only (origins are checked in `allowRequest`);
  `maxHttpBufferSize` defaults to 1e6; connection state recovery is not guaranteed and does not
  work with the Redis pub/sub adapter.
- **Zod:** the docs advise regular Zod over `zod/mini` on a server; `z.compile()` (4.5) and
  `.validate()` (4.6) speed up valid input.
- **Containers:** `node:lts` tracks the Active line (26 today); Node is not built to run as PID 1;
  Corepack is not shipped from Node 25 and Yarn 1 is gone from the Node 26 images; Docker's default
  stop timeout is 10 seconds before SIGKILL; pnpm's own recipes end with `pnpm start`, which the
  docker-node advice replaces with `node` in exec form.
- **Vitest 5** clears mocks by default and needs Node 22.12 or later.

## Not confirmed

Whether type stripping accepts a workspace package reached through a pnpm symlink (Node resolves
the real path by default, and practice runs it); a Node statement on running `.ts` in production;
exact Docker Hub tag strings; Corepack's absence inside the images; undici's defaults in Node 26.
None of these carries a rule beyond the first project's proof.
