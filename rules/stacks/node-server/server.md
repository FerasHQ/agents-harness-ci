---
paths:
  - "**/server/**"
  - "**/protocol/**"
  - "Dockerfile"
  - ".dockerignore"
---

# Node server

## Running TypeScript

- **Node runs the `.ts` source directly** (type stripping): erasable syntax only, `.ts`
  extensions, `type` on type-only imports, no `paths` (`#` subpath imports instead); `tsc
  --noEmit` checks the types. Workspace packages run from their real path; a published
  dependency is never `.ts`.
- **Development uses `node --watch`;** local env files load with `--env-file-if-exists`, never a
  dotenv package.
- **The Node major is pinned** (`engines` with `engine-strict`, `.nvmrc`), and `@types/node`
  matches it.

## Structure and configuration

- **Typed lint:** typescript-eslint's strict type-checked set with `projectService`; `no-console` is
  an error except in the logger.
- **`buildApp()` assembles everything without listening;** the entry only reads the config,
  builds, listens and wires the signals, so tests start the real app on port 0.
- **The env is read and checked in one module at boot** (`src/config/env.ts`): every problem
  listed, then exit 1; a frozen, typed result; no `process.env` anywhere else (held by lint);
  secrets never echoed.
- **Defaults are shaped for development** and bind `127.0.0.1`; `0.0.0.0` appears only in deploy
  config; the port variable is named for the project, with `PORT` as its fallback.
- **A feature whose secret is missing is not registered** (admin routes without their token).
- **Every timer has an owner and a cleanup;** background intervals are `unref()`'d.

## Protocol

- **One shared place holds the message names, shapes, parsers and encoders;** both sides
  validate what they receive; validation returns a typed result and never throws; the wire
  carries codes, never sentences; every string and list is bounded.
- **The protocol has a version;** a client on another version is refused at the handshake with a
  code.
- **With Socket.IO, one `on()` wrapper** runs the rate check, validation, authorization and the
  handler (inside `try`/`catch`), and always answers the ack; clients emit with `.timeout()`.

## Limits

- **Message and body sizes are set explicitly** (ws `maxPayload`, Socket.IO `maxHttpBufferSize`,
  the HTTP body limit), never left to a library default (ws accepts 100 MiB); 64 KB or less for a
  message unless a measured need says otherwise.
- **Rate budgets per connection,** tighter for creating and joining; connections capped per client
  address; the address taken from a proxy header only when the config names that proxy (an address
  list, never a hop count).
- **An identification deadline and a heartbeat** that terminates silent connections; under
  backpressure (`bufferedAmount`) skip or drop, never queue without bound; compression
  (`permessage-deflate`) stays off.
- **HTTP timeouts stay non-zero** where no proxy stands in front (Fastify's `requestTimeout`
  defaults to 0).

## Security

- **A WebSocket upgrade checks `Origin` against an allow-list:** with ws in the HTTP `upgrade`
  event before `handleUpgrade` (`noServer: true`); with Socket.IO in `allowRequest` (its CORS
  covers only polling). Authentication rides on the upgrade or the first message, never the URL;
  authorization is checked per message.
- **HTTP:** security headers with a deliberate CSP; CORS by exact origin with `Vary: Origin`;
  secrets compared in constant time, an attempted secret never logged; untrusted URLs parsed
  inside `try`/`catch`.
- **Static files:** GET and HEAD only, an extension allow-list, traversal, hidden files, NUL and
  backslash refused, `nosniff`.

## Errors and shutdown

- **`uncaughtException` and `unhandledRejection` report, then exit non-zero** within a bounded
  time; the process never resumes after them.
- **Every message handler is wrapped:** a fault reports with its context (an opaque connection id,
  the room) and answers the client with a code.
- **Shutdown on SIGTERM and SIGINT:** stop accepting; tell clients why; close the WebSocket
  clients yourself (`wss.close()` leaves them open and `closeAllConnections()` skips upgraded
  sockets); close HTTP; flush logs and reports; exit. A forced-exit timer fires before the
  platform's own stop timeout (10 s by default in Docker).

## Logging and health

- **Logs follow the decision guide:** JSON lines with timestamps in production, pretty only in
  development; levels per environment; `no-console` is an error.
- **Never in a log:** secrets, tokens, message contents, user ids or client addresses; redaction is
  configured; connections carry an opaque per-process id; every line and report carries the
  release version.
- **`/health` exists from the first commit,** matched on the pathname, answering the status and
  the version.

## Testing

- **The real app on port 0 with real clients** (ws, `socket.io-client`), waiting on conditions,
  never on sleeps; `inject()` for HTTP routes; limiters and timers take an injected clock; a
  time-scale seam exists only under test, capped.

## Containers

- **The image is pinned to the Node major** (`node:24-…-slim`, never `node:lts`, which follows the
  Active line), multi-stage, with production dependencies only (`pnpm deploy --prod` for a
  workspace app) and `NODE_ENV=production`.
- **It runs as `node`, started in exec form** (`CMD ["node", …]`) with `--init` or tini, so signals
  reach Node; `.dockerignore` is an allow-list; pnpm comes from its official image or a copied
  binary (Corepack is not shipped from Node 25).
