# Real-time multiplayer game pack

> The short block composed into the `AGENTS.md` of a browser multiplayer game, always loaded. The
> details are in `game.md` (Claude Code loads it by its `paths:`; every other agent reads it before
> working in that area). Versions checked: see `versions.md`.

- **The server referees;** clients send intents; each player sees only what is theirs.
- **A fixed step, no randomness that is not injected, no allocation in the hot loop;** a hidden tab
  never catches up, it resyncs.
- **Predict only your own movement; draw others a measured delay behind;** every netcode value in
  one configuration, with its reason and date.
- **Done means played:** two real clients for room flows, a latency ladder and a slowed CPU for
  feel, and a fun gate with criteria written first. Read `game.md` before touching the game.
