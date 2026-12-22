# Node server pack

> The short block composed into the `AGENTS.md` of a project with a Node + TypeScript server,
> always loaded. The details are in `server.md` (Claude Code loads it by its `paths:`; every other
> agent reads it before working in that area). Versions checked: see `versions.md`.

- **Node runs the `.ts` source;** env checked once at boot; the app built without listening, so
  tests run it on port 0.
- **One shared protocol, validated on both sides,** versioned, with codes on the wire.
- **Every limit explicit:** message size, rates, connections per address, heartbeats; a WebSocket
  upgrade checks `Origin`.
- **Faults report and exit; shutdown closes WebSocket clients itself** and has a forced-exit
  timer. Nothing personal in a log. Read `server.md` before touching the server, the protocol or
  the container.
